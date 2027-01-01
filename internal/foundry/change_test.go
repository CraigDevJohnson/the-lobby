package foundry

import (
	"errors"
	"io"
	"net/http"
	"strings"
	"sync"
	"testing"
)

const (
	startPath  = "/api/foundry/server/start"
	stopPath   = "/api/foundry/server/stop"
	keepOnPath = "/api/foundry/server/keep-on"
	nobody     = `{"nobody_playing":true}`
)

const (
	starting = `{"state":"starting","join_url":"https://vtt.example.net:30000/join","started_at":null,"checked_at":"2026-10-14T01:00:00Z","checks":{"host":"pending","agent":"not_checked","foundry":"not_checked","stop":"not_checked"}}`
	stopping = `{"state":"stopping","join_url":"https://vtt.example.net:30000/join","started_at":"2026-10-13T18:00:00Z","checked_at":"2026-10-14T01:00:00Z","checks":{"host":"running","agent":"online","foundry":"responding","stop":"in_progress"}}`
	stopped  = `{"state":"stopped","join_url":"https://vtt.example.net:30000/join","started_at":null,"checked_at":"2026-10-14T01:00:00Z","checks":{"host":"stopped","agent":"not_checked","foundry":"not_checked","stop":"not_checked"}}`
	kept     = `{"state":"ready","join_url":"https://vtt.example.net:30000/join","started_at":"2026-10-13T18:00:00Z","checked_at":"2026-10-14T01:00:00Z","idle_stop_at":"2026-10-14T02:00:00Z","checks":{"host":"running","agent":"online","foundry":"responding","stop":"none","users":0}}`
)

// changes are the page's changes, with the status and body the backend
// answers each with once it is done (changeBackend).
var changes = []struct {
	path    string
	status  int
	done    string
	another string // what a request from another site is told to do
}{
	{startPath, http.StatusAccepted, starting, "start the server from The Lobby"},
	{stopPath, http.StatusAccepted, stopping, "stop the server from The Lobby"},
	{keepOnPath, http.StatusOK, kept, "keep the server on from The Lobby"},
}

// changeBackend answers a start or stop the way the controller does once it
// has begun, and a keep-on once the hour has started again.
func changeBackend(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	if strings.HasSuffix(r.URL.Path, "/keep-on") {
		_, _ = io.WriteString(w, kept)
		return
	}
	w.WriteHeader(http.StatusAccepted)
	if strings.HasSuffix(r.URL.Path, "/stop") {
		_, _ = io.WriteString(w, stopping)
		return
	}
	_, _ = io.WriteString(w, starting)
}

