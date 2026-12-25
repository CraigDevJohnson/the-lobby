package soccer

import (
	"encoding/json"
	"log/slog"
	"maps"
	"net/http"
	"net/url"
	"os"
	"slices"
	"strings"
	"testing"
)

const (
	googleApp  = "Google-Calendar-Importer"
	iPhone     = "iOS/26.2 (23C55) dataaccessd/1.0"
	outlookApp = "Microsoft Office/16.0 (Windows NT 10.0; Microsoft Outlook 16.0.17126; Pro)"
)

// counted takes the count lines written since it was last asked, each as its
// option and client. A line with any other field, or with a value outside
// CountedOptions, fails the test, so no line can hold a path, a Team ID, a link
// or an app's own words.
func (m *memberSite) counted(t *testing.T) []string {
	t.Helper()
	var lines []string
	for line := range strings.Lines(m.logs.String()) {
		var fields map[string]string
		if !strings.Contains(line, `"msg":"soccer: counted"`) {
			continue
		}
		if err := json.Unmarshal([]byte(line), &fields); err != nil {
			t.Fatalf("a count line holds more than text: %s", line)
		}
		if keys := slices.Sorted(maps.Keys(fields)); !slices.Equal(keys, []string{"client", "level", "msg", "option", "time"}) {
			t.Fatalf("a count line has the fields %v: %s", keys, line)
		}
		if !slices.ContainsFunc(CountedOptions, func(c CountedOption) bool {
			return string(c.Option) == fields["option"] && slices.Contains(c.Clients, Client(fields["client"]))
		}) {
			t.Fatalf("a count line isn't in CountedOptions: %s", line)
		}
		lines = append(lines, fields["option"]+" "+fields["client"])
	}
	m.logs.Reset()
	return lines
}

func (m *memberSite) fetchAs(t *testing.T, method, path, userAgent string) int {
	t.Helper()
	req, err := http.NewRequest(method, m.url+path, nil)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("User-Agent", userAgent)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	return res.StatusCode
}

