package soccer

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

const (
	glanceMember = "player@example.test"
	glanceOther  = "other@example.test"
)

// The line is the earliest game still to kick off, in the time the league
// gives it, wherever the server's own clock is.
func TestNextGameWording(t *testing.T) {
	at := func(s string) time.Time {
		v, err := time.Parse(time.RFC3339, s)
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	now := at("2027-01-04T18:00:00Z") // Monday, 11:00 in Boise
	for name, c := range map[string]struct {
		games []kickoff
		want  string
	}{
		"the earliest":                {[]kickoff{{at("2027-01-07T20:00:00-07:00"), "1"}, {at("2027-01-05T19:15:00-07:00"), "3"}}, "Next game Tue 7:15, Field 3"},
		"by instant, not by digits":   {[]kickoff{{at("2027-01-05T18:00:00-07:00"), "1"}, {at("2027-01-05T19:15:00-05:00"), "3"}}, "Next game Tue 7:15, Field 3"},
		"not one that has begun":      {[]kickoff{{at("2027-01-04T10:59:00-07:00"), "1"}, {at("2027-01-05T19:15:00-07:00"), "3"}}, "Next game Tue 7:15, Field 3"},
		"one that begins now":         {[]kickoff{{at("2027-01-04T11:00:00-07:00"), "1"}}, "Next game Mon 11:00, Field 1"},
		"under six days away":         {[]kickoff{{at("2027-01-10T10:59:00-07:00"), "3"}}, "Next game Sun 10:59, Field 3"},
		"six days away, with a date":  {[]kickoff{{at("2027-01-10T11:00:00-07:00"), "3"}}, "Next game Sun 10 Jan 11:00, Field 3"},
		"the same weekday next week":  {[]kickoff{{at("2027-01-11T19:15:00-07:00"), "3"}}, "Next game Mon 11 Jan 7:15, Field 3"},
		"a field with a letter":       {[]kickoff{{at("2027-01-05T19:15:00-07:00"), " 2b "}}, "Next game Tue 7:15, Field 2b"},
		"a field with its own name":   {[]kickoff{{at("2027-01-05T19:15:00-07:00"), "Turf North"}}, "Next game Tue 7:15, Turf North"},
		"no field":                    {[]kickoff{{at("2027-01-05T19:15:00-07:00"), " "}}, "Next game Tue 7:15"},
		"a field too long for a tile": {[]kickoff{{at("2027-01-05T19:15:00-07:00"), strings.Repeat("x", maxFieldName+1)}}, "Next game Tue 7:15"},
		"none left":                   {[]kickoff{{at("2027-01-01T19:15:00-07:00"), "3"}}, ""},
		"none at all":                 {nil, ""},
	} {
		if got, ok := nextGame(c.games, now); got != c.want || ok != (c.want != "") {
			t.Errorf("%s: %q %v, want %q", name, got, ok, c.want)
		}
	}
}

// league is the backend as the line uses it: a body for each Team ID, and a
// 404 for any other request.
type league struct {
	mu    sync.Mutex
	teams map[string]http.HandlerFunc
	asked []string
}

func (l *league) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	l.mu.Lock()
	l.asked = append(l.asked, r.Method+" "+r.URL.Path)
	team := l.teams[strings.TrimPrefix(r.URL.Path, "/teams/")]
	l.mu.Unlock()
	if team == nil {
		http.NotFound(w, r)
		return
	}
	team(w, r)
}

func says(status int, body string) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}
}

// plays is a Team's answer with one game long gone and one far ahead, so the
// line doesn't depend on the day the test runs.
func plays(start, field string) http.HandlerFunc {
	return says(http.StatusOK, `{"teams":[{"id":"1","name":"ROVERS"}],"games":[`+
		`{"id":"a","start":"2020-01-07T19:15:00-07:00","field":"1","remaining":false},`+
		`{"id":"b","start":"`+start+`","field":"`+field+`","remaining":true}],"failed":[]}`)
}

func glanceTool(t *testing.T, l *league) (*Tool, *strings.Builder) {
	t.Helper()
	return glanceToolFor(t, l, map[string][]store.RememberedTeam{
		// Two Sessions of one Team, another Team, and the first one again.
		glanceMember: {{Name: "Rovers", TeamIDs: []string{"200002", "100001"}}, {Name: "Bandits", TeamIDs: []string{"200003"}}, {Name: "Rovers", TeamIDs: []string{"200002"}}},
		glanceOther:  {{Name: "Comets", TeamIDs: []string{"200009"}}},
	})
}

