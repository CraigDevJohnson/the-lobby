package web

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"maps"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/CraigDevJohnson/the-lobby/internal/session"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

// glanceSite serves the glance route from the given Tools, with two Members:
// player holds soccer and foundry, and other holds minecraft.
type glanceSite struct {
	handler http.Handler
	cookies map[string]*http.Cookie
	log     bytes.Buffer

	mu    sync.Mutex
	asked []string // "tool email", one for each Line called
}

const (
	glancePlayer = "player@example.test"
	glanceOther  = "other@example.test"
)

func newGlanceSite(t *testing.T, lines map[string]func(context.Context) (string, bool)) *glanceSite {
	t.Helper()
	s := &glanceSite{cookies: map[string]*http.Cookie{}}
	st := store.NewMemory()
	h := &Handler{Store: st, Sessions: &session.Manager{Store: st}, UI: testUI, Log: slog.New(slog.NewTextHandler(&s.log, nil))}
	for _, tool := range []string{"soccer", "minecraft", "foundry"} {
		h.Glances = append(h.Glances, Glance{Tool: tool, Line: func(ctx context.Context, email string) (string, bool) {
			s.mu.Lock()
			s.asked = append(s.asked, tool+" "+email)
			s.mu.Unlock()
			if line := lines[tool]; line != nil {
				return line(ctx)
			}
			return tool + " for " + email, true
		}})
	}
	for email, tools := range map[string][]string{glancePlayer: {"soccer", "foundry", "wish"}, glanceOther: {"minecraft"}} {
		if err := st.PutMember(t.Context(), store.Member{Email: email, Tools: tools}); err != nil {
			t.Fatal(err)
		}
		rec := httptest.NewRecorder()
		if _, err := h.Sessions.Start(t.Context(), rec, httptest.NewRequest(http.MethodGet, "/signin", nil), email); err != nil {
			t.Fatal(err)
		}
		s.cookies[email] = rec.Result().Cookies()[0]
	}
	r := chi.NewRouter()
	h.Routes(r)
	s.handler = r
	return s
}

