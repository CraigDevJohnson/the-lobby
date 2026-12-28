package app

import (
	"io/fs"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"

	"github.com/CraigDevJohnson/the-lobby/internal/devices"
	"github.com/CraigDevJohnson/the-lobby/internal/soccer"
	"github.com/CraigDevJohnson/the-lobby/internal/tools"
	"github.com/CraigDevJohnson/the-lobby/internal/web"
)

// An address the site has no page for is answered by the site's own router,
// where every Tool's routes and the devices' group sit beside the pages, as it
// is by the pages' router alone (internal/web).
func TestUnknownAddressesAreAnsweredByTheSiteRouter(t *testing.T) {
	site, err := New(t.Context(), Config{Env: "local", SoccerURL: "http://127.0.0.1:1"}, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	routes := site.Handler.(chi.Routes)
	ask := func(method, target string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		site.ServeHTTP(rec, httptest.NewRequest(method, target, nil))
		return rec
	}

	// Each page's variants go to the page's own address, and that address is
	// a route. The Landing page and The VIP Lobby can then redirect by cookie.
	pages := []string{"/lobby", "/vip", "/privacy", "/account", devices.PagePath}
	for _, tool := range tools.All {
		pages = append(pages, tool.Path)
	}
	for _, page := range pages {
		if routes.Find(chi.NewRouteContext(), http.MethodGet, page) != page {
			t.Errorf("GET %s is not a route of the site", page)
		}
		for target, want := range map[string]string{
			page + "/":                      page,
			strings.ToUpper(page):           page,
			strings.ToUpper(page) + "/?x=1": page + "?x=1",
		} {
			rec := ask(http.MethodGet, target)
			if rec.Code != http.StatusPermanentRedirect || rec.Header().Get("Location") != want {
				t.Errorf("GET %s: %d to %q, want 308 to %q", target, rec.Code, rec.Header().Get("Location"), want)
			}
		}
	}

	// What is not a page's address is not sent anywhere.
	for _, target := range []string{
		"//evil.example/", "/%2F%2Fevil.example/", `/\evil.example`, "/nope", "/wish/shared/", "/signed-out/", "/signin/",
	} {
		rec := ask(http.MethodGet, target)
		if rec.Code != http.StatusNotFound || rec.Header().Get("Location") != "" {
			t.Errorf("GET %s: %d with Location %q, want 404", target, rec.Code, rec.Header().Get("Location"))
		}
		// Without built screens, which a checkout has until `task ui:build`,
		// the answer is the plain 404 and there is no page to look at.
		if _, err := fs.Stat(web.UI(), "not-found.html"); err == nil {
			if ct := rec.Header().Get("Content-Type"); ct != "text/html; charset=utf-8" || rec.Header().Get("Cache-Control") != "no-store" {
				t.Errorf("GET %s: %s, %s, want the HTML page that no cache keeps", target, ct, rec.Header().Get("Cache-Control"))
			}
			// The page names no Tool but Let's Plan Soccer, the one that is public.
			var links []string
			for _, m := range regexp.MustCompile(`<a [^>]*href="([^"]*)"`).FindAllStringSubmatch(rec.Body.String(), -1) {
				links = append(links, m[1])
			}
			if want := []string{"/", "/", "/soccer", "/privacy"}; !slices.Equal(links, want) {
				t.Errorf("GET %s: the page links to %q, want %q", target, links, want)
			}
		}
	}

	// The API, the built files and the calendar links keep their answers.
	rec := ask(http.MethodGet, "/api/nope")
	if rec.Code != http.StatusNotFound || rec.Body.String() != "404 page not found\n" {
		t.Errorf("GET /api/nope: %d %q, want the plain 404", rec.Code, rec.Body.String())
	}
	rec = ask(http.MethodGet, "/assets/missing.js")
	if rec.Code != http.StatusNotFound || rec.Body.String() != "404 page not found\n" || rec.Header().Get("Cache-Control") != "no-store" {
		t.Errorf("GET /assets/missing.js: %d %q, want the plain 404", rec.Code, rec.Body.String())
	}
	rec = ask(http.MethodGet, soccer.LinkPrefix+"not*valid.ics")
	if rec.Code != http.StatusNotFound || !strings.Contains(rec.Body.String(), `"code":"invalid_link"`) {
		t.Errorf("GET a bad calendar link: %d %q, want 404 invalid_link", rec.Code, rec.Body.String())
	}
	rec = ask(http.MethodGet, soccer.LinkPrefix+"missing/")
	if rec.Code != http.StatusNotFound || rec.Body.String() != "404 page not found\n" {
		t.Errorf("GET an unknown path under the calendar links: %d %q, want the plain 404", rec.Code, rec.Body.String())
	}
	rec = ask(http.MethodGet, "/healthz")
	if rec.Code != http.StatusOK || rec.Body.String() != "ok\n" {
		t.Errorf("GET /healthz: %d %q", rec.Code, rec.Body.String())
	}
	if rec = ask(http.MethodGet, "/signout"); rec.Code != http.StatusMethodNotAllowed {
		t.Errorf("GET /signout: %d, want 405 as before", rec.Code)
	}
	if rec = ask(http.MethodPost, "/soccer/"); rec.Code != http.StatusNotFound || rec.Body.String() != "404 page not found\n" {
		t.Errorf("POST /soccer/: %d %q, want the plain 404", rec.Code, rec.Body.String())
	}
}