func glanceToolFor(t *testing.T, l http.Handler, remembered map[string][]store.RememberedTeam) (*Tool, *strings.Builder) {
	t.Helper()
	be := httptest.NewServer(l)
	t.Cleanup(be.Close)
	st := store.NewMemory()
	for email, teams := range remembered {
		if err := st.PutMember(t.Context(), store.Member{Email: email, Tools: []string{Grant}}); err != nil {
			t.Fatal(err)
		}
		if err := st.UpdateSoccerTeams(t.Context(), store.Soccer{Email: email}, teams); err != nil {
			t.Fatal(err)
		}
	}
	log := &strings.Builder{}
	return &Tool{Backend: be.URL, Store: st, Log: slog.New(slog.NewTextHandler(log, nil))}, log
}

// The line comes from the Member's own Remembered teams: each Team ID is read
// once, with a plain read, and nobody else's is. The league has dropped
// 100001, a Session before, which is no reason to say nothing.
func TestGlanceReadsTheMembersOwnTeams(t *testing.T) {
	l := &league{teams: map[string]http.HandlerFunc{
		"200002": plays("2099-01-08T20:00:00-07:00", "1"),
		"200003": plays("2099-01-06T19:15:00-07:00", "3"),
		"200009": plays("2099-01-01T09:00:00-07:00", "9"),
	}}
	tool, log := glanceTool(t, l)
	if line, ok := tool.Glance(t.Context(), glanceMember); !ok || line != "Next game Tue 6 Jan 7:15, Field 3" {
		t.Errorf("%q %v", line, ok)
	}
	slices.Sort(l.asked)
	if want := []string{"GET /teams/100001", "GET /teams/200002", "GET /teams/200003"}; !slices.Equal(l.asked, want) {
		t.Errorf("asked %v, want %v", l.asked, want)
	}
	if log.Len() != 0 {
		t.Errorf("logged %q", log)
	}
}

// noGames is the answer for a Team whose games the league hasn't posted.
var noGames = says(http.StatusOK, `{"teams":[{"id":"1","name":"ROVERS"}],"games":[],"failed":[]}`)

// A Remembered team moves to its next Session while the Session before still
// has a game to play. The line names that game.
func TestGlanceNamesAGameLeftInTheSessionBefore(t *testing.T) {
	l := &league{teams: map[string]http.HandlerFunc{
		"200002": noGames,
		"100001": plays("2099-01-06T19:15:00-07:00", "3"),
		"200003": plays("2099-01-08T20:00:00-07:00", "1"),
	}}
	tool, log := glanceTool(t, l)
	if line, ok := tool.Glance(t.Context(), glanceMember); !ok || line != "Next game Tue 6 Jan 7:15, Field 3" {
		t.Errorf("%q %v, logged %q", line, ok, log)
	}
}

// A Session before that can't be read may hide the next game, so it leaves no
// line, unless the league has dropped it.
func TestGlanceHasNoLineWhenTheSessionBeforeCannotBeRead(t *testing.T) {
	for name, c := range map[string]struct {
		before http.HandlerFunc
		want   string
	}{
		"the league is down": {says(http.StatusServiceUnavailable, `{"code":"league_unavailable"}`), ""},
		"refused":            {says(http.StatusForbidden, `{}`), ""},
		"not JSON":           {says(http.StatusOK, `soon`), ""},
		"dropped":            {says(http.StatusNotFound, `{"code":"team_not_found"}`), "Next game Tue 6 Jan 7:15, Field 3"},
	} {
		tool, log := glanceTool(t, &league{teams: map[string]http.HandlerFunc{
			"200002": plays("2099-01-06T19:15:00-07:00", "3"), "200003": noGames, "100001": c.before,
		}})
		if line, ok := tool.Glance(t.Context(), glanceMember); line != c.want || ok != (c.want != "") {
			t.Errorf("%s: %q %v, want %q", name, line, ok, c.want)
		}
		if warned := strings.Contains(log.String(), "level=WARN"); warned != (c.want == "") {
			t.Errorf("%s: logged %q", name, log)
		}
	}
}

// A Team ID can be one Remembered team's newest and another's Session before.
// It is read once, and as the newest: the league dropping it leaves no line.
func TestGlanceReadsATeamIDInTwoTeamsAsTheNewest(t *testing.T) {
	l := &league{teams: map[string]http.HandlerFunc{"200002": plays("2099-01-06T19:15:00-07:00", "3")}}
	tool, _ := glanceToolFor(t, l, map[string][]store.RememberedTeam{glanceMember: {
		{Name: "Rovers", TeamIDs: []string{"200002", "100001"}}, {Name: "Old Rovers", TeamIDs: []string{"100001"}},
	}})
	if line, ok := tool.Glance(t.Context(), glanceMember); ok || line != "" {
		t.Errorf("%q %v", line, ok)
	}
	slices.Sort(l.asked)
	if want := []string{"GET /teams/100001", "GET /teams/200002"}; !slices.Equal(l.asked, want) {
		t.Errorf("asked %v, want %v", l.asked, want)
	}
}

