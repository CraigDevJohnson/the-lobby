package soccer

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"maps"
	"net/http"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/CraigDevJohnson/the-lobby/internal/google"
	"github.com/CraigDevJohnson/the-lobby/internal/invite"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

// newDailySite is the iCloud site with the Member connected, ROVERS in My
// calendar and the daily update on for the Family calendar. The league has
// posted game 101, Apple hasn't been called since the switch, and the site
// sends email, which m.mail keeps.
func newDailySite(t *testing.T) (*memberSite, *fakeICloud) {
	t.Helper()
	runsAt(t, dayBefore)
	m, f := newICloudSite(t)
	_ = m.store.PutSoccer(context.Background(), store.Soccer{Email: memberEmail, Teams: []store.RememberedTeam{{Name: "ROVERS", TeamIDs: []string{"111111"}}}})
	m.icloudConnect(t, applePassword)
	if code, body := m.icloudDaily(t, `{"on":true,"calendar_id":"`+f.url+`/123/calendars/family/"}`); code != http.StatusOK {
		t.Fatalf("turn the daily update on: %d %s", code, body)
	}
	m.posts("101")
	f.calls = 0
	m.mail = &outbox{}
	m.tool.Email = m.mail.send
	return m, f
}

var (
	dayBefore = time.Date(2026, 11, 20, 16, 0, 0, 0, time.UTC)
	gameStart = time.Date(2026, 11, 22, 2, 15, 0, 0, time.UTC)
	dayAfter  = time.Date(2026, 11, 22, 16, 0, 0, 0, time.UTC)
)

func runsAt(t *testing.T, now time.Time) { setDailyClock(t, func() time.Time { return now }) }

func setDailyClock(t *testing.T, clock func() time.Time) {
	t.Helper()
	before := dailyCutoff
	dailyCutoff = clock
	t.Cleanup(func() { dailyCutoff = before })
}

// outbox is the site's email sender in a test: it keeps each email it is
// given, or fails with err, and counts both.
type outbox struct {
	sent   []invite.Email
	tried  int
	err    error
	during func(ctx context.Context) // runs as an email is sent, when set
}

func (o *outbox) send(ctx context.Context, e invite.Email) error {
	o.tried++
	if o.during != nil {
		o.during(ctx)
	}
	if o.err != nil {
		return o.err
	}
	o.sent = append(o.sent, e)
	return nil
}

// posts is the games the feed's calendar holds, each at the usual time.
func (m *memberSite) posts(ids ...string) { m.league.feed = gameFile(ids...) }

// lists is posts for games with a start and a field of their own.
func (m *memberSite) lists(games ...game) { m.league.feed = gamesFile(games...) }

// asked forgets what Apple has been asked so far.
func (f *fakeICloud) asked() {
	f.calls, f.puts = 0, nil
}

// uid is the UID of that game, and its file's name in an iCloud calendar.
func uid(id string) string { return "game-" + id + "@soccer.craigdevjohnson.com" }

func icsOf(id string) string { return uid(id) + ".ics" }

// The game the league moves in these tests: a day later, on another field.
var (
	moved101  = game{id: "101", start: "20261122T183000", field: "Field 1"}
	usualTime = store.GameTime{Start: usualStart, Field: usualField}
)

const stopLine = `To stop these emails, turn off "Add new games every day": open https://lobby.example/soccer, sign in, and choose Apple Calendar.` + "\n"

// another gives a second Member, later in the run, the same Teams and the
// same iCloud connection, with the daily update on.
func (m *memberSite) another(t *testing.T) {
	t.Helper()
	m.anotherICloud(t, "zoe@example.com")
}

func (m *memberSite) anotherICloud(t *testing.T, email string) {
	t.Helper()
	ctx := t.Context()
	c, _ := m.store.GetICloud(ctx, memberEmail)
	key, _ := m.tool.ICloudKey(ctx)
	sealed, err := google.Seal(key, sealedFor(email), applePassword)
	if err != nil {
		t.Fatal(err)
	}
	c.Email, c.Password, c.ConnectionID, c.Written, c.Times = email, sealed, connectionID(sealed), nil, nil
	_ = m.store.PutMember(ctx, store.Member{Email: email, Tools: []string{Grant}})
	_ = m.store.PutICloud(ctx, c)
	_ = m.store.PutSoccer(ctx, store.Soccer{Email: email, Teams: []store.RememberedTeam{{Name: "ROVERS", TeamIDs: []string{"111111"}}}})
}

func (m *memberSite) runWithFeedsOnly(t *testing.T, daily func(context.Context) error) {
	t.Helper()
	before := len(m.league.requests)
	if err := daily(t.Context()); err != nil {
		t.Fatalf("the daily update failed: %v", err)
	}
	for _, request := range m.league.requests[before:] {
		if request != "POST /feeds" {
			t.Errorf("unexpected daily request to the backend: %s", request)
		}
	}
}

// run runs the daily update and answers the Member's connection as it then is.
func (m *memberSite) run(t *testing.T) store.ICloud {
	t.Helper()
	m.runWithFeedsOnly(t, m.tool.DailyICloud)
	c, err := m.store.GetICloud(context.Background(), memberEmail)
	if err != nil {
		t.Fatal(err)
	}
	return c
}

// uids are the UIDs of those games.
func uids(ids ...string) []string {
	out := make([]string, len(ids))
	for i, id := range ids {
		out[i] = "game-" + id + "@soccer.craigdevjohnson.com"
	}
	return out
}

// A game the league posts is added with a create-only PUT and its UID kept,
// with its start and field, so a run with nothing new asks Apple nothing.
func TestDailyAddsANewGame(t *testing.T) {
	m, f := newDailySite(t)
	if c := m.run(t); !c.Daily || !slices.Equal(c.Written, uids("101")) || !maps.Equal(c.Times, map[string]store.GameTime{uid("101"): usualTime}) {
		t.Fatalf("kept %+v", c)
	}
	one := f.events["family"]["game-101@soccer.craigdevjohnson.com.ics"]
	// Apple was asked for the calendars, then given the one game.
	if !strings.Contains(one, "SUMMARY:game 101") || !strings.Contains(one, "TZID:America/Denver") || f.calls != 2 || f.replaced != 0 {
		t.Fatalf("iCloud holds %q after %d calls, %d of them replacing", f.events, f.calls, f.replaced)
	}
	if !slices.Equal(m.league.feeds, []string{`{"teams":[["111111"]]}`}) {
		t.Fatalf("backend was sent %q", m.league.feeds)
	}

	m.posts("101", "102")
	f.calls = 0
	if c := m.run(t); !slices.Equal(c.Written, uids("101", "102")) || len(c.Times) != 2 || len(f.events["family"]) != 2 || f.calls != 2 || f.replaced != 0 {
		t.Fatalf("a second game: kept %v, iCloud holds %q after %d calls", c.Written, f.events, f.calls)
	}
	f.calls = 0
	if m.run(t); f.calls != 0 {
		t.Fatalf("nothing new, and Apple was called %d times", f.calls)
	}
	if len(m.mail.sent) != 0 {
		t.Fatalf("no game moved, and %d emails were sent", len(m.mail.sent))
	}
}

// A game the Member deleted from their calendar stays deleted: its UID is
// on the list, so while the league leaves the game where it is, Apple isn't
// asked about it.
func TestDailyLeavesADeletedGameDeleted(t *testing.T) {
	m, f := newDailySite(t)
	m.run(t)
	delete(f.events["family"], "game-101@soccer.craigdevjohnson.com.ics")
	f.calls = 0
	if c := m.run(t); f.calls != 0 || len(f.events["family"]) != 0 || !slices.Equal(c.Written, uids("101")) {
		t.Fatalf("kept %v, iCloud holds %q after %d calls", c.Written, f.events, f.calls)
	}
}

// A game already in the calendar, as after a press, is left as the Member
// has it: Apple's 412 is recorded with where the league has the game, and
// the game isn't PUT again while the league leaves it there.
func TestDailyLeavesAGameThatHasNotMoved(t *testing.T) {
	m, f := newDailySite(t)
	f.events["family"] = map[string]string{"game-101@soccer.craigdevjohnson.com.ics": "the Member's own notes"}
	c := m.run(t)
	if !slices.Equal(c.Written, uids("101")) || c.Times[uid("101")] != usualTime || f.events["family"]["game-101@soccer.craigdevjohnson.com.ics"] != "the Member's own notes" || f.calls != 2 || f.replaced != 0 {
		t.Fatalf("kept %v, iCloud holds %q after %d calls", c.Written, f.events, f.calls)
	}
	if !strings.Contains(m.logs.String(), `"added":0,"already":1`) {
		t.Fatalf("logs:\n%s", m.logs)
	}
	f.calls = 0
	if m.run(t); f.calls != 0 || len(m.mail.sent) != 0 {
		t.Fatalf("Apple was asked about the game again: %d calls, %d emails", f.calls, len(m.mail.sent))
	}
}

func TestDailyKeepsTheFallbackGameUID(t *testing.T) {
	m, f := newDailySite(t)
	fallback := game{id: "20261121T1915-North Court", field: "North Court"}
	m.lists(fallback, game{id: "101"})

	// This game was written before the UID validation was introduced.
	// The daily update should recognize the same resource and leave it alone.
	f.events["family"] = map[string]string{icsOf(fallback.id): "the Member's event"}
	c := m.run(t)
	if !slices.Equal(c.Written, uids(fallback.id, "101")) || c.Times[uid(fallback.id)] != fallback.at() {
		t.Fatalf("kept games = %v, times = %v", c.Written, c.Times)
	}
	if events := f.events["family"]; events[icsOf(fallback.id)] != "the Member's event" || events[icsOf("101")] == "" || len(events) != 2 {
		t.Fatalf("iCloud holds %q", events)
	}
	f.asked()
	if m.run(t); f.calls != 0 {
		t.Fatalf("an unchanged schedule made %d calls to iCloud", f.calls)
	}
}

// The Session-over notice in the feed's calendar is written once, though no
// game is left to play. A played game is not added.
func TestDailyAddsTheSessionOverNoticeOnce(t *testing.T) {
	m, f := newDailySite(t)
	runsAt(t, dayAfter)
	const notice = "session-over-111111@soccer.craigdevjohnson.com"
	m.league.feed = strings.Replace(gameFile("101"), "END:VCALENDAR", "BEGIN:VEVENT\r\nUID:"+notice+"\r\nSUMMARY:ROVERS: this Session is over\r\nDTSTART;VALUE=DATE:20261220\r\nDTEND;VALUE=DATE:20261221\r\nEND:VEVENT\r\nEND:VCALENDAR", 1)
	c := m.run(t)
	if !slices.Equal(c.Written, []string{notice}) || len(f.events["family"]) != 1 || !strings.Contains(f.events["family"][notice+".ics"], "this Session is over") {
		t.Fatalf("kept %v, iCloud holds %q", c.Written, f.events)
	}
	f.calls = 0
	if m.run(t); f.calls != 0 {
		t.Fatalf("the notice was written again: %d calls", f.calls)
	}

	// The backend leaves the notice out on a day it can't check the Team's
	// division. One the Member deleted doesn't come back when it returns.
	with := m.league.feed
	delete(f.events["family"], notice+".ics")
	m.league.feed = gameFile("101")
	m.run(t)
	m.league.feed = with
	if c := m.run(t); f.calls != 0 || len(f.events["family"]) != 0 || !slices.Equal(c.Written, []string{notice}) {
		t.Fatalf("the deleted notice came back: kept %v, iCloud holds %d events after %d calls", c.Written, len(f.events["family"]), f.calls)
	}
}