func TestEachUseOfAnOptionIsCountedOnce(t *testing.T) {
	m, _ := newGoogleSite(t)
	apple := m.offerICloud(t)
	family, home := apple.url+"/123/calendars/family/", apple.url+"/123/calendars/home/"
	m.legacyLink(t)
	const sessionLink = "/soccer/link/dG9rZW4.ics"
	memberLink := "/soccer/link/member/" + strings.Repeat("a", 43) + ".ics"
	call := func(method, path, body string) func() int {
		return func() int { res, _ := m.call(t, method, path, body); return res.StatusCode }
	}
	fetch := func(method, path, userAgent string) func() int {
		return func() int { return m.fetchAs(t, method, path, userAgent) }
	}
	turn := func(provider, body string) func() int {
		return call(http.MethodPost, "/api/soccer/"+provider+"/daily", body)
	}

	seen := map[string]bool{}
	for _, step := range []struct {
		use  string
		do   func() int
		want []string
	}{
		{"download", call(http.MethodPost, "/api/soccer/calendar", `{"team_ids":["111111"]}`), []string{"download none"}},
		{"new Session link", func() int {
			res, _ := m.call(t, http.MethodPost, "/api/soccer/links", `{"team_ids":["111111"]}`)
			if res.StatusCode != http.StatusCreated {
				return res.StatusCode
			}
			return http.StatusOK
		}, []string{"session-link-made none"}},
		{"Google fetches a Session link", fetch(http.MethodGet, sessionLink, googleApp), []string{"session-link-fetch google"}},
		{"an iPhone asks about a Session link", fetch(http.MethodHead, sessionLink, iPhone), []string{"session-link-fetch apple"}},
		{"Outlook fetches a Session link", fetch(http.MethodGet, sessionLink, outlookApp), []string{"session-link-fetch outlook"}},
		{"another app fetches a Session link", fetch(http.MethodGet, sessionLink, "curl/8.7.1"), []string{"session-link-fetch other"}},
		{"remember Teams", call(http.MethodPost, "/api/soccer/me/teams", `{"team_ids":["111111","222222"]}`), []string{"teams-remembered none"}},
		{"Google fetches a Member link", fetch(http.MethodGet, memberLink, googleApp), []string{"member-link-fetch google"}},
		{"an iPhone asks about a Member link", fetch(http.MethodHead, memberLink, iPhone), []string{"member-link-fetch apple"}},
		{"forget a Team", call(http.MethodDelete, "/api/soccer/me/teams/222222", ""), []string{"team-forgotten none"}},

		{"connect Google", func() int {
			if to := connect(t, m, same); to != "/soccer?google=connected" {
				t.Fatalf("connecting ended at %s", to)
			}
			return http.StatusOK
		}, []string{"google-connect none"}},
		{"add to Google", func() int { code, _ := m.add(t, familyCalendar); return code }, []string{"google-add none"}},
		{"Google daily on", turn("google", `{"on":true,"calendar_id":"`+familyCalendar+`"}`), []string{"google-daily-on none"}},
		{"another Google calendar", turn("google", `{"on":true,"calendar_id":"`+googleAccount+`"}`), nil},
		{"Google daily off", turn("google", `{"on":false}`), []string{"google-daily-off none"}},
		{"Google daily off again", turn("google", `{"on":false}`), nil},
		{"disconnect Google", call(http.MethodPost, "/api/soccer/google/disconnect", ""), []string{"google-disconnect none"}},

		{"connect iCloud", func() int { code, _ := m.icloudConnect(t, applePassword); return code }, []string{"icloud-connect none"}},
		{"add to iCloud", func() int { code, _ := m.icloudAdd(t, home); return code }, []string{"icloud-add none"}},
		{"iCloud daily on", turn("icloud", `{"on":true,"calendar_id":"`+home+`"}`), []string{"icloud-daily-on none"}},
		{"another iCloud calendar", turn("icloud", `{"on":true,"calendar_id":"`+family+`"}`), nil},
		{"iCloud daily off", turn("icloud", `{"on":false}`), []string{"icloud-daily-off none"}},
		{"iCloud daily off again", turn("icloud", `{"on":false}`), nil},
		{"disconnect iCloud", call(http.MethodPost, "/api/soccer/icloud/disconnect", ""), []string{"icloud-disconnect none"}},

		// The page's route is in internal/web, which tests it.
		{"open a Team link", func() int {
			CountVisit(m.tool.Log, url.Values{"team": {"111111", "222222"}})
			return http.StatusOK
		}, []string{"team-link-visit none"}},
		{"open the page from a notice", func() int {
			CountVisit(m.tool.Log, url.Values{"after": {"111111"}})
			return http.StatusOK
		}, []string{"next-session-visit none"}},

		// What the page reads for itself is no use of an option.
		{"look a Team up", call(http.MethodGet, "/api/soccer/divisions/1/teams", ""), nil},
		{"read My calendar", call(http.MethodGet, "/api/soccer/me", ""), nil},
		{"read the Google connection", call(http.MethodGet, "/api/soccer/google", ""), nil},
		{"read the iCloud connection", call(http.MethodGet, "/api/soccer/icloud", ""), nil},
	} {
		m.counted(t)
		if code := step.do(); code != http.StatusOK && step.use != "look a Team up" {
			t.Fatalf("%s: %d", step.use, code)
		}
		got := m.counted(t)
		if !slices.Equal(got, step.want) {
			t.Errorf("%s: counted %v, want %v", step.use, got, step.want)
		}
		for _, line := range got {
			seen[strings.Fields(line)[0]] = true
		}
	}
	for _, c := range CountedOptions {
		if !seen[string(c.Option)] {
			t.Errorf("CountedOptions has %s, and no use here was counted as it", c.Option)
		}
	}
}

