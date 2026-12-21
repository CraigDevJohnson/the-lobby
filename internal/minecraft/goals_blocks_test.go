package minecraft

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

// Blocks placed is offered in Creative alone and needs a placement reading to
// start. Every name is invented.

func creativeBody(placement string) string {
	body := `{"world":"creative","taken_at":"` + baselineStop + `","totals":{"diamond_ore":42,"logs":100,"mob_kills":12,"crafted":31,"ender_dragon":0`
	if placement != "" {
		body += `,"blocks_placed":` + placement
	}
	return body + "}}"
}

func creativeGoal(counter string, revision int) string {
	return fmt.Sprintf(`{"world":"creative","counter":%q,"target":300,"end_date":"2027-01-03","leaderboard":true,"revision":%d}`, counter, revision)
}

func creative(t *testing.T, s *goalSite) store.MinecraftGoal {
	t.Helper()
	g, err := s.store.GetMinecraftGoal(context.Background(), "creative")
	if err != nil {
		t.Fatal(err)
	}
	return g
}

func TestBlocksPlacedStartsFromAPlacementReadingIncludingZero(t *testing.T) {
	for name, reading := range map[string]string{"zero": "0", "some": "41", "the largest a page reads": "9007199254740991"} {
		s := newGoalSite(t, totals(fixed(ok(creativeBody(reading))), nil))
		status, body := s.send(t, "admin", http.MethodPost, AdminGoalPath, creativeGoal("blocks_placed", 0))
		if status != http.StatusOK {
			t.Fatalf("%s: %d %s", name, status, body)
		}
		if g := creative(t, s); !g.Set || g.Counter != "blocks_placed" || g.Revision != 1 || g.StartedAt.Format(stampLayout) != baselineStop {
			t.Errorf("%s: stored %+v", name, g)
		}
		// The reading is checked and dropped like the others.
		if strings.Contains(body, reading) && reading != "0" {
			t.Errorf("%s: settings carry the reading: %s", name, body)
		}
	}
}

func TestBlocksPlacedWithoutAReadingKeepsTheCurrentGoal(t *testing.T) {
	for name, c := range map[string]struct {
		answer totalsAnswer
		status int
		code   string
	}{
		"an older backend sends no reading": {ok(creativeBody("")), 409, "no_placement"},
		"a negative reading":                {ok(creativeBody("-1")), 503, "baseline_unavailable"},
		"a fractional reading":              {ok(creativeBody("1.5")), 503, "baseline_unavailable"},
		"too big for a page":                {ok(creativeBody("9007199254740992")), 503, "baseline_unavailable"},
		"a text reading":                    {ok(creativeBody(`"5"`)), 503, "baseline_unavailable"},
		"a null reading":                    {ok(creativeBody("null")), 503, "baseline_unavailable"},
		"no stop at all":                    {totalsAnswer{404, `{"code":"no_totals"}`}, 409, "no_baseline"},
		"unconfirmed":                       {totalsAnswer{502, `{"code":"totals_unconfirmed"}`}, 503, "baseline_unavailable"},
	} {
		s := newGoalSite(t, totals(fixed(c.answer), nil))
		saved := store.MinecraftGoal{World: "creative", Set: true, Counter: "crafted", Target: 300, EndDate: "2027-01-03",
			StartedAt: time.Date(2026, 12, 20, 3, 10, 0, 0, time.UTC), Leaderboard: true}
		seed(t, s.store, saved)
		status, body := s.send(t, "admin", http.MethodPost, AdminGoalPath, creativeGoal("blocks_placed", 1))
		if status != c.status || code(t, body) != c.code {
			t.Errorf("%s: %d %s, want %d %s", name, status, body, c.status, c.code)
		}
		if got := creative(t, s); got.Counter != "crafted" || got.Revision != 1 || got.Target != 300 || !got.StartedAt.Equal(saved.StartedAt) {
			t.Errorf("%s: the saved goal changed: %+v", name, got)
		}
	}
	// The refusal says what the server needs.
	s := newGoalSite(t, totals(fixed(ok(creativeBody(""))), nil))
	_, body := s.send(t, "admin", http.MethodPost, AdminGoalPath, creativeGoal("blocks_placed", 0))
	for _, want := range []string{"Creative stop", "placement tracking", "no goal was saved"} {
		if !strings.Contains(body, want) {
			t.Errorf("the refusal lacks %q: %s", want, body)
		}
	}
}

