package soccer

import (
	"encoding/json"
	"maps"
	"net/http"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/CraigDevJohnson/the-lobby/internal/google"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

func googleDailySite(t *testing.T) (*memberSite, *fakeGoogle) {
	t.Helper()
	runsAt(t, dayBefore)
	m, g := newGoogleSite(t)
	connect(t, m, same)
	m.mine(t, http.MethodPost, "/api/soccer/me/teams", `{"team_ids":["111111"]}`)
	res, body := m.call(t, http.MethodPost, "/api/soccer/google/daily", `{"on":true,"calendar_id":"`+familyCalendar+`"}`)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("daily setting: %s %s", res.Status, body)
	}
	m.mail = &outbox{}
	m.tool.Email = m.mail.send
	return m, g
}

func googleGames(t *testing.T, m *memberSite, games ...game) {
	t.Helper()
	m.lists(games...)
	m.league.events = nil
	for _, game := range games {
		m.league.events = append(m.league.events, googleBody(t, game))
	}
}

func googleBody(t *testing.T, g game) map[string]any {
	t.Helper()
	at := g.at()
	start, err := time.ParseInLocation("20060102T150405", at.Start, denver)
	if err != nil {
		t.Fatal(err)
	}
	return map[string]any{
		"id": g.id, "summary": "ROVERS vs OWLS - " + at.Field,
		"description": at.Field + "\nROVERS vs OWLS", "status": "confirmed",
		"start":              map[string]string{"dateTime": start.Format(time.RFC3339), "timeZone": "America/Denver"},
		"end":                map[string]string{"dateTime": start.Add(45 * time.Minute).Format(time.RFC3339), "timeZone": "America/Denver"},
		"extendedProperties": map[string]any{"private": map[string]string{"game_id": g.id}},
	}
}

func runGoogle(t *testing.T, m *memberSite) store.Google {
	t.Helper()
	m.runWithFeedsOnly(t, m.tool.DailyGoogle)
	got, err := m.store.GetGoogle(t.Context(), memberEmail)
	if err != nil {
		t.Fatal(err)
	}
	return got
}

func TestDailyGoogleFollowsRememberedTeamAndMovesItsCopiedGame(t *testing.T) {
	m, g := googleDailySite(t)
	const id = "123456"
	googleGames(t, m, game{id: id})
	m.league.follow = map[string]string{"111111": "311111"}
	c := runGoogle(t, m)
	remembered, err := m.store.GetSoccer(t.Context(), memberEmail)
	if err != nil || remembered.Secret != "" || len(remembered.Teams) != 1 ||
		!slices.Equal(remembered.Teams[0].TeamIDs, []string{"311111", "111111"}) {
		t.Fatalf("saved team across sessions = %+v, %v", remembered.Teams, err)
	}
	if !slices.Equal(c.Written, uids(id)) || c.Times[uid(id)] != usualTime || !strings.Contains(g.events[familyCalendar][id], "ROVERS vs OWLS") {
		t.Fatalf("first copy: recorded %v at %v, Google has %v", c.Written, c.Times, g.events)
	}
	calls := g.calls
	runGoogle(t, m)
	if g.calls != calls || len(m.mail.sent) != 0 || !slices.Equal(m.league.feeds, []string{`{"teams":[["111111"]],"google_events":true}`, `{"teams":[["311111","111111"]],"google_events":true}`}) {
		t.Fatalf("unchanged run: %d Google calls, %d emails, feeds %v", g.calls-calls, len(m.mail.sent), m.league.feeds)
	}

	runsAt(t, dayAfter.AddDate(0, 0, 1))
	moved := game{id: id, start: "20261122T183000", field: "Field 1"}
	googleGames(t, m, moved)
	c = runGoogle(t, m)
	if len(g.events[familyCalendar]) != 1 || !strings.Contains(g.events[familyCalendar][id], "2026-11-22T18:30:00-07:00") ||
		c.Times[uid(id)] != moved.at() || !slices.Equal(c.Written, uids(id)) || len(m.mail.sent) != 1 {
		t.Fatalf("move: recorded %v, Google has %v, %d emails", c.Times, g.events, len(m.mail.sent))
	}
	for _, want := range []string{"your Google calendar", "Was: Sat, Nov 21 at 7:15 PM, Field 3", "Now: Sun, Nov 22 at 6:30 PM, Field 1"} {
		if !strings.Contains(m.mail.sent[0].Body, want) {
			t.Errorf("move email omitted %q", want)
		}
	}

	delete(g.events[familyCalendar], id)
	googleGames(t, m, game{id: id, start: "20261123T180000", field: "Field 2"})
	runGoogle(t, m)
	if len(g.events[familyCalendar]) != 0 || len(m.mail.sent) != 2 || !strings.Contains(m.mail.sent[1].Body, "wasn't found in your Google calendar") {
		t.Fatalf("member deletion: Google has %v and %d emails", g.events, len(m.mail.sent))
	}
	calls = g.calls
	runGoogle(t, m)
	if calls != g.calls || len(m.mail.sent) != 2 || len(g.events[familyCalendar]) != 0 {
		t.Fatal("another run rewrote or announced the deleted game")
	}
}