// A Team the backend moves on to its next Session is saved, as on a Member
// link fetch, and the next run asks for the new Team ID's games too.
func TestDailyFollowsATeam(t *testing.T) {
	m, _ := newDailySite(t)
	m.league.follow = map[string]string{"111111": "311111"}
	m.run(t)
	s, _ := m.store.GetSoccer(context.Background(), memberEmail)
	if len(s.Teams) != 1 || !slices.Equal(s.Teams[0].TeamIDs, []string{"311111", "111111"}) {
		t.Fatalf("Remembered teams = %+v", s.Teams)
	}
	m.run(t)
	if !slices.Equal(m.league.feeds, []string{`{"teams":[["111111"]]}`, `{"teams":[["311111","111111"]]}`}) {
		t.Fatalf("backend was sent %q", m.league.feeds)
	}
}

// The switch off, the grant taken away, no Teams in My calendar, or a Member
// whose removal has begun and whose connection is still kept: the Member is
// passed over, and neither the backend nor Apple is called.
func TestDailySkipsWithoutCallingApple(t *testing.T) {
	ctx := context.Background()
	for name, change := range map[string]func(*memberSite){
		"switch off": func(m *memberSite) { m.icloudDaily(t, `{"on":false}`) },
		"no grant": func(m *memberSite) {
			_ = m.store.PutMember(ctx, store.Member{Email: memberEmail, Tools: []string{"minecraft"}})
		},
		"no Teams": func(m *memberSite) { _ = m.store.PutSoccer(ctx, store.Soccer{Email: memberEmail}) },
		"being removed": func(m *memberSite) {
			m.store.FailCleanup(errors.New("the table stopped answering"))
			_ = m.store.DeleteMember(ctx, memberEmail)
		},
	} {
		m, f := newDailySite(t)
		change(m)
		if c := m.run(t); f.calls != 0 || len(m.league.feeds) != 0 || c.Written != nil {
			t.Errorf("%s: %d calls to Apple, %d to the backend, kept %v", name, f.calls, len(m.league.feeds), c.Written)
		}
	}
}

type disconnectedBeforeDailyWrite struct{ *store.Memory }

func (disconnectedBeforeDailyWrite) GetICloud(context.Context, string) (store.ICloud, error) {
	return store.ICloud{}, store.ErrNotFound
}

// The connection is read again after the backend work and before Apple is
// called. If the Member disconnected in that window, the stale password is
// not used and the deleted connection is not recreated by the later save.
func TestDailyRechecksTheConnectionBeforeCallingApple(t *testing.T) {
	m, f := newDailySite(t)
	m.tool.Store = disconnectedBeforeDailyWrite{m.store}
	before, _ := m.store.GetICloud(context.Background(), memberEmail)
	c := m.run(t)
	if f.calls != 0 || c.ConnectionID != before.ConnectionID || c.Password != before.Password || c.Written != nil || c.Times != nil {
		t.Fatalf("Apple was called %d times, kept %+v", f.calls, c)
	}
}

// The connection is read again once Apple has listed the calendars. A
// Member who disconnected, or turned the daily update off, while Apple was
// answering gets no game written with the password the run still holds, and
// the run changes nothing the site keeps.
func TestDailyWritesNothingOnceTheMemberStopsItWhileAppleListsTheCalendars(t *testing.T) {
	ctx := context.Background()
	for name, stop := range map[string]func(*memberSite){
		"disconnect": func(m *memberSite) { _ = m.store.DeleteICloud(ctx, memberEmail) },
		"switch off": func(m *memberSite) {
			c, _ := m.store.GetICloud(ctx, memberEmail)
			_ = m.store.UpdateICloudDailySwitch(ctx, c, false, c.CalendarID)
		},
	} {
		m, f := newDailySite(t)
		m.posts("101", "102")
		f.onList = func() { stop(m) }
		if err := m.tool.DailyICloud(ctx); err != nil {
			t.Fatalf("%s: the daily update failed: %v", name, err)
		}
		if f.calls != 1 || len(f.puts) != 0 || len(f.events) != 0 {
			t.Errorf("%s: Apple got %v in %d calls and holds %q", name, f.puts, f.calls, f.events)
		}
		// Disconnected, the connection is still gone; switched off, it is as the
		// Member left it.
		c, err := m.store.GetICloud(ctx, memberEmail)
		if (name == "disconnect") != errors.Is(err, store.ErrNotFound) || c.Daily || c.Written != nil {
			t.Errorf("%s: kept %+v, %v", name, c, err)
		}
		if !strings.Contains(m.logs.String(), `"added":0,"already":0,"failed":0,"skipped":1,"switched_off":0,"stopped":""`) {
			t.Errorf("%s: logs:\n%s", name, m.logs)
		}
	}
}

// It is read again before each later game too: a Member who disconnects
// once Apple has taken the first game gets no further game, and the run
// doesn't bring the connection back to keep the one it added.
func TestDailyWritesNoFurtherGameOnceTheMemberDisconnects(t *testing.T) {
	ctx := context.Background()
	m, f := newDailySite(t)
	m.posts("101", "102", "103")
	f.onStore = func() { _ = m.store.DeleteICloud(ctx, memberEmail) }
	if err := m.tool.DailyICloud(ctx); err != nil {
		t.Fatalf("the daily update failed: %v", err)
	}
	if !slices.Equal(f.puts, []string{"create " + icsOf("101")}) || len(f.events["family"]) != 1 {
		t.Fatalf("Apple got %v and holds %q", f.puts, f.events)
	}
	if _, err := m.store.GetICloud(ctx, memberEmail); !errors.Is(err, store.ErrNotFound) {
		t.Fatalf("the run brought the connection back: %v", err)
	}
	if !strings.Contains(m.logs.String(), `"added":1,"already":0,"failed":0,"skipped":1,"switched_off":0,"stopped":"","moved":0,"missing":0,"emailed":0,"notified":0,"email_failed":0,"healthy":true}`) {
		t.Fatalf("logs:\n%s", m.logs)
	}
}

// A moved game is not replaced for a Member who disconnects while the new
// games are added, and nobody is emailed.
func TestDailyMovesNoGameOnceTheMemberDisconnects(t *testing.T) {
	ctx := context.Background()
	m, f := newDailySite(t)
	m.run(t)
	m.lists(moved101, game{id: "102"})
	f.asked()
	f.onStore = func() { _ = m.store.DeleteICloud(ctx, memberEmail) }
	if err := m.tool.DailyICloud(ctx); err != nil {
		t.Fatalf("the daily update failed: %v", err)
	}
	if !slices.Equal(f.puts, []string{"create " + icsOf("102")}) || strings.Contains(f.events["family"][icsOf("101")], "Field 1") || len(m.mail.sent) != 0 {
		t.Fatalf("Apple got %v and holds %q, %d emails sent", f.puts, f.events, len(m.mail.sent))
	}
}

func TestDailyICloudStopsAfterAnotherRunCheckpoints(t *testing.T) {
	m, f := newDailySite(t)
	m.posts("101", "102")
	winner := m.run(t)
	secondMove := game{id: "102", field: "Field 2"}
	m.lists(moved101, secondMove)
	f.asked()

	// While Apple is answering the first move, another run saves progress
	// for a third game. The in-flight move can finish.
	winner.Written = append(winner.Written, uid("103"))
	winner.Times[uid("103")] = usualTime
	f.onStore = func() {
		f.onStore = nil
		if err := m.store.UpdateICloudDaily(t.Context(), winner); err != nil {
			t.Errorf("save competing checkpoint: %v", err)
		}
	}
	got := m.run(t)
	if !slices.Equal(f.puts, moves("101")) {
		t.Errorf("expected only the first move to reach Apple, got %v", f.puts)
	}
	if !slices.Equal(got.Written, winner.Written) || !maps.Equal(got.Times, winner.Times) || m.mail.tried != 0 {
		t.Fatalf("saved games %v, times %v, emails attempted %d", got.Written, got.Times, m.mail.tried)
	}

	f.asked()
	got = m.run(t)
	if !slices.Equal(f.puts, moves("101", "102")) || got.Times[uid("101")] != moved101.at() ||
		got.Times[uid("102")] != secondMove.at() || len(m.mail.sent) != 1 {
		t.Fatalf("next run sent %v, saved times %v, sent %d emails", f.puts, got.Times, len(m.mail.sent))
	}
	m.run(t)
	if m.mail.tried != 1 {
		t.Fatalf("an unchanged run repeated the email: %d attempts", m.mail.tried)
	}
}

// A saved calendar Apple no longer lists is never written to. The Member is
// skipped, and the kept switch stays on.
func TestDailySkipsACalendarAppleNoLongerLists(t *testing.T) {
	m, f := newDailySite(t)
	f.gone = true
	if c := m.run(t); len(f.events) != 0 || c.Written != nil || !c.Daily || f.calls != 1 {
		t.Fatalf("kept %+v, iCloud holds %q after %d calls", c, f.events, f.calls)
	}
	// The page doesn't show the switch on beside another calendar: it reads
	// off, and turning it on saves the calendar then showing.
	home := f.url + "/123/calendars/home/"
	if a := m.icloudStatus(t); a["daily"] != nil || a["daily_unavailable"] != true || a["calendar_id"] != home {
		t.Fatalf("status with the saved calendar gone: %v", a)
	}
	m.icloudDaily(t, `{"on":true,"calendar_id":"`+home+`"}`)
	if a := m.icloudStatus(t); a["daily"] != true || a["calendar_id"] != home {
		t.Fatalf("status after turning it on again: %v", a)
	}
	if c := m.run(t); c.CalendarID != home || len(f.events["home"]) != 1 {
		t.Fatalf("kept %+v, iCloud holds %q", c, f.events)
	}
}

// Apple refusing the password, or a password that no longer opens, turns
// the switch off and changes nothing else: the page's own check drops the
// connection on the Member's next visit.
func TestDailyTurnsTheSwitchOffWhenThePasswordIsRefused(t *testing.T) {
	m, f := newDailySite(t)
	before := m.run(t)
	m.posts("101", "102")
	f.revoked = true
	c := m.run(t)
	if c.Daily || c.Password == "" || c.Password != before.Password || c.CalendarID != before.CalendarID || !slices.Equal(c.Written, uids("101")) || len(f.events["family"]) != 1 {
		t.Fatalf("kept %+v, iCloud holds %q", c, f.events)
	}
	if !strings.Contains(m.logs.String(), `"switched_off":1`) {
		t.Fatalf("logs:\n%s", m.logs)
	}
	f.calls = 0
	if m.run(t); f.calls != 0 {
		t.Fatalf("switched off, and Apple was called %d times", f.calls)
	}

	f.revoked = false
	m.icloudDaily(t, `{"on":true,"calendar_id":"`+before.CalendarID+`"}`)
	m.tool.ICloudKey = func(context.Context) ([]byte, error) { return make([]byte, 32), nil }
	if c := m.run(t); c.Daily || c.Password != before.Password || f.calls != 0 {
		t.Fatalf("a password that no longer opens: kept %+v after %d calls", c, f.calls)
	}
}

