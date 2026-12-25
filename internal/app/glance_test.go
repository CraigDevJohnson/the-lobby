package app

import (
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/CraigDevJohnson/the-lobby/internal/session"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
	"github.com/CraigDevJohnson/the-lobby/internal/web"
)

// The whole site gives each Member the lines of the Tools they hold, from
// those Tools' own backends. A backend that is down costs only its own line,
// and no request or log names a Member.
func TestGlanceGivesEachMemberTheirToolsLines(t *testing.T) {
	const (
		player = "player@example.test"
		admin  = "admin@example.test"
	)
	backend := func(path, answer string) string {
		be := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodGet || r.URL.Path != path || r.Header.Get("X-Lobby-Member") != "" {
				t.Errorf("asked %s %s for %q, want GET %s naming no Member", r.Method, r.URL.Path, r.Header.Get("X-Lobby-Member"), path)
			}
			_, _ = io.WriteString(w, answer)
		}))
		t.Cleanup(be.Close)
		return be.URL
	}
	var log strings.Builder
	st := store.NewMemory()
	site, err := newSite(t.Context(), Config{
		Env:       "local",
		SoccerURL: backend("/teams/200002", `{"games":[{"start":"2099-01-06T19:15:00-07:00","field":"3"}]}`),
		FoundryURL: backend("/server",
			`{"state":"ready","join_url":"https://foundry.example.test/join"}`),
		// Port 1 refuses the call, as a backend that is down does.
		MinecraftURL: "http://127.0.0.1:1",
	}, st, slog.New(slog.NewTextHandler(&log, nil)))
	if err != nil {
		t.Fatal(err)
	}
	for email, c := range map[string]struct {
		grants []string
		want   string
	}{
		player: {[]string{"soccer", "minecraft", "foundry", "wish"}, `{"lines":{"foundry":"Up","soccer":"Next game Tue 6 Jan 7:15, Field 3"}}`},
		// An admin grant is another Tool's, so it brings no line with it.
		admin: {[]string{"foundry-admin", "minecraft-admin", "lobby-admin"}, `{"lines":{}}`},
	} {
		if err := st.PutMember(t.Context(), store.Member{Email: email, Tools: c.grants}); err != nil {
			t.Fatal(err)
		}
		if err := st.UpdateSoccerTeams(t.Context(), store.Soccer{Email: email}, []store.RememberedTeam{{Name: "Rovers", TeamIDs: []string{"200002"}}}); err != nil {
			t.Fatal(err)
		}
		signedIn := httptest.NewRecorder()
		if _, err := (&session.Manager{Store: st}).Start(t.Context(), signedIn, httptest.NewRequest(http.MethodGet, "/signin", nil), email); err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(http.MethodGet, web.GlancePath, nil)
		req.AddCookie(signedIn.Result().Cookies()[0])
		rec := httptest.NewRecorder()
		site.ServeHTTP(rec, req)
		if got := strings.TrimSpace(rec.Body.String()); rec.Code != http.StatusOK || got != c.want {
			t.Errorf("%s: %d %s, want %s", email, rec.Code, got, c.want)
		}
	}
	if !strings.Contains(log.String(), "minecraft glance") || strings.Contains(log.String(), "@example.test") {
		t.Errorf("logged %s", &log)
	}
}
