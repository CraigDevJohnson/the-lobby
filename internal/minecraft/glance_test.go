package minecraft

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"
)

// The line names the Worlds that run, or else the ones that are starting, or
// else says that all are off. It says nothing it can't be sure of.
func TestGlanceWording(t *testing.T) {
	w := func(name, state string) worldState { return worldState{name, state} }
	long := strings.Repeat("é", maxWorldName)
	for _, c := range []struct {
		worlds []worldState
		want   string
	}{
		{[]worldState{w("Survival", "ready"), w("Creative", "stopped"), w("Adventure", "stopped")}, "Survival is running"},
		{[]worldState{w("Survival", "ready"), w("Creative", "ready"), w("Adventure", "stopped")}, "Survival and Creative are running"},
		{[]worldState{w("Survival", "ready"), w("Creative", "ready"), w("Adventure", "ready")}, "Survival, Creative and Adventure are running"},
		{[]worldState{w("Survival", "starting"), w("Creative", "ready")}, "Creative is running"},
		{[]worldState{w("Survival", "unknown"), w("Creative", "ready")}, "Creative is running"},
		{[]worldState{w("Survival", "starting"), w("Creative", "stopped")}, "Survival is starting"},
		{[]worldState{w("Survival", "starting"), w("Creative", "starting")}, "Survival and Creative are starting"},
		{[]worldState{w("Survival", "stopped"), w("Creative", "stopped"), w("Adventure", "stopped")}, "All Worlds off"},
		{[]worldState{w(" Survival ", "ready")}, "Survival is running"},
		{[]worldState{w(long, "ready")}, long + " is running"},

		{nil, ""},
		{[]worldState{w("Survival", "stopping"), w("Creative", "stopped")}, ""},
		{[]worldState{w("Survival", "maintenance"), w("Creative", "stopped")}, ""},
		{[]worldState{w("Survival", "failed"), w("Creative", "stopped")}, ""},
		{[]worldState{w("Survival", "unknown"), w("Creative", "stopped")}, ""},
		{[]worldState{w("Survival", ""), w("Creative", "stopped")}, ""},
		// Naming only the others would say they are the only ones running.
		{[]worldState{w("Survival", "ready"), w(" ", "ready")}, ""},
		{[]worldState{w("Survival", "ready"), w(long+"é", "ready")}, ""},
	} {
		if got, ok := glance(c.worlds); got != c.want || ok != (c.want != "") {
			t.Errorf("%+v: %q %v, want %q", c.worlds, got, ok, c.want)
		}
	}
}

func glanceAt(t *testing.T, ctx context.Context, backend http.HandlerFunc) (line string, ok bool, logged string) {
	t.Helper()
	var asked []seen
	signed := true
	be := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked = append(asked, seen{r.Method, r.URL.Path, r.Header.Get(MemberHeader)})
		signed = signed && r.Header.Get("X-Signed") == "yes"
		backend(w, r)
	}))
	defer be.Close()
	var log strings.Builder
	tool := &Tool{
		Backend: be.URL,
		Sign:    func(r *http.Request, _ []byte) error { r.Header.Set("X-Signed", "yes"); return nil },
		Log:     slog.New(slog.NewTextHandler(&log, nil)),
	}
	line, ok = tool.Glance(ctx)
	be.Close()
	if !slices.Equal(asked, []seen{{http.MethodGet, "/server", ""}}) || !signed {
		t.Errorf("asked %+v, signed %v, want one signed GET /server naming no Member", asked, signed)
	}
	return line, ok, log.String()
}

// The Worlds are read by the page's own rules.
func TestGlanceReadsTheWorldsAsThePageDoes(t *testing.T) {
	for name, c := range map[string]struct{ body, want string }{
		"in the backend's order":           {`{"name":"Survival","state":"stopped","worlds":[{"id":"creative","name":"Creative","state":"ready"},{"id":"survival","name":"Survival","state":"ready"}]}`, "Creative and Survival are running"},
		"the first entry for an id":        {`{"worlds":[{"id":"survival","name":"Survival","state":"stopped"},{"id":"survival","name":"Other","state":"ready"}]}`, "All Worlds off"},
		"no entry without a usable id":     {`{"worlds":[{"id":"Bad Id","name":"Bad","state":"ready"},{"id":7,"name":"Seven","state":"ready"},null,{"id":"survival","name":"Survival","state":"stopped"}]}`, "All Worlds off"},
		"the top level without worlds":     {`{"name":"Survival","state":"ready"}`, "Survival is running"},
		"the top level without usable ids": {`{"name":"Survival","state":"starting","worlds":[{"id":"Bad Id","name":"Bad","state":"ready"}]}`, "Survival is starting"},
		"a state it can't read":            {`{"worlds":[{"id":"survival","name":"Survival","state":3},{"id":"creative","name":"Creative","state":"stopped"}]}`, ""},
	} {
		line, ok, _ := glanceAt(t, t.Context(), func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, c.body) })
		if line != c.want || ok != (c.want != "") {
			t.Errorf("%s: %q %v, want %q", name, line, ok, c.want)
		}
	}
}

// Anything but a readable 200 is no line and a warning.
func TestGlanceHasNoLineWhenTheBackendIsInTrouble(t *testing.T) {
	const up = `{"name":"Survival","state":"ready"}`
	for name, c := range map[string]struct {
		status int
		body   string
	}{
		"no server":     {http.StatusNotFound, `{"code":"no_server"}`},
		"failing":       {http.StatusBadGateway, up},
		"accepted":      {http.StatusAccepted, up},
		"not JSON":      {http.StatusOK, `ready`},
		"not an object": {http.StatusOK, `["ready"]`},
		"over the size": {http.StatusOK, `{"name":"Survival","state":"ready","more":"` + strings.Repeat("x", maxResponseBody) + `"}`},
	} {
		line, ok, logged := glanceAt(t, t.Context(), func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(c.status)
			_, _ = io.WriteString(w, c.body)
		})
		if ok || line != "" || !strings.Contains(logged, "level=WARN") {
			t.Errorf("%s: %q %v, logged %q", name, line, ok, logged)
		}
	}

	var log strings.Builder
	unset := &Tool{Log: slog.New(slog.NewTextHandler(&log, nil))}
	if line, ok := unset.Glance(t.Context()); ok || line != "" || !strings.Contains(log.String(), "MINECRAFT_BACKEND_URL is unset") {
		t.Errorf("no backend: %q %v, logged %q", line, ok, log.String())
	}
}

// A backend that never answers is given up on when the caller's time is up.
func TestGlanceStopsWithItsContext(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 50*time.Millisecond)
	defer cancel()
	line, ok, logged := glanceAt(t, ctx, func(_ http.ResponseWriter, r *http.Request) { <-r.Context().Done() })
	if ok || line != "" || !strings.Contains(logged, "level=WARN") {
		t.Errorf("%q %v, logged %q", line, ok, logged)
	}
}