// Apple refusing the password part way through, on a game, turns the switch
// off too, and the games added before it are kept.
func TestDailyTurnsTheSwitchOffWhenAGameIsRefusedThePassword(t *testing.T) {
	m, f := newDailySite(t)
	m.posts("101", "102", "103")
	f.refuses = map[string]int{"game-102@soccer.craigdevjohnson.com.ics": http.StatusUnauthorized}
	c := m.run(t)
	if c.Daily || !slices.Equal(c.Written, uids("101")) || len(f.events["family"]) != 1 {
		t.Fatalf("kept %+v, iCloud holds %q", c, f.events)
	}
	if !strings.Contains(m.logs.String(), `"added":1,"already":0,"failed":0,"skipped":0,"switched_off":1,"stopped":""`) {
		t.Fatalf("logs:\n%s", m.logs)
	}
}

// Apple saying slow down stops the whole run until tomorrow: the games
// added before it are kept, and the next Member isn't started.
func TestDailyStopsWhenAppleSaysSlowDown(t *testing.T) {
	m, f := newDailySite(t)
	m.another(t)
	m.posts("101", "102", "103")
	f.refuses = map[string]int{"game-102@soccer.craigdevjohnson.com.ics": http.StatusTooManyRequests}
	c := m.run(t)
	if !slices.Equal(c.Written, uids("101")) || len(f.events["family"]) != 1 || len(m.league.feeds) != 1 || !c.Daily {
		t.Fatalf("kept %+v, iCloud holds %q, %d Members started", c, f.events, len(m.league.feeds))
	}
	if !strings.Contains(m.logs.String(), `"members":2,"added":1,"already":0,"failed":0,"skipped":0,"switched_off":0,"stopped":"Apple said to slow down","moved":0,"missing":0,"emailed":0,"notified":0,"email_failed":0,"healthy":false}`) {
		t.Fatalf("logs:\n%s", m.logs)
	}
}

// Apple saying slow down as the calendars are listed stops the run before
// any game is sent, and the switch stays on.
func TestDailyStopsWhenAppleSaysSlowDownListingCalendars(t *testing.T) {
	m, f := newDailySite(t)
	m.posts("101")
	f.busy = true
	c := m.run(t)
	if !c.Daily || len(c.Written) != 0 || len(f.events["family"]) != 0 {
		t.Fatalf("kept %+v, iCloud holds %q", c, f.events)
	}
	if !strings.Contains(m.logs.String(), `"added":0,"already":0,"failed":0,"skipped":0,"switched_off":0,"stopped":"Apple said to slow down"`) {
		t.Fatalf("logs:\n%s", m.logs)
	}
}

type dailySite struct {
	*memberSite
	run    func(context.Context) error
	kept   func(email string) dailyHistory
	copied func() string
}

func (m dailySite) written(email string) []string { return m.kept(email).written }
func (m dailySite) hasGame() bool                 { return m.copied() != "" }

func dailyMembers(t *testing.T, provider string, others ...string) dailySite {
	t.Helper()
	const id = "123456"
	if provider == "Google" {
		m, g := googleDailySite(t)
		googleGames(t, m, game{id: id})
		for _, email := range others {
			m.anotherGoogle(t, email)
		}
		return dailySite{m, m.tool.DailyGoogle, func(email string) dailyHistory {
			c, err := m.store.GetGoogle(t.Context(), email)
			if err != nil {
				t.Fatal(err)
			}
			return dailyHistory{written: c.Written, times: c.Times}
		}, func() string { return g.events[familyCalendar][id] }}
	}
	m, f := newDailySite(t)
	m.posts(id)
	for _, email := range others {
		m.anotherICloud(t, email)
	}
	return dailySite{m, m.tool.DailyICloud, func(email string) dailyHistory {
		c, err := m.store.GetICloud(t.Context(), email)
		if err != nil {
			t.Fatal(err)
		}
		return dailyHistory{written: c.Written, times: c.Times}
	}, func() string { return f.events["family"][icsOf(id)] }}
}

type failedFollow struct {
	*store.Memory
	email string
}

func (s failedFollow) UpdateSoccerTeams(ctx context.Context, was store.Soccer, teams []store.RememberedTeam) error {
	if was.Email == s.email {
		return errors.New("write failed for " + was.Email + " at https://lobby.example/team/311111")
	}
	return s.Memory.UpdateSoccerTeams(ctx, was, teams)
}

func (m dailySite) checkWarnings(t *testing.T, provider string, want int) {
	t.Helper()
	count := 0
	for line := range strings.SplitSeq(m.logs.String(), "\n") {
		if line == "" {
			continue
		}
		var entry struct{ Level, Msg, Err string }
		if err := json.Unmarshal([]byte(line), &entry); err != nil {
			t.Fatal(err)
		}
		_, fields, _ := strings.Cut(line, `"level":`)
		for _, private := range []string{"@", "111111", "311111", "://"} {
			if strings.Contains(fields, private) {
				t.Error("daily log contains private data")
			}
		}
		if entry.Level == "WARN" {
			count++
			if !strings.HasPrefix(entry.Msg, "soccer: daily "+provider+" update") || entry.Err == "" {
				t.Error("warning lacks the run label or error")
			}
		}
	}
	if count != want {
		t.Errorf("got %d warnings, want %d", count, want)
	}
}

func TestDailySkipsOneBadFeed(t *testing.T) {
	const next, id = "second@example.test", "123456"
	answer := func(fields map[string]any) string {
		body, err := json.Marshal(fields)
		if err != nil {
			t.Fatal(err)
		}
		return string(body)
	}
	feed := func(calendar string, teams [][]string) string {
		return answer(map[string]any{"calendar": calendar, "teams": teams, "google_events": []any{}})
	}
	followed := [][]string{{"311111", "111111"}}
	type badFeed struct {
		name   string
		status int
		body   string
	}
	const saveFailed = "save failed"
	either := []badFeed{
		{"257 events", 200, feed(gameFile(idsFrom(500001, 257)...), followed)},
		{"invalid JSON", 200, "https://lobby.example/team/111111"},
		{"missing calendar", 200, `{"teams":[["111111"]]}`},
		{"wrong team count", 200, feed(gameFile(), [][]string{})},
		{"invalid ID", 200, feed(gameFile(), [][]string{{"bad", "111111"}})},
		{"unrelated team", 200, feed(gameFile(), [][]string{{"222222"}})},
		{"feed 400", 400, ""},
		{"feed 404", 404, ""},
		{"feed 413", 413, ""},
		{"feed 500", 500, ""},
		{"feed 503", 503, ""},
		{"short feed", 200, ""},
		{saveFailed, 0, ""},
	}
	bodies := func(name string, events ...any) badFeed {
		return badFeed{name, 200, answer(map[string]any{"calendar": gameFile(id), "teams": followed, "google_events": events})}
	}
	good := googleBody(t, game{id: id})
	many := []any{good}
	for _, other := range idsFrom(500001, 256) {
		many = append(many, googleBody(t, game{id: other}))
	}
	guest := googleBody(t, game{id: id})
	guest["attendees"] = []any{map[string]string{"email": "guest@example.com"}}
	googleOnly := []badFeed{
		{"no google_events", 200, answer(map[string]any{"calendar": gameFile(id), "teams": followed})},
		{"no google_events and no games", 200, answer(map[string]any{"calendar": gameFile(), "teams": followed})},
		{"null google_events", 200, answer(map[string]any{"calendar": gameFile(id), "teams": followed, "google_events": nil})},
		{"google_events of another kind", 200, answer(map[string]any{"calendar": gameFile(id), "teams": followed, "google_events": map[string]any{"events": []any{good}}})},
		bodies("a game without its body", googleBody(t, game{id: "456789"})),
		bodies("a body Google events refuse", guest),
		bodies("one body twice", good, good),
		bodies("257 bodies", many...),
		bodies("the game's body without a start", map[string]any{"id": id, "summary": "ROVERS"}),
		bodies("another body without a start", good, map[string]any{"id": "456789", "summary": "ROVERS"}),
	}
	for provider, cases := range map[string][]badFeed{"iCloud": either, "Google": slices.Concat(either, googleOnly)} {
		for _, tc := range cases {
			t.Run(provider+"/"+tc.name, func(t *testing.T) {
				m := dailyMembers(t, provider, next)
				m.league.follow = map[string]string{"111111": "311111"}
				if tc.name == saveFailed {
					m.tool.Store = failedFollow{m.store, memberEmail}
				}
				m.league.overrideFeed = func(w http.ResponseWriter) bool {
					if len(m.league.feeds) != 1 || tc.name == saveFailed {
						return false
					}
					if tc.status == 200 && tc.body == "" {
						w.Header().Set("Content-Length", "10")
					}
					w.WriteHeader(tc.status)
					_, _ = w.Write([]byte(tc.body))
					return true
				}
				before, err := m.store.GetSoccer(t.Context(), memberEmail)
				if err != nil {
					t.Fatal(err)
				}
				m.logs.Reset()
				if err := m.run(t.Context()); err != nil {
					t.Fatal(err)
				}
				after, err := m.store.GetSoccer(t.Context(), memberEmail)
				if err != nil || !reflect.DeepEqual(after, before) || len(m.written(memberEmail)) != 0 || m.mail.tried != 0 {
					t.Error("the skipped Member's saved Teams or games changed, or an email was attempted")
				}
				if !m.hasGame() || !slices.Equal(m.written(next), uids(id)) {
					t.Error("the next Member did not get their game")
				}
				if line := m.closing(); !strings.Contains(line, `"members":2,"added":1,"already":0,"failed":1,"skipped":0,"switched_off":0,"stopped":""`) || !strings.HasSuffix(line, `"healthy":false}`) {
					t.Errorf("closing line: %s", line)
				}
				m.checkWarnings(t, provider, 1)
			})
		}
	}
}

