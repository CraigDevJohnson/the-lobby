package web

import (
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"regexp"
	"testing"
	"testing/fstest"

	"github.com/go-chi/chi/v5"

	"github.com/CraigDevJohnson/the-lobby/internal/tools"
)

func TestToolRegistrations(t *testing.T) {
	if len(tools.All) == 0 {
		t.Fatal("no Tools in internal/tools/tools_gen.go. Run go generate ./internal/tools")
	}
	privacy, err := os.ReadFile("../../web/src/Privacy.tsx")
	if err != nil {
		t.Fatal(err)
	}
	code := regexp.MustCompile(`(?ms)/\*.*?\*/|^[ \t]*//[^\n]*`).ReplaceAll(privacy, nil)
	topics := regexp.MustCompile(`(?ms)^const TOPICS\b[^=]*=\s*\[(.*?)^\]`).FindSubmatch(code)
	if topics == nil {
		t.Fatal("cannot find TOPICS in web/src/Privacy.tsx")
	}
	titles := map[string]bool{}
	topic := regexp.MustCompile(`\{\s*id:\s*"[^"]+",\s*title:\s*"([^"]+)",\s*keep:`)
	for _, match := range topic.FindAllSubmatch(topics[1], -1) {
		titles[string(match[1])] = true
	}
	pages := fstest.MapFS{}
	for _, tool := range tools.All {
		if tool.File != "" {
			pages[tool.File] = &fstest.MapFile{Data: []byte(tool.File)}
		}
	}
	r := chi.NewRouter()
	h := &Handler{UI: pages, Log: slog.New(slog.DiscardHandler)}
	h.Routes(r)

	for _, tool := range tools.All {
		if !titles[tool.PrivacyTopic] {
			t.Errorf("%s: no topic %q in web/src/Privacy.tsx. Check privacyTopic in web/src/tools.ts", tool.ID, tool.PrivacyTopic)
		}
		target := tool.Path
		if tool.Redirect != "" {
			target = tool.Redirect
		}
		if r.Find(chi.NewRouteContext(), http.MethodGet, tool.Path) != tool.Path {
			t.Errorf("%s: register GET %s in Handler.Routes in internal/web/web.go", tool.ID, tool.Path)
		} else {
			w := httptest.NewRecorder()
			r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, tool.Path, nil))
			if tool.Redirect != "" {
				if w.Code != http.StatusSeeOther || w.Header().Get("Location") != target {
					t.Errorf("%s: GET %s returned %d to %q, want 303 to %q", tool.ID, tool.Path, w.Code, w.Header().Get("Location"), target)
				}
			} else if w.Code != http.StatusOK || w.Body.String() != tool.File {
				t.Errorf("%s: GET %s returned %d %q, want 200 %q. Check internal/web/ui.go", tool.ID, tool.Path, w.Code, w.Body.String(), tool.File)
			}
			if cache := w.Header().Get("Cache-Control"); cache != "no-store" {
				t.Errorf("%s: GET %s returned Cache-Control %q, want no-store", tool.ID, tool.Path, cache)
			}
		}
		req := httptest.NewRequest(http.MethodGet, "/signin?next="+url.QueryEscape(tool.Path), nil)
		if got := returnTo(req); got != target {
			t.Errorf("%s: sign-in returns to %q, want %q. Check internal/web/web.go", tool.ID, got, target)
		}
	}
}
