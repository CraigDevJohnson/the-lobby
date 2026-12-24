package store

import (
	"errors"
	"maps"
	"slices"
	"testing"
)

// Each provider exposes the same choices to the Member while a daily run is
// holding its snapshot. Start with an enabled connection saved before revisions.
func TestDailyCheckpoint(t *testing.T) {
	for _, provider := range []string{"Google", "iCloud"} {
		t.Run(provider+"/overlapping checkpoints", func(t *testing.T) {
			read := newDailyConnection(t, provider)
			first, second := read(), read()
			if err := first.save("winner"); err != nil {
				t.Fatal(err)
			}
			second.requireStale(t)
			read().requireHistory(t, "winner")
			if err := read().save("next"); err != nil {
				t.Fatalf("fresh checkpoint after the winner: %v", err)
			}
		})
		t.Run(provider+"/destination changed and restored", func(t *testing.T) {
			read := newDailyConnection(t, provider)
			run := read()
			run.settings(true, "B")
			read().settings(true, "A")
			run.requireStale(t)
			read().requireHistory(t, "")
		})
		t.Run(provider+"/off and on", func(t *testing.T) {
			read := newDailyConnection(t, provider)
			run := read()
			run.settings(false, "")
			read().settings(true, "A")
			run.requireStale(t)
			read().requireHistory(t, "original")
		})
		t.Run(provider+"/unchanged settings and one-time copy", func(t *testing.T) {
			read := newDailyConnection(t, provider)
			run := read()
			run.settings(true, "A")
			read().copyTo("B")
			read().requireHistory(t, "original")
			if err := run.save("current"); err != nil {
				t.Fatal(err)
			}
			read().requireHistory(t, "current")
		})
	}
}

// A run that turns the update off leaves a mark that the Member has not been
// told. It goes when the site has told them or when they choose for
// themselves, and work holding an older connection cannot take it away.
func TestDailyStoppedUntilTheMemberIsTold(t *testing.T) {
	for _, provider := range []string{"Google", "iCloud"} {
		t.Run(provider, func(t *testing.T) {
			read := newDailyConnection(t, provider)
			run := read()
			if err := run.told(); !errors.Is(err, ErrNotFound) {
				t.Errorf("told with no mark: %v, want ErrNotFound", err)
			}
			stop := func(untold bool) {
				t.Helper()
				if err := read().stop(untold); err != nil {
					t.Fatal(err)
				}
			}
			requireMark := func(when string, want bool) {
				t.Helper()
				if got := read(); got.stopped != want {
					t.Errorf("%s: mark %t, want %t", when, got.stopped, want)
				}
			}

			stop(true)
			if got := read(); got.daily || !got.stopped || !slices.Equal(got.written, run.written) || !maps.Equal(got.times, run.times) {
				t.Errorf("after the run turned it off: %+v", got)
			}
			read().copyTo("B")
			requireMark("a one-time copy", true)
			if err := read().told(); err != nil {
				t.Errorf("told: %v", err)
			}
			requireMark("told", false)
			if got := read(); got.daily || got.calendar != "B" {
				t.Errorf("telling the Member changed the settings: %+v", got)
			}
			if err := read().told(); !errors.Is(err, ErrNotFound) {
				t.Errorf("told twice: %v, want ErrNotFound", err)
			}

			for _, on := range []bool{false, true} {
				read().settings(true, "A")
				stop(true)
				read().settings(on, "A")
				requireMark("the Member's own switch", false)
			}

			before := read()
			before.reconnect(true)
			if err := before.told(); !errors.Is(err, ErrNotFound) {
				t.Errorf("told on an older connection: %v, want ErrNotFound", err)
			}
			requireMark("told on an older connection", true)
			stop(false)
			requireMark("a save without the mark", false)
		})
	}
}

type dailySnapshot struct {
	calendar  string
	daily     bool
	stopped   bool
	written   []string
	times     map[string]GameTime
	save      func(game string) error
	stop      func(untold bool) error
	told      func() error
	settings  func(on bool, calendar string)
	copyTo    func(calendar string)
	reconnect func(stopped bool)
}

