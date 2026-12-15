package web

import (
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
	"testing/fstest"

	"github.com/go-chi/chi/v5"

	"github.com/CraigDevJohnson/the-lobby/internal/tools"
)

func TestToolRegistrations(t *testing.T) {
	pages := fstest.MapFS{}
	for _, tool := range tools.All {
		pages[tool.File] = &fstest.MapFile{Data: []byte(tool.File)}
	}
	r := chi.NewRouter()
	h := &Handler{UI: pages, Log: slog.Default()}
	h.Routes(r)

	for _, tool := range tools.All {
		if r.Find(chi.NewRouteContext(), http.MethodGet, tool.Path) != tool.Path {
			t.Errorf("%s: register GET %s in Handler.Routes in internal/web/web.go", tool.ID, tool.Path)
		} else {
			w := httptest.NewRecorder()
			r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, tool.Path, nil))
			if w.Code != http.StatusOK || w.Body.String() != tool.File {
				t.Errorf("%s: GET %s returned %d %q, want 200 %q. Check internal/web/ui.go", tool.ID, tool.Path, w.Code, w.Body.String(), tool.File)
			}
		}
		req := httptest.NewRequest(http.MethodGet, "/signin?next="+url.QueryEscape(tool.Path), nil)
		if got := returnTo(req); got != tool.Path {
			t.Errorf("%s: sign-in returns to %q, want %q. Check internal/web/web.go", tool.ID, got, tool.Path)
		}
	}
}