func TestDailyStopsWhenTheBackendIsDown(t *testing.T) {
	const second, third, fourth = "second@example.test", "third@example.test", "zz@example.test"
	twoMore := []string{second, third}
	threeMore := []string{second, third, fourth}
	type feedReply int
	const usual, noGames feedReply = 0, -1
	withoutTeams := func(t *testing.T, m dailySite) {
		if err := m.store.PutSoccer(t.Context(), store.Soccer{Email: second}); err != nil {
			t.Fatal(err)
		}
	}
	withoutGrant := func(t *testing.T, m dailySite) {
		if err := m.store.PutMember(t.Context(), store.Member{Email: second}); err != nil {
			t.Fatal(err)
		}
	}
	refuseSave := func(t *testing.T, m dailySite) {
		m.league.follow = map[string]string{"111111": "311111"}
		m.tool.Store = failedFollow{m.store, second}
	}
	for _, provider := range []string{"iCloud", "Google"} {
		for _, tc := range []struct {
			name         string
			feeds        []feedReply
			members      []string
			changeSecond func(*testing.T, dailySite)
			failed       int
			stops, added bool
		}{
			{"two in a row", []feedReply{503, 503}, twoMore, nil, 2, true, false},
			{"bad answer between", []feedReply{503, 500, 503}, threeMore, nil, 3, true, false},
			{"no Teams between", []feedReply{503, 503}, threeMore, withoutTeams, 2, true, false},
			{"no grant between", []feedReply{503, 503}, threeMore, withoutGrant, 2, true, false},
			{"save failed between", []feedReply{503, usual, 503}, threeMore, refuseSave, 3, true, false},
			{"success between", []feedReply{503, usual, 503}, twoMore, nil, 2, false, true},
			{"no games between", []feedReply{503, noGames, 503}, twoMore, nil, 2, false, false},
		} {
			t.Run(provider+"/"+tc.name, func(t *testing.T) {
				m := dailyMembers(t, provider, tc.members...)
				if tc.changeSecond != nil {
					tc.changeSecond(t, m)
				}
				m.league.overrideFeed = func(w http.ResponseWriter) bool {
					i := len(m.league.feeds) - 1
					if i >= len(tc.feeds) || tc.feeds[i] == usual {
						return false
					}
					if tc.feeds[i] == noGames {
						answerNoGames(w)
						return true
					}
					w.WriteHeader(int(tc.feeds[i]))
					return true
				}
				m.logs.Reset()
				if err := m.run(t.Context()); err != nil {
					t.Fatal(err)
				}
				var run struct {
					Members, Failed int
					Stopped         string
					Healthy         bool
				}
				wantStop := ""
				if tc.stops {
					wantStop = "the backend isn't answering"
				}
				if err := json.Unmarshal([]byte(m.closing()), &run); err != nil || run.Members != len(tc.members)+1 || run.Failed != tc.failed || run.Stopped != wantStop || run.Healthy {
					t.Errorf("closing line: %s", m.closing())
				}
				if len(m.league.feeds) != len(tc.feeds) || m.hasGame() != tc.added || len(m.written(memberEmail)) != 0 {
					t.Errorf("got %d feed reads, game added %t", len(m.league.feeds), m.hasGame())
				}
				m.checkWarnings(t, provider, tc.failed)
			})
		}
	}
}

type interruptedBody struct {
	io.ReadCloser
	cancel context.CancelFunc
}

func (b interruptedBody) Read([]byte) (int, error) {
	b.cancel()
	return 0, context.Canceled
}

type interruptRead struct{ cancel context.CancelFunc }

func (i interruptRead) RoundTrip(r *http.Request) (*http.Response, error) {
	res, err := http.DefaultTransport.RoundTrip(r)
	if err == nil {
		res.Body = interruptedBody{res.Body, i.cancel}
	}
	return res, err
}

func TestDailySharedBackendFailure(t *testing.T) {
	for _, provider := range []string{"iCloud", "Google"} {
		for _, tc := range []struct {
			name   string
			status int
			cause  string
		}{
			{"no answer", 0, "the soccer backend request failed"},
			{"redirect", 302, "redirect: 302 Found"},
			{"unauthorized", 401, "refused the site's request: 401 Unauthorized"},
			{"forbidden", 403, "refused the site's request: 403 Forbidden"},
			{"out of time", 503, ""},
			{"out of time reading the body", 200, ""},
		} {
			t.Run(provider+"/"+tc.name, func(t *testing.T) {
				m := dailyMembers(t, provider, "second@example.test")
				m.league.follow = map[string]string{"111111": "311111"}
				ctx, cancel := context.WithCancel(t.Context())
				defer cancel()
				if tc.status == 200 {
					m.tool.Client = &http.Client{Transport: interruptRead{cancel}}
				}
				before := len(m.league.requests)
				m.league.overrideFeed = func(w http.ResponseWriter) bool {
					if tc.status == 200 {
						return false
					}
					if tc.status == 0 {
						panic(http.ErrAbortHandler)
					}
					if tc.status == 503 {
						cancel()
					}
					w.WriteHeader(tc.status)
					return true
				}
				m.logs.Reset()
				if err := m.run(ctx); err != nil {
					t.Fatal(err)
				}
				want := "the backend isn't answering"
				if tc.cause == "" {
					want = "out of time"
				} else if !strings.Contains(m.logs.String(), tc.cause) {
					t.Errorf("log omitted %q", tc.cause)
				}
				if line := m.closing(); !strings.Contains(line, `"failed":0,"skipped":0,"switched_off":0,"stopped":"`+want+`"`) || !strings.HasSuffix(line, `"healthy":false}`) {
					t.Errorf("closing line: %s", line)
				}
				m.league.mu.Lock()
				requests := slices.Clone(m.league.requests[before:])
				m.league.mu.Unlock()
				saved, err := m.store.GetSoccer(t.Context(), memberEmail)
				if err != nil || len(saved.Teams) != 1 || !slices.Equal(saved.Teams[0].TeamIDs, []string{"111111"}) || m.hasGame() {
					t.Error("the run wrote a follow or a game")
				}
				if !slices.Equal(requests, []string{"POST /feeds"}) {
					t.Errorf("got backend requests %v", requests)
				}
				m.checkWarnings(t, provider, 0)
			})
		}
		for name, setup := range map[string]func(*Tool){
			"not connected": func(tool *Tool) { tool.Backend = "" },
			"signing error": func(tool *Tool) {
				tool.Sign = func(*http.Request, []byte) error {
					return errors.New("signing for " + memberEmail + " at https://lobby.example/team/111111")
				}
			},
		} {
			t.Run(provider+"/"+name, func(t *testing.T) {
				m := dailyMembers(t, provider, "second@example.test")
				setup(m.tool)
				m.logs.Reset()
				if err := m.run(t.Context()); err != nil {
					t.Fatal(err)
				}
				if !strings.Contains(m.logs.String(), `"failed":0,"skipped":0,"switched_off":0,"stopped":"the backend isn't answering"`) || m.hasGame() || len(m.league.feeds) != 0 {
					t.Error("the run continued without a backend connection")
				}
				m.checkWarnings(t, provider, 0)
			})
		}
	}
}

func TestDailyConcurrentFollow(t *testing.T) {
	for _, provider := range []string{"iCloud", "Google"} {
		for _, tc := range []struct {
			name string
			ids  []string
			add  bool
		}{
			{"another provider followed", []string{"311111", "111111"}, true},
			{"Member chose another Team", []string{"222222", "111111"}, false},
		} {
			t.Run(provider+"/"+tc.name, func(t *testing.T) {
				m := dailyMembers(t, provider)
				m.league.follow = map[string]string{"111111": "311111"}
				ctx := t.Context()
				before, err := m.store.GetSoccer(ctx, memberEmail)
				if err != nil {
					t.Fatal(err)
				}
				edit := []store.RememberedTeam{{Name: "ROVERS", TeamIDs: tc.ids}}
				m.league.during = func() {
					if err := m.store.UpdateSoccerTeams(ctx, before, edit); err != nil {
						t.Errorf("competing save failed during the read: %v", err)
					}
				}
				if err := m.run(ctx); err != nil {
					t.Fatal(err)
				}
				after, err := m.store.GetSoccer(ctx, memberEmail)
				if err != nil || !reflect.DeepEqual(after.Teams, edit) || m.hasGame() != tc.add || (len(m.written(memberEmail)) > 0) != tc.add {
					t.Error("the run did not respect the concurrent save")
				}
				if !strings.HasSuffix(m.closing(), `"healthy":true}`) {
					t.Errorf("closing line: %s", m.closing())
				}
			})
		}
	}
}

func answerNoGames(w http.ResponseWriter) {
	_ = json.NewEncoder(w).Encode(map[string]any{"calendar": gameFile(), "teams": [][]string{{"111111"}}, "google_events": []any{}})
}

// The league knowing none of the Teams any more is no games, not a failure:
// nothing is written, and the run goes on to the next Member.
func TestDailyTakesTeamsTheLeagueForgotAsNoGames(t *testing.T) {
	const next = "second@example.test"
	for _, provider := range []string{"iCloud", "Google"} {
		m := dailyMembers(t, provider, next)
		m.league.overrideFeed = func(w http.ResponseWriter) bool {
			if len(m.league.feeds) != 1 {
				return false
			}
			answerNoGames(w)
			return true
		}
		m.runWithFeedsOnly(t, m.run)
		if len(m.written(memberEmail)) != 0 || !slices.Equal(m.written(next), uids("123456")) || len(m.league.feeds) != 2 {
			t.Errorf("%s: kept %v, then %v for the next Member", provider, m.written(memberEmail), m.written(next))
		}
		if line := m.closing(); !strings.Contains(line, `"members":2,"added":1,"already":0,"failed":0,"skipped":0,"switched_off":0,"stopped":""`) || !strings.HasSuffix(line, `"healthy":true}`) {
			t.Errorf("%s: closing line: %s", provider, line)
		}
	}
}

func TestDailyAddsOnlyGamesThatHaveNotStarted(t *testing.T) {
	for _, provider := range []string{"iCloud", "Google"} {
		for season, one := range map[string]struct {
			start string
			at    time.Time
		}{
			"winter": {usualStart, gameStart},
			"summer": {"20260715T191500", time.Date(2026, 7, 16, 1, 15, 0, 0, time.UTC)},
		} {
			for when, run := range map[string]struct {
				after time.Duration
				want  []string
			}{
				"before the start": {-time.Millisecond, uids("123456")},
				"at the start":     {0, uids("123456")},
				"after the start":  {time.Millisecond, nil},
			} {
				t.Run(provider+"/"+season+"/"+when, func(t *testing.T) {
					m := dailyMembers(t, provider)
					googleGames(t, m.memberSite, game{id: "123456", start: one.start})
					runsAt(t, one.at.Add(run.after))
					m.runWithFeedsOnly(t, m.run)
					if got := m.written(memberEmail); !slices.Equal(got, run.want) || m.hasGame() != (run.want != nil) {
						t.Errorf("kept %v, want %v; the calendar holds %q", got, run.want, m.copied())
					}
					if line := m.closing(); !strings.HasSuffix(line, `"healthy":true}`) {
						t.Errorf("closing line: %s", line)
					}
				})
			}
		}
	}
}

func TestDailyUsesOneCutoffForAllMembers(t *testing.T) {
	const next = "second@example.test"
	for _, provider := range []string{"iCloud", "Google"} {
		m := dailyMembers(t, provider, next)
		now := gameStart
		setDailyClock(t, func() time.Time {
			cutoff := now
			now = now.Add(time.Second)
			return cutoff
		})
		m.runWithFeedsOnly(t, m.run)
		if !slices.Equal(m.written(memberEmail), uids("123456")) || !slices.Equal(m.written(next), uids("123456")) {
			t.Errorf("%s: kept %v, then %v for the next Member", provider, m.written(memberEmail), m.written(next))
		}
	}
}