// send makes a request with a body and headers, as the page's fetch would.
func send(t *testing.T, method, url, body string, header map[string]string) (*http.Response, string) {
	t.Helper()
	var content io.Reader
	if body != "" {
		content = strings.NewReader(body)
	}
	req, err := http.NewRequest(method, url, content)
	if err != nil {
		t.Fatal(err)
	}
	for k, v := range header {
		req.Header.Set(k, v)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	return res, string(b)
}

// change makes a change the way the page does, the stop with the Member's
// confirmation.
func change(t *testing.T, siteURL, path string) (*http.Response, string) {
	t.Helper()
	body := ""
	if path == stopPath {
		body = nobody
	}
	return send(t, http.MethodPost, siteURL+path, body, map[string]string{"Content-Type": "application/json", "Sec-Fetch-Site": "same-origin"})
}

// Every change needs the foundry-admin grant alone, and nobody without it
// reaches the backend.
func TestChangesNeedAGrant(t *testing.T) {
	for _, each := range changes {
		path := each.path
		for _, c := range []struct {
			name   string
			access Access
			err    error
			status int
			code   string
		}{
			{"signed out", SignedOut, nil, http.StatusUnauthorized, "signed_out"},
			{"no grant", NoAccess, nil, http.StatusForbidden, "no_access"},
			{"check failed", SignedOut, errors.New("store down"), http.StatusServiceUnavailable, "access_unavailable"},
		} {
			site, rec := newSite(t, c.access, c.err, changeBackend)
			res, body := change(t, site.URL, path)
			if res.StatusCode != c.status || code(t, body) != c.code {
				t.Errorf("%s %s: %d %s, want %d %s", path, c.name, res.StatusCode, body, c.status, c.code)
			}
			if res.Header.Get("Cache-Control") != "no-store" {
				t.Errorf("%s %s: must not be cached: %q", path, c.name, res.Header.Get("Cache-Control"))
			}
			if calls := rec.seen(); len(calls) != 0 {
				t.Errorf("%s %s: backend was called: %v", path, c.name, calls)
			}
			if grants := rec.askedFor(); len(grants) != 1 || grants[0] != AdminGrant {
				t.Errorf("%s %s: asked about grants %v, want %s", path, c.name, grants, AdminGrant)
			}
		}

		site, rec := newSite(t, Granted, nil, changeBackend, func(tool *Tool) { tool.Check = nil })
		res, body := change(t, site.URL, path)
		if res.StatusCode != http.StatusServiceUnavailable || code(t, body) != "access_unavailable" || len(rec.seen()) != 0 {
			t.Errorf("%s with no access check: %d %s, backend calls %v", path, res.StatusCode, body, rec.seen())
		}
	}
}

// A change the browser says came from another site is refused before
// anything else happens. A request without the header, from a client that
// doesn't send it, goes on to the grant check.
func TestChangesFromAnotherSiteAreRefused(t *testing.T) {
	for _, each := range changes {
		path := each.path
		for _, from := range []string{"cross-site", "same-site", "none"} {
			site, rec := newSite(t, Granted, nil, changeBackend)
			res, body := send(t, http.MethodPost, site.URL+path, nobody, map[string]string{"Content-Type": "application/json", "Sec-Fetch-Site": from})
			if res.StatusCode != http.StatusForbidden || body != `{"code":"cross_site","message":"`+each.another+`"}`+"\n" {
				t.Errorf("%s from %s: %d %s", path, from, res.StatusCode, body)
			}
			if calls, grants := rec.seen(), rec.askedFor(); len(calls) != 0 || len(grants) != 0 {
				t.Errorf("%s from %s: backend calls %v, grants asked %v", path, from, calls, grants)
			}
		}

		site, rec := newSite(t, Granted, nil, changeBackend)
		body := ""
		if path == stopPath {
			body = nobody
		}
		res, answer := send(t, http.MethodPost, site.URL+path, body, nil)
		if res.StatusCode != each.status || len(rec.seen()) != 1 {
			t.Errorf("%s with no Sec-Fetch-Site: %d %s, backend calls %v", path, res.StatusCode, answer, rec.seen())
		}
	}
}

// A Member's start and keep-on reach the backend with no body, and a stop
// with exactly the confirmation, whatever else the page sent with them; each
// names the Member and passes the backend's status on as it answered.
func TestAdminChangesReachTheBackend(t *testing.T) {
	for _, c := range []struct {
		path, sent string
		status     int
		done       string
		want       seen
	}{
		{startPath, "", http.StatusAccepted, starting, seen{http.MethodPost, "/server/start", "player@example.com", ""}},
		{stopPath, nobody, http.StatusAccepted, stopping, seen{http.MethodPost, "/server/stop", "player@example.com", nobody}},
		{stopPath, `{"note":"from the page", "nobody_playing" : true}`, http.StatusAccepted, stopping, seen{http.MethodPost, "/server/stop", "player@example.com", nobody}},
		{keepOnPath, "", http.StatusOK, kept, seen{http.MethodPost, "/server/keep-on", "player@example.com", ""}},
		{keepOnPath, `{"hours":24}`, http.StatusOK, kept, seen{http.MethodPost, "/server/keep-on", "player@example.com", ""}},
	} {
		var (
			mu          sync.Mutex
			contentType string
		)
		site, rec := newSite(t, Granted, nil, func(w http.ResponseWriter, r *http.Request) {
			mu.Lock()
			contentType = r.Header.Get("Content-Type")
			mu.Unlock()
			changeBackend(w, r)
		})
		res, body := send(t, http.MethodPost, site.URL+c.path, c.sent, map[string]string{"Content-Type": "application/json", "Sec-Fetch-Site": "same-origin"})
		if res.StatusCode != c.status || body != c.done {
			t.Errorf("%s %q: %d %s", c.path, c.sent, res.StatusCode, body)
		}
		if res.Header.Get("Content-Type") != "application/json" || res.Header.Get("Cache-Control") != "no-store" {
			t.Errorf("%s: headers %v", c.path, res.Header)
		}
		if calls := rec.seen(); len(calls) != 1 || calls[0] != c.want {
			t.Errorf("%s %q: backend saw %v, want %v", c.path, c.sent, calls, c.want)
		}
		mu.Lock()
		got := contentType
		mu.Unlock()
		if wantType := map[bool]string{true: "application/json", false: ""}[c.want.body != ""]; got != wantType {
			t.Errorf("%s: content type %q, want %q", c.path, got, wantType)
		}
	}
}

// A stop without the Member's confirmation that nobody is playing is
// refused at the site and never reaches the backend.
func TestAStopNeedsTheConfirmation(t *testing.T) {
	for _, sent := range []string{
		"",
		"null",
		"{}",
		"[true]",
		`{"nobody_playing":false}`,
		`{"nobody_playing":"true"}`,
		`{"nobody_playing":1}`,
		`{"nobody_playing":true} {}`,
		`{"nobody_playing":true`,
		`{"nobody_playing":true,"pad":"` + strings.Repeat("x", 1100) + `"}`,
	} {
		site, rec := newSite(t, Granted, nil, changeBackend)
		res, body := send(t, http.MethodPost, site.URL+stopPath, sent, map[string]string{"Content-Type": "application/json", "Sec-Fetch-Site": "same-origin"})
		if res.StatusCode != http.StatusBadRequest || code(t, body) != "confirmation_required" {
			t.Errorf("stop with %.40q: %d %s", sent, res.StatusCode, body)
		}
		if calls := rec.seen(); len(calls) != 0 {
			t.Errorf("stop with %.40q: backend was called: %v", sent, calls)
		}
	}
}

// Each change is signed with the body it carries, after the Member is named,
// and one that can't be signed is never sent.
func TestChangesAreSignedWithTheirBody(t *testing.T) {
	for _, c := range []struct {
		path, body string
		status     int
	}{
		{startPath, "", http.StatusAccepted},
		{stopPath, nobody, http.StatusAccepted},
		{keepOnPath, "", http.StatusOK},
	} {
		var (
			mu         sync.Mutex
			signedBody []byte
			signedNil  bool
			signedFor  string
		)
		site, rec := newSite(t, Granted, nil, changeBackend, func(tool *Tool) {
			tool.Sign = func(r *http.Request, body []byte) error {
				mu.Lock()
				defer mu.Unlock()
				signedBody, signedNil, signedFor = body, body == nil, r.Header.Get(MemberHeader)
				return nil
			}
		})
		res, body := change(t, site.URL, c.path)
		mu.Lock()
		if res.StatusCode != c.status || string(signedBody) != c.body || signedNil != (c.body == "") || signedFor != "player@example.com" {
			t.Errorf("%s: %d %s, signed %q (nil %v) for %q", c.path, res.StatusCode, body, signedBody, signedNil, signedFor)
		}
		mu.Unlock()
		if calls := rec.seen(); len(calls) != 1 || calls[0].body != c.body {
			t.Errorf("%s: backend saw %v", c.path, calls)
		}

		site, rec = newSite(t, Granted, nil, changeBackend, func(tool *Tool) {
			tool.Sign = func(*http.Request, []byte) error { return errors.New("no credentials") }
		})
		res, body = change(t, site.URL, c.path)
		if res.StatusCode != http.StatusServiceUnavailable || code(t, body) != "tool_unavailable" || len(rec.seen()) != 0 {
			t.Errorf("%s unsigned: %d %s, backend calls %v", c.path, res.StatusCode, body, rec.seen())
		}
		if !strings.Contains(rec.logged(), "no credentials") {
			t.Errorf("%s: signing failure not logged: %s", c.path, rec.logged())
		}
	}
}

// The backend's answers the page can read come through: the status once the
// change was made or when nothing needed changing, no server, and a refusal's
// reason, with nothing else from the refusal. Anything else is reported as
// the server not being changeable right now, without the join page, which
// only the status offers.
func TestChangeAnswersArePassedOnOrReported(t *testing.T) {
	answer := func(status int, body string) http.HandlerFunc {
		return func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(status)
			_, _ = io.WriteString(w, body)
		}
	}
	joinPage := func(tool *Tool) { tool.JoinURL = "https://vtt.example.net:30000/join" }
	for _, route := range []struct {
		path string
		// The reason this route gives for refusing, and ones only the other
		// routes give.
		given  string
		others []string
		// The status and body of a change made, and a 202 this route never
		// answers a change with.
		status                int
		done, otherChangeDone string
		// A status with nothing to change for this route, and one that only
		// another route answers 200 in.
		unchanged, otherUnchanged string
	}{
		{startPath, "stopping", []string{"starting", "agent_offline", "not_idle"}, http.StatusAccepted, starting, stopping, ready, stopped},
		{stopPath, "agent_offline", []string{"stopping", "not_idle"}, http.StatusAccepted, stopping, starting, stopped, ready},
		{keepOnPath, "not_idle", []string{"stopping", "starting", "agent_offline"}, http.StatusOK, kept, starting, ready, stopped},
	} {
		path, given := route.path, route.given
		status, done := route.status, route.done
		type reply struct {
			name       string
			backend    http.HandlerFunc
			status     int
			body, code string
		}
		cases := []reply{
			{"done", answer(status, done), status, done, ""},
			{"began the other change", answer(http.StatusAccepted, route.otherChangeDone), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"began in a state no change begins in", answer(http.StatusAccepted, ready), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"nothing to change", answer(http.StatusOK, route.unchanged), http.StatusOK, route.unchanged, ""},
			{"nothing to change in the other change's state", answer(http.StatusOK, route.otherUnchanged), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"nothing to change in an unknown state", answer(http.StatusOK, strings.Replace(ready, `"ready"`, `"unknown"`, 1)), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"no server", answer(http.StatusNotFound, `{"code":"no_server","message":"no host i-0abc"}`), http.StatusNotFound, "{\"code\":\"no_server\"}\n", ""},
			{"another 404", answer(http.StatusNotFound, `{"code":"not_found"}`), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"no server with more after it", answer(http.StatusNotFound, `{"code":"no_server"}{"code":"no_server"}`), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"refused", answer(http.StatusConflict, `{"code":"`+given+`","message":"the host i-0abc can't change","state":"running"}`), http.StatusConflict, "{\"code\":\"" + given + "\"}\n", ""},
			{"refused for an unknown reason", answer(http.StatusConflict, `{"code":"exploded"}`), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"refused with more after it", answer(http.StatusConflict, `{"code":"`+given+`"} and more`), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"refused without a reason", answer(http.StatusConflict, `{"message":"no"}`), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"refused with the reason under another case", answer(http.StatusConflict, `{"Code":"`+given+`"}`), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"refused unreadably", answer(http.StatusConflict, `stopping`), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"status unknown", answer(http.StatusServiceUnavailable, `{"code":"status_unknown"}`), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"backend refused the request", answer(http.StatusBadRequest, `{"code":"confirmation_required"}`), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"AWS refused the signature", answer(http.StatusForbidden, `{"Message":"Forbidden"}`), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"no content", answer(http.StatusNoContent, ""), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"too long", answer(status, `{"pad":"`+strings.Repeat("x", maxResponseBody)+`"}`), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"done without JSON", answer(status, ""), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"nothing to change without JSON", answer(http.StatusOK, starting[:30]), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"done without a status", answer(status, `{}`), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"done in an unknown state", answer(status, strings.Replace(starting, `"starting"`, `"booting"`, 1)), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"nothing to change without the join page", answer(http.StatusOK, `{"state":"ready"}`), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"done with a join page that isn't one", answer(status, strings.Replace(done, `"https://vtt.example.net:30000/join"`, `"not a URL"`, 1)), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"done with its status under other keys", answer(status, `{"STATE":"starting","JOIN_URL":"https://vtt.example.net/join"}`), http.StatusServiceUnavailable, "", "tool_unavailable"},
			{"no server without JSON", answer(http.StatusNotFound, "404 page not found"), http.StatusServiceUnavailable, "", "tool_unavailable"},
		}
		for _, other := range route.others {
			cases = append(cases, reply{"refused for another route's reason, " + other, answer(http.StatusConflict, `{"code":"`+other+`"}`), http.StatusServiceUnavailable, "", "tool_unavailable"})
		}
		for _, c := range cases {
			site, rec := newSite(t, Granted, nil, c.backend, joinPage)
			res, body := change(t, site.URL, path)
			if res.StatusCode != c.status {
				t.Errorf("%s %s: %d %s, want %d", path, c.name, res.StatusCode, body, c.status)
				continue
			}
			if c.code == "" && body != c.body {
				t.Errorf("%s %s: body %s, want %s", path, c.name, body, c.body)
			}
			if c.code != "" {
				if code(t, body) != c.code || !strings.Contains(body, "Foundry's server can't be changed right now") {
					t.Errorf("%s %s: %s", path, c.name, body)
				}
				if strings.Contains(body, "join_url") || strings.Contains(body, "vtt.example.net") {
					t.Errorf("%s %s: the join page or the backend's body came through: %s", path, c.name, body)
				}
				if !strings.Contains(rec.logged(), "level=ERROR") || !strings.Contains(rec.logged(), "foundry backend") {
					t.Errorf("%s %s: not logged as an error: %s", path, c.name, rec.logged())
				}
			}
			if res.Header.Get("Content-Type") != "application/json" || res.Header.Get("Cache-Control") != "no-store" {
				t.Errorf("%s %s: headers %v", path, c.name, res.Header)
			}
		}

		site, rec := newSite(t, Granted, nil, changeBackend, func(tool *Tool) { tool.Backend = "" })
		res, body := change(t, site.URL, path)
		if res.StatusCode != http.StatusServiceUnavailable || code(t, body) != "not_configured" || len(rec.seen()) != 0 {
			t.Errorf("%s with no backend: %d %s, backend calls %v", path, res.StatusCode, body, rec.seen())
		}

		site, _ = newSite(t, Granted, nil, changeBackend, func(tool *Tool) { tool.Backend = "http://127.0.0.1:1" })
		res, body = change(t, site.URL, path)
		if res.StatusCode != http.StatusServiceUnavailable || code(t, body) != "tool_unavailable" || strings.Contains(body, "join_url") {
			t.Errorf("%s with an unreachable backend: %d %s", path, res.StatusCode, body)
		}
	}
}