func TestDailyGoogleCarriesManualNextSessionChoice(t *testing.T) {
	m, g := googleDailySite(t)
	googleGames(t, m)
	const noticeUID = "session-over-111111@soccer.craigdevjohnson.com"
	const nextURL = "https://lobby.example/soccer?after=111111"
	m.league.feed = strings.Replace(m.league.feed, "END:VCALENDAR", "BEGIN:VEVENT\r\nUID:"+noticeUID+"\r\nSUMMARY:ROVERS: this Session is over\r\nDESCRIPTION:Pick next Session's Team: "+nextURL+"\r\nURL:"+nextURL+"\r\nDTSTART;VALUE=DATE:20261220\r\nDTEND;VALUE=DATE:20261221\r\nEND:VEVENT\r\nEND:VCALENDAR", 1)
	c := runGoogle(t, m)
	var notice struct {
		Description string
		Start       struct{ Date string }
	}
	body := g.events[familyCalendar]["sessionover111111"]
	if err := json.Unmarshal([]byte(body), &notice); err != nil || !strings.Contains(notice.Description, nextURL) || notice.Start.Date != "2026-12-20" ||
		!slices.Equal(c.Written, []string{noticeUID}) {
		t.Fatalf("notice = %s, history = %v", body, c.Written)
	}
	calls := g.calls
	if runGoogle(t, m); g.calls != calls {
		t.Fatalf("the notice was written again: %d calls", g.calls-calls)
	}
	a := m.mine(t, http.MethodPost, "/api/soccer/me/teams", `{"team_ids":["311111"],"after":"111111"}`)
	if a.URL != "" || !equalTeams(teams(a), [][]string{{"ROVERS", "311111", "111111"}}) {
		t.Fatalf("manual choice = %+v", a)
	}
	googleGames(t, m, game{id: "456789"})
	c = runGoogle(t, m)
	if !slices.Equal(c.Written, []string{noticeUID, uid("456789")}) || g.events[familyCalendar]["456789"] == "" || len(g.events[familyCalendar]) != 2 ||
		m.league.feeds[len(m.league.feeds)-1] != `{"teams":[["311111","111111"]],"google_events":true}` {
		t.Fatalf("after manual choice: calendar = %v, history = %v", g.events, c.Written)
	}
}

func (m *memberSite) anotherGoogle(t *testing.T, email string) {
	t.Helper()
	ctx := t.Context()
	settings, _ := m.tool.GoogleSettings(ctx)
	sealed, err := google.Seal(settings.Key, email, "refresh-1")
	if err != nil {
		t.Fatal(err)
	}
	c, _ := m.store.GetGoogle(ctx, memberEmail)
	c.Email, c.Token, c.ConnectionID = email, sealed, connectionID(sealed)
	_ = m.store.PutMember(ctx, store.Member{Email: email, Tools: []string{Grant}})
	_ = m.store.PutGoogle(ctx, c)
	_ = m.store.PutSoccer(ctx, store.Soccer{Email: email, Teams: []store.RememberedTeam{{Name: "ROVERS", TeamIDs: []string{"111111"}}}})
}

// The same as TestDailyUpdatesAMemberAtTheLimitAndTheNext, for Google.
func TestDailyGoogleUpdatesAMemberAtTheLimitAndTheNext(t *testing.T) {
	m, g := googleDailySite(t)
	ctx := t.Context()
	const email = "zoe@example.com"
	m.anotherGoogle(t, email)
	_ = m.store.PutSoccer(ctx, store.Soccer{Email: memberEmail, Teams: atTheLimit()})

	want := m.postsTheMost(t)
	c := runGoogle(t, m)
	next, err := m.store.GetGoogle(ctx, email)
	if err != nil || len(g.events[familyCalendar]) != len(want) {
		t.Fatalf("Google holds %d events, want %d (%v)", len(g.events[familyCalendar]), len(want), err)
	}
	m.checkTheMost(t, want, c.Written, next.Written)
}