// Five Remembered teams that have all moved on are ten reads, and the backend
// gets no more of them at once than it gets for five that have not.
func TestGlanceReadsNoMoreTeamsAtOnceThanAMemberRemembers(t *testing.T) {
	var mu sync.Mutex
	asked, now, most := 0, 0, 0
	count := func(by int) {
		mu.Lock()
		defer mu.Unlock()
		now += by
		asked += max(by, 0)
		most = max(most, now)
	}
	backend := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		count(1)
		defer count(-1)
		time.Sleep(20 * time.Millisecond)
		noGames(w, r)
	})
	var teams []store.RememberedTeam
	for _, n := range []string{"1", "2", "3", "4", "5"} {
		teams = append(teams, store.RememberedTeam{Name: "Team " + n, TeamIDs: []string{"20000" + n, "10000" + n}})
	}
	tool, log := glanceToolFor(t, backend, map[string][]store.RememberedTeam{glanceMember: teams})
	if line, ok := tool.Glance(t.Context(), glanceMember); ok || line != "" || log.Len() != 0 {
		t.Errorf("%q %v, logged %q", line, ok, log)
	}
	if asked != 10 || most > MaxRemembered {
		t.Errorf("%d reads, %d at once, want 10 and at most %d", asked, most, MaxRemembered)
	}
}

// Without Remembered teams there is nothing to ask and nothing to say.
func TestGlanceHasNoLineWithoutRememberedTeams(t *testing.T) {
	l := &league{}
	tool, log := glanceTool(t, l)
	if line, ok := tool.Glance(t.Context(), "new@example.test"); ok || line != "" || len(l.asked) != 0 || log.Len() != 0 {
		t.Errorf("%q %v, asked %v, logged %q", line, ok, l.asked, log)
	}
}

// One Team that can't be read leaves no line, however sure the others are,
// and the warning doesn't name the Member.
func TestGlanceHasNoLineWhenATeamCannotBeRead(t *testing.T) {
	for name, broken := range map[string]http.HandlerFunc{
		"the league is down": says(http.StatusServiceUnavailable, `{"code":"league_unavailable"}`),
		"not found":          says(http.StatusNotFound, `{"code":"team_not_found"}`),
		"refused":            says(http.StatusForbidden, `{}`),
		"not JSON":           says(http.StatusOK, `soon`),
		"no games in it":     says(http.StatusOK, `{"teams":[]}`),
		"a time unread":      plays("Tuesday", "3"),
	} {
		tool, log := glanceTool(t, &league{teams: map[string]http.HandlerFunc{"200002": plays("2099-01-06T19:15:00-07:00", "3"), "200003": broken}})
		if line, ok := tool.Glance(t.Context(), glanceMember); ok || line != "" {
			t.Errorf("%s: %q %v", name, line, ok)
		}
		if !strings.Contains(log.String(), "level=WARN") || strings.Contains(log.String(), glanceMember) {
			t.Errorf("%s: logged %q", name, log)
		}
	}
}

type failingTable struct{ store.Store }

func (failingTable) GetSoccer(context.Context, string) (store.Soccer, error) {
	return store.Soccer{}, errors.New("the table is not answering")
}

func TestGlanceHasNoLineWithoutItsStoreOrBackend(t *testing.T) {
	tool, log := glanceTool(t, &league{})
	tool.Store = failingTable{tool.Store}
	if line, ok := tool.Glance(t.Context(), glanceMember); ok || line != "" || !strings.Contains(log.String(), "the table is not answering") {
		t.Errorf("store: %q %v, logged %q", line, ok, log)
	}
	tool, log = glanceTool(t, &league{})
	tool.Backend = ""
	if line, ok := tool.Glance(t.Context(), glanceMember); ok || line != "" || !strings.Contains(log.String(), "SOCCER_BACKEND_URL is unset") {
		t.Errorf("backend: %q %v, logged %q", line, ok, log)
	}
}

// A Team that never answers is given up on when the caller's time is up.
func TestGlanceStopsWithItsContext(t *testing.T) {
	tool, log := glanceTool(t, &league{teams: map[string]http.HandlerFunc{
		"200002": plays("2099-01-06T19:15:00-07:00", "3"),
		"200003": func(_ http.ResponseWriter, r *http.Request) { <-r.Context().Done() },
	}})
	ctx, cancel := context.WithTimeout(t.Context(), 50*time.Millisecond)
	defer cancel()
	if line, ok := tool.Glance(ctx, glanceMember); ok || line != "" || !strings.Contains(log.String(), "level=WARN") {
		t.Errorf("%q %v, logged %q", line, ok, log)
	}
}