func TestDailyMovesACopiedGameToATimeBeforeTheRun(t *testing.T) {
	for provider, start := range map[string]string{"iCloud": "DTSTART;TZID=America/Denver:20261119T180000", "Google": `"dateTime":"2026-11-19T18:00:00-07:00"`} {
		t.Run(provider, func(t *testing.T) {
			m := dailyMembers(t, provider)
			m.runWithFeedsOnly(t, m.run)
			earlier := game{id: "123456", start: "20261119T180000", field: "Field 1"}
			googleGames(t, m.memberSite, earlier, game{id: "456789", start: "20261119T180000"})
			m.runWithFeedsOnly(t, m.run)
			want := map[string]store.GameTime{uid("123456"): earlier.at()}
			if got := m.kept(memberEmail); !slices.Equal(got.written, uids("123456")) || !maps.Equal(got.times, want) || !strings.Contains(m.copied(), start) {
				t.Errorf("kept %+v, the calendar holds %s", got, m.copied())
			}
			if line := m.closing(); !strings.Contains(line, `"added":0,"already":0,"failed":0,"skipped":0,"switched_off":0,"stopped":"","moved":1,"missing":0,"emailed":1,`) {
				t.Errorf("closing line: %s", line)
			}
			if len(m.mail.sent) != 1 || !strings.Contains(m.mail.sent[0].Body, "  Was: Sat, Nov 21 at 7:15 PM, Field 3\n  Now: Thu, Nov 19 at 6:00 PM, Field 1\n") {
				t.Fatalf("emails sent: %+v", m.mail.sent)
			}

			m.runWithFeedsOnly(t, m.run)
			if got := m.kept(memberEmail); !maps.Equal(got.times, want) || m.mail.tried != 1 || !strings.Contains(m.closing(), `"moved":0,"missing":0,"emailed":0,`) {
				t.Errorf("the next run kept %+v and tried %d emails, closing line: %s", got, m.mail.tried-1, m.closing())
			}
		})
	}
}

// postsTheMost is the most the league has for a Member at the limit: 158 games
// for 20 Team IDs, as measured on 2026-12-25 (#343), and a Session-over notice
// for each. It answers their UIDs.
func (m *memberSite) postsTheMost(t *testing.T) []string {
	t.Helper()
	games := make([]game, 158)
	for i, id := range idsFrom(500001, len(games)) {
		games[i] = game{id: id}
	}
	googleGames(t, m, games...)
	written := uids(idsFrom(500001, len(games))...)
	var notices strings.Builder
	for _, rt := range atTheLimit() {
		for _, id := range rt.TeamIDs {
			notice := "session-over-" + id + "@soccer.craigdevjohnson.com"
			written = append(written, notice)
			notices.WriteString("BEGIN:VEVENT\r\nUID:" + notice + "\r\nSUMMARY:" + rt.Name + ": this Session is over\r\nDTSTART;VALUE=DATE:20261220\r\nDTEND;VALUE=DATE:20261221\r\nEND:VEVENT\r\n")
		}
	}
	m.league.feed = strings.Replace(m.league.feed, "END:VCALENDAR", notices.String()+"END:VCALENDAR", 1)
	return written
}

// checkTheMost checks a run over a Member at the limit and then another: every
// game and notice kept for both, and one feed asked for all 20 Team IDs.
func (m *memberSite) checkTheMost(t *testing.T, want, first, second []string) {
	t.Helper()
	if !slices.Equal(first, want) || !slices.Equal(second, want) {
		t.Errorf("kept %d for the Member at the limit and %d for the next, want %d for each", len(first), len(second), len(want))
	}
	var asked [][]string
	for _, rt := range atTheLimit() {
		asked = append(asked, rt.TeamIDs)
	}
	ids, _ := json.Marshal(asked)
	if len(m.league.feeds) != 2 || !strings.HasPrefix(m.league.feeds[0], `{"teams":`+string(ids)) || !strings.HasPrefix(m.league.feeds[1], `{"teams":[["111111"]]`) {
		t.Errorf("the backend was sent %q", m.league.feeds)
	}
	if line := m.closing(); !strings.Contains(line, `"members":2,"added":178,"already":178,"failed":0,"skipped":0,"switched_off":0,"stopped":""`) || !strings.HasSuffix(line, `"healthy":true}`) {
		t.Errorf("closing line: %s", line)
	}
}

// Ten Remembered teams with 20 Team IDs get through a run, which goes on to
// the next Member. Both write to one calendar here, so the second finds the
// games there already.
func TestDailyUpdatesAMemberAtTheLimitAndTheNext(t *testing.T) {
	m, f := newDailySite(t)
	m.another(t)
	_ = m.store.PutSoccer(t.Context(), store.Soccer{Email: memberEmail, Teams: atTheLimit()})
	want := m.postsTheMost(t)
	c := m.run(t)
	next, err := m.store.GetICloud(t.Context(), "zoe@example.com")
	if err != nil || len(f.events["family"]) != len(want) {
		t.Fatalf("iCloud holds %d events, want %d (%v)", len(f.events["family"]), len(want), err)
	}
	m.checkTheMost(t, want, c.Written, next.Written)
}

// A run that is out of time stops, still keeps the games it added, and ends
// successfully.
func TestDailyOutOfTimeKeepsWhatItAdded(t *testing.T) {
	m, f := newDailySite(t)
	m.tool.Store = unhurried{m.store}
	m.posts("101", "102", "103")
	ctx, cancel := context.WithCancel(context.Background())
	f.refuses = map[string]int{"game-102@soccer.craigdevjohnson.com.ics": http.StatusForbidden}
	f.onRefuse = cancel
	if err := m.tool.DailyICloud(ctx); err != nil {
		t.Fatalf("the daily update failed: %v", err)
	}
	c, _ := m.store.GetICloud(context.Background(), memberEmail)
	if !slices.Equal(c.Written, uids("101")) || len(f.events["family"]) != 1 || !strings.Contains(m.logs.String(), `"stopped":"out of time"`) {
		t.Fatalf("kept %v, iCloud holds %q, logs:\n%s", c.Written, f.events, m.logs)
	}
}

// unhurried is a store that, like DynamoDB, saves nothing once the context
// it is given is done.
type unhurried struct{ *store.Memory }

func (u unhurried) UpdateICloudDaily(ctx context.Context, c store.ICloud) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	return u.Memory.UpdateICloudDaily(ctx, c)
}

func (u unhurried) ClearICloudDailyStopped(ctx context.Context, c store.ICloud) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	return u.Memory.ClearICloudDailyStopped(ctx, c)
}

// Where Add to iCloud Calendar isn't set up, a run does nothing and ends
// successfully.
func TestDailyWhereICloudIsNotSetUp(t *testing.T) {
	m := newMemberSite(t)
	if err := m.tool.DailyICloud(context.Background()); err != nil || len(m.league.feeds) != 0 {
		t.Fatalf("%v, %d calls to the backend", err, len(m.league.feeds))
	}
}

// The log carries counts and errors only: no Member's address, Apple
// Account, calendar address or UID, whatever happened.
func TestDailyLogsCountsOnly(t *testing.T) {
	m, f := newDailySite(t)
	m.posts("101", "102")
	// Apple refuses one game on its own: logged with its error, tried again
	// tomorrow.
	f.refuses = map[string]int{"game-102@soccer.craigdevjohnson.com.ics": http.StatusForbidden}
	if c := m.run(t); !slices.Equal(c.Written, uids("101")) {
		t.Fatalf("kept %v", c.Written)
	}
	m.league.status = http.StatusServiceUnavailable
	m.run(t)
	m.league.status, f.revoked = 0, true
	m.run(t)
	logs := m.logs.String()
	for _, want := range []string{
		`"msg":"soccer: daily iCloud update","members":1,"added":1,"already":0,"failed":1,"skipped":0,"switched_off":0,"stopped":"","moved":0,"missing":0,"emailed":0,"notified":0,"email_failed":0,"healthy":false}`,
		`"err":"icloud: status 403"`,
		`"err":"the backend answered 503 Service Unavailable"`,
		`"switched_off":1`,
	} {
		if !strings.Contains(logs, want) {
			t.Errorf("logs lack %s", want)
		}
	}
	for _, never := range []string{"@", "/123/", "game-10", applePassword} {
		if strings.Contains(logs, never) {
			t.Errorf("logs hold %q", never)
		}
	}
	if t.Failed() {
		t.Logf("logs:\n%s", logs)
	}
}

// A game the feed's calendar no longer holds, as when its Team left My
// calendar, is dropped from the list, which so stays small. That alone
// needs no call to Apple.
func TestDailyDropsGamesTheFeedNoLongerHolds(t *testing.T) {
	m, f := newDailySite(t)
	m.posts("101", "102")
	m.run(t)
	m.posts("102")
	f.calls = 0
	if c := m.run(t); !slices.Equal(c.Written, uids("102")) || f.calls != 0 || len(f.events["family"]) != 2 {
		t.Fatalf("kept %v, iCloud holds %q after %d calls", c.Written, f.events, f.calls)
	}
}

// counting is a store that counts the daily update's saves.
type counting struct {
	*store.Memory
	saves int
}

func (c *counting) UpdateICloudDaily(ctx context.Context, i store.ICloud) error {
	c.saves++
	return c.Memory.UpdateICloudDaily(ctx, i)
}

// moves is what Apple gets for each moved game that is in the calendar: the
// question whether it holds the game, then the game.
func moves(ids ...string) []string {
	var out []string
	for _, id := range ids {
		out = append(out, "ask "+icsOf(id), "write "+icsOf(id))
	}
	return out
}

// A game the league moves is replaced whole in the calendar, once Apple has
// said the calendar holds it, its new start and field are kept, and the
// Member is emailed what changed, once. The next run does nothing.
func TestDailyMovesAGameTheLeagueMoved(t *testing.T) {
	m, f := newDailySite(t)
	m.posts("101", "102")
	m.run(t)
	// What the Member changed on the game in iCloud is replaced with it.
	f.events["family"][icsOf("101")] += "the Member's own notes"
	runsAt(t, dayAfter.AddDate(0, 0, 1))
	m.lists(moved101, game{id: "102"})
	saves := &counting{Memory: m.store}
	m.tool.Store = saves
	f.asked()

	c := m.run(t)
	// Apple was asked for the calendars and whether it holds the game, then
	// sent the one game.
	if f.calls != 3 || !slices.Equal(f.puts, moves("101")) {
		t.Fatalf("Apple got %d calls, PUTs %q", f.calls, f.puts)
	}
	if one := f.events["family"][icsOf("101")]; !strings.Contains(one, "DTSTART;TZID=America/Denver:20261122T183000") || !strings.Contains(one, "SUMMARY:game 101 - Field 1") || strings.Contains(one, "the Member's own notes") || len(f.events["family"]) != 2 {
		t.Fatalf("iCloud holds %q", f.events)
	}
	if !c.Daily || !slices.Equal(c.Written, uids("101", "102")) || !maps.Equal(c.Times, map[string]store.GameTime{uid("101"): moved101.at(), uid("102"): usualTime}) || saves.saves != 1 {
		t.Fatalf("kept %+v after %d saves", c, saves.saves)
	}
	want := invite.Email{To: memberEmail, Subject: "A soccer game moved", Body: "The league moved a game that is in your iCloud calendar, so The Lobby moved it there too.\n" +
		"\n" +
		"game 101\n" +
		"  Was: Sat, Nov 21 at 7:15 PM, Field 3\n" +
		"  Now: Sun, Nov 22 at 6:30 PM, Field 1\n" +
		"\n" +
		"Anything you changed on a moved game in iCloud, such as notes or alerts, was replaced.\n" +
		"\n" + stopLine}
	if len(m.mail.sent) != 1 || m.mail.sent[0] != want {
		t.Fatalf("emails sent: %+v\nwant one: %+v", m.mail.sent, want)
	}
	if !strings.Contains(m.logs.String(), `"added":0,"already":0,"failed":0,"skipped":0,"switched_off":0,"stopped":"","moved":1,"missing":0,"emailed":1,"notified":0,"email_failed":0,"healthy":true}`) {
		t.Fatalf("logs:\n%s", m.logs)
	}

	f.asked()
	if c := m.run(t); f.calls != 0 || len(m.mail.sent) != 1 || saves.saves != 1 || c.Times[uid("101")] != moved101.at() {
		t.Fatalf("the next run: %d calls to Apple, %d emails, %d saves, kept %+v", f.calls, len(m.mail.sent), saves.saves, c)
	}
}