func checkpointHistory(game string) ([]string, map[string]GameTime) {
	if game == "" {
		return nil, nil
	}
	return []string{game}, map[string]GameTime{game: {Start: "20261121T191500", Field: "Field 3"}}
}

func (s dailySnapshot) requireStale(t *testing.T) {
	t.Helper()
	if err := s.save("stale"); !errors.Is(err, ErrNotFound) {
		t.Errorf("stale checkpoint returned %v, want ErrNotFound", err)
	}
}

func (s dailySnapshot) requireHistory(t *testing.T, game string) {
	t.Helper()
	if s.calendar != "A" || !s.daily {
		t.Errorf("saved calendar %q, enabled %t; want A and enabled", s.calendar, s.daily)
	}
	written, times := checkpointHistory(game)
	if !slices.Equal(s.written, written) || !maps.Equal(s.times, times) {
		t.Errorf("saved history %v %v, want %v %v", s.written, s.times, written, times)
	}
}

func newDailyConnection(t *testing.T, provider string) func() dailySnapshot {
	t.Helper()
	ctx := t.Context()
	m := NewMemory()
	const email = "player@example.test"
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	must(m.PutMember(ctx, Member{Email: email}))
	written, times := checkpointHistory("original")
	switch provider {
	case "Google":
		must(m.PutGoogle(ctx, Google{Email: email, Token: "sealed", CalendarID: "A", Daily: true, Written: written, Times: times}))
		return func() dailySnapshot {
			g, err := m.GetGoogle(ctx, email)
			must(err)
			return dailySnapshot{
				calendar: g.CalendarID, daily: g.Daily, stopped: g.DailyStopped, written: g.Written, times: g.Times,
				save: func(game string) error {
					g.Written, g.Times = checkpointHistory(game)
					return m.UpdateGoogleDaily(ctx, g)
				},
				stop: func(untold bool) error {
					off := g
					off.Daily, off.DailyStopped = false, untold
					return m.UpdateGoogleDaily(ctx, off)
				},
				told: func() error { return m.ClearGoogleDailyStopped(ctx, g) },
				reconnect: func(stopped bool) {
					must(m.PutGoogle(ctx, Google{Email: email, Token: "sealed", CalendarID: "A", ConnectionID: "again", Daily: true, DailyStopped: stopped}))
				},
				settings: func(on bool, calendar string) { must(m.UpdateGoogleDailySwitch(ctx, g, on, calendar)) },
				copyTo:   func(calendar string) { must(m.UpdateGoogleCalendar(ctx, g, calendar)) },
			}
		}
	case "iCloud":
		must(m.PutICloud(ctx, ICloud{Email: email, Password: "sealed", CalendarID: "A", Daily: true, Written: written, Times: times}))
		return func() dailySnapshot {
			c, err := m.GetICloud(ctx, email)
			must(err)
			return dailySnapshot{
				calendar: c.CalendarID, daily: c.Daily, stopped: c.DailyStopped, written: c.Written, times: c.Times,
				save: func(game string) error {
					c.Written, c.Times = checkpointHistory(game)
					return m.UpdateICloudDaily(ctx, c)
				},
				stop: func(untold bool) error {
					off := c
					off.Daily, off.DailyStopped = false, untold
					return m.UpdateICloudDaily(ctx, off)
				},
				told: func() error { return m.ClearICloudDailyStopped(ctx, c) },
				reconnect: func(stopped bool) {
					must(m.PutICloud(ctx, ICloud{Email: email, Password: "sealed", CalendarID: "A", ConnectionID: "again", Daily: true, DailyStopped: stopped}))
				},
				settings: func(on bool, calendar string) { must(m.UpdateICloudDailySwitch(ctx, c, on, calendar)) },
				copyTo:   func(calendar string) { must(m.UpdateICloudCalendar(ctx, c, calendar)) },
			}
		}
	default:
		t.Fatalf("unknown provider %q", provider)
		return nil
	}
}
