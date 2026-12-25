package soccer

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/CraigDevJohnson/the-lobby/internal/google"
	"github.com/CraigDevJohnson/the-lobby/internal/invite"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

const stopSubject = "Your soccer calendar stopped updating"

// The email says why the update stopped, what no longer happens and how to
// start it again, in the page's own words. The only address in it is the
// page's, at this environment's own site.
func TestTheStoppedEmailSaysHowToStartAgain(t *testing.T) {
	for provider, want := range map[string]string{
		"iCloud": `The Lobby can no longer use the app-specific password it had for your iCloud calendar, so it turned off "Add new games every day".

New games are no longer added to that calendar, and a game the league moves is no longer moved there. Games already in the calendar stay.

To start it again:

1. Open https://next.example.com/soccer and sign in.
2. Under "Remembered teams", choose "Connect Google or iCloud Calendar". If that isn't there, go to "Connected calendar".
3. Choose Apple Calendar.
4. Follow the steps on the page to make a new app-specific password, enter it, and choose "Connect iCloud Calendar".
5. Pick the calendar for your games and turn on "Add new games every day".

If you'd rather leave it off, there is nothing to do.
`,
		"Google": `The Lobby can no longer use the Google sign-in it had for your Google calendar, so it turned off "Add new games every day".

New games are no longer added to that calendar, and a game the league moves is no longer moved there. Games already in the calendar stay.

To start it again:

1. Open https://next.example.com/soccer and sign in.
2. Under "Remembered teams", choose "Connect Google or iCloud Calendar". If that isn't there, go to "Connected calendar".
3. Choose Google Calendar.
4. Choose "Connect Google Calendar" and allow The Lobby to add events.
5. Pick the calendar for your games and turn on "Add new games every day".

If you'd rather leave it off, there is nothing to do.
`,
	} {
		got := stoppedEmail("https://next.example.com/", "friend@example.test", provider)
		if got != (invite.Email{To: "friend@example.test", Subject: stopSubject, Body: want}) {
			t.Errorf("%s: to %q, subject %q, body:\n%s\nwant:\n%s", provider, got.To, got.Subject, got.Body, want)
		}
	}
}

// stoppable is a Member's site with the daily update on for one provider and
// a new game to add, so that the next run asks the provider.
type stoppable struct {
	*memberSite
	run func()
	// refuse ends what the site holds, and reconnect is the Member connecting
	// again and turning the update on.
	refuse, reconnect func()
	// kept is the connection's switch, and whether the Member is still to be
	// told that a run turned it off.
	kept func() (daily, untold bool)
}

func stoppables(t *testing.T) map[string]func() stoppable {
	ctx := context.Background()
	other := func(context.Context) ([]byte, error) { return make([]byte, 32), nil }
	appleSite := func() (stoppable, *fakeICloud) {
		m, f := newDailySite(t)
		return stoppable{memberSite: m, run: func() { m.run(t) },
			reconnect: func() {
				m.icloudConnect(t, applePassword)
				m.icloudDaily(t, `{"on":true,"calendar_id":"`+f.url+`/123/calendars/family/"}`)
			},
			kept: func() (bool, bool) {
				c, _ := m.store.GetICloud(ctx, memberEmail)
				return c.Daily, c.DailyStopped
			}}, f
	}
	googleSite := func() (stoppable, *fakeGoogle) {
		m, g := googleDailySite(t)
		googleGames(t, m, game{id: "123456"})
		return stoppable{memberSite: m, run: func() { runGoogle(t, m) },
			reconnect: func() {
				connect(t, m, same)
				m.call(t, http.MethodPost, "/api/soccer/google/daily", `{"on":true,"calendar_id":"`+familyCalendar+`"}`)
			},
			kept: func() (bool, bool) {
				c, _ := m.store.GetGoogle(ctx, memberEmail)
				return c.Daily, c.DailyStopped
			}}, g
	}
	return map[string]func() stoppable{
		"iCloud, password refused": func() stoppable {
			s, f := appleSite()
			again := s.reconnect
			s.refuse = func() { f.revoked = true }
			s.reconnect = func() { f.revoked = false; again() }
			return s
		},
		"iCloud, password unreadable": func() stoppable {
			s, _ := appleSite()
			again, key := s.reconnect, s.tool.ICloudKey
			s.refuse = func() { s.tool.ICloudKey = other }
			s.reconnect = func() { s.tool.ICloudKey = key; again() }
			return s
		},
		"Google, sign-in expired": func() stoppable {
			s, g := googleSite()
			s.refuse = func() { delete(g.clientForToken, "refresh-1") }
			return s
		},
		"Google, sign-in unreadable": func() stoppable {
			s, _ := googleSite()
			again, settings := s.reconnect, s.tool.GoogleSettings
			s.refuse = func() {
				s.tool.GoogleSettings = func(ctx context.Context) (google.Settings, error) {
					out, err := settings(ctx)
					out.Key, _ = other(ctx)
					return out, err
				}
			}
			s.reconnect = func() { s.tool.GoogleSettings = settings; again() }
			return s
		},
	}
}