// A game moved to another field at the same time has moved. A game whose
// title alone changed has not.
func TestDailyCountsAChangeOfFieldAlone(t *testing.T) {
	m, f := newDailySite(t)
	m.run(t)
	runsAt(t, dayAfter)
	m.lists(game{id: "101", field: "Field 1"})
	f.asked()
	c := m.run(t)
	if !slices.Equal(f.puts, moves("101")) || c.Times[uid("101")] != (store.GameTime{Start: usualStart, Field: "Field 1"}) {
		t.Fatalf("PUTs %q, kept %+v", f.puts, c.Times)
	}
	if len(m.mail.sent) != 1 || !strings.Contains(m.mail.sent[0].Body, "game 101\n  Was: Sat, Nov 21 at 7:15 PM, Field 3\n  Now: Sat, Nov 21 at 7:15 PM, Field 1\n") {
		t.Fatalf("emails sent: %+v", m.mail.sent)
	}

	m.league.feed = strings.Replace(m.league.feed, "SUMMARY:game 101", "SUMMARY:OWLS vs ROVERS", 1)
	f.asked()
	if m.run(t); f.calls != 0 || len(m.mail.sent) != 1 {
		t.Fatalf("a new title alone: %d calls to Apple, %d emails", f.calls, len(m.mail.sent))
	}
}

// A game written before times were kept has none to compare: the league's
// start and field are noted and saved, Apple isn't asked about the game and
// nobody is emailed, even if the league had moved it meanwhile. A later move
// is acted on.
func TestDailyOnlyNotesAGameWrittenBeforeTimesWereKept(t *testing.T) {
	m, f := newDailySite(t)
	ctx := context.Background()
	m.posts("101", "102")
	m.run(t)
	// The connection as it was kept before: the list, and no times.
	before, _ := m.store.GetICloud(ctx, memberEmail)
	before.Times = nil
	_ = m.store.PutICloud(ctx, before)
	m.lists(moved101, game{id: "102"})
	f.asked()

	c := m.run(t)
	if f.calls != 0 || len(m.mail.sent) != 0 {
		t.Fatalf("the first run: %d calls to Apple, %d emails", f.calls, len(m.mail.sent))
	}
	if !slices.Equal(c.Written, uids("101", "102")) || !maps.Equal(c.Times, map[string]store.GameTime{uid("101"): moved101.at(), uid("102"): usualTime}) {
		t.Fatalf("the first run kept %+v", c)
	}
	if !strings.Contains(f.events["family"][icsOf("101")], usualStart) {
		t.Fatalf("the game was rewritten: %q", f.events["family"][icsOf("101")])
	}

	again := game{id: "101", start: "20261123T200000", field: "Field 2"}
	m.lists(again, game{id: "102"})
	c = m.run(t)
	if !slices.Equal(f.puts, moves("101")) || c.Times[uid("101")] != again.at() || !strings.Contains(f.events["family"][icsOf("101")], "20261123T200000") {
		t.Fatalf("a later move: PUTs %q, kept %+v", f.puts, c.Times)
	}
	if len(m.mail.sent) != 1 || !strings.Contains(m.mail.sent[0].Body, "game 101\n  Was: Sun, Nov 22 at 6:30 PM, Field 1\n  Now: Mon, Nov 23 at 8:00 PM, Field 2\n") {
		t.Fatalf("emails sent: %+v", m.mail.sent)
	}
}

// A moved game that isn't in the calendar, because the Member deleted it,
// is not put back: Apple says the calendar doesn't hold it, so it is never
// sent. The email says the game wasn't found, and the new time is kept, so
// the move isn't acted on again.
func TestDailyLeavesOutAMovedGameThatIsNotInTheCalendar(t *testing.T) {
	m, f := newDailySite(t)
	m.run(t)
	delete(f.events["family"], icsOf("101"))
	m.lists(moved101)
	f.asked()

	c := m.run(t)
	if f.calls != 2 || !slices.Equal(f.puts, []string{"ask " + icsOf("101")}) || len(f.events["family"]) != 0 {
		t.Fatalf("Apple got %d calls, PUTs %q, and holds %q", f.calls, f.puts, f.events)
	}
	if !slices.Equal(c.Written, uids("101")) || c.Times[uid("101")] != moved101.at() {
		t.Fatalf("kept %+v", c)
	}
	want := invite.Email{To: memberEmail, Subject: "A soccer game moved", Body: "The league moved a game, but it wasn't found in your iCloud calendar, so nothing was changed there:\n" +
		"\n" +
		"game 101\n" +
		"  Was: Sat, Nov 21 at 7:15 PM, Field 3\n" +
		"  Now: Sun, Nov 22 at 6:30 PM, Field 1\n" +
		"\n" + stopLine}
	if len(m.mail.sent) != 1 || m.mail.sent[0] != want {
		t.Fatalf("emails sent: %+v\nwant one: %+v", m.mail.sent, want)
	}
	// The log says how Apple said the game isn't there, and nothing of the
	// game.
	if logs := m.logs.String(); !strings.Contains(logs, `"stopped":"","moved":0,"missing":1,"emailed":1,"notified":0,"email_failed":0,"healthy":true}`) ||
		!strings.Contains(logs, `"msg":"soccer: daily iCloud update: a moved game isn't in the calendar","apple":"404"}`) {
		t.Fatalf("logs:\n%s", m.logs)
	}

	f.asked()
	if m.run(t); f.calls != 0 || len(m.mail.sent) != 1 || len(f.events["family"]) != 0 {
		t.Fatalf("the next run: %d calls to Apple, %d emails, iCloud holds %q", f.calls, len(m.mail.sent), f.events)
	}
}

// One email carries both: the game that was moved, and the one that wasn't
// found.
func TestDailySendsOneEmailForAMembersMoves(t *testing.T) {
	m, f := newDailySite(t)
	m.posts("101", "102")
	m.run(t)
	delete(f.events["family"], icsOf("102"))
	m.lists(moved101, game{id: "102", start: "20261128T181500"})
	m.run(t)
	if len(m.mail.sent) != 1 {
		t.Fatalf("emails sent: %+v", m.mail.sent)
	}
	want := "The league moved a game that is in your iCloud calendar, so The Lobby moved it there too.\n" +
		"\n" +
		"game 101\n" +
		"  Was: Sat, Nov 21 at 7:15 PM, Field 3\n" +
		"  Now: Sun, Nov 22 at 6:30 PM, Field 1\n" +
		"\n" +
		"This game moved too, but it wasn't found in your iCloud calendar, so nothing was changed there:\n" +
		"\n" +
		"game 102\n" +
		"  Was: Sat, Nov 21 at 7:15 PM, Field 3\n" +
		"  Now: Sat, Nov 28 at 6:15 PM, Field 3\n" +
		"\n" +
		"Anything you changed on a moved game in iCloud, such as notes or alerts, was replaced.\n" +
		"\n" + stopLine
	if got := m.mail.sent[0].Body; got != want {
		t.Fatalf("body:\n%s\nwant:\n%s", got, want)
	}
	if !strings.Contains(m.logs.String(), `"moved":1,"missing":1,"emailed":1,"notified":0,"email_failed":0,"healthy":true}`) {
		t.Fatalf("logs:\n%s", m.logs)
	}
}

// A Session-over notice is never compared: when its day and its sentence
// change, Apple isn't asked, nobody is emailed and no time is kept for it.
func TestDailyNeverComparesASessionOverNotice(t *testing.T) {
	m, f := newDailySite(t)
	const notice = "session-over-111111@soccer.craigdevjohnson.com"
	with := func(day, sentence string) string {
		return strings.Replace(gameFile("101"), "END:VCALENDAR", "BEGIN:VEVENT\r\nUID:"+notice+"\r\nSUMMARY:ROVERS: this Session is over\r\n"+
			"DTSTART;VALUE=DATE:"+day+"\r\nDTEND;VALUE=DATE:20991231\r\nDESCRIPTION:"+sentence+"\r\nEND:VEVENT\r\nEND:VCALENDAR", 1)
	}
	m.league.feed = with("20261220", "ROVERS has played its last game of this Session.")
	c := m.run(t)
	if !slices.Equal(c.Written, append(uids("101"), notice)) || !maps.Equal(c.Times, map[string]store.GameTime{uid("101"): usualTime}) || !strings.Contains(f.events["family"][notice+".ics"], "DTSTART;VALUE=DATE:20261220") {
		t.Fatalf("kept %+v, iCloud holds %q", c, f.events)
	}

	m.league.feed = with("20261227", "ROVERS plays no more games this Session.")
	f.asked()
	c = m.run(t)
	if f.calls != 0 || len(m.mail.sent) != 0 {
		t.Fatalf("the notice's day changed: %d calls to Apple, %d emails", f.calls, len(m.mail.sent))
	}
	if !maps.Equal(c.Times, map[string]store.GameTime{uid("101"): usualTime}) || !strings.Contains(f.events["family"][notice+".ics"], "DTSTART;VALUE=DATE:20261220") {
		t.Fatalf("kept %+v, iCloud holds %q", c.Times, f.events)
	}
}

// A day with nothing new and nothing moved: Apple isn't called, nothing is
// saved and nothing is sent.
func TestDailyDoesNothingOnAQuietDay(t *testing.T) {
	m, f := newDailySite(t)
	m.posts("101", "102")
	before := m.run(t)
	saves := &counting{Memory: m.store}
	m.tool.Store = saves
	f.asked()
	c := m.run(t)
	if f.calls != 0 || saves.saves != 0 || m.mail.tried != 0 {
		t.Fatalf("%d calls to Apple, %d saves, %d emails", f.calls, saves.saves, m.mail.tried)
	}
	if !slices.Equal(c.Written, before.Written) || !maps.Equal(c.Times, before.Times) || len(c.Times) != 2 {
		t.Fatalf("kept %+v, before %+v", c, before)
	}
	if !strings.Contains(m.logs.String(), `"members":1,"added":0,"already":0,"failed":0,"skipped":0,"switched_off":0,"stopped":"","moved":0,"missing":0,"emailed":0,"notified":0,"email_failed":0,"healthy":true}`) {
		t.Fatalf("logs:\n%s", m.logs)
	}
}