func TestAUseThatFailsIsNotCounted(t *testing.T) {
	m, g := newGoogleSite(t)
	apple := m.offerICloud(t)
	m.legacyLink(t)
	call := func(method, path, body string) func() int {
		return func() int { res, _ := m.call(t, method, path, body); return res.StatusCode }
	}
	fails := func(use string, want int, do func() int) {
		t.Helper()
		if code := do(); code != want {
			t.Errorf("%s: %d, want %d", use, code, want)
		}
		if got := m.counted(t); len(got) != 0 {
			t.Errorf("%s: counted %v", use, got)
		}
	}
	const choice = `{"team_ids":["111111"]}`
	memberLink := "/soccer/link/member/" + strings.Repeat("a", 43) + ".ics"

	fails("the smoke test's malformed link", http.StatusNotFound, call(http.MethodGet, "/soccer/link/smoke-check!.ics", ""))
	fails("a link request without Teams", http.StatusBadRequest, call(http.MethodPost, "/api/soccer/links", `{}`))
	fails("a Member link nobody has", http.StatusNotFound, call(http.MethodGet, "/soccer/link/member/"+strings.Repeat("b", 43)+".ics", ""))
	fails("a Team the league does not list", http.StatusNotFound, call(http.MethodPost, "/api/soccer/me/teams", `{"team_ids":["999999"]}`))
	fails("forgetting without a Team ID", http.StatusBadRequest, call(http.MethodDelete, "/api/soccer/me/teams/12", ""))

	m.league.noFile, m.league.noLink, m.league.status = http.StatusServiceUnavailable, http.StatusServiceUnavailable, http.StatusServiceUnavailable
	fails("a download while the league is down", http.StatusServiceUnavailable, call(http.MethodPost, "/api/soccer/calendar", choice))
	fails("a new Session link while the league is down", http.StatusServiceUnavailable, call(http.MethodPost, "/api/soccer/links", choice))
	fails("a Session link's fetch while the league is down", http.StatusServiceUnavailable, call(http.MethodGet, "/soccer/link/dG9rZW4.ics", ""))
	fails("a Member link's fetch while the league is down", http.StatusServiceUnavailable, call(http.MethodGet, memberLink, ""))
	m.league.noFile, m.league.noLink, m.league.status = 0, 0, 0

	const googleOn, icloudOn = `{"on":true,"calendar_id":"` + familyCalendar + `"}`, `{"on":true,"calendar_id":"x"}`
	addGoogle := func() int { code, _ := m.add(t, familyCalendar); return code }
	fails("adding to Google unconnected", http.StatusUnauthorized, addGoogle)
	fails("Google daily on unconnected", http.StatusUnauthorized, call(http.MethodPost, "/api/soccer/google/daily", googleOn))
	fails("iCloud daily on unconnected", http.StatusUnauthorized, call(http.MethodPost, "/api/soccer/icloud/daily", icloudOn))
	fails("a wrong Apple password", http.StatusUnauthorized, func() int { code, _ := m.icloudConnect(t, "wrong"); return code })
	fails("Google's return with another state", http.StatusOK, func() int {
		if to := connect(t, m, func(s string) string { return s + "x" }); to != "/soccer?google=failed" {
			t.Errorf("connecting ended at %s", to)
		}
		return http.StatusOK
	})

	connect(t, m, same)
	m.icloudConnect(t, applePassword)
	m.counted(t)
	fails("a daily switch without its setting", http.StatusBadRequest, call(http.MethodPost, "/api/soccer/google/daily", `{}`))
	fails("adding to an iCloud calendar Apple didn't list", http.StatusConflict, func() int { code, _ := m.icloudAdd(t, apple.url+"/elsewhere/"); return code })
	g.limited = true
	fails("an add that Google refused every game of", http.StatusOK, addGoogle)

	m.access = SignedOut
	for _, path := range []string{"me/teams", "google/add", "google/daily", "google/disconnect", "icloud/connect", "icloud/add", "icloud/daily", "icloud/disconnect"} {
		fails(path+" signed out", http.StatusUnauthorized, call(http.MethodPost, "/api/soccer/"+path, choice))
	}
}