// closing is the last run's closing log line.
func (m *memberSite) closing() string {
	lines := strings.Split(m.logs.String(), "\n")
	slices.Reverse(lines)
	return lines[slices.IndexFunc(lines, func(l string) bool { return strings.Contains(l, `"members":`) })]
}

// A run that turns the update off emails the Member once, at the address
// they sign in with. A later stop, after they connected again, is emailed
// again.
func TestDailyTellsAMemberOnceThatTheUpdateStopped(t *testing.T) {
	for name, site := range stoppables(t) {
		t.Run(name, func(t *testing.T) {
			s := site()
			provider, _, _ := strings.Cut(name, ",")
			s.refuse()
			s.run()
			if daily, untold := s.kept(); daily || untold || len(s.mail.sent) != 1 {
				t.Fatalf("switch on %t, still to tell %t, emails sent: %+v", daily, untold, s.mail.sent)
			}
			e := s.mail.sent[0]
			if e.To != memberEmail || e.Subject != stopSubject || !strings.Contains(e.Body, "your "+provider+" calendar") {
				t.Errorf("sent %+v", e)
			}
			if strings.Count(e.Body, "://") != 1 || !strings.Contains(e.Body, " https://lobby.example/soccer ") {
				t.Errorf("the email's one address isn't the page's:\n%s", e.Body)
			}
			for _, never := range []string{"@", "Family", "ROVERS", "game-", "123456", LinkPrefix, ".ics", applePassword} {
				if strings.Contains(e.Subject+e.Body, never) {
					t.Errorf("the email holds %q:\n%s", never, e.Body)
				}
			}
			if line := s.closing(); !strings.Contains(line, `"switched_off":1,`) || !strings.HasSuffix(line, `"emailed":0,"notified":1,"email_failed":0,"healthy":true}`) {
				t.Errorf("closing line: %s", line)
			}

			s.run()
			if line := s.closing(); s.mail.tried != 1 || !strings.Contains(line, `"members":0,`) || !strings.HasSuffix(line, `"notified":0,"email_failed":0,"healthy":true}`) {
				t.Errorf("the next run: %d emails tried, closing line: %s", s.mail.tried, line)
			}

			s.reconnect()
			if daily, untold := s.kept(); !daily || untold {
				t.Fatalf("connected again: switch on %t, still to tell %t", daily, untold)
			}
			s.refuse()
			s.run()
			s.run()
			if daily, untold := s.kept(); daily || untold || len(s.mail.sent) != 2 || s.mail.sent[1] != e {
				t.Errorf("stopped again: switch on %t, still to tell %t, emails sent: %+v", daily, untold, s.mail.sent)
			}
			if strings.Contains(s.logs.String(), "@") {
				t.Errorf("logs hold an address:\n%s", s.logs)
			}
		})
	}
}

// Where the site sends no email the update is still turned off. Nothing is
// noted, so a Member isn't told of it if the site sends email later.
func TestDailyStopsWhereTheSiteSendsNoEmail(t *testing.T) {
	for name, site := range stoppables(t) {
		s := site()
		s.tool.Email = nil
		s.refuse()
		s.run()
		if daily, untold := s.kept(); daily || untold || !strings.Contains(s.closing(), `"switched_off":1,`) || !strings.HasSuffix(s.closing(), `"notified":0,"email_failed":0,"healthy":true}`) {
			t.Errorf("%s: switch on %t, still to tell %t, closing line: %s", name, daily, untold, s.closing())
		}
		s.tool.Email = s.mail.send
		if s.run(); s.mail.tried != 0 {
			t.Errorf("%s: the next run tried %d emails", name, s.mail.tried)
		}
	}
}