// New games and a moved game for one Member: their calendars are listed
// once, the new game is added and the moved one replaced.
func TestDailyListsTheCalendarsOnceForNewAndMovedGames(t *testing.T) {
	m, f := newDailySite(t)
	m.run(t)
	m.lists(moved101, game{id: "103"})
	f.asked()
	c := m.run(t)
	if f.calls != 4 || !slices.Equal(f.puts, append([]string{"create " + icsOf("103")}, moves("101")...)) {
		t.Fatalf("Apple got %d calls, PUTs %q", f.calls, f.puts)
	}
	if !slices.Equal(c.Written, uids("101", "103")) || !maps.Equal(c.Times, map[string]store.GameTime{uid("101"): moved101.at(), uid("103"): usualTime}) || len(m.mail.sent) != 1 {
		t.Fatalf("kept %+v, %d emails", c, len(m.mail.sent))
	}
	if !strings.Contains(m.logs.String(), `"added":1,"already":0,"failed":0,"skipped":0,"switched_off":0,"stopped":"","moved":1,"missing":0,"emailed":1,"notified":0,"email_failed":0,"healthy":true}`) {
		t.Fatalf("logs:\n%s", m.logs)
	}
}

// refusing is a store whose save for the daily update answers err.
type refusing struct {
	*store.Memory
	err error
}

func (r refusing) UpdateICloudDaily(context.Context, store.ICloud) error { return r.err }

// A save the store refuses, because the Member changed their connection
// meanwhile or the table failed, sends no email: the old time is still
// kept, so the next run sees the same move, and an email now would be sent
// again then.
func TestDailySendsNoEmailWhenTheSaveIsRefused(t *testing.T) {
	for name, refusal := range map[string]error{"the connection changed": store.ErrNotFound, "the table failed": errors.New("update icloud: throttled")} {
		m, f := newDailySite(t)
		m.run(t)
		m.lists(moved101)
		m.tool.Store = refusing{m.store, refusal}
		f.asked()
		c := m.run(t)
		if !slices.Equal(f.puts, moves("101")) || m.mail.tried != 0 || c.Times[uid("101")] != usualTime {
			t.Fatalf("%s: PUTs %q, %d emails, kept %+v", name, f.puts, m.mail.tried, c.Times)
		}
		if !strings.Contains(m.logs.String(), `"moved":1,"missing":0,"emailed":0,"notified":0,"email_failed":0,"healthy":true}`) {
			t.Fatalf("%s: logs:\n%s", name, m.logs)
		}
		// The next run makes the move again, keeps it and emails once.
		m.tool.Store = m.store
		if c := m.run(t); len(m.mail.sent) != 1 || c.Times[uid("101")] != moved101.at() {
			t.Fatalf("%s: the next run sent %d emails and kept %+v", name, len(m.mail.sent), c.Times)
		}
	}
}

// Where the site sends no email, a moved game is still moved and its new
// time kept.
func TestDailyMovesGamesWhereTheSiteSendsNoEmail(t *testing.T) {
	m, f := newDailySite(t)
	m.run(t)
	m.tool.Email = nil
	m.lists(moved101)
	f.asked()
	c := m.run(t)
	if !slices.Equal(f.puts, moves("101")) || !strings.Contains(f.events["family"][icsOf("101")], "20261122T183000") || c.Times[uid("101")] != moved101.at() {
		t.Fatalf("PUTs %q, iCloud holds %q, kept %+v", f.puts, f.events, c.Times)
	}
	if m.mail.tried != 0 || !strings.Contains(m.logs.String(), `"moved":1,"missing":0,"emailed":0,"notified":0,"email_failed":0,"healthy":true}`) {
		t.Fatalf("%d emails tried, logs:\n%s", m.mail.tried, m.logs)
	}
	f.asked()
	if m.run(t); f.calls != 0 {
		t.Fatalf("the next run called Apple %d times", f.calls)
	}
}

// An email that doesn't send is logged by the sender's own error, its stage
// and the server's reply code, with no address, UID, title or link, and is
// not tried again: the move is kept.
func TestDailyLogsAFailedEmailWithoutTheMember(t *testing.T) {
	m, f := newDailySite(t)
	m.run(t)
	m.mail.err = &invite.Error{Stage: "rcpt", Code: 550}
	m.lists(moved101)
	f.asked()
	c := m.run(t)
	if !slices.Equal(f.puts, moves("101")) || c.Times[uid("101")] != moved101.at() || m.mail.tried != 1 || len(m.mail.sent) != 0 {
		t.Fatalf("PUTs %q, kept %+v, %d emails tried", f.puts, c.Times, m.mail.tried)
	}
	logs := m.logs.String()
	for _, want := range []string{`"msg":"soccer: daily iCloud update: the email about moved games wasn't sent","err":"email: rcpt: 550"`, `"moved":1,"missing":0,"emailed":0,"notified":0,"email_failed":1,"healthy":false}`} {
		if !strings.Contains(logs, want) {
			t.Errorf("logs lack %s", want)
		}
	}
	for _, never := range []string{"@", "game-10", "game 101", "/123/", "lobby.example", applePassword} {
		if strings.Contains(logs, never) {
			t.Errorf("logs hold %q", never)
		}
	}
	if t.Failed() {
		t.Logf("logs:\n%s", logs)
	}
	m.mail.err = nil
	f.asked()
	if m.run(t); f.calls != 0 || m.mail.tried != 1 {
		t.Fatalf("the next run: %d calls to Apple, %d emails tried", f.calls, m.mail.tried)
	}
}

// The email is sent inside the run's own time, not time of its own: once
// the run's context ends, so does the one the sender was given.
func TestDailySendsTheEmailInsideTheRunsTime(t *testing.T) {
	m, _ := newDailySite(t)
	m.run(t)
	m.lists(moved101)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	var left time.Duration
	var ended error
	m.mail.during = func(sending context.Context) {
		if end, ok := sending.Deadline(); ok {
			left = time.Until(end)
		}
		cancel()
		ended = sending.Err()
	}
	if err := m.tool.DailyICloud(ctx); err != nil {
		t.Fatalf("the daily update failed: %v", err)
	}
	if m.mail.tried != 1 || left <= dailyMoves || left > dailyBudget || ended == nil {
		t.Fatalf("%d emails tried with %v left; after the run's context ended the sender's read %v", m.mail.tried, left, ended)
	}
}

// With less of the run left than a Member's moves and their email need, the
// moves wait for the next run, their kept times unchanged. New games are
// still added.
func TestDailyLeavesMovesForTheNextRunWhenTimeIsShort(t *testing.T) {
	m, f := newDailySite(t)
	m.run(t)
	m.lists(moved101, game{id: "103"})
	f.asked()
	short, cancel := context.WithTimeout(context.Background(), dailyMoves-time.Second)
	defer cancel()
	if err := m.tool.DailyICloud(short); err != nil {
		t.Fatalf("the daily update failed: %v", err)
	}
	c, _ := m.store.GetICloud(context.Background(), memberEmail)
	if !slices.Equal(f.puts, []string{"create " + icsOf("103")}) || !strings.Contains(f.events["family"][icsOf("101")], usualStart) {
		t.Fatalf("PUTs %q, iCloud holds %q", f.puts, f.events)
	}
	if !slices.Equal(c.Written, uids("101", "103")) || !maps.Equal(c.Times, map[string]store.GameTime{uid("101"): usualTime, uid("103"): usualTime}) || m.mail.tried != 0 {
		t.Fatalf("kept %+v, %d emails tried", c, m.mail.tried)
	}
	if !strings.Contains(m.logs.String(), `"added":1,"already":0,"failed":0,"skipped":0,"switched_off":0,"stopped":"","moved":0,"missing":0,"emailed":0,"notified":0,"email_failed":0,"healthy":true}`) {
		t.Fatalf("logs:\n%s", m.logs)
	}

	// With only a moved game and too little time, Apple isn't called at all.
	f.asked()
	short, cancel = context.WithTimeout(context.Background(), dailyMoves-time.Second)
	defer cancel()
	if _ = m.tool.DailyICloud(short); f.calls != 0 {
		t.Fatalf("time is short and nothing is new: %d calls to Apple", f.calls)
	}

	// The next run, with its whole time, makes the move.
	if c := m.run(t); !slices.Equal(f.puts, moves("101")) || c.Times[uid("101")] != moved101.at() || len(m.mail.sent) != 1 {
		t.Fatalf("the next run: PUTs %q, kept %+v, %d emails", f.puts, c.Times, len(m.mail.sent))
	}
}

// The time left is looked at again once a Member's new games are added,
// since adding them takes some of it: here adding one game leaves less than
// the moves need, so the move waits for the next run.
func TestDailyLooksAtTheTimeLeftAgainAfterAdding(t *testing.T) {
	m, f := newDailySite(t)
	m.run(t)
	m.lists(moved101, game{id: "103"})
	f.asked()
	f.slow = 400 * time.Millisecond
	// Enough time for the moves as the Member is started, and too little
	// once the new game is added.
	ctx, cancel := context.WithTimeout(context.Background(), dailyMoves+250*time.Millisecond)
	defer cancel()
	if err := m.tool.DailyICloud(ctx); err != nil {
		t.Fatalf("the daily update failed: %v", err)
	}
	c, _ := m.store.GetICloud(context.Background(), memberEmail)
	if !slices.Equal(f.puts, []string{"create " + icsOf("103")}) || !maps.Equal(c.Times, map[string]store.GameTime{uid("101"): usualTime, uid("103"): usualTime}) || m.mail.tried != 0 {
		t.Fatalf("PUTs %q, kept %+v, %d emails tried", f.puts, c.Times, m.mail.tried)
	}
}

// Apple refusing the password during a move turns the switch off, as on an
// add. The game moved before it is kept and emailed, and a second email says
// that the update stopped; the game refused keeps its old time.
func TestDailyTurnsTheSwitchOffWhenAMoveIsRefusedThePassword(t *testing.T) {
	m, f := newDailySite(t)
	m.posts("101", "102")
	before := m.run(t)
	m.lists(moved101, game{id: "102", field: "Field 2"})
	f.refuses = map[string]int{icsOf("102"): http.StatusUnauthorized}
	f.asked()
	c := m.run(t)
	if c.Daily || c.Password != before.Password || c.CalendarID != before.CalendarID || !slices.Equal(c.Written, uids("101", "102")) {
		t.Fatalf("kept %+v", c)
	}
	if !slices.Equal(f.puts, moves("101", "102")) || !maps.Equal(c.Times, map[string]store.GameTime{uid("101"): moved101.at(), uid("102"): usualTime}) {
		t.Fatalf("PUTs %q, kept %+v", f.puts, c.Times)
	}
	if len(m.mail.sent) != 2 || !strings.Contains(m.mail.sent[0].Body, "game 101\n") || strings.Contains(m.mail.sent[0].Body, "game 102") || m.mail.sent[1].Subject != stopSubject {
		t.Fatalf("emails sent: %+v", m.mail.sent)
	}
	if !strings.Contains(m.logs.String(), `"switched_off":1,"stopped":"","moved":1,"missing":0,"emailed":1,"notified":1,"email_failed":0,"healthy":true}`) {
		t.Fatalf("logs:\n%s", m.logs)
	}
	f.asked()
	if m.run(t); f.calls != 0 {
		t.Fatalf("switched off, and Apple was called %d times", f.calls)
	}

	// Refused on the only moved game: the switch goes off, and the one email
	// says so, since nothing moved.
	m, f = newDailySite(t)
	m.run(t)
	m.lists(moved101)
	f.refuses = map[string]int{icsOf("101"): http.StatusUnauthorized}
	if c := m.run(t); c.Daily || c.Times[uid("101")] != usualTime || m.mail.tried != 1 || m.mail.sent[0].Subject != stopSubject {
		t.Fatalf("the only move refused: kept %+v, %d emails tried", c, m.mail.tried)
	}
}