// The Google client was replaced and Google refuses it (#184): the run stops
// and is not healthy, and the Member's daily update stays on for the repair.
func TestDailyGoogleStopsWhenGoogleRefusesTheSitesClient(t *testing.T) {
	m, g := googleDailySite(t)
	googleGames(t, m, game{id: "123456"})
	g.clientForToken["refresh-1"] = "another-client"
	c := runGoogle(t, m)
	if !c.Daily || len(c.Written) != 0 || len(g.events[familyCalendar]) != 0 {
		t.Fatalf("after refusal: daily %v, history %v, calendar %v", c.Daily, c.Written, g.events)
	}
	if line := m.closing(); !strings.Contains(line, `"skipped":0,"switched_off":0,"stopped":"Google refused the site's client",`) || !strings.HasSuffix(line, `"healthy":false}`) {
		t.Fatalf("after refusal: closing line: %s", line)
	}
}

func TestDailyGoogleRetriesAfterProviderLimitAndHonorsSwitchOff(t *testing.T) {
	m, g := googleDailySite(t)
	googleGames(t, m, game{id: "123456"}, game{id: "456789"})
	g.onEventSave = func() { g.limited = true }
	c := runGoogle(t, m)
	if !c.Daily || !slices.Equal(c.Written, uids("123456")) || len(g.events[familyCalendar]) != 1 {
		t.Fatalf("after rate limit: history %v, calendar %v", c.Written, g.events)
	}
	if line := m.closing(); !strings.Contains(line, `"stopped":"Google said to slow down",`) || !strings.HasSuffix(line, `"email_failed":0,"healthy":false}`) {
		t.Fatalf("after rate limit: closing line: %s", line)
	}
	g.onEventSave, g.limited = nil, false
	c = runGoogle(t, m)
	if !slices.Equal(c.Written, uids("123456", "456789")) || len(g.events[familyCalendar]) != 2 {
		t.Fatalf("retry: history %v, calendar %v", c.Written, g.events)
	}
	if line := m.closing(); !strings.HasSuffix(line, `"email_failed":0,"healthy":true}`) {
		t.Fatalf("retry: closing line: %s", line)
	}

	m.league.during = func() {
		c, _ := m.store.GetGoogle(t.Context(), memberEmail)
		if err := m.store.UpdateGoogleDailySwitch(t.Context(), c, false, c.CalendarID); err != nil {
			t.Errorf("switch off: %v", err)
		}
	}
	googleGames(t, m, game{id: "567890"})
	calls := g.calls
	c = runGoogle(t, m)
	if c.Daily || c.Written == nil || g.calls != calls || len(g.events[familyCalendar]) != 2 {
		t.Fatal("switching off during the update allowed a stale provider write or save")
	}
	feeds := len(m.league.feeds)
	runGoogle(t, m)
	if len(m.league.feeds) != feeds || g.calls != calls {
		t.Fatal("disabled update called the backend or Google")
	}
}

func TestDailyGoogleStopsAfterAnotherRunCheckpoints(t *testing.T) {
	m, g := googleDailySite(t)
	const first, second = "123456", "456789"
	googleGames(t, m, game{id: first}, game{id: second})
	winner := runGoogle(t, m)
	firstMove, secondMove := game{id: first, field: "Field 1"}, game{id: second, field: "Field 2"}
	googleGames(t, m, firstMove, secondMove)

	// While Google is answering the first move, another run saves progress
	// for a third game. The in-flight move can finish.
	winner.Written = append(winner.Written, uid("789012"))
	winner.Times[uid("789012")] = usualTime
	g.onEventSave = func() {
		g.onEventSave = nil
		if err := m.store.UpdateGoogleDaily(t.Context(), winner); err != nil {
			t.Errorf("save competing checkpoint: %v", err)
		}
	}
	got := runGoogle(t, m)
	if !strings.Contains(g.events[familyCalendar][first], "Field 1") || !strings.Contains(g.events[familyCalendar][second], usualField) {
		t.Error("expected only the first move to reach Google")
	}
	if !slices.Equal(got.Written, winner.Written) || !maps.Equal(got.Times, winner.Times) || m.mail.tried != 0 {
		t.Fatalf("saved games %v, times %v, emails attempted %d", got.Written, got.Times, m.mail.tried)
	}

	got = runGoogle(t, m)
	if got.Times[uid(first)] != firstMove.at() || got.Times[uid(second)] != secondMove.at() ||
		!strings.Contains(g.events[familyCalendar][second], secondMove.field) || len(m.mail.sent) != 1 {
		t.Fatalf("next run saved times %v, sent %d emails", got.Times, len(m.mail.sent))
	}
	runGoogle(t, m)
	if m.mail.tried != 1 {
		t.Fatalf("an unchanged run repeated the email: %d attempts", m.mail.tried)
	}
}