func (s *glanceSite) get(t *testing.T, email string) (*httptest.ResponseRecorder, map[string]string) {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, GlancePath, nil)
	if c := s.cookies[email]; c != nil {
		req.AddCookie(c)
	}
	rec := httptest.NewRecorder()
	s.handler.ServeHTTP(rec, req)
	if ct, cc := rec.Header().Get("Content-Type"), rec.Header().Get("Cache-Control"); ct != "application/json" || cc != "no-store" {
		t.Errorf("Content-Type %q, Cache-Control %q", ct, cc)
	}
	var body struct {
		Lines map[string]string `json:"lines"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("%v: %s", err, rec.Body)
	}
	return rec, body.Lines
}

// A Member gets a line only for the Tools they hold. The others are never
// asked, and the answer holds nothing of another Member's.
func TestGlanceAsksOnlyTheMembersOwnTools(t *testing.T) {
	s := newGlanceSite(t, nil)
	rec, lines := s.get(t, glancePlayer)
	want := map[string]string{"soccer": "soccer for " + glancePlayer, "foundry": "foundry for " + glancePlayer}
	if rec.Code != http.StatusOK || !maps.Equal(lines, want) {
		t.Errorf("%d %v, want %v", rec.Code, lines, want)
	}
	if strings.Contains(rec.Body.String(), glanceOther) {
		t.Errorf("the answer names another Member: %s", rec.Body)
	}
	if asked := slices.Sorted(slices.Values(s.asked)); !slices.Equal(asked, []string{"foundry " + glancePlayer, "soccer " + glancePlayer}) {
		t.Errorf("asked %v", asked)
	}
}

// A Tool that says it has no line is absent from the answer, and with none
// the page still gets an empty map to read.
func TestGlanceLeavesOutAToolWithoutALine(t *testing.T) {
	none := func(context.Context) (string, bool) { return "not for the page", false }
	s := newGlanceSite(t, map[string]func(context.Context) (string, bool){"foundry": none, "minecraft": none})
	if rec, lines := s.get(t, glancePlayer); rec.Code != http.StatusOK || !maps.Equal(lines, map[string]string{"soccer": "soccer for " + glancePlayer}) {
		t.Errorf("%d %s", rec.Code, rec.Body)
	}
	if rec, _ := s.get(t, glanceOther); rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != `{"lines":{}}` {
		t.Errorf("%d %s", rec.Code, rec.Body)
	}
}

// The answer comes at six seconds with the lines that are in, even while a
// Tool that ignores its context is still working. The clock is synctest's, so
// the wait is the real limit and takes no time.
func TestGlanceAnswersAtSixSecondsWithoutAStalledTool(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		release := make(chan struct{})
		s := newGlanceSite(t, map[string]func(context.Context) (string, bool){
			"foundry": func(context.Context) (string, bool) { <-release; return "too late", true },
			"soccer":  func(context.Context) (string, bool) { time.Sleep(4 * time.Second); return "in time", true },
		})
		began := time.Now()
		rec, lines := s.get(t, glancePlayer)
		if took := time.Since(began); took != 6*time.Second {
			t.Errorf("answered after %v", took)
		}
		if rec.Code != http.StatusOK || !maps.Equal(lines, map[string]string{"soccer": "in time"}) {
			t.Errorf("%d %s", rec.Code, rec.Body)
		}
		close(release)
	})
}

// The Tools are asked at once: two that each take four seconds are both in.
func TestGlanceAsksTheToolsSideBySide(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		slow := func(context.Context) (string, bool) { time.Sleep(4 * time.Second); return "slow", true }
		s := newGlanceSite(t, map[string]func(context.Context) (string, bool){"foundry": slow, "soccer": slow})
		began := time.Now()
		if _, lines := s.get(t, glancePlayer); len(lines) != 2 || time.Since(began) != 4*time.Second {
			t.Errorf("%v after %v", lines, time.Since(began))
		}
	})
}

// A Visitor gets 401 and a failed access check 503, in the Tool routes' own
// error shape, and no Tool is asked for either.
func TestGlanceRefusesWithoutASignInSession(t *testing.T) {
	s := newGlanceSite(t, nil)
	if rec, _ := s.get(t, ""); rec.Code != http.StatusUnauthorized || !strings.Contains(rec.Body.String(), `"code":"signed_out"`) {
		t.Errorf("signed out: %d %s", rec.Code, rec.Body)
	}
	if len(s.asked) != 0 {
		t.Errorf("asked %v for a Visitor", s.asked)
	}

	st := failingStore{store.NewMemory()}
	h := &Handler{Store: st, Sessions: &session.Manager{Store: st}, UI: testUI, Log: slog.New(slog.DiscardHandler), Glances: []Glance{{
		Tool: "soccer",
		Line: func(context.Context, string) (string, bool) {
			t.Error("asked without an access check")
			return "", false
		},
	}}}
	r := chi.NewRouter()
	h.Routes(r)
	failing := &glanceSite{handler: r, cookies: map[string]*http.Cookie{"any": {Name: session.CookieName, Value: "anything"}}}
	if rec, _ := failing.get(t, "any"); rec.Code != http.StatusServiceUnavailable || !strings.Contains(rec.Body.String(), `"code":"access_unavailable"`) {
		t.Errorf("failed check: %d %s", rec.Code, rec.Body)
	}
}

func TestGlanceAnswersOnlyGet(t *testing.T) {
	s := newGlanceSite(t, nil)
	req := httptest.NewRequest(http.MethodPost, GlancePath, nil)
	req.AddCookie(s.cookies[glancePlayer])
	rec := httptest.NewRecorder()
	s.handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusMethodNotAllowed || len(s.asked) != 0 {
		t.Errorf("POST: %d, asked %v", rec.Code, s.asked)
	}
}
