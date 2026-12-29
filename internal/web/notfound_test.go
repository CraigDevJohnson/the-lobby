package web

import (
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"regexp"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/go-chi/chi/v5"

	"github.com/CraigDevJohnson/the-lobby/internal/tools"
)

func notFoundRouter() http.Handler {
	r := chi.NewRouter()
	(&Handler{UI: testUI, Log: slog.New(slog.DiscardHandler)}).Routes(r)
	return r
}

func ask(h http.Handler, method, target string) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(method, target, nil))
	return rec
}

// An address a person typed, or a chat app or autocorrect changed, that has a
// page under another spelling goes to that page, with its query.
func TestAPageAddressWithASlashOrTheWrongCaseGoesToThePage(t *testing.T) {
	h := notFoundRouter()
	for target, want := range map[string]string{
		"/soccer/":                       "/soccer",
		"/Soccer":                        "/soccer",
		"/SOCCER/":                       "/soccer",
		"/soccer//":                      "/soccer",
		"/soccer/?team=910101&team=2":    "/soccer?team=910101&team=2",
		"/Soccer?team=910101":            "/soccer?team=910101",
		"/%73occer":                      "/soccer",
		"/soccer%2F":                     "/soccer",
		"/privacy/":                      "/privacy",
		"/Account/":                      "/account",
		"/Minecraft/Admin/":              "/minecraft/admin",
		"/Foundry/":                      "/foundry",
		"/lobby/":                        "/lobby",
		"/Lobby":                         "/lobby",
		"/Lobby/?signin=failed":          "/lobby?signin=failed",
		"/vip/":                          "/vip",
		"/VIP":                           "/vip",
		"/VIP/?a=1&a=2":                  "/vip?a=1&a=2",
		"/lobby/ADMIN":                   "/lobby/admin",
		"/Wish/":                         "/wish",
		"/admin/":                        "/admin",
		"//":                             "/",
		"/soccer/?next=//evil.example/x": "/soccer?next=//evil.example/x",
	} {
		for _, method := range []string{http.MethodGet, http.MethodHead} {
			rec := ask(h, method, target)
			if rec.Code != http.StatusPermanentRedirect || rec.Header().Get("Location") != want {
				t.Errorf("%s %s: %d to %q, want 308 to %q", method, target, rec.Code, rec.Header().Get("Location"), want)
			}
			if cache := rec.Header().Get("Cache-Control"); cache != "no-store" {
				t.Errorf("%s %s: Cache-Control %q, want no-store", method, target, cache)
			}
		}
	}
}

