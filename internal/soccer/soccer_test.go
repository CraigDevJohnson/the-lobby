package soccer

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/go-chi/chi/v5"

	"github.com/CraigDevJohnson/the-lobby/internal/backend"
)

// seen is one request the fake backend received.
type seen struct {
	method, path, query, body string
	header                    http.Header
}

// newSite serves the Tool's routes in front of a fake backend.
func newSite(t *testing.T, backend http.HandlerFunc, configure func(*Tool)) (*httptest.Server, *[]seen) {
	t.Helper()
	var calls []seen
	be := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		calls = append(calls, seen{r.Method, r.URL.Path, r.URL.RawQuery, string(b), r.Header.Clone()})
		backend(w, r)
	}))
	t.Cleanup(be.Close)
	tool := &Tool{Backend: be.URL, BaseURL: "https://lobby.example", Log: slog.New(slog.NewTextHandler(io.Discard, nil))}
	if configure != nil {
		configure(tool)
	}
	r := chi.NewRouter()
	tool.Routes(r)
	site := httptest.NewServer(r)
	t.Cleanup(site.Close)
	return site, &calls
}

func do(t *testing.T, method, url, body string) (*http.Response, string) {
	t.Helper()
	req, err := http.NewRequest(method, url, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	return res, string(b)
}

func errorCode(t *testing.T, body string) string {
	t.Helper()
	var e struct{ Code string }
	if err := json.Unmarshal([]byte(body), &e); err != nil {
		t.Fatalf("not a JSON error: %q", body)
	}
	return e.Code
}

func TestLookupsAreForwarded(t *testing.T) {
	site, calls := newSite(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"teams":[]}`))
	}, nil)

	for _, c := range []struct{ get, wantPath, wantQuery string }{
		{"/api/soccer/teams?q=boise+comets&x=1", "/teams", "q=boise+comets"},
		{"/api/soccer/teams/123456", "/teams/123456", ""},
		{"/api/soccer/teams/123456?last_known=true&x=1", "/teams/123456", "last_known=true"},
		{"/api/soccer/teams/123456?last_known=1", "/teams/123456", ""},
		{"/api/soccer/teams/123456/next?last_known=true", "/teams/123456/next", ""},
		{"/api/soccer/teams/123456/next", "/teams/123456/next", ""},
		{"/api/soccer/divisions", "/divisions", ""},
		{"/api/soccer/league", "/league", ""},
		{"/api/soccer/divisions/987/teams", "/divisions/987/teams", ""},
	} {
		res, body := do(t, http.MethodGet, site.URL+c.get, "")
		if res.StatusCode != http.StatusOK || body != `{"teams":[]}` {
			t.Fatalf("%s: %d %q", c.get, res.StatusCode, body)
		}
		if res.Header.Get("Cache-Control") != "no-store" {
			t.Fatalf("%s: lookups must not be cached, got %q", c.get, res.Header.Get("Cache-Control"))
		}
		got := (*calls)[len(*calls)-1]
		if got.path != c.wantPath || got.query != c.wantQuery {
			t.Fatalf("%s reached the backend as %s?%s", c.get, got.path, got.query)
		}
	}
}

func TestTeamIDMustBeANumber(t *testing.T) {
	site, calls := newSite(t, func(http.ResponseWriter, *http.Request) {}, nil)
	for _, get := range []string{"/api/soccer/teams/12ab", "/api/soccer/teams/12ab/next", "/api/soccer/teams/1234567890123/next"} {
		res, body := do(t, http.MethodGet, site.URL+get, "")
		if res.StatusCode != http.StatusBadRequest || errorCode(t, body) != "invalid_team_id" {
			t.Fatalf("%s: %d %q", get, res.StatusCode, body)
		}
	}
	if len(*calls) != 0 {
		t.Fatal("an unusable Team ID reached the backend")
	}
}

// The backend's own errors, including the league being down, come through
// with their status and code so the page can tell them apart.
func TestBackendErrorsComeThrough(t *testing.T) {
	site, _ := newSite(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = w.Write([]byte(`{"code":"league_unavailable","message":"x"}`))
	}, nil)
	res, body := do(t, http.MethodGet, site.URL+"/api/soccer/teams/123456", "")
	if res.StatusCode != http.StatusServiceUnavailable || errorCode(t, body) != "league_unavailable" {
		t.Fatalf("%d %q", res.StatusCode, body)
	}
}

func TestUnreachableBackendIsNotALeagueOutage(t *testing.T) {
	for name, configure := range map[string]func(*Tool){
		"not connected": func(tool *Tool) { tool.Backend = "" },
		"not listening": func(tool *Tool) { tool.Backend = "http://127.0.0.1:1" },
	} {
		site, _ := newSite(t, func(http.ResponseWriter, *http.Request) {}, configure)
		res, body := do(t, http.MethodGet, site.URL+"/api/soccer/divisions", "")
		if res.StatusCode != http.StatusServiceUnavailable || errorCode(t, body) != "tool_unavailable" {
			t.Fatalf("%s: %d %q", name, res.StatusCode, body)
		}
		res, _ = do(t, http.MethodGet, site.URL+"/soccer/link/abc.ics", "")
		if res.StatusCode != http.StatusServiceUnavailable {
			t.Fatalf("%s: a calendar app must get 503, not %d, so it keeps its last copy", name, res.StatusCode)
		}
	}
}

// AWS answers 403 when it refuses the site's signature; that is the Tool
// being unavailable, never something to show a Visitor as it is.
func TestRefusedSignatureIsUnavailable(t *testing.T) {
	site, _ := newSite(t, func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusForbidden)
		_, _ = w.Write([]byte(`{"Message":"Forbidden"}`))
	}, nil)
	res, body := do(t, http.MethodGet, site.URL+"/api/soccer/divisions", "")
	if res.StatusCode != http.StatusServiceUnavailable || errorCode(t, body) != "tool_unavailable" {
		t.Fatalf("%d %q", res.StatusCode, body)
	}
}

func TestDownloadPassesTheChoiceAndTheFile(t *testing.T) {
	site, calls := newSite(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/calendar; charset=utf-8")
		w.Header().Set("Content-Disposition", `attachment; filename="comets.ics"`)
		_, _ = w.Write([]byte("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n"))
	}, nil)
	choice := `{"team_ids":["123456"],"excluded":["g2"],"since":"2000-01-01T00:00:00Z"}`
	res, body := do(t, http.MethodPost, site.URL+"/api/soccer/calendar", choice)
	if res.StatusCode != http.StatusOK || !strings.HasPrefix(body, "BEGIN:VCALENDAR") {
		t.Fatalf("%d %q", res.StatusCode, body)
	}
	if got := res.Header.Get("Content-Disposition"); got != `attachment; filename="comets.ics"` {
		t.Fatalf("Content-Disposition %q", got)
	}
	if got := (*calls)[0]; got.method != http.MethodPost || got.path != "/calendar" || got.body != choice {
		t.Fatalf("backend saw %s %s %q", got.method, got.path, got.body)
	}
}

// A Session link follows every game for the chosen Teams. Whatever the page
// sends besides the Teams is refused, so download exclusions cannot narrow it.
func TestSessionLinkCoversAllGamesForTheTeams(t *testing.T) {
	site, calls := newSite(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write([]byte(`{"token":"dG9rZW4","url":"http://elsewhere/dG9rZW4.ics","teams":[{"id":"123456","name":"Boise Comets"}],"failed":[]}`))
	}, nil)

	res, body := do(t, http.MethodPost, site.URL+"/api/soccer/links", `{"team_ids":["123456","654321"]}`)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("%d %q", res.StatusCode, body)
	}
	var out struct {
		URL   string
		Teams []struct{ Name string }
	}
	if err := json.Unmarshal([]byte(body), &out); err != nil {
		t.Fatal(err)
	}
	if out.URL != "https://lobby.example/soccer/link/dG9rZW4.ics" {
		t.Fatalf("link %q is not on the site's own address", out.URL)
	}
	if len(out.Teams) != 1 || out.Teams[0].Name != "Boise Comets" {
		t.Fatalf("teams %v", out.Teams)
	}
	var sent map[string]any
	if err := json.Unmarshal([]byte((*calls)[0].body), &sent); err != nil {
		t.Fatal(err)
	}
	if len(sent) != 2 || sent["since"] != "2000-01-01T00:00:00Z" {
		t.Fatalf("backend was sent %v; want only the Teams and a since before any Session", sent)
	}

	res, body = do(t, http.MethodPost, site.URL+"/api/soccer/links", `{"team_ids":["123456"],"excluded":["g2"]}`)
	if res.StatusCode != http.StatusBadRequest || errorCode(t, body) != "bad_request" {
		t.Fatalf("a link request carrying exclusions: %d %q", res.StatusCode, body)
	}
	if len(*calls) != 1 {
		t.Fatal("a refused link request reached the backend")
	}
}

func TestSessionLinkFailureComesThrough(t *testing.T) {
	site, _ := newSite(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = w.Write([]byte(`{"code":"league_unavailable","message":"x"}`))
	}, nil)
	res, body := do(t, http.MethodPost, site.URL+"/api/soccer/links", `{"team_ids":["123456"]}`)
	if res.StatusCode != http.StatusServiceUnavailable || errorCode(t, body) != "league_unavailable" {
		t.Fatalf("%d %q", res.StatusCode, body)
	}
}

func TestCalendarAppFetchesALink(t *testing.T) {
	status := http.StatusOK
	site, calls := newSite(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/calendar; charset=utf-8")
		w.Header().Set("Cache-Control", "private, max-age=900")
		w.WriteHeader(status)
		if r.Method != http.MethodHead {
			_, _ = w.Write([]byte("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n"))
		}
	}, nil)

	req, _ := http.NewRequest(http.MethodGet, site.URL+"/soccer/link/dG9rZW4.ics", nil)
	req.Header.Set("User-Agent", "iOS/26.0 dataaccessd/1.0")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	b, _ := io.ReadAll(res.Body)
	res.Body.Close()
	if res.StatusCode != http.StatusOK || !strings.HasPrefix(string(b), "BEGIN:VCALENDAR") {
		t.Fatalf("%d %q", res.StatusCode, b)
	}
	if res.Header.Get("Content-Type") != "text/calendar; charset=utf-8" || res.Header.Get("Cache-Control") != "private, max-age=900" {
		t.Fatalf("headers %v", res.Header)
	}
	got := (*calls)[0]
	if got.path != "/links/dG9rZW4.ics" || got.header.Get("User-Agent") != "iOS/26.0 dataaccessd/1.0" {
		t.Fatalf("backend saw %s from %q", got.path, got.header.Get("User-Agent"))
	}

	res, _ = do(t, http.MethodHead, site.URL+"/soccer/link/dG9rZW4.ics", "")
	if res.StatusCode != http.StatusOK || (*calls)[1].method != http.MethodHead {
		t.Fatalf("HEAD: %d, backend saw %s", res.StatusCode, (*calls)[1].method)
	}

	// The league failing must reach the calendar app as a failure.
	status = http.StatusServiceUnavailable
	res, _ = do(t, http.MethodGet, site.URL+"/soccer/link/dG9rZW4.ics", "")
	if res.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("status %d, want the backend's 503", res.StatusCode)
	}

	res, body := do(t, http.MethodGet, site.URL+"/soccer/link/not%20a%20token", "")
	if res.StatusCode != http.StatusNotFound || errorCode(t, body) != "invalid_link" {
		t.Fatalf("%d %q", res.StatusCode, body)
	}
}

func retire(token string) func(*Tool) {
	sum := sha256.Sum256([]byte(token))
	return func(tool *Tool) { tool.RetiredSessionLinkSHA256 = hex.EncodeToString(sum[:]) }
}

func TestARetiredSessionLinkIsGone(t *testing.T) {
	const retired = "aW52ZW50ZWQ"
	for _, c := range []struct {
		name      string
		configure func(*Tool)
		link      string
		gone      bool
	}{
		{"the retired link", retire(retired), retired + ".ics", true},
		{"without its ending", retire(retired), retired, true},
		{"with a query", retire(retired), retired + ".ics?refresh=1", true},
		{"without its ending, with a query", retire(retired), retired + "?refresh=1", true},
		{"a link one character away", retire(retired), "aW52ZW50ZWR.ics", false},
		{"a longer link that starts the same", retire(retired), retired + "A.ics", false},
		{"no link retired", nil, retired + ".ics", false},
	} {
		for _, method := range []string{http.MethodGet, http.MethodHead} {
			t.Run(method+" "+c.name, func(t *testing.T) {
				site, calls := newSite(t, func(w http.ResponseWriter, _ *http.Request) {
					w.Header().Set("Content-Type", "text/calendar; charset=utf-8")
					w.Header().Set("Cache-Control", "private, max-age=900")
				}, c.configure)
				res, body := do(t, method, site.URL+"/soccer/link/"+c.link, "")
				if !c.gone {
					path, _, _ := strings.Cut(c.link, "?")
					if res.StatusCode != http.StatusOK || res.Header.Get("Cache-Control") != "private, max-age=900" {
						t.Fatalf("%d %v, want the backend's answer", res.StatusCode, res.Header)
					}
					if len(*calls) != 1 || (*calls)[0].method != method || (*calls)[0].path != "/links/"+path {
						t.Fatalf("backend saw %v", *calls)
					}
					return
				}
				if res.StatusCode != http.StatusGone || res.Header.Get("Cache-Control") != "no-store" {
					t.Fatalf("%d, Cache-Control %q; want 410 and no-store", res.StatusCode, res.Header.Get("Cache-Control"))
				}
				if method == http.MethodGet && errorCode(t, body) != "link_retired" {
					t.Fatalf("body %q", body)
				}
				if len(*calls) != 0 {
					t.Fatal("the retired link reached the backend")
				}
			})
		}
	}
}

func TestARetiredSessionLinkIsNotIssuedAgain(t *testing.T) {
	const retired = "aW52ZW50ZWQ"
	for _, c := range []struct {
		name      string
		configure func(*Tool)
		token     string
		status    int
	}{
		{"the retired link", retire(retired), retired, http.StatusGone},
		{"with its ending", retire(retired), retired + ".ics", http.StatusGone},
		{"another link", retire(retired), "aW52ZW50ZWR", http.StatusCreated},
		{"no link retired", nil, retired, http.StatusCreated},
	} {
		t.Run(c.name, func(t *testing.T) {
			site, _ := newSite(t, func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(http.StatusCreated)
				_ = json.NewEncoder(w).Encode(map[string]any{"token": c.token, "teams": []any{}})
			}, c.configure)
			res, body := do(t, http.MethodPost, site.URL+"/api/soccer/links", `{"team_ids":["123456"]}`)
			if res.StatusCode != c.status || res.Header.Get("Cache-Control") != "no-store" {
				t.Fatalf("%d, Cache-Control %q %q; want %d and no-store", res.StatusCode, res.Header.Get("Cache-Control"), body, c.status)
			}
			if c.status == http.StatusCreated {
				if want := "https://lobby.example/soccer/link/" + c.token + ".ics"; !strings.Contains(body, want) {
					t.Fatalf("%q, want the link %s", body, want)
				}
				return
			}
			if errorCode(t, body) != "link_retired" || strings.Contains(body, retired) {
				t.Fatalf("body %q", body)
			}
		})
	}
}

func TestRequestsToTheBackendAreSigned(t *testing.T) {
	creds := aws.CredentialsProvider(credentials.NewStaticCredentialsProvider("AKIDEXAMPLE", "secret", ""))
	site, calls := newSite(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/calendar")
	}, func(tool *Tool) { tool.Sign = backend.SigV4(creds, "us-west-2") })

	do(t, http.MethodPost, site.URL+"/api/soccer/calendar", `{"team_ids":["123456"]}`)
	auth := (*calls)[0].header.Get("Authorization")
	if !strings.HasPrefix(auth, "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/") || !strings.Contains(auth, "/us-west-2/lambda/aws4_request") {
		t.Fatalf("Authorization %q", auth)
	}
}

// A failed call to the backend is logged without the address it called, so
// a link's token and a search stay out of the logs.
func TestBackendFailuresAreLoggedWithoutTheAddress(t *testing.T) {
	var logged bytes.Buffer
	site, _ := newSite(t, func(http.ResponseWriter, *http.Request) {}, func(tool *Tool) {
		tool.Backend = "http://127.0.0.1:1"
		tool.Log = slog.New(slog.NewTextHandler(&logged, nil))
	})
	do(t, http.MethodGet, site.URL+"/soccer/link/c2VjcmV0dG9rZW4.ics", "")
	do(t, http.MethodGet, site.URL+"/api/soccer/teams?q=privatesearch", "")
	if logged.Len() == 0 {
		t.Fatal("the failures were not logged")
	}
	for _, secret := range []string{"c2VjcmV0dG9rZW4", "privatesearch"} {
		if strings.Contains(logged.String(), secret) {
			t.Fatalf("log carries %q: %s", secret, logged.String())
		}
	}
}

// A redirect from the backend is never followed, so nothing the site sends
// with a request goes anywhere but the backend, and it is reported as the
// Tool being unavailable rather than passed on.
func TestRedirectsAreNotFollowed(t *testing.T) {
	var elsewhere sync.Mutex
	var reached []string
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		elsewhere.Lock()
		reached = append(reached, r.Method+" "+r.URL.Path)
		elsewhere.Unlock()
		w.Header().Set("Content-Type", "text/calendar")
		_, _ = w.Write([]byte("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n"))
	}))
	t.Cleanup(other.Close)
	for _, status := range []int{http.StatusMovedPermanently, http.StatusFound, http.StatusSeeOther, http.StatusTemporaryRedirect, http.StatusPermanentRedirect} {
		site, _ := newSite(t, func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, other.URL+r.URL.Path, status)
		}, nil)
		for _, c := range []struct{ method, path, body string }{
			{http.MethodGet, "/api/soccer/divisions", ""},
			{http.MethodPost, "/api/soccer/calendar", `{"team_ids":["123456"]}`},
			{http.MethodPost, "/api/soccer/links", `{"team_ids":["123456"]}`},
		} {
			res, body := do(t, c.method, site.URL+c.path, c.body)
			if res.StatusCode != http.StatusServiceUnavailable || errorCode(t, body) != "tool_unavailable" {
				t.Errorf("redirect %d on %s %s: %d %q", status, c.method, c.path, res.StatusCode, body)
			}
		}
		res, _ := do(t, http.MethodGet, site.URL+"/soccer/link/dG9rZW4.ics", "")
		if res.StatusCode != http.StatusServiceUnavailable {
			t.Errorf("redirect %d on a calendar link: %d, want 503 so the app keeps its last copy", status, res.StatusCode)
		}
	}
	elsewhere.Lock()
	defer elsewhere.Unlock()
	if len(reached) != 0 {
		t.Errorf("a redirect was followed: %q", reached)
	}
}

// An answer that breaks off after its status is reported, never passed on
// as a 200 with half a calendar or half a list of Teams.
func TestABrokenAnswerIsReported(t *testing.T) {
	site, _ := newSite(t, func(w http.ResponseWriter, _ *http.Request) {
		conn, buf, err := http.NewResponseController(w).Hijack()
		if err != nil {
			t.Error(err)
			return
		}
		defer conn.Close()
		_, _ = buf.WriteString("HTTP/1.1 200 OK\r\nContent-Type: text/calendar\r\nContent-Length: 1000\r\n\r\nBEGIN:VCALENDAR\r\n")
		_ = buf.Flush()
	}, nil)
	res, body := do(t, http.MethodGet, site.URL+"/api/soccer/divisions", "")
	if res.StatusCode != http.StatusServiceUnavailable || errorCode(t, body) != "tool_unavailable" {
		t.Fatalf("broken lookup: %d %q", res.StatusCode, body)
	}
	res, _ = do(t, http.MethodGet, site.URL+"/soccer/link/dG9rZW4.ics", "")
	if res.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("broken calendar link: %d, want 503 so the app keeps its last copy", res.StatusCode)
	}
}

// An answer of exactly the limit comes through whole; one byte more is
// refused rather than cut short and passed on.
func TestALongAnswerIsRefused(t *testing.T) {
	calendar := func(n int) string {
		head := "BEGIN:VCALENDAR\r\n"
		return head + strings.Repeat("X", n-len(head))
	}
	size := maxResponseBody
	site, _ := newSite(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/calendar")
		_, _ = io.WriteString(w, calendar(size))
	}, nil)
	res, body := do(t, http.MethodGet, site.URL+"/soccer/link/dG9rZW4.ics", "")
	if res.StatusCode != http.StatusOK || len(body) != maxResponseBody {
		t.Fatalf("answer at the limit: %d, %d bytes, want 200 and %d", res.StatusCode, len(body), maxResponseBody)
	}

	size = maxResponseBody + 1
	res, _ = do(t, http.MethodGet, site.URL+"/soccer/link/dG9rZW4.ics", "")
	if res.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("long calendar: %d, want 503", res.StatusCode)
	}
	res, body = do(t, http.MethodPost, site.URL+"/api/soccer/calendar", `{"team_ids":["123456"]}`)
	if res.StatusCode != http.StatusServiceUnavailable || errorCode(t, body) != "tool_unavailable" {
		t.Fatalf("long download: %d %q", res.StatusCode, body)
	}
}

// The deployed site passes its own client, with a timeout. Its redirect
// policy is overridden on a copy, never on the client itself, and its
// timeout still holds.
func TestAConfiguredClientKeepsItsTimeoutButNotItsRedirects(t *testing.T) {
	var elsewhere sync.Mutex
	followed := 0
	other := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		elsewhere.Lock()
		followed++
		elsewhere.Unlock()
	}))
	t.Cleanup(other.Close)
	follow := func(*http.Request, []*http.Request) error { return nil }
	client := &http.Client{Timeout: 200 * time.Millisecond, CheckRedirect: follow}
	stall := make(chan struct{})
	defer close(stall) // before the servers close, which wait for the stalled answer
	site, _ := newSite(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/divisions" {
			http.Redirect(w, r, other.URL+"/divisions", http.StatusFound)
			return
		}
		w.Header().Set("Content-Type", "text/calendar")
		w.WriteHeader(http.StatusOK)
		http.NewResponseController(w).Flush()
		<-stall
	}, func(tool *Tool) { tool.Client = client })

	res, body := do(t, http.MethodGet, site.URL+"/api/soccer/divisions", "")
	if res.StatusCode != http.StatusServiceUnavailable || errorCode(t, body) != "tool_unavailable" {
		t.Fatalf("redirect: %d %q", res.StatusCode, body)
	}
	elsewhere.Lock()
	if followed != 0 {
		t.Errorf("the configured client followed a redirect")
	}
	elsewhere.Unlock()
	// follow allows every redirect; an override set on the client itself would refuse it.
	if client.CheckRedirect == nil || client.CheckRedirect(nil, nil) != nil || client.Timeout != 200*time.Millisecond {
		t.Errorf("the configured client was changed: %+v", client)
	}

	start := time.Now()
	res, _ = do(t, http.MethodGet, site.URL+"/soccer/link/dG9rZW4.ics", "")
	if res.StatusCode != http.StatusServiceUnavailable || time.Since(start) > 5*time.Second {
		t.Fatalf("stalled answer: %d after %s, want 503 once the client's timeout passes", res.StatusCode, time.Since(start))
	}
}

// Lobby Admin's Site card asks GET /healthz, signed, and counts only a 2xx
// as an answer: trouble, a refused signature, a redirect or no backend at
// all is not answering.
func TestPingAsksTheHealthCheck(t *testing.T) {
	creds := aws.CredentialsProvider(credentials.NewStaticCredentialsProvider("AKIDEXAMPLE", "secret", ""))
	answer := http.StatusNoContent
	var tool *Tool
	_, calls := newSite(t, func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(answer)
	}, func(c *Tool) {
		c.Sign = backend.SigV4(creds, "us-west-2")
		tool = c
	})
	if err := tool.Ping(context.Background()); err != nil {
		t.Fatalf("204: %v", err)
	}
	got := (*calls)[0]
	if got.method != http.MethodGet || got.path != "/healthz" || !strings.HasPrefix(got.header.Get("Authorization"), "AWS4-HMAC-SHA256 ") {
		t.Errorf("asked %s %s with Authorization %q", got.method, got.path, got.header.Get("Authorization"))
	}
	for _, status := range []int{http.StatusServiceUnavailable, http.StatusForbidden, http.StatusFound} {
		answer = status
		if err := tool.Ping(context.Background()); err == nil {
			t.Errorf("%d counted as answering", status)
		}
	}
	tool.Backend = ""
	if err := tool.Ping(context.Background()); err == nil {
		t.Error("no backend counted as answering")
	}
}

// Lobby Admin's Site card also asks GET /league, signed, whether the league's
// schedule service is answering. Only a 200 that says so counts as an answer.
func TestLeagueAnsweringAsksTheBackend(t *testing.T) {
	creds := aws.CredentialsProvider(credentials.NewStaticCredentialsProvider("AKIDEXAMPLE", "secret", ""))
	status, answer := http.StatusOK, ""
	var tool *Tool
	_, calls := newSite(t, func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(status)
		_, _ = w.Write([]byte(answer))
	}, func(c *Tool) {
		c.Sign = backend.SigV4(creds, "us-west-2")
		tool = c
	})
	for _, c := range []struct {
		name      string
		status    int
		answer    string
		answering bool
		fails     bool
	}{
		{name: "answering", status: http.StatusOK, answer: `{"answering":true}`, answering: true},
		{name: "not answering", status: http.StatusOK, answer: `{"answering":false}`},
		{name: "field missing", status: http.StatusOK, answer: `{}`, fails: true},
		{name: "field null", status: http.StatusOK, answer: `{"answering":null}`, fails: true},
		{name: "not a boolean", status: http.StatusOK, answer: `{"answering":"false"}`, fails: true},
		{name: "not 200", status: http.StatusNotFound, answer: `{"answering":false}`, fails: true},
		{name: "not JSON", status: http.StatusOK, answer: `<!doctype html>`, fails: true},
	} {
		status, answer = c.status, c.answer
		answering, err := tool.LeagueAnswering(context.Background())
		if (err != nil) != c.fails || answering != c.answering {
			t.Errorf("%s: answering %v, err %v", c.name, answering, err)
		}
	}
	got := (*calls)[0]
	if got.method != http.MethodGet || got.path != "/league" || !strings.HasPrefix(got.header.Get("Authorization"), "AWS4-HMAC-SHA256 ") {
		t.Errorf("asked %s %s with Authorization %q", got.method, got.path, got.header.Get("Authorization"))
	}
	tool.Backend = ""
	if _, err := tool.LeagueAnswering(context.Background()); err == nil {
		t.Error("no backend said whether the league is answering")
	}
}

// The backend's POST /calendar and POST /events take the 20 Team IDs of a
// daily update, so the site itself keeps a person's pick to ten Teams, and
// answers an eleventh as the backend answers it on POST /links.
func TestAPickHoldsTenTeams(t *testing.T) {
	const refusal = `{"code":"invalid_team_id","details":["at most 10 teams can be combined"],"message":"check the team IDs"}` + "\n"
	for name, site := range map[string]func() (m *memberSite, path, calendar string){
		"download": func() (*memberSite, string, string) {
			m := newMemberSite(t)
			m.league.file = gameFile("101")
			return m, "/api/soccer/calendar", ""
		},
		"Add to Google": func() (*memberSite, string, string) {
			m, _ := newGoogleSite(t)
			connect(t, m, same)
			return m, AddGooglePath, `,"calendar_id":"` + familyCalendar + `"`
		},
		"Add to iCloud": func() (*memberSite, string, string) {
			m, f := newICloudSite(t)
			m.icloudConnect(t, applePassword)
			return m, AddICloudPath, `,"calendar_id":"` + f.url + `/123/calendars/family/"`
		},
	} {
		t.Run(name, func(t *testing.T) {
			m, path, calendar := site()
			press := func(ids []string) (*http.Response, string) {
				return m.call(t, http.MethodPost, path, strings.TrimSuffix(pick(ids), "}")+calendar+"}")
			}
			// A Team ID given twice counts once, as the backend counts.
			ten := append(idsFrom(100001, 10), "100001", " 100002 ")
			if res, body := press(ten); res.StatusCode != http.StatusOK || len(m.league.asked) != 1 {
				t.Fatalf("ten Teams: %d %s, backend asked %q", res.StatusCode, body, m.league.asked)
			}
			res, body := press(idsFrom(100001, 11))
			if res.StatusCode != http.StatusBadRequest || body != refusal || res.Header.Get("Content-Type") != "application/json" || res.Header.Get("Cache-Control") != "no-store" {
				t.Errorf("eleven Teams: %d %v %s", res.StatusCode, res.Header, body)
			}
			if len(m.league.asked) != 1 {
				t.Errorf("the backend was asked for eleven Teams: %s", m.league.asked[1])
			}
		})
	}
}