func TestDailySkipsTeamsForgottenWhileFollowing(t *testing.T) {
	m, g := googleDailySite(t)
	googleGames(t, m, game{id: "123456"})
	m.league.follow = map[string]string{"111111": "311111"}
	m.league.during = func() {
		was, err := m.store.GetSoccer(t.Context(), memberEmail)
		if err == nil {
			err = m.store.UpdateSoccerTeams(t.Context(), was, nil)
		}
		if err != nil {
			t.Error(err)
		}
	}
	calls := g.calls
	if c := runGoogle(t, m); g.calls != calls || len(c.Written) != 0 || len(g.events[familyCalendar]) != 0 {
		t.Fatal("a stale Team selection wrote to Google")
	}
}

// backendGoogleEvents is what the soccer backend's internal/calendar answers
// as google_events for the two games in internal/icloud/testdata/backend.ics.
const backendGoogleEvents = `[
	{"id":"lps64o32","summary":"ROVERS vs KICKERS, UNITED FC - Field 3","description":"Field 3\nROVERS vs KICKERS, UNITED FC\nLet's Play Soccer, Boise","location":"Let's Play Soccer, Boise, 11448 W President Dr #8967, Boise, ID 83713, USA","start":{"dateTime":"2026-11-21T19:15:00-07:00","timeZone":"America/Denver"},"end":{"dateTime":"2026-11-21T20:05:00-07:00","timeZone":"America/Denver"},"status":"confirmed","reminders":{"useDefault":false,"overrides":[{"method":"popup","minutes":40}]},"extendedProperties":{"private":{"game_id":"101"}}},
	{"id":"lps64o34","summary":"ROVERS vs OWLS - North Court","description":"North Court\nOWLS vs ROVERS\nLet's Play Soccer, Boise","location":"Let's Play Soccer, Boise, 11448 W President Dr #8967, Boise, ID 83713, USA","start":{"dateTime":"2026-11-28T18:30:00-07:00","timeZone":"America/Denver"},"end":{"dateTime":"2026-11-28T19:20:00-07:00","timeZone":"America/Denver"},"status":"confirmed","reminders":{"useDefault":false,"overrides":[{"method":"popup","minutes":40}]},"extendedProperties":{"private":{"game_id":"102"}}}
]`

func TestDailyGoogleReadsTheBackendsOwnFeed(t *testing.T) {
	m, g := googleDailySite(t)
	calendar, err := os.ReadFile("../icloud/testdata/backend.ics")
	if err != nil {
		t.Fatal(err)
	}
	m.league.feed = string(calendar)
	if err := json.Unmarshal([]byte(backendGoogleEvents), &m.league.events); err != nil {
		t.Fatal(err)
	}
	c := runGoogle(t, m)
	const over = "session-over-111111@soccer.craigdevjohnson.com"
	want := map[string]store.GameTime{uid("101"): {Start: "20261121T191500", Field: "Field 3"}, uid("102"): {Start: "20261128T183000", Field: "North Court"}}
	held := g.events[familyCalendar]
	if !slices.Equal(c.Written, []string{uid("101"), uid("102"), over}) || !maps.Equal(c.Times, want) || len(held) != 3 {
		t.Fatalf("kept %v at %v, Google holds %v", c.Written, c.Times, held)
	}
	for _, body := range m.league.events {
		var got map[string]any
		if err := json.Unmarshal([]byte(held[body["id"].(string)]), &got); err != nil || !reflect.DeepEqual(got, body) {
			t.Errorf("Google holds %v, want %v (%v)", got, body, err)
		}
	}
	if notice := held["sessionover111111"]; !strings.Contains(notice, `"date":"2026-12-20"`) || !strings.Contains(notice, `"game_id":"`+over+`"`) {
		t.Errorf("notice = %s", notice)
	}
}