// An email that doesn't send is kept for the next run, which sends it once
// without asking the provider anything. The log names nobody.
func TestDailySendsAFailedStoppedEmailOnTheNextRun(t *testing.T) {
	for name, site := range stoppables(t) {
		s := site()
		s.mail.err = &invite.Error{Stage: "rcpt", Code: 550}
		s.refuse()
		s.run()
		if daily, untold := s.kept(); daily || !untold || s.mail.tried != 1 || !strings.HasSuffix(s.closing(), `"notified":0,"email_failed":1,"healthy":false}`) {
			t.Errorf("%s: switch on %t, still to tell %t, %d emails tried, closing line: %s", name, daily, untold, s.mail.tried, s.closing())
		}
		if logs := s.logs.String(); !strings.Contains(logs, `update: the email about a stopped update wasn't sent","err":"email: rcpt: 550"}`) || strings.Contains(logs, "@") || strings.Contains(logs, "lobby.example") {
			t.Errorf("%s: logs:\n%s", name, logs)
		}
		s.mail.err = nil
		s.run()
		if _, untold := s.kept(); untold || len(s.mail.sent) != 1 || s.mail.sent[0].To != memberEmail || !strings.HasSuffix(s.closing(), `"notified":1,"email_failed":0,"healthy":true}`) {
			t.Errorf("%s: the next run: still to tell %t, emails sent: %+v, closing line: %s", name, untold, s.mail.sent, s.closing())
		}
		if s.run(); s.mail.tried != 2 {
			t.Errorf("%s: the run after that tried %d emails", name, s.mail.tried-2)
		}
	}
}

// Once one of these emails fails, the run tries no other: each Member is told
// by the next run instead.
func TestDailyTriesNoOtherStoppedEmailAfterOneFails(t *testing.T) {
	m, f := newDailySite(t)
	m.another(t)
	f.revoked = true
	m.mail.err = &invite.Error{Stage: "dial"}
	m.run(t)
	if all, _ := m.store.ListICloud(t.Context()); m.mail.tried != 1 || len(all) != 2 || all[0].Daily || all[1].Daily || !all[0].DailyStopped || !all[1].DailyStopped {
		t.Fatalf("%d emails tried, kept %+v", m.mail.tried, all)
	}
	m.mail.err = nil
	f.asked()
	m.run(t)
	if len(m.mail.sent) != 2 || m.mail.sent[0].To != memberEmail || m.mail.sent[1].To != "zoe@example.com" || f.calls != 0 || !strings.HasSuffix(m.closing(), `"notified":2,"email_failed":0,"healthy":true}`) {
		t.Fatalf("the next run: emails sent: %+v, %d calls to Apple, closing line: %s", m.mail.sent, f.calls, m.closing())
	}
	if m.run(t); m.mail.tried != 3 {
		t.Fatalf("the run after that tried %d emails", m.mail.tried-3)
	}

	// The email about a moved game failing holds back this one too. The moved
	// game's isn't sent again.
	m, f = newDailySite(t)
	m.posts("101", "102")
	m.run(t)
	m.lists(moved101, game{id: "102", field: "Field 2"})
	f.refuses = map[string]int{icsOf("102"): http.StatusUnauthorized}
	m.mail.err = &invite.Error{Stage: "dial"}
	if c := m.run(t); m.mail.tried != 1 || c.Daily || !c.DailyStopped {
		t.Fatalf("%d emails tried, kept %+v", m.mail.tried, c)
	}
	m.mail.err = nil
	if c := m.run(t); c.DailyStopped || len(m.mail.sent) != 1 || m.mail.sent[0].Subject != stopSubject {
		t.Fatalf("the next run: emails sent: %+v, kept %+v", m.mail.sent, c)
	}
}

// behind is a store whose list of connections is an earlier one, as a list
// that isn't read strongly can be.
type behind struct {
	*store.Memory
	list []store.ICloud
}

func (b behind) ListICloud(context.Context) ([]store.ICloud, error) { return b.list, nil }

