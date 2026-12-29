package minecraft

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
	"github.com/go-chi/chi/v5"
)

// Every name here is invented. The clock stands at 13:00 in Boise on
// 20 December 2026.
var goalNow = time.Date(2026, 12, 20, 20, 0, 0, 0, time.UTC)

const (
	baselineStop = "2026-12-20T03:10:00Z"
	laterStop    = "2026-12-21T04:15:00Z"
)

// goalSite serves the routes in front of a fake backend, with the Members
// the memory store holds: an admin with only minecraft-admin, a player with
// only minecraft, and a Member with both. A request names who it is from in
// X-Test-Member.
type goalSite struct {
	url   string
	store *store.Memory
	mu    sync.Mutex
	calls []string
	logs  *logBuffer
}

func (s *goalSite) seen() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]string(nil), s.calls...)
}

// logBuffer is what the site logged, safe to read while it is written.
type logBuffer struct {
	mu sync.Mutex
	b  strings.Builder
}

func (l *logBuffer) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.Write(p)
}

func (l *logBuffer) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.String()
}

func newGoalSite(t *testing.T, backend http.HandlerFunc) *goalSite {
	t.Helper()
	return goalSiteWithClock(t, backend, func() time.Time { return goalNow })
}

func goalSiteWithClock(t *testing.T, backend http.HandlerFunc, now func() time.Time, with ...func(*Tool)) *goalSite {
	t.Helper()
	s := &goalSite{store: store.NewMemory(), logs: &logBuffer{}}
	ctx := context.Background()
	for email, tools := range map[string][]string{
		"admin@example.test":  {AdminGrant},
		"player@example.test": {Grant},
		"both@example.test":   {Grant, AdminGrant},
		"none@example.test":   {"wish"},
	} {
		if err := s.store.PutMember(ctx, store.Member{Email: email, Tools: tools, Generation: "g1"}); err != nil {
			t.Fatal(err)
		}
	}
	be := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		s.calls = append(s.calls, r.Method+" "+r.URL.RequestURI())
		s.mu.Unlock()
		if got := r.Header.Get(MemberHeader); got != "" && r.URL.Path == "/server/totals" {
			t.Errorf("a goal call named the Member %q", got)
		}
		backend(w, r)
	}))
	t.Cleanup(be.Close)
	member := func(r *http.Request) (store.Member, bool) {
		m, err := s.store.GetMember(r.Context(), r.Header.Get("X-Test-Member"))
		return m, err == nil
	}
	tool := &Tool{
		Backend: be.URL,
		Check: func(_ http.ResponseWriter, r *http.Request, grants ...string) (Access, string, error) {
			m, ok := member(r)
			if !ok {
				return SignedOut, "", nil
			}
			for _, g := range grants {
				for _, have := range m.Tools {
					if g == have {
						return Granted, m.Email, nil
					}
				}
			}
			return NoAccess, m.Email, nil
		},
		Current: func(_ http.ResponseWriter, r *http.Request) (store.Member, bool, error) {
			m, ok := member(r)
			return m, ok, nil
		},
		Goals: s.store,
		Now:   now,
		Log:   slog.New(slog.NewTextHandler(s.logs, nil)),
	}
	for _, change := range with {
		change(tool)
	}
	r := chi.NewRouter()
	tool.Routes(r)
	site := httptest.NewServer(r)
	t.Cleanup(site.Close)
	s.url = site.URL
	return s
}

func (s *goalSite) send(t *testing.T, who, method, path, body string, header ...string) (int, string) {
	t.Helper()
	var reader io.Reader
	if body != "" {
		reader = strings.NewReader(body)
	}
	req, err := http.NewRequest(method, s.url+path, reader)
	if err != nil {
		t.Fatal(err)
	}
	if method == http.MethodPost {
		req.Header.Set("Content-Type", "application/json")
	}
	if who != "" {
		req.Header.Set("X-Test-Member", who+"@example.test")
	}
	for i := 0; i+1 < len(header); i += 2 {
		req.Header.Set(header[i], header[i+1])
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	return res.StatusCode, string(b)
}

// The totals a fake backend answers with.
type totalsAnswer struct {
	status int
	body   string
}

func ok(body string) totalsAnswer { return totalsAnswer{http.StatusOK, body} }

const baselineBody = `{"world":"survival","taken_at":"` + baselineStop + `","totals":{"diamond_ore":42,"logs":100,"mob_kills":12,"crafted":31,"ender_dragon":0}}`

func readingBody(counter, start, taken string, total int, players string) string {
	body := fmt.Sprintf(`{"world":"survival","counter":%q,"start":%q,"taken_at":%q,"total":%d`, counter, start, taken, total)
	if players != "" {
		body += `,"players":` + players
	}
	return body + "}"
}

const threePlayers = `[{"edition":"java","name":"AlexTest","score":5,"rank":1},{"edition":"bedrock","name":"Bedrock Two","score":5,"rank":1},{"edition":"java","name":"BuilderTest","score":2,"rank":3}]`

// totals answers the two kinds of totals request from a script.
func totals(baseline, progress func() totalsAnswer) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/server/totals" {
			http.NotFound(w, r)
			return
		}
		pick := baseline
		if r.URL.Query().Get("counter") != "" {
			pick = progress
		}
		a := pick()
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(a.status)
		_, _ = io.WriteString(w, a.body)
	}
}

func seed(t *testing.T, m *store.Memory, g store.MinecraftGoal) {
	t.Helper()
	editor := store.GoalEditor{Email: "admin@example.test", Generation: "g1", Need: []string{AdminGrant}}
	if _, err := m.SaveMinecraftGoal(context.Background(), editor, g); err != nil {
		t.Fatal(err)
	}
}

