package foundry

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// glanceAt asks for the line from a fake backend, and says what the backend
// saw and the site logged.
func glanceAt(t *testing.T, ctx context.Context, backend http.HandlerFunc) (string, bool, *record) {
	t.Helper()
	rec := &record{}
	be := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rec.saw(seen{r.Method, r.URL.Path, r.Header.Get(MemberHeader), r.Header.Get("X-Signed")})
		backend(w, r)
	}))
	t.Cleanup(be.Close)
	tool := &Tool{
		Backend: be.URL,
		Sign:    func(r *http.Request, _ []byte) error { r.Header.Set("X-Signed", "yes"); return nil },
		Log:     slog.New(slog.NewTextHandler(rec, nil)),
	}
	line, ok := tool.Glance(ctx)
	return line, ok, rec
}

func answer(status int, body string) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}
}

// Each state the backend is sure of has its line. unresponsive and unknown
// have none, and nor does a state the site doesn't know.
func TestGlanceSaysTheServersState(t *testing.T) {
	for state, want := range map[string]string{
		"ready": "Up", "stopped": "Off", "starting": "Starting", "stopping": "Stopping",
		"unresponsive": "", "unknown": "", "READY": "",
	} {
		line, ok, rec := glanceAt(t, t.Context(), answer(http.StatusOK, `{"state":"`+state+`","join_url":"https://foundry.example.test/join","started_at":"2026-10-13T18:00:00Z"}`))
		if line != want || ok != (want != "") {
			t.Errorf("%s: %q %v, want %q", state, line, ok, want)
		}
		if calls := rec.seen(); len(calls) != 1 || calls[0] != (seen{http.MethodGet, "/server", "", "yes"}) {
			t.Errorf("%s: asked %+v, want one signed GET /server naming no Member", state, calls)
		}
		if warned := strings.Contains(rec.logged(), "level=WARN"); warned != (want == "") {
			t.Errorf("%s: logged %q", state, rec.logged())
		}
	}
}

func TestGlanceNoWorld(t *testing.T) {
	for _, tc := range []struct{ state, checks, want string }{
		{"ready", `{"no_world":true}`, "No game open"},
		{"ready", `{"no_world":false}`, "Up"},
		{"ready", `{"no_world":"true"}`, "Up"},
		{"ready", `{"NO_WORLD":true}`, "Up"},
		{"ready", `{"world":"test-world"}`, "Up"},
		{"ready", `{}`, "Up"},
		{"stopping", `{"no_world":true}`, "Stopping"},
		{"unknown", `{"no_world":true}`, ""},
	} {
		body := `{"state":"` + tc.state + `","join_url":"https://foundry.example.test/join","checks":` + tc.checks + `}`
		line, ok, _ := glanceAt(t, t.Context(), answer(http.StatusOK, body))
		if line != tc.want || ok != (tc.want != "") {
			t.Errorf("%s %s: got %q %v, want %q", tc.state, tc.checks, line, ok, tc.want)
		}
	}
}

// Anything but a readable status is no line and a warning, never a guess.
func TestGlanceHasNoLineWhenTheBackendIsInTrouble(t *testing.T) {
	for name, backend := range map[string]http.HandlerFunc{
		"no server":     answer(http.StatusNotFound, `{"code":"no_server"}`),
		"failing":       answer(http.StatusInternalServerError, `{"state":"ready","join_url":"https://foundry.example.test/join"}`),
		"refused":       answer(http.StatusForbidden, `{}`),
		"redirect":      func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, "/elsewhere", http.StatusFound) },
		"not JSON":      answer(http.StatusOK, `ready`),
		"no join page":  answer(http.StatusOK, `{"state":"ready"}`),
		"two values":    answer(http.StatusOK, `{"state":"ready","join_url":"https://foundry.example.test/join"}{}`),
		"over the size": answer(http.StatusOK, `{"state":"ready","join_url":"https://foundry.example.test/join","more":"`+strings.Repeat("x", maxResponseBody)+`"}`),
	} {
		line, ok, rec := glanceAt(t, t.Context(), backend)
		if ok || line != "" {
			t.Errorf("%s: %q %v", name, line, ok)
		}
		if !strings.Contains(rec.logged(), "level=WARN") {
			t.Errorf("%s: logged %q", name, rec.logged())
		}
	}

	var log strings.Builder
	unset := &Tool{Log: slog.New(slog.NewTextHandler(&log, nil))}
	if line, ok := unset.Glance(t.Context()); ok || line != "" || !strings.Contains(log.String(), "FOUNDRY_BACKEND_URL is unset") {
		t.Errorf("no backend: %q %v, logged %q", line, ok, log.String())
	}
}

// A backend that never answers is given up on when the caller's time is up.
func TestGlanceStopsWithItsContext(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 50*time.Millisecond)
	defer cancel()
	line, ok, rec := glanceAt(t, ctx, func(_ http.ResponseWriter, r *http.Request) { <-r.Context().Done() })
	if ok || line != "" || !strings.Contains(rec.logged(), "level=WARN") {
		t.Errorf("%q %v, logged %q", line, ok, rec.logged())
	}
}