// The scheduled updates use the backend routes a download and a Member link
// use, and nobody asked for them.
func TestTheDailyUpdatesAreNotCounted(t *testing.T) {
	onApple, _ := newDailySite(t)
	onGoogle, _ := googleDailySite(t)
	googleGames(t, onGoogle, game{id: "123456"})
	for _, m := range []*memberSite{onApple, onGoogle} {
		m.logs.Reset()
	}
	onApple.run(t)
	runGoogle(t, onGoogle)
	for _, m := range []*memberSite{onApple, onGoogle} {
		if !strings.Contains(m.closing(), `"added":1`) {
			t.Errorf("the run added no game: %s", m.closing())
		}
		if got := m.counted(t); len(got) != 0 {
			t.Errorf("a daily run counted %v", got)
		}
	}
}

func TestACalendarAppIsToldByTheNameItGives(t *testing.T) {
	for userAgent, want := range map[string]Client{
		"Google-Calendar-Importer":                           "google",
		"Mozilla/5.0 (compatible; Google Calendar)":          "google",
		"macOS/26.2 (25C56) CalendarAgent/1042":              "apple",
		"Mac+OS+X/10.15.7 (19H2) CalendarAgent/930.5.1":      "apple",
		"iOS/26.2 (23C55) dataaccessd/1.0":                   "apple",
		"iPadOS/26.2 calaccessd/1.0":                         "apple",
		"iCal/5.0.3 (1605.4)":                                "apple",
		outlookApp:                                           "outlook",
		"Outlook-iOS/723.4027091.prod.iphone (4.28.0)":       "outlook",
		"ExchangeServicesClient/15.0 Exchange Web Services":  "outlook",
		"Mozilla/5.0 (Macintosh) Thunderbird/140.5.0":        "other",
		"Medical/1.0":                                        "other",
		"curl/8.7.1":                                         "other",
		"Mozilla/5.0 (iPhone; CPU iPhone OS 26_2) Safari/60": "other",
		"": "other",
	} {
		if got := clientOf(userAgent); got != want {
			t.Errorf("%q is %s, want %s", userAgent, got, want)
		}
	}
}

func TestAVisitCountsOnlyATeamThePageWouldTake(t *testing.T) {
	for query, want := range map[string][]string{
		"":                               nil,
		"team=":                          nil,
		"team=12345":                     nil,
		"team=1234567":                   nil,
		"team=abcdef":                    nil,
		"google=connected":               nil,
		"team=x&team=123456":             {"team-link-visit none"},
		"team=%20123456%20":              {"team-link-visit none"},
		"after=123456&after=654321":      {"next-session-visit none"},
		"after=123456&team=654321&x=yes": {"team-link-visit none", "next-session-visit none"},
	} {
		m := newMemberSite(t)
		q, err := url.ParseQuery(query)
		if err != nil {
			t.Fatal(err)
		}
		CountVisit(m.tool.Log, q)
		if got := m.counted(t); !slices.Equal(got, want) {
			t.Errorf("?%s counted %v, want %v", query, got, want)
		}
	}
}

// The metric filter finds the count lines by their message and splits the
// total by their fields, so a line changed only here would stop the totals.
func TestTheCountFilterReadsTheLinesTheSiteWrites(t *testing.T) {
	filter, err := os.ReadFile("../../infra/modules/site/counts.tf")
	if err != nil {
		t.Fatal(err)
	}
	var line strings.Builder
	count(slog.New(slog.NewJSONHandler(&line, nil)), optionDownload, clientNone)
	var fields map[string]string
	if err := json.Unmarshal([]byte(line.String()), &fields); err != nil {
		t.Fatal(err)
	}
	wants := []string{`"{ $.msg = \"` + fields["msg"] + `\" }"`}
	for field := range fields {
		if !slices.Contains([]string{slog.TimeKey, slog.LevelKey, slog.MessageKey}, field) {
			wants = append(wants, field+` = "$.`+field+`"`)
		}
	}
	if len(wants) != 3 {
		t.Errorf("a count line has %d fields of its own, want option and client: %s", len(wants)-1, line.String())
	}
	for _, want := range wants {
		if !strings.Contains(string(filter), want) {
			t.Errorf("counts.tf has no %s", want)
		}
	}
}