// A Member still to be told since an earlier run is looked at again before
// the email: one who has since disconnected, connected again, chosen for
// themselves, been told or lost their access isn't emailed.
func TestDailyTellsOnlyAMemberStillStopped(t *testing.T) {
	ctx := context.Background()
	stop := func(t *testing.T, m *memberSite, f *fakeICloud) {
		f.revoked, m.mail.err = true, errors.New("no mail today")
		if c := m.run(t); !c.DailyStopped {
			t.Fatalf("kept %+v", c)
		}
		f.revoked, m.mail.err, m.mail.tried = false, nil, 0
	}
	for name, c := range map[string]struct {
		change func(*testing.T, *memberSite, *fakeICloud)
		emails int
		// later is how many the next run, with its list up to date, sends.
		later int
	}{
		"nothing changed": {func(*testing.T, *memberSite, *fakeICloud) {}, 1, 0},
		"disconnected": {func(t *testing.T, m *memberSite, _ *fakeICloud) {
			m.call(t, http.MethodPost, "/api/soccer/icloud/disconnect", "{}")
		}, 0, 0},
		"connected again": {func(t *testing.T, m *memberSite, _ *fakeICloud) { m.icloudConnect(t, applePassword) }, 0, 0},
		"connected again and stopped again": {func(t *testing.T, m *memberSite, f *fakeICloud) {
			m.icloudConnect(t, applePassword)
			m.icloudDaily(t, `{"on":true,"calendar_id":"`+f.url+`/123/calendars/family/"}`)
			stop(t, m, f)
		}, 0, 1},
		"switched off": {func(t *testing.T, m *memberSite, _ *fakeICloud) { m.icloudDaily(t, `{"on":false}`) }, 0, 0},
		"told": {func(t *testing.T, m *memberSite, _ *fakeICloud) {
			m.run(t)
			m.mail.sent, m.mail.tried = nil, 0
		}, 0, 0},
		"no soccer grant": {func(_ *testing.T, m *memberSite, _ *fakeICloud) {
			_ = m.store.PutMember(ctx, store.Member{Email: memberEmail, Tools: []string{"minecraft"}})
		}, 0, 0},
		"being removed": {func(_ *testing.T, m *memberSite, _ *fakeICloud) {
			m.store.FailCleanup(errors.New("the table stopped answering"))
			_ = m.store.DeleteMember(ctx, memberEmail)
		}, 0, 0},
	} {
		t.Run(name, func(t *testing.T) {
			m, f := newDailySite(t)
			stop(t, m, f)
			list, _ := m.store.ListICloud(ctx)
			c.change(t, m, f)
			m.logs.Reset()
			run := func() {
				if err := m.tool.DailyICloud(ctx); err != nil {
					t.Fatal(err)
				}
			}
			m.tool.Store = behind{m.store, list}
			run()
			if m.mail.tried != c.emails || strings.Contains(m.logs.String(), `"level":"WARN"`) || !strings.Contains(m.closing(), `"skipped":0,`) {
				t.Errorf("%d emails tried, want %d, logs:\n%s", m.mail.tried, c.emails, m.logs)
			}
			m.tool.Store = m.store
			f.revoked, m.mail.tried = false, 0
			if run(); m.mail.tried != c.later {
				t.Errorf("the next run tried %d emails, want %d", m.mail.tried, c.later)
			}
		})
	}
}

// lateSave is a store that saves a run's progress as the run's time ends.
type lateSave struct {
	unhurried
	end context.CancelFunc
}

func (l lateSave) UpdateICloudDaily(ctx context.Context, c store.ICloud) error {
	defer l.end()
	return l.unhurried.UpdateICloudDaily(ctx, c)
}

// A run out of time before the email leaves it for the next one. A run whose
// time ends as the email is sent still keeps that the Member was told.
func TestDailyTellsAMemberInsideTheRunsTime(t *testing.T) {
	m, f := newDailySite(t)
	f.revoked = true
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	m.tool.Store = lateSave{unhurried{m.store}, cancel}
	if err := m.tool.DailyICloud(ctx); err != nil {
		t.Fatal(err)
	}
	if c, _ := m.store.GetICloud(context.Background(), memberEmail); c.Daily || !c.DailyStopped || m.mail.tried != 0 {
		t.Fatalf("out of time: %d emails tried, kept %+v", m.mail.tried, c)
	}

	ctx, cancel = context.WithCancel(context.Background())
	defer cancel()
	m.tool.Store = unhurried{m.store}
	m.mail.during = func(context.Context) { cancel() }
	if err := m.tool.DailyICloud(ctx); err != nil {
		t.Fatal(err)
	}
	if c, _ := m.store.GetICloud(context.Background(), memberEmail); c.DailyStopped || len(m.mail.sent) != 1 {
		t.Fatalf("time ended during the email: %d emails sent, kept %+v", len(m.mail.sent), c)
	}
}

// forgetful is a store that can't keep that a Member was told.
type forgetful struct{ *store.Memory }

func (forgetful) ClearICloudDailyStopped(context.Context, store.ICloud) error {
	return errors.New("update icloud: throttled")
}

// When that the Member was told can't be kept, the email counts as sent, the
// log says why without naming them, and a later run emails them again.
func TestDailyMayTellAMemberAgainWhenTheTableFails(t *testing.T) {
	m, f := newDailySite(t)
	f.revoked = true
	m.tool.Store = forgetful{m.store}
	if c := m.run(t); !c.DailyStopped || len(m.mail.sent) != 1 || !strings.HasSuffix(m.closing(), `"notified":1,"email_failed":0,"healthy":true}`) {
		t.Fatalf("%d emails sent, kept %+v, closing line: %s", len(m.mail.sent), c, m.closing())
	}
	if logs := m.logs.String(); !strings.Contains(logs, `"level":"ERROR","msg":"soccer: daily iCloud update: keep that a Member was told their update stopped","err":"update icloud: throttled"}`) || strings.Contains(logs, "@") {
		t.Fatalf("logs:\n%s", logs)
	}
	m.tool.Store = m.store
	m.run(t)
	if c := m.run(t); c.DailyStopped || len(m.mail.sent) != 2 {
		t.Fatalf("later runs: %d emails sent, kept %+v", len(m.mail.sent), c)
	}
}