func TestTheOriginalFiveCountersNeverNeedThePlacementReading(t *testing.T) {
	for name, placement := range map[string]string{"none": "", "present": "9", "unreadable": "-4", "text": `"x"`} {
		for _, counter := range counters {
			s := newGoalSite(t, totals(fixed(ok(creativeBody(placement))), nil))
			if status, body := s.send(t, "admin", http.MethodPost, AdminGoalPath, creativeGoal(counter, 0)); status != http.StatusOK {
				t.Errorf("%s, %s: %d %s", name, counter, status, body)
			}
		}
	}
}

func TestBlocksPlacedIsRefusedInEveryOtherWorldBeforeTheBackend(t *testing.T) {
	s := newGoalSite(t, totals(fixed(ok(creativeBody("3"))), nil))
	for _, world := range []string{"survival", "adventure", "creative-two", "x"} {
		body := strings.Replace(creativeGoal("blocks_placed", 0), `"creative"`, `"`+world+`"`, 1)
		status, got := s.send(t, "admin", http.MethodPost, AdminGoalPath, body)
		if status != http.StatusBadRequest || code(t, got) != "bad_request" || !strings.Contains(got, "only be counted in Creative") {
			t.Errorf("%s: %d %s", world, status, got)
		}
	}
	if calls := s.seen(); len(calls) != 0 {
		t.Errorf("a refused counter reached the backend: %v", calls)
	}
	// A goal stored for another World with the counter is never scored.
	seed(t, s.store, store.MinecraftGoal{World: "survival", Set: true, Counter: "blocks_placed", Target: 9, EndDate: "2027-01-03",
		StartedAt: time.Date(2026, 12, 20, 3, 10, 0, 0, time.UTC), Leaderboard: true})
	_, body := s.send(t, "player", http.MethodGet, GoalPath+"?world=survival", "")
	if !strings.Contains(body, `"status":"unavailable"`) || len(s.seen()) != 0 {
		t.Errorf("%s %v", body, s.seen())
	}
}

func TestAnEndedBlocksGoalNeedsAReadingToStartAgain(t *testing.T) {
	s := newGoalSite(t, totals(fixed(ok(creativeBody(""))), nil))
	seed(t, s.store, store.MinecraftGoal{World: "creative", Set: true, Counter: "blocks_placed", Target: 300, EndDate: "2026-12-19",
		StartedAt: time.Date(2026, 12, 1, 3, 10, 0, 0, time.UTC), Leaderboard: true})
	body := strings.Replace(creativeGoal("blocks_placed", 1), `"revision":1}`, `"revision":1,"restart_ended":true}`, 1)
	if status, got := s.send(t, "admin", http.MethodPost, AdminGoalPath, body); status != http.StatusConflict || code(t, got) != "no_placement" {
		t.Errorf("%d %s", status, got)
	}
	// An edit of a running one keeps its starting stop and needs no reading.
	running := newGoalSite(t, totals(fixed(ok(creativeBody(""))), nil))
	seed(t, running.store, store.MinecraftGoal{World: "creative", Set: true, Counter: "blocks_placed", Target: 300, EndDate: "2027-01-03",
		StartedAt: time.Date(2026, 12, 20, 3, 10, 0, 0, time.UTC), Leaderboard: true})
	edit := strings.Replace(creativeGoal("blocks_placed", 1), `"target":300`, `"target":450`, 1)
	if status, got := running.send(t, "admin", http.MethodPost, AdminGoalPath, edit); status != http.StatusOK {
		t.Errorf("%d %s", status, got)
	}
	if len(running.seen()) != 0 {
		t.Errorf("an edit asked the backend: %v", running.seen())
	}
}