// A redirect never leads off the site, whatever the address says: it goes to
// a known page's own path, which has no way to name another host.
func TestNoAddressMakesTheRedirectLeaveTheSite(t *testing.T) {
	h := notFoundRouter()
	for _, target := range []string{
		"//evil.example/", "//evil.example", "///evil.example/", "/%2F%2Fevil.example/", "/%2f%2fevil.example",
		`/\evil.example`, `/\evil.example/`, `/%5Cevil.example/`, "/%5cevil.example", `/\\evil.example`,
		"/soccer/..//evil.example/", "/soccer/%2e%2e/%2fevil.example/", "/https://evil.example/", "/@evil.example/",
		"/soccer/?x=//evil.example", "/Soccer/?//evil.example", "/%09/evil.example/", "/.//evil.example/",
		"/?//evil.example/", "/?@evil.example/", "/vip?//evil.example/", "/vip?next=https://evil.example/", "/Lobby/?//evil.example/",
	} {
		rec := ask(h, http.MethodGet, target)
		loc := rec.Header().Get("Location")
		u, err := url.Parse(loc)
		if rec.Code == http.StatusPermanentRedirect || rec.Code == http.StatusSeeOther {
			if err != nil || u.Host != "" || u.Scheme != "" || !strings.HasPrefix(loc, "/") || strings.HasPrefix(loc, "//") || strings.Contains(loc, `\`) {
				t.Errorf("%s redirects to %q, which a browser could read as another site", target, loc)
			}
			if p := u.Path; p != "/soccer" && p != "/" && p != "/lobby" {
				t.Errorf("%s redirects to %q, which is not a known page", target, loc)
			}
			continue
		}
		if rec.Code != http.StatusNotFound || loc != "" {
			t.Errorf("%s: %d with Location %q, want the not-found page", target, rec.Code, loc)
		}
	}
}

// Anything else gets the site's own not-found page, with a 404 that no cache
// keeps, for a GET or a HEAD.
func TestAnUnknownAddressGetsTheNotFoundPage(t *testing.T) {
	h := notFoundRouter()
	for _, target := range []string{
		"/nope", "/soccer/x", "/Soccer/x/", "//evil.example/", "/%2F%2Fevil.example/", `/\evil.example`,
		// Not page routes: a share link keeps its address, and the signed-out
		// page, the sign-in routes and the health check have no other spelling.
		"/wish/shared/", "/Wish/Shared", "/signed-out/", "/Signed-Out", "/signin/", "/signout/", "/healthz/", "/Healthz",
		"/favicon.ico", "/assets", "/api",
	} {
		for _, method := range []string{http.MethodGet, http.MethodHead} {
			rec := ask(h, method, target)
			if rec.Code != http.StatusNotFound || rec.Header().Get("Location") != "" {
				t.Errorf("%s %s: %d (Location %q), want 404", method, target, rec.Code, rec.Header().Get("Location"))
				continue
			}
			if ct := rec.Header().Get("Content-Type"); ct != "text/html; charset=utf-8" {
				t.Errorf("%s %s: Content-Type %q, want HTML", method, target, ct)
			}
			if cache := rec.Header().Get("Cache-Control"); cache != "no-store" {
				t.Errorf("%s %s: Cache-Control %q, want no-store", method, target, cache)
			}
			// The recorder keeps the body of a HEAD that a server would drop.
			if method == http.MethodGet && rec.Body.String() != "page not found" {
				t.Errorf("GET %s: body %q, want the not-found page", target, rec.Body.String())
			}
		}
	}
}

// The API, the built files and calendar apps' links keep chi's plain 404, and
// so does anything that is not a GET or a HEAD.
func TestProgramsAndOtherMethodsKeepThePlainNotFound(t *testing.T) {
	h := notFoundRouter()
	for method, targets := range map[string][]string{
		http.MethodGet:  {"/api/nope", "/api/", "/API/nope", "/soccer/link/missing.ics", "/soccer/link/"},
		http.MethodHead: {"/api/nope", "/soccer/link/missing.ics"},
		http.MethodPost: {"/nope", "/soccer/", "/Soccer", "/api/nope"},
	} {
		for _, target := range targets {
			rec := ask(h, method, target)
			if target == "/API/nope" {
				// Another spelling is another address: a person's, so a page.
				if rec.Code != http.StatusNotFound || rec.Body.String() != "page not found" {
					t.Errorf("%s %s: %d %q, want the not-found page", method, target, rec.Code, rec.Body.String())
				}
				continue
			}
			// The recorder keeps the body of a HEAD that a server would drop.
			if rec.Code != http.StatusNotFound || (method == http.MethodGet && rec.Body.String() != "404 page not found\n") ||
				rec.Header().Get("Location") != "" || strings.HasPrefix(rec.Header().Get("Content-Type"), "text/html") {
				t.Errorf("%s %s: %d %q (%s), want the plain 404", method, target, rec.Code, rec.Body.String(), rec.Header().Get("Content-Type"))
			}
		}
	}
}

// A built site that lacks the page, as a checkout without `task ui:build`
// does, still answers 404.
func TestWithoutTheBuiltPageAnUnknownAddressStillAnswers404(t *testing.T) {
	r := chi.NewRouter()
	(&Handler{UI: fstest.MapFS{}, Log: slog.New(slog.DiscardHandler)}).Routes(r)
	rec := ask(r, http.MethodGet, "/nope")
	if rec.Code != http.StatusNotFound {
		t.Fatalf("%d, want 404", rec.Code)
	}
}

// Every page address in web/src/pages.ts is either one the site sends a
// wrong spelling to, or one that is left out on purpose. A new page has to
// be put in one list or the other.
func TestEveryPageAddressIsSentOrLeftOutOnPurpose(t *testing.T) {
	src, err := os.ReadFile("../../web/src/pages.ts")
	if err != nil {
		t.Fatal(err)
	}
	leftOut := map[string]bool{"/wish/shared": true, "/signed-out": true}
	seen := map[string]bool{"/": true}
	for _, m := range regexp.MustCompile(`\bpath: "(/[^"]*)"`).FindAllStringSubmatch(string(src), -1) {
		path := m[1]
		seen[path] = true
		if leftOut[path] == pagePaths[path] {
			t.Errorf("%s: it must be in pagePaths in internal/web/ui.go or on the left-out list here, not both and not neither", path)
		}
	}
	// A bookmarked Tool address may now point at another Tool's page.
	for _, tool := range tools.All {
		if tool.Redirect != "" && seen[tool.Redirect] {
			seen[tool.Path] = true
		}
	}
	for path := range pagePaths {
		if !seen[path] {
			t.Errorf("%s is in pagePaths but neither serves nor redirects to a page in web/src/pages.ts", path)
		}
	}
}