// A keep-on is the one change whose answer keeps the new idle stop, with the
// count, and only for a running host with no stop under way. The last run
// stays out.
func TestAKeepOnAnswersARunningHostWithItsIdleStop(t *testing.T) {
	const (
		idle = `"idle_stop_at":"2026-12-24T06:40:00Z",`
		run  = `"last_run":{"started_at":"2026-12-23T01:02:00Z"},`
	)
	status := func(state, fields string) string {
		return strings.Replace(statusWith(state, fields), `"agent":"online"`, `"agent":"online","users":0`, 1)
	}
	for _, state := range []string{"starting", "ready", "unresponsive"} {
		sent := status(state, idle)
		site, _ := newSite(t, Granted, nil, answer(http.StatusOK, sent))
		if res, body := change(t, site.URL, keepOnPath); res.StatusCode != http.StatusOK || body != sent {
			t.Errorf("%s: %d %s, want it as the backend answered", state, res.StatusCode, body)
		}
		site, _ = newSite(t, Granted, nil, answer(http.StatusOK, status(state, idle+run)))
		if res, body := change(t, site.URL, keepOnPath); res.StatusCode != http.StatusOK || !sameJSON(body, sent) {
			t.Errorf("%s with a last run: %d %s, want the rest of the status alone", state, res.StatusCode, body)
		}
	}
	for _, state := range []string{"stopped", "stopping", "unknown"} {
		site, _ := newSite(t, Granted, nil, answer(http.StatusOK, status(state, idle)))
		if res, body := change(t, site.URL, keepOnPath); res.StatusCode != http.StatusServiceUnavailable || code(t, body) != "tool_unavailable" {
			t.Errorf("%s: %d %s, want tool_unavailable", state, res.StatusCode, body)
		}
	}
}

func TestChangeAnswersOmitAdminOnlyFields(t *testing.T) {
	for _, route := range []struct {
		path, state string
		status      int
	}{
		{startPath, "starting", http.StatusAccepted},
		{startPath, "ready", http.StatusOK},
		{stopPath, "stopping", http.StatusAccepted},
		{stopPath, "stopped", http.StatusOK},
	} {
		for _, c := range adminOnlyFields {
			site, _ := newSite(t, Granted, nil, answer(route.status, statusWith(route.state, c.fields)))
			res, body := change(t, site.URL, route.path)
			if res.StatusCode != route.status || !sameJSON(body, statusWith(route.state, "")) {
				t.Errorf("%s %d, %s: %d %s, want the rest of the status alone", route.path, route.status, c.name, res.StatusCode, body)
			}
		}
	}
}