// Apple refusing one moved game on its own counts as failed and keeps the
// game's old time, so tomorrow's run tries again. Apple saying slow down
// during a move stops the run, and the next Member isn't started.
func TestDailyTriesAMoveAppleRefusedAgain(t *testing.T) {
	m, f := newDailySite(t)
	m.another(t)
	m.posts("101", "102")
	m.run(t)
	m.lists(moved101, game{id: "102", field: "Field 2"})
	f.refuses = map[string]int{icsOf("101"): http.StatusForbidden}
	feeds := len(m.league.feeds)
	f.asked()
	c := m.run(t)
	if !maps.Equal(c.Times, map[string]store.GameTime{uid("101"): usualTime, uid("102"): {Start: usualStart, Field: "Field 2"}}) || len(m.league.feeds) != feeds+2 {
		t.Fatalf("kept %+v, %d Members started", c.Times, len(m.league.feeds)-feeds)
	}
	// Each Member's game 102 moved; game 101 failed for both.
	if !strings.Contains(m.logs.String(), `"members":2,"added":0,"already":0,"failed":2,"skipped":0,"switched_off":0,"stopped":"","moved":2,"missing":0,"emailed":2,"notified":0,"email_failed":0,"healthy":false}`) || !strings.Contains(m.logs.String(), `"msg":"soccer: daily iCloud update: move a game","err":"icloud: status 403"`) {
		t.Fatalf("logs:\n%s", m.logs)
	}
	if len(m.mail.sent) != 2 || strings.Contains(m.mail.sent[0].Body, "game 101") || !strings.Contains(m.mail.sent[0].Body, "game 102\n") {
		t.Fatalf("emails sent: %+v", m.mail.sent)
	}

	f.refuses = map[string]int{icsOf("101"): http.StatusTooManyRequests}
	feeds = len(m.league.feeds)
	f.asked()
	c = m.run(t)
	if !slices.Equal(f.puts, moves("101")) || c.Times[uid("101")] != usualTime || !c.Daily || len(m.league.feeds) != feeds+1 || len(m.mail.sent) != 2 {
		t.Fatalf("slow down: PUTs %q, kept %+v, %d Members started, %d emails", f.puts, c, len(m.league.feeds)-feeds, len(m.mail.sent))
	}
	if !strings.Contains(m.logs.String(), `"stopped":"Apple said to slow down","moved":0,"missing":0,"emailed":0,"notified":0,"email_failed":0,"healthy":false}`) {
		t.Fatalf("logs:\n%s", m.logs)
	}

	f.refuses = nil
	if c := m.run(t); c.Times[uid("101")] != moved101.at() || len(m.mail.sent) != 4 {
		t.Fatalf("the next run kept %+v and sent %d emails in all", c.Times, len(m.mail.sent))
	}
}

// Apple refusing at the question, before the game is sent, is acted on as a
// refusal of the game itself is: the password refused turns the switch off,
// slow down stops the run, and any other answer counts as failed. In none of
// them is the game sent, taken for one the Member deleted, or emailed about,
// and its old time is kept, so a later run makes the move. The only email is
// the one that says the update stopped.
func TestDailyActsOnARefusalOfTheQuestionAboutAMovedGame(t *testing.T) {
	for name, want := range map[string]struct {
		code  int
		daily bool
		mails int
		logs  string
	}{
		"the password refused": {http.StatusUnauthorized, false, 1, `"failed":0,"skipped":0,"switched_off":1,"stopped":"","moved":0,"missing":0,"emailed":0,"notified":1,"email_failed":0,"healthy":true}`},
		"slow down":            {http.StatusTooManyRequests, true, 0, `"failed":0,"skipped":0,"switched_off":0,"stopped":"Apple said to slow down","moved":0,"missing":0,"emailed":0,"notified":0,"email_failed":0,"healthy":false}`},
		"Apple failed":         {http.StatusInternalServerError, true, 0, `"failed":1,"skipped":0,"switched_off":0,"stopped":"","moved":0,"missing":0,"emailed":0,"notified":0,"email_failed":0,"healthy":false}`},
	} {
		m, f := newDailySite(t)
		m.run(t)
		before := f.events["family"][icsOf("101")]
		m.lists(moved101)
		f.asks = map[string]int{icsOf("101"): want.code}
		f.asked()
		c := m.run(t)
		if f.calls != 2 || !slices.Equal(f.puts, []string{"ask " + icsOf("101")}) || f.events["family"][icsOf("101")] != before {
			t.Fatalf("%s: Apple got %d calls, %q, and holds %q", name, f.calls, f.puts, f.events)
		}
		if c.Daily != want.daily || c.Times[uid("101")] != usualTime || m.mail.tried != want.mails || want.mails == 1 && m.mail.sent[0].Subject != stopSubject {
			t.Fatalf("%s: kept %+v, %d emails tried", name, c, m.mail.tried)
		}
		if !strings.Contains(m.logs.String(), want.logs) {
			t.Fatalf("%s: logs:\n%s", name, m.logs)
		}
		// Once Apple answers again, a run that still has the switch on makes
		// the move.
		f.asks = nil
		f.asked()
		c = m.run(t)
		if want.daily && (!slices.Equal(f.puts, moves("101")) || c.Times[uid("101")] != moved101.at() || len(m.mail.sent) != 1) {
			t.Fatalf("%s: the next run: %q, kept %+v, %d emails", name, f.puts, c.Times, len(m.mail.sent))
		}
		if !want.daily && (f.calls != 0 || m.mail.tried != want.mails) {
			t.Fatalf("%s: switched off, and Apple was called %d times", name, f.calls)
		}
	}
}

// A moved game its Team's feed no longer holds is dropped from the list
// with its time, not moved.
func TestDailyDropsAKeptTimeWithItsGame(t *testing.T) {
	m, f := newDailySite(t)
	m.posts("101", "102")
	m.run(t)
	m.posts("102")
	f.asked()
	if c := m.run(t); f.calls != 0 || !slices.Equal(c.Written, uids("102")) || !maps.Equal(c.Times, map[string]store.GameTime{uid("102"): usualTime}) || m.mail.tried != 0 {
		t.Fatalf("kept %+v after %d calls to Apple", c, f.calls)
	}
}

// The run reads a calendar file as the backend itself writes one
// (internal/icloud/testdata/backend.ics): each game's start and field come
// from its own lines, not the time zone's or the reminder's, and the email
// names the game by its title, unfolded and unescaped, without its field.
func TestDailyReadsTheBackendsOwnFile(t *testing.T) {
	m, f := newDailySite(t)
	raw, err := os.ReadFile("../icloud/testdata/backend.ics")
	if err != nil {
		t.Fatal(err)
	}
	feed := string(raw)
	const one, two, over = "game-101@soccer.craigdevjohnson.com", "game-102@soccer.craigdevjohnson.com", "session-over-111111@soccer.craigdevjohnson.com"
	m.league.feed = feed
	c := m.run(t)
	want := map[string]store.GameTime{one: {Start: "20261121T191500", Field: "Field 3"}, two: {Start: "20261128T183000", Field: "North Court"}}
	if !slices.Equal(c.Written, []string{one, two, over}) || !maps.Equal(c.Times, want) || len(f.events["family"]) != 3 {
		t.Fatalf("kept %+v, iCloud holds %d events", c, len(f.events["family"]))
	}
	unfold := strings.NewReplacer("\r\n ", "")
	for _, uid := range c.Written {
		copied := unfold.Replace(f.events["family"][uid+".ics"])
		_, event, found := strings.Cut(unfold.Replace(feed), "UID:"+uid+"\r\n")
		event, _, _ = strings.Cut(event, "END:VEVENT\r\n")
		for line := range strings.Lines(event) {
			if !strings.Contains(copied, "\n"+line) {
				t.Errorf("%s in iCloud lacks %q", uid, line)
			}
		}
		if !found {
			t.Errorf("the fixture has no %s", uid)
		}
	}

	// The league moves the first game a day on, to Field 1.
	move := strings.NewReplacer(
		"DTSTART;TZID=America/Denver:20261121T191500", "DTSTART;TZID=America/Denver:20261122T183000",
		"DTEND;TZID=America/Denver:20261121T200500", "DTEND;TZID=America/Denver:20261122T192000",
		"UNITED FC - Field 3", "UNITED FC - Field 1",
		`DESCRIPTION:Field 3\n`, `DESCRIPTION:Field 1\n`,
	)
	m.league.feed = move.Replace(feed)
	f.asked()
	c = m.run(t)
	want[one] = store.GameTime{Start: "20261122T183000", Field: "Field 1"}
	if !slices.Equal(f.puts, []string{"ask " + one + ".ics", "write " + one + ".ics"}) || !maps.Equal(c.Times, want) || !strings.Contains(f.events["family"][one+".ics"], "DTSTART;TZID=America/Denver:20261122T183000") {
		t.Fatalf("PUTs %q, kept %+v", f.puts, c.Times)
	}
	if len(m.mail.sent) != 1 || !strings.Contains(m.mail.sent[0].Body, "\nROVERS vs KICKERS, UNITED FC\n  Was: Sat, Nov 21 at 7:15 PM, Field 3\n  Now: Sun, Nov 22 at 6:30 PM, Field 1\n") {
		t.Fatalf("emails sent: %+v", m.mail.sent)
	}
}

// The alarm on the daily runs finds the closing lines by their text, so a
// message changed only here would set it off every day.
func TestTheDailyRunsAlarmCountsTheLinesTheRunsWrite(t *testing.T) {
	alarms, err := os.ReadFile("../../infra/modules/site/alarms.tf")
	if err != nil {
		t.Fatal(err)
	}
	onApple, _ := newDailySite(t)
	onApple.run(t)
	onGoogle, _ := googleDailySite(t)
	googleGames(t, onGoogle, game{id: "123456"})
	runGoogle(t, onGoogle)
	for _, line := range []string{onApple.closing(), onGoogle.closing()} {
		var run struct {
			Msg     string
			Healthy bool
		}
		if err := json.Unmarshal([]byte(line), &run); err != nil || !run.Healthy {
			t.Errorf("a clean run's closing line isn't healthy: %s", line)
		}
		if want := `$.msg = \"` + run.Msg + `\"`; !strings.Contains(string(alarms), want) {
			t.Errorf("alarms.tf has no %s", want)
		}
	}
	if want := "$.healthy IS TRUE"; !strings.Contains(string(alarms), want) {
		t.Errorf("alarms.tf has no %s", want)
	}
}
