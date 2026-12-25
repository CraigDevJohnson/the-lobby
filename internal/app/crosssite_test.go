package app

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"

	"github.com/CraigDevJohnson/the-lobby/internal/account"
	"github.com/CraigDevJohnson/the-lobby/internal/members"
	"github.com/CraigDevJohnson/the-lobby/internal/session"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
	"github.com/CraigDevJohnson/the-lobby/internal/tools"
)

// answersOtherSites lists the routes that change something or take a body and
// still answer a request from another site, each with why that is safe. Any
// other POST, PUT, PATCH or DELETE route must refuse one.
var answersOtherSites = map[string]string{
	"POST /api/soccer/calendar": "public, and only turns the Teams and games in its body into a file: it reads no session and changes nothing of a Member's",
	"POST /api/soccer/links":    "public, and only turns the Teams in its body into a Session link: it reads no session and changes nothing of a Member's",
}

// Every route that could change something refuses a request the browser says
// came from another site, even one that carries a Member's Sign-in session.
// The routes are read from the site's own router, so a new Tool's routes are
// held to this without being named here.
func TestCrossSiteChangesAreRefused(t *testing.T) {
	ctx := context.Background()
	st := store.NewMemory()
	// Port 1 refuses the two public soccer routes' calls to the backend.
	site, err := newSite(ctx, Config{Env: "local", SoccerURL: "http://127.0.0.1:1"}, st, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	const email = "member@example.com"
	var grants []string
	for _, tool := range tools.All {
		grants = append(grants, tool.ID)
	}
	_ = st.PutMember(ctx, store.Member{Email: email, Tools: grants, Generation: "first"})
	rec := httptest.NewRecorder()
	if _, err := (&session.Manager{Store: st}).Start(ctx, rec, httptest.NewRequest(http.MethodGet, "/signin", nil), email); err != nil {
		t.Fatal(err)
	}
	cookie := rec.Result().Cookies()[0]
	ask := func(method, path, from string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(`{}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Sec-Fetch-Site", from)
		req.AddCookie(cookie)
		rec := httptest.NewRecorder()
		site.ServeHTTP(rec, req)
		return rec
	}

	stale := map[string]bool{}
	for route := range answersOtherSites {
		stale[route] = true
	}
	err = chi.Walk(site.Handler.(chi.Routes), func(method, path string, _ http.Handler, _ ...func(http.Handler) http.Handler) error {
		switch method {
		case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
		default:
			return nil
		}
		route := method + " " + path
		why, answers := answersOtherSites[route]
		delete(stale, route)
		t.Run(route, func(t *testing.T) {
			// A route's pattern, such as /teams/{teamID}, is also a path it matches.
			rec := ask(method, path, "cross-site")
			var body struct{ Code string }
			_ = json.Unmarshal(rec.Body.Bytes(), &body)
			refused := rec.Code == http.StatusForbidden && body.Code == "cross_site"
			if route == "POST /signout" {
				// A form's answer is a page, so the refusal sends the browser to
				// the front page. A sign-out leads to /signed-out.
				refused = rec.Code == http.StatusSeeOther && rec.Header().Get("Location") == "/"
			}
			if answers {
				t.Log(why)
				if refused {
					t.Error("refuses another site now: take it off answersOtherSites")
				}
				return
			}
			if !refused {
				t.Errorf("didn't refuse another site's request: %d %s. Check Sec-Fetch-Site first and answer 403 cross_site, or add the route to answersOtherSites with the reason", rec.Code, strings.TrimSpace(rec.Body.String()))
			}
		})
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	for route := range stale {
		t.Errorf("%s is on answersOtherSites, and the site has no such route", route)
	}

	// Control: the same cookie, asked from The Lobby itself, is still a Member's
	// who holds the grants. A refused sign-out has not ended the session.
	if rec := ask(http.MethodGet, members.ListPath, "same-origin"); rec.Code != http.StatusOK {
		t.Errorf("GET %s with the same session, from The Lobby itself: %d %s, want 200", members.ListPath, rec.Code, strings.TrimSpace(rec.Body.String()))
	}
	// And a Member's own devices route, which needs a Sign-in session and no
	// grant: its refusal above was of where the request came from.
	if rec := ask(http.MethodPost, account.SignOutOthersPath, "same-origin"); rec.Code != http.StatusOK {
		t.Errorf("POST %s with the same session, from The Lobby itself: %d %s, want 200", account.SignOutOthersPath, rec.Code, strings.TrimSpace(rec.Body.String()))
	}
}