func TestBlocksPlacedRanksThePlacingPlayersAndRepeatsExactly(t *testing.T) {
	var asked []url.Values
	later := `{"world":"creative","counter":"blocks_placed","start":"` + baselineStop + `","taken_at":"` + laterStop + `","total":12,"players":` +
		`[{"edition":"java","name":"BuilderTest","score":5,"rank":1},{"edition":"java","name":"AlexTest","score":5,"rank":1},{"edition":"java","name":"LoneMiner","score":2,"rank":3}]}`
	s := newGoalSite(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("counter") == "" {
			_, _ = io.WriteString(w, creativeBody("0"))
			return
		}
		asked = append(asked, r.URL.Query())
		_, _ = io.WriteString(w, later)
	})
	if status, body := s.send(t, "admin", http.MethodPost, AdminGoalPath, creativeGoal("blocks_placed", 0)); status != http.StatusOK {
		t.Fatalf("%d %s", status, body)
	}
	status, first := s.send(t, "player", http.MethodGet, GoalPath+"?world=creative", "")
	if status != http.StatusOK {
		t.Fatalf("%d %s", status, first)
	}
	want := `{"world":"creative","goal":{"counter":"blocks_placed","target":300,"end_date":"2027-01-03","ends_at":"2027-01-04T07:00:00Z","started_at":"` + baselineStop + `","leaderboard":true,"ended":false},` +
		`"progress":{"status":"ok","total":12,"taken_at":"` + laterStop + `","players":[` +
		`{"edition":"java","name":"AlexTest","score":5,"rank":1},{"edition":"java","name":"BuilderTest","score":5,"rank":1},{"edition":"java","name":"LoneMiner","score":2,"rank":3}]}}`
	if strings.TrimSpace(first) != want {
		t.Errorf("answer\n got %s\nwant %s", first, want)
	}
	if _, again := s.send(t, "player", http.MethodGet, GoalPath+"?world=creative", ""); again != first {
		t.Errorf("a second read differs: %s", again)
	}
	if len(asked) != 2 || asked[0].Get("counter") != "blocks_placed" || asked[0].Get("world") != "creative" || asked[0].Get("leaderboard") != "1" || len(asked[0]) != 5 {
		t.Errorf("the backend was asked %v", asked)
	}
	// Turning the names off drops the rows and keeps the total.
	if status, body := s.send(t, "admin", http.MethodPost, AdminGoalPath, strings.Replace(creativeGoal("blocks_placed", 1), `"leaderboard":true`, `"leaderboard":false`, 1)); status != http.StatusOK {
		t.Fatalf("%d %s", status, body)
	}
	if _, off := s.send(t, "player", http.MethodGet, GoalPath+"?world=creative", ""); strings.Contains(off, "players") || strings.Contains(off, "AlexTest") || !strings.Contains(off, `"total":12`) {
		t.Errorf("leaderboard off: %s", off)
	}
	// A reading the backend cannot confirm is no progress, never a guess.
	missing := newGoalSite(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("counter") == "" {
			_, _ = io.WriteString(w, creativeBody("0"))
			return
		}
		w.WriteHeader(http.StatusNotFound)
		_, _ = io.WriteString(w, `{"code":"no_totals"}`)
	})
	missing.send(t, "admin", http.MethodPost, AdminGoalPath, creativeGoal("blocks_placed", 0))
	if _, body := missing.send(t, "player", http.MethodGet, GoalPath+"?world=creative", ""); !strings.Contains(body, `"status":"unavailable"`) || strings.Contains(body, "total") {
		t.Errorf("no placement reading at the start: %s", body)
	}
}