func fixed(a totalsAnswer) func() totalsAnswer { return func() totalsAnswer { return a } }

func set(t *testing.T, s *goalSite, body string) store.MinecraftGoal {
	t.Helper()
	status, got := s.send(t, "admin", http.MethodPost, AdminGoalPath, body)
	if status != http.StatusOK {
		t.Fatalf("set a goal: %d %s", status, got)
	}
	g, err := s.store.GetMinecraftGoal(context.Background(), "survival")
	if err != nil {
		t.Fatal(err)
	}
	return g
}

const newGoal = `{"world":"survival","counter":"diamond_ore","target":200,"end_date":"2027-01-02","leaderboard":true,"revision":0}`

func TestAGoalStartsFromTheNewestStopAndKeepsNoGameData(t *testing.T) {
	s := newGoalSite(t, totals(fixed(ok(baselineBody)), nil))
	g := set(t, s, newGoal)
	if !g.Set || g.Counter != "diamond_ore" || g.Target != 200 || g.EndDate != "2027-01-02" || !g.Leaderboard || g.Revision != 1 {
		t.Errorf("stored %+v", g)
	}
	if want, _ := time.Parse(time.RFC3339, baselineStop); !g.StartedAt.Equal(want) {
		t.Errorf("started at %v, want the stop's %v", g.StartedAt, want)
	}
	if calls := s.seen(); len(calls) != 1 || calls[0] != "GET /server/totals?world=survival" {
		t.Errorf("backend calls %v", calls)
	}
	// Nothing in the answer to the admin says what any player did.
	_, body := s.send(t, "admin", http.MethodGet, AdminGoalPath+"?world=survival", "")
	for _, leak := range []string{"42", "total", "score", "players", "AlexTest"} {
		if strings.Contains(body, leak) {
			t.Errorf("settings say %q: %s", leak, body)
		}
	}
	want := `{"world":"survival","revision":1,"goal":{"counter":"diamond_ore","target":200,"end_date":"2027-01-02","ends_at":"2027-01-03T07:00:00Z","started_at":"2026-12-20T03:10:00Z","leaderboard":true,"ended":false}}`
	if strings.TrimSpace(body) != want {
		t.Errorf("settings\n got %s\nwant %s", body, want)
	}
}

func TestTheLeaderboardRanksContributorsForThePeriod(t *testing.T) {
	var asked url.Values
	s := newGoalSite(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("counter") == "" {
			_, _ = io.WriteString(w, baselineBody)
			return
		}
		asked = r.URL.Query()
		// The backend's extras never reach the browser.
		_, _ = io.WriteString(w, strings.Replace(readingBody("diamond_ore", baselineStop, laterStop, 12,
			`[{"edition":"bedrock","name":"Bedrock Two","score":5,"rank":1,"uuid":"0000","email":"x@example.test"},{"edition":"java","name":"AlexTest","score":5,"rank":1},{"edition":"java","name":"BuilderTest","score":2,"rank":3}]`),
			`"total":12`, `"total":12,"status":"stopped","other_counters":{"logs":9}`, 1))
	})
	set(t, s, newGoal)
	status, body := s.send(t, "player", http.MethodGet, GoalPath+"?world=survival", "")
	if status != http.StatusOK {
		t.Fatalf("%d %s", status, body)
	}
	if asked.Get("world") != "survival" || asked.Get("counter") != "diamond_ore" || asked.Get("start") != baselineStop ||
		asked.Get("before") != "2027-01-03T07:00:00Z" || asked.Get("leaderboard") != "1" || len(asked) != 5 {
		t.Errorf("the backend was asked %v", asked)
	}
	want := `{"world":"survival","goal":{"counter":"diamond_ore","target":200,"end_date":"2027-01-02","ends_at":"2027-01-03T07:00:00Z","started_at":"2026-12-20T03:10:00Z","leaderboard":true,"ended":false},` +
		`"progress":{"status":"ok","total":12,"taken_at":"2026-12-21T04:15:00Z","players":[` +
		`{"edition":"java","name":"AlexTest","score":5,"rank":1},{"edition":"bedrock","name":"Bedrock Two","score":5,"rank":1},{"edition":"java","name":"BuilderTest","score":2,"rank":3}]}}`
	if strings.TrimSpace(body) != want {
		t.Errorf("answer\n got %s\nwant %s", body, want)
	}
	for _, leak := range []string{"uuid", "email", "stopped", "other_counters", "x@example.test"} {
		if strings.Contains(body, leak) {
			t.Errorf("the answer carries %q", leak)
		}
	}
	// Read again, the same.
	if _, again := s.send(t, "player", http.MethodGet, GoalPath+"?world=survival", ""); again != body {
		t.Errorf("a second read differs: %s", again)
	}
	if strings.Contains(s.logs.String(), "AlexTest") || strings.Contains(s.logs.String(), "Bedrock Two") {
		t.Errorf("a name was logged: %s", s.logs)
	}
}

func TestAWorldWithNoGoalCostsNoBackendCall(t *testing.T) {
	s := newGoalSite(t, func(http.ResponseWriter, *http.Request) {})
	status, body := s.send(t, "player", http.MethodGet, GoalPath+"?world=creative", "")
	if status != http.StatusOK || strings.TrimSpace(body) != `{"goal":null,"world":"creative"}` {
		t.Errorf("%d %s", status, body)
	}
	if calls := s.seen(); len(calls) != 0 {
		t.Errorf("backend calls %v", calls)
	}
	// An unset backend still permits a World with no goal.
	tool := &Tool{Backend: "", Check: func(http.ResponseWriter, *http.Request, ...string) (Access, string, error) {
		return Granted, "player@example.test", nil
	}, Goals: store.NewMemory(), Log: slog.New(slog.NewTextHandler(io.Discard, nil))}
	r := chi.NewRouter()
	tool.Routes(r)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, GoalPath+"?world=survival", nil))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"goal":null`) {
		t.Errorf("no backend: %d %s", rec.Code, rec.Body)
	}
}

func TestOnlyTheLaunchersGrantReadsAGoal(t *testing.T) {
	s := newGoalSite(t, totals(fixed(ok(baselineBody)), fixed(ok(readingBody("diamond_ore", baselineStop, laterStop, 12, threePlayers)))))
	set(t, s, newGoal)
	before := len(s.seen())
	for _, c := range []struct {
		who    string
		status int
		code   string
	}{
		{"", http.StatusUnauthorized, "signed_out"},
		{"none", http.StatusForbidden, "no_access"},
		// minecraft-admin alone manages the settings and reads no scores.
		{"admin", http.StatusForbidden, "no_access"},
	} {
		status, body := s.send(t, c.who, http.MethodGet, GoalPath+"?world=survival", "")
		if status != c.status || code(t, body) != c.code || strings.Contains(body, "AlexTest") || strings.Contains(body, "diamond") {
			t.Errorf("%q: %d %s", c.who, status, body)
		}
	}
	if len(s.seen()) != before {
		t.Errorf("the backend was asked on behalf of a Member without the grant: %v", s.seen())
	}
	// A Member with both grants may read.
	if status, body := s.send(t, "both", http.MethodGet, GoalPath+"?world=survival", ""); status != http.StatusOK || !strings.Contains(body, "AlexTest") {
		t.Errorf("both grants: %d %s", status, body)
	}
}

func TestOnlyTheAdminGrantReadsOrChangesSettings(t *testing.T) {
	s := newGoalSite(t, totals(fixed(ok(baselineBody)), nil))
	for _, c := range []struct {
		who    string
		status int
		code   string
	}{
		{"", http.StatusUnauthorized, "signed_out"},
		{"none", http.StatusForbidden, "no_access"},
		// An ordinary player may not edit.
		{"player", http.StatusForbidden, "no_access"},
	} {
		for _, req := range []struct{ method, path, body string }{
			{http.MethodGet, AdminGoalPath + "?world=survival", ""},
			{http.MethodPost, AdminGoalPath, newGoal},
			{http.MethodPost, ClearGoalPath, `{"world":"survival","revision":0}`},
		} {
			status, body := s.send(t, c.who, req.method, req.path, req.body)
			if status != c.status || code(t, body) != c.code {
				t.Errorf("%q %s %s: %d %s", c.who, req.method, req.path, status, body)
			}
		}
	}
	if calls := s.seen(); len(calls) != 0 {
		t.Errorf("backend calls %v", calls)
	}
	if g, _ := s.store.GetMinecraftGoal(context.Background(), "survival"); g.Set {
		t.Errorf("a goal was stored: %+v", g)
	}
}

func TestChangesComeOnlyFromThisSite(t *testing.T) {
	s := newGoalSite(t, totals(fixed(ok(baselineBody)), nil))
	for _, path := range []string{AdminGoalPath, ClearGoalPath} {
		status, body := s.send(t, "admin", http.MethodPost, path, newGoal, "Sec-Fetch-Site", "cross-site")
		if status != http.StatusForbidden || code(t, body) != "cross_site" {
			t.Errorf("%s: %d %s", path, status, body)
		}
	}
	if calls := s.seen(); len(calls) != 0 {
		t.Errorf("backend calls %v", calls)
	}
}

func TestBadRequestsAreRefusedBeforeTheBackend(t *testing.T) {
	s := newGoalSite(t, totals(fixed(ok(baselineBody)), nil))
	for name, c := range map[string]struct {
		body string
		code string
	}{
		"not JSON":         {`nope`, "bad_request"},
		"no world":         {`{"counter":"logs","target":5,"end_date":"2027-01-02","leaderboard":true,"revision":0}`, "bad_request"},
		"bad world":        {`{"world":"Sur vival","counter":"logs","target":5,"end_date":"2027-01-02","leaderboard":true,"revision":0}`, "bad_request"},
		"unknown counter":  {`{"world":"survival","counter":"emeralds","target":5,"end_date":"2027-01-02","leaderboard":true,"revision":0}`, "bad_request"},
		"no leaderboard":   {`{"world":"survival","counter":"logs","target":5,"end_date":"2027-01-02","revision":0}`, "bad_request"},
		"no revision":      {`{"world":"survival","counter":"logs","target":5,"end_date":"2027-01-02","leaderboard":true}`, "bad_request"},
		"fractional":       {`{"world":"survival","counter":"logs","target":5.5,"end_date":"2027-01-02","leaderboard":true,"revision":0}`, "bad_request"},
		"zero target":      {`{"world":"survival","counter":"logs","target":0,"end_date":"2027-01-02","leaderboard":true,"revision":0}`, "bad_target"},
		"negative target":  {`{"world":"survival","counter":"logs","target":-3,"end_date":"2027-01-02","leaderboard":true,"revision":0}`, "bad_target"},
		"huge target":      {`{"world":"survival","counter":"logs","target":1000001,"end_date":"2027-01-02","leaderboard":true,"revision":0}`, "bad_target"},
		"yesterday":        {`{"world":"survival","counter":"logs","target":5,"end_date":"2026-12-19","leaderboard":true,"revision":0}`, "bad_end_date"},
		"not a date":       {`{"world":"survival","counter":"logs","target":5,"end_date":"2027-02-30","leaderboard":true,"revision":0}`, "bad_end_date"},
		"another format":   {`{"world":"survival","counter":"logs","target":5,"end_date":"1/2/2027","leaderboard":true,"revision":0}`, "bad_end_date"},
		"too far away":     {`{"world":"survival","counter":"logs","target":5,"end_date":"2027-02-19","leaderboard":true,"revision":0}`, "bad_end_date"},
		"extra body bytes": {strings.Repeat(" ", 2000) + newGoal, "bad_request"},
	} {
		status, body := s.send(t, "admin", http.MethodPost, AdminGoalPath, c.body)
		if status != http.StatusBadRequest || code(t, body) != c.code {
			t.Errorf("%s: %d %s, want 400 %s", name, status, body, c.code)
		}
	}
	// Today and the sixtieth day are fine, once the backend has a stop.
	revision := 0
	for _, day := range []string{"2026-12-20", "2027-02-18"} {
		body := strings.Replace(strings.Replace(newGoal, "2027-01-02", day, 1), `"revision":0`, fmt.Sprintf(`"revision":%d`, revision), 1)
		if status, got := s.send(t, "admin", http.MethodPost, AdminGoalPath, body); status != http.StatusOK {
			t.Errorf("%s: %d %s", day, status, got)
		}
		s.send(t, "admin", http.MethodPost, ClearGoalPath, fmt.Sprintf(`{"world":"survival","revision":%d}`, revision+1))
		revision += 2
	}
	if len(s.seen()) != 2 {
		t.Errorf("only the two good requests start a goal: %v", s.seen())
	}
}

func TestAGoalNeedsAVerifiedStartingStop(t *testing.T) {
	for name, c := range map[string]struct {
		answer totalsAnswer
		status int
		code   string
	}{
		"no readings yet":      {totalsAnswer{404, `{"code":"no_totals"}`}, 409, "no_baseline"},
		"world unknown":        {totalsAnswer{409, `{"code":"unknown_world"}`}, 409, "unknown_world"},
		"unconfirmed":          {totalsAnswer{502, `{"code":"totals_unconfirmed"}`}, 503, "baseline_unavailable"},
		"not JSON":             {ok(`<html>`), 503, "baseline_unavailable"},
		"trailing brace":       {ok(baselineBody + "}"), 503, "baseline_unavailable"},
		"another world":        {ok(strings.Replace(baselineBody, `"survival"`, `"creative"`, 1)), 503, "baseline_unavailable"},
		"a counter is missing": {ok(strings.Replace(baselineBody, `"logs":100,`, "", 1)), 503, "baseline_unavailable"},
		"a negative counter":   {ok(strings.Replace(baselineBody, `"logs":100`, `"logs":-1`, 1)), 503, "baseline_unavailable"},
		"a fractional counter": {ok(strings.Replace(baselineBody, `"logs":100`, `"logs":1.5`, 1)), 503, "baseline_unavailable"},
		"too big for a page":   {ok(strings.Replace(baselineBody, `"logs":100`, `"logs":9007199254740992`, 1)), 503, "baseline_unavailable"},
		"a bad time":           {ok(strings.Replace(baselineBody, "2026-12-20T03:10:00Z", "2026-12-20 03:10", 1)), 503, "baseline_unavailable"},
		"a fine time":          {ok(strings.Replace(baselineBody, "03:10:00Z", "03:10:00.5Z", 1)), 503, "baseline_unavailable"},
		"the backend refuses":  {totalsAnswer{403, `{}`}, 503, "baseline_unavailable"},
	} {
		s := newGoalSite(t, totals(fixed(c.answer), nil))
		status, body := s.send(t, "admin", http.MethodPost, AdminGoalPath, newGoal)
		if status != c.status || code(t, body) != c.code {
			t.Errorf("%s: %d %s, want %d %s", name, status, body, c.status, c.code)
		}
		if g, _ := s.store.GetMinecraftGoal(context.Background(), "survival"); g.Set || g.Revision != 0 {
			t.Errorf("%s: a goal was saved without a starting stop: %+v", name, g)
		}
	}
}

func TestAnOldStartingStopIsExplainedNeverReset(t *testing.T) {
	old := ok(strings.Replace(baselineBody, "2026-12-20T03:10:00Z", "2026-09-20T03:10:00Z", 1))
	s := newGoalSite(t, totals(fixed(old), nil))
	// Ninety days after 19 September is 18 December, before today.
	status, body := s.send(t, "admin", http.MethodPost, AdminGoalPath, newGoal)
	if status != http.StatusConflict || code(t, body) != "baseline_too_old" || !strings.Contains(body, "2026-09-19") {
		t.Errorf("%d %s", status, body)
	}
	// A kept starting stop that is too old for a later day refuses the day and keeps the goal.
	fresh := newGoalSite(t, totals(fixed(ok(baselineBody)), nil))
	set(t, fresh, strings.Replace(newGoal, "2027-01-02", "2027-02-18", 1))
	seed(t, fresh.store, store.MinecraftGoal{World: "survival", Set: true, Counter: "diamond_ore", Target: 200, EndDate: "2027-01-02",
		StartedAt: time.Date(2026, 10, 1, 3, 0, 0, 0, time.UTC), Leaderboard: true, Revision: 1})
	status, body = fresh.send(t, "admin", http.MethodPost, AdminGoalPath, strings.Replace(newGoal, `"revision":0`, `"revision":2`, 1))
	if status != http.StatusConflict || code(t, body) != "deadline_too_late" {
		t.Errorf("%d %s", status, body)
	}
	if g, _ := fresh.store.GetMinecraftGoal(context.Background(), "survival"); g.Revision != 2 || g.EndDate != "2027-01-02" {
		t.Errorf("the goal changed: %+v", g)
	}
}

func TestEditingKeepsProgressAndChangingTheCounterStartsAgain(t *testing.T) {
	stops := []string{baselineStop, "2026-12-22T05:00:00Z"}
	var mu sync.Mutex
	next := 0
	s := newGoalSite(t, totals(func() totalsAnswer {
		mu.Lock()
		defer mu.Unlock()
		stop := stops[next]
		if next < len(stops)-1 {
			next++
		}
		return ok(strings.Replace(baselineBody, baselineStop, stop, 1))
	}, nil))
	first := set(t, s, newGoal)
	// A new target, last day and leaderboard setting keep the starting stop and call nobody.
	edited := set(t, s, `{"world":"survival","counter":"diamond_ore","target":250,"end_date":"2027-01-09","leaderboard":false,"revision":1}`)
	if !edited.StartedAt.Equal(first.StartedAt) || edited.Target != 250 || edited.EndDate != "2027-01-09" || edited.Leaderboard || edited.Revision != 2 {
		t.Errorf("edited %+v from %+v", edited, first)
	}
	if len(s.seen()) != 1 {
		t.Errorf("an edit asked the backend: %v", s.seen())
	}
	// Another activity starts again from the newest stop.
	again := set(t, s, `{"world":"survival","counter":"logs","target":250,"end_date":"2027-01-09","leaderboard":false,"revision":2}`)
	if again.Counter != "logs" || again.StartedAt.Format(time.RFC3339) != stops[1] || again.Revision != 3 {
		t.Errorf("changed activity %+v", again)
	}
	if len(s.seen()) != 2 {
		t.Errorf("backend calls %v", s.seen())
	}
}

func TestAnEndedGoalStartsAgainWhenSavedAndNeverScoresLater(t *testing.T) {
	var asked []url.Values
	s := newGoalSite(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("counter") == "" {
			_, _ = io.WriteString(w, strings.Replace(baselineBody, baselineStop, "2026-12-20T20:00:00Z", 1))
			return
		}
		asked = append(asked, r.URL.Query())
		_, _ = io.WriteString(w, readingBody("logs", "2026-11-05T03:00:00Z", "2026-12-14T05:00:00Z", 80, `[{"edition":"java","name":"LateTest","score":1,"rank":1}]`))
	})
	seed(t, s.store, store.MinecraftGoal{World: "survival", Set: true, Counter: "logs", Target: 100, EndDate: "2026-12-13",
		StartedAt: time.Date(2026, 11, 5, 3, 0, 0, 0, time.UTC), Leaderboard: true})
	status, body := s.send(t, "player", http.MethodGet, GoalPath+"?world=survival", "")
	if status != http.StatusOK || !strings.Contains(body, `"ended":true`) {
		t.Fatalf("%d %s", status, body)
	}
	// An ended goal asks for no ranking, the family total up to its cutoff, and shows none.
	if len(asked) != 1 || asked[0].Get("leaderboard") != "0" || asked[0].Get("before") != "2026-12-14T07:00:00Z" {
		t.Errorf("asked %v", asked)
	}
	if strings.Contains(body, "LateTest") || strings.Contains(body, "players") || !strings.Contains(body, `"total":80`) {
		t.Errorf("an ended goal showed rows or lost its total: %s", body)
	}
	// An edit sent as "Save goal" just before midnight must never start over.
	edit := `{"world":"survival","counter":"logs","target":100,"end_date":"2026-12-27","leaderboard":true,"revision":1}`
	status, body = s.send(t, "admin", http.MethodPost, AdminGoalPath, edit)
	if status != http.StatusConflict || code(t, body) != "conflict" || !strings.Contains(body, "ended") {
		t.Fatalf("edit reached the site after midnight: %d %s", status, body)
	}
	if g, err := s.store.GetMinecraftGoal(context.Background(), "survival"); err != nil || g.Revision != 1 || g.StartedAt.Format(time.RFC3339) != "2026-11-05T03:00:00Z" || len(s.seen()) != 1 {
		t.Fatalf("a stale edit started over: %+v %v calls %v", g, err, s.seen())
	}
	// Only the form that explained the restart may take a new baseline.
	got := set(t, s, strings.Replace(edit, `"revision":1`, `"revision":1,"restart_ended":true`, 1))
	if got.StartedAt.Format(time.RFC3339) != "2026-12-20T20:00:00Z" || got.Revision != 2 {
		t.Errorf("%+v", got)
	}
}

func TestStaleWritesAreRefusedIncludingAfterAClear(t *testing.T) {
	s := newGoalSite(t, totals(fixed(ok(baselineBody)), nil))
	set(t, s, newGoal)
	stale := `{"world":"survival","counter":"diamond_ore","target":300,"end_date":"2027-01-02","leaderboard":true,"revision":0}`
	if status, body := s.send(t, "admin", http.MethodPost, AdminGoalPath, stale); status != http.StatusConflict || code(t, body) != "conflict" {
		t.Errorf("stale save: %d %s", status, body)
	}
	if status, body := s.send(t, "admin", http.MethodPost, ClearGoalPath, `{"world":"survival","revision":0}`); status != http.StatusConflict || code(t, body) != "conflict" {
		t.Errorf("stale clear: %d %s", status, body)
	}
	// A clear and a new goal, then the first editor's save from before them.
	if status, body := s.send(t, "admin", http.MethodPost, ClearGoalPath, `{"world":"survival","revision":1}`); status != http.StatusOK ||
		strings.TrimSpace(body) != `{"world":"survival","revision":2,"goal":null}` {
		t.Errorf("clear: %d %s", status, body)
	}
	recreated := set(t, s, strings.Replace(newGoal, `"revision":0`, `"revision":2`, 1))
	if recreated.Revision != 3 {
		t.Errorf("recreated %+v", recreated)
	}
	if status, body := s.send(t, "admin", http.MethodPost, AdminGoalPath, strings.Replace(newGoal, `"revision":0`, `"revision":1`, 1)); status != http.StatusConflict || code(t, body) != "conflict" {
		t.Errorf("a save from before the clear: %d %s", status, body)
	}
	if status, _ := s.send(t, "admin", http.MethodPost, ClearGoalPath, `{"world":"survival","revision":1}`); status != http.StatusConflict {
		t.Errorf("a clear from before the clear: %d", status)
	}
	if g, _ := s.store.GetMinecraftGoal(context.Background(), "survival"); !g.Set || g.Revision != 3 || g.Target != 200 {
		t.Errorf("the newer goal was replaced: %+v", g)
	}
}

func TestAClearRemovesTheBoardAndIsSafeToRepeat(t *testing.T) {
	s := newGoalSite(t, totals(fixed(ok(baselineBody)), fixed(ok(readingBody("diamond_ore", baselineStop, laterStop, 12, threePlayers)))))
	set(t, s, newGoal)
	if status, body := s.send(t, "player", http.MethodGet, GoalPath+"?world=survival", ""); status != http.StatusOK || !strings.Contains(body, "AlexTest") {
		t.Fatalf("%d %s", status, body)
	}
	// Clearing again at the revision the clear left changes nothing.
	for i, revision := range []int{1, 2, 2} {
		status, body := s.send(t, "admin", http.MethodPost, ClearGoalPath, fmt.Sprintf(`{"world":"survival","revision":%d}`, revision))
		if status != http.StatusOK || !strings.Contains(body, `"revision":2`) {
			t.Errorf("clear %d: %d %s", i, status, body)
		}
	}
	calls := len(s.seen())
	status, body := s.send(t, "player", http.MethodGet, GoalPath+"?world=survival", "")
	if status != http.StatusOK || strings.Contains(body, "AlexTest") || !strings.Contains(body, `"goal":null`) || len(s.seen()) != calls {
		t.Errorf("after the clear: %d %s", status, body)
	}
}

func TestAMemberWhoLostTheGrantCannotWrite(t *testing.T) {
	s := newGoalSite(t, totals(fixed(ok(baselineBody)), nil))
	// The page checked them as an admin, then the membership changed: the
	// store holds the write to the generation the request read.
	ctx := context.Background()
	_ = s.store.PutMember(ctx, store.Member{Email: "admin@example.test", Tools: []string{AdminGrant}, Generation: "g2"})
	_, err := s.store.SaveMinecraftGoal(ctx, store.GoalEditor{Email: "admin@example.test", Generation: "g1", Need: []string{AdminGrant}},
		store.MinecraftGoal{World: "survival", Counter: "logs", Target: 5, EndDate: "2027-01-02", StartedAt: goalNow})
	if err != store.ErrAccessChanged {
		t.Errorf("a write from the old membership: %v", err)
	}
	_ = s.store.PutMember(ctx, store.Member{Email: "admin@example.test", Tools: []string{"wish"}, Generation: "g1"})
	if status, body := s.send(t, "admin", http.MethodPost, AdminGoalPath, newGoal); status != http.StatusForbidden || code(t, body) != "no_access" {
		t.Errorf("after losing the grant: %d %s", status, body)
	}
}

func TestAnUnreadableAnswerNeverShowsAGuessedProgress(t *testing.T) {
	good := readingBody("diamond_ore", baselineStop, laterStop, 12, threePlayers)
	swap := func(old, new string) string { return strings.Replace(good, old, new, 1) }
	for name, c := range map[string]totalsAnswer{
		"no totals":              {404, `{"code":"no_totals"}`},
		"unconfirmed":            {502, `{"code":"totals_unconfirmed"}`},
		"unknown world":          {409, `{"code":"unknown_world"}`},
		"not JSON":               ok(`<html>`),
		"trailing bracket":       ok(good + "]"),
		"a redirect":             {302, ``},
		"another world":          ok(swap(`"world":"survival"`, `"world":"creative"`)),
		"another counter":        ok(swap(`"counter":"diamond_ore"`, `"counter":"logs"`)),
		"another start":          ok(swap(`"start":"`+baselineStop, `"start":"2026-12-19T03:10:00Z`)),
		"read before the start":  ok(swap(laterStop, "2026-12-19T03:10:00Z")),
		"read after the cutoff":  ok(swap(laterStop, "2027-01-03T07:00:00Z")),
		"no total":               ok(swap(`,"total":12`, ``)),
		"negative total":         ok(swap(`"total":12`, `"total":-12`)),
		"fractional total":       ok(swap(`"total":12`, `"total":12.0`)),
		"a total in text":        ok(swap(`"total":12`, `"total":"12"`)),
		"no players":             ok(swap(`,"players":`+threePlayers, ``)),
		"null players":           ok(swap(threePlayers, `null`)),
		"a zero score":           ok(swap(`"score":2,"rank":3`, `"score":0,"rank":3`)),
		"a negative score":       ok(swap(`"score":2,"rank":3`, `"score":-2,"rank":3`)),
		"a wrong rank":           ok(swap(`"score":2,"rank":3`, `"score":2,"rank":2`)),
		"a tied rank not shared": ok(swap(`"name":"Bedrock Two","score":5,"rank":1`, `"name":"Bedrock Two","score":5,"rank":2`)),
		"scores beyond total":    ok(swap(`"total":12`, `"total":11`)),
		"a duplicate name":       ok(swap(`"BuilderTest"`, `"alextest"`)),
		"an unknown edition":     ok(swap(`"edition":"bedrock"`, `"edition":"console"`)),
		"a bad Java name":        ok(swap(`AlexTest`, `Alex Test`)),
		"a bad gamertag":         ok(swap(`Bedrock Two`, `Bedrock<Two>`)),
		"too many rows":          ok(readingBody("diamond_ore", baselineStop, laterStop, 99999, manyPlayers(201))),
	} {
		s := newGoalSite(t, totals(fixed(ok(baselineBody)), fixed(c)))
		set(t, s, newGoal)
		status, body := s.send(t, "player", http.MethodGet, GoalPath+"?world=survival", "")
		var got struct {
			Goal     *goalView
			Progress struct {
				Status  string
				Total   *int64
				Players []rowView
			}
		}
		if status != http.StatusOK || json.Unmarshal([]byte(body), &got) != nil || got.Goal == nil || got.Goal.Target != 200 ||
			got.Progress.Status != "unavailable" || got.Progress.Total != nil || got.Progress.Players != nil {
			t.Errorf("%s: %d %s", name, status, body)
		}
		if strings.Contains(s.logs.String(), "AlexTest") {
			t.Errorf("%s: a name was logged", name)
		}
	}
}

func manyPlayers(n int) string {
	rows := make([]string, n)
	for i := range rows {
		rows[i] = fmt.Sprintf(`{"edition":"java","name":"Player%03d","score":1,"rank":1}`, i)
	}
	return "[" + strings.Join(rows, ",") + "]"
}

func TestTheLeaderboardIsDroppedWhenOffWhateverTheBackendSends(t *testing.T) {
	var asked url.Values
	s := newGoalSite(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("counter") == "" {
			_, _ = io.WriteString(w, baselineBody)
			return
		}
		asked = r.URL.Query()
		// A backend that ignores leaderboard=0 and sends rows anyway, even bad ones.
		_, _ = io.WriteString(w, readingBody("diamond_ore", baselineStop, laterStop, 12, `[{"edition":"java","name":"AlexTest","score":50,"rank":9}]`))
	})
	set(t, s, strings.Replace(newGoal, `"leaderboard":true`, `"leaderboard":false`, 1))
	status, body := s.send(t, "player", http.MethodGet, GoalPath+"?world=survival", "")
	if status != http.StatusOK || asked.Get("leaderboard") != "0" || strings.Contains(body, "AlexTest") || strings.Contains(body, "players") ||
		!strings.Contains(body, `"total":12`) || !strings.Contains(body, `"leaderboard":false`) {
		t.Errorf("%d %s asked %v", status, body, asked)
	}
}

func TestTheFamilyTotalIsShownWithNoRowsForAnEmptyBoard(t *testing.T) {
	s := newGoalSite(t, totals(fixed(ok(baselineBody)), fixed(ok(readingBody("diamond_ore", baselineStop, baselineStop, 0, `[]`)))))
	set(t, s, newGoal)
	_, body := s.send(t, "player", http.MethodGet, GoalPath+"?world=survival", "")
	if !strings.Contains(body, `"total":0`) || !strings.Contains(body, `"players":[]`) {
		t.Errorf("%s", body)
	}
}

func TestOnlyOneWorldIsNamed(t *testing.T) {
	s := newGoalSite(t, totals(fixed(ok(baselineBody)), nil))
	for _, path := range []string{GoalPath, GoalPath + "?world=", GoalPath + "?world=Bad!", GoalPath + "?world=a&world=b", GoalPath + "?world=survival&leaderboard=1", GoalPath + "?counter=logs"} {
		if status, body := s.send(t, "player", http.MethodGet, path, ""); status != http.StatusBadRequest || code(t, body) != "bad_request" {
			t.Errorf("%s: %d %s", path, status, body)
		}
		if status, body := s.send(t, "admin", http.MethodGet, strings.Replace(path, GoalPath, AdminGoalPath, 1), ""); status != http.StatusBadRequest || code(t, body) != "bad_request" {
			t.Errorf("admin %s: %d %s", path, status, body)
		}
	}
}

func TestTheCutoffIsMidnightAfterTheLastDayInBoiseAcrossDaylightTime(t *testing.T) {
	for end, want := range map[string]string{
		"2027-01-02": "2027-01-03T07:00:00Z", // standard time, UTC-7
		"2027-03-13": "2027-03-14T07:00:00Z", // the day before the clocks go forward
		"2027-03-14": "2027-03-15T06:00:00Z", // daylight time, UTC-6
		"2027-06-30": "2027-07-01T06:00:00Z",
		"2027-11-06": "2027-11-07T06:00:00Z", // the day before the clocks go back
		"2027-11-07": "2027-11-08T07:00:00Z",
	} {
		if got := cutoff(end).Format(stampLayout); got != want {
			t.Errorf("last day %s: cutoff %s, want %s", end, got, want)
		}
	}
	// A goal ends when Boise's day passes its last day, not at UTC midnight.
	g := store.MinecraftGoal{EndDate: "2026-12-20"}
	if ended(g, time.Date(2026, 12, 21, 6, 59, 0, 0, time.UTC)) || !ended(g, time.Date(2026, 12, 21, 7, 0, 0, 0, time.UTC)) {
		t.Errorf("the last day ends at 07:00 UTC on the next")
	}
}

func TestTheGoalRoutesNeedGoalsConfigured(t *testing.T) {
	tool := &Tool{Backend: "http://127.0.0.1:1", Log: slog.New(slog.NewTextHandler(io.Discard, nil)),
		Check: func(http.ResponseWriter, *http.Request, ...string) (Access, string, error) {
			return Granted, "x@example.test", nil
		}}
	r := chi.NewRouter()
	tool.Routes(r)
	for _, req := range []struct{ method, path, body string }{
		{http.MethodGet, GoalPath + "?world=survival", ""},
		{http.MethodGet, AdminGoalPath + "?world=survival", ""},
		{http.MethodPost, AdminGoalPath, newGoal},
		{http.MethodPost, ClearGoalPath, `{"world":"survival","revision":0}`},
	} {
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, httptest.NewRequest(req.method, req.path, strings.NewReader(req.body)))
		if rec.Code != http.StatusServiceUnavailable || code(t, rec.Body.String()) != "not_configured" || !strings.Contains(rec.Body.String(), `"Minecraft has no goals configured"`) {
			t.Errorf("%s %s: %d %s", req.method, req.path, rec.Code, rec.Body)
		}
	}
}

// A Member who loses the grant while the backend is answering is sent no
// names: the grant is checked again as the rows leave.
func TestAMemberWhoLosesTheGrantMidReadGetsNoRows(t *testing.T) {
	var s *goalSite
	s = newGoalSite(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("counter") == "" {
			_, _ = io.WriteString(w, baselineBody)
			return
		}
		_ = s.store.PutMember(context.Background(), store.Member{Email: "player@example.test", Tools: []string{"wish"}, Generation: "g1"})
		_, _ = io.WriteString(w, readingBody("diamond_ore", baselineStop, laterStop, 12, threePlayers))
	})
	set(t, s, newGoal)
	status, body := s.send(t, "player", http.MethodGet, GoalPath+"?world=survival", "")
	if status != http.StatusForbidden || code(t, body) != "no_access" || strings.Contains(body, "AlexTest") {
		t.Errorf("%d %s", status, body)
	}
}

func TestAGoalChangeWhileTheLauncherIsReadingCannotRevealOldScores(t *testing.T) {
	for _, action := range []string{"disable", "clear", "deadline"} {
		t.Run(action, func(t *testing.T) {
			var midnight atomic.Bool
			now := func() time.Time {
				if midnight.Load() {
					return cutoff("2027-01-02")
				}
				return goalNow
			}
			var s *goalSite
			s = goalSiteWithClock(t, totals(fixed(ok(baselineBody)), func() totalsAnswer {
				ctx := context.Background()
				editor := store.GoalEditor{Email: "admin@example.test", Generation: "g1", Need: []string{AdminGrant}}
				g, err := s.store.GetMinecraftGoal(ctx, "survival")
				if err != nil {
					t.Error(err)
				}
				switch action {
				case "disable":
					g.Leaderboard = false
					_, err = s.store.SaveMinecraftGoal(ctx, editor, g)
				case "clear":
					_, err = s.store.ClearMinecraftGoal(ctx, editor, g.World, g.Revision)
				case "deadline":
					midnight.Store(true)
				}
				if err != nil {
					t.Error(err)
				}
				return ok(readingBody("diamond_ore", baselineStop, laterStop, 12, threePlayers))
			}), now)
			set(t, s, newGoal)
			status, body := s.send(t, "player", http.MethodGet, GoalPath+"?world=survival", "")
			if status != http.StatusOK || strings.Contains(body, "AlexTest") || strings.Contains(body, `"players"`) {
				t.Fatalf("stale leaderboard after %s: %d %s", action, status, body)
			}
			switch action {
			case "clear":
				if !strings.Contains(body, `"goal":null`) || strings.Contains(body, `"total"`) {
					t.Error(body)
				}
			case "disable":
				if !strings.Contains(body, `"leaderboard":false`) {
					t.Error(body)
				}
			case "deadline":
				if !strings.Contains(body, `"ended":true`) || !strings.Contains(body, `"ends_at":"2027-01-03T07:00:00Z"`) || !strings.Contains(body, `"total":12`) {
					t.Error(body)
				}
			}
		})
	}
}

func TestGoalRoutesRejectMalformedQueriesAndNonJSONChanges(t *testing.T) {
	s := newGoalSite(t, totals(fixed(ok(baselineBody)), nil))
	for _, path := range []string{GoalPath, AdminGoalPath} {
		for _, query := range []string{"?world=survival&other=%zz", "?world=survival&world=%zz", "?world=survival&other=;"} {
			if status, body := s.send(t, "both", http.MethodGet, path+query, ""); status != http.StatusBadRequest {
				t.Errorf("%s%s: %d %s", path, query, status, body)
			}
		}
	}
	for _, path := range []string{AdminGoalPath, ClearGoalPath} {
		for _, contentType := range []string{"text/plain", "", "application/json;bad"} {
			if status, body := s.send(t, "admin", http.MethodPost, path, newGoal, "Content-Type", contentType); status != http.StatusUnsupportedMediaType {
				t.Errorf("%s %q: %d %s", path, contentType, status, body)
			}
		}
	}
	if calls := s.seen(); len(calls) != 0 {
		t.Errorf("unexpected request %v", calls)
	}
	if status, body := s.send(t, "admin", http.MethodPost, AdminGoalPath, newGoal, "Content-Type", "application/json; charset=utf-8"); status != http.StatusOK {
		t.Errorf("JSON: %d %s", status, body)
	}
}
