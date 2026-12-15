package web

import (
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/go-chi/chi/v5"
)

func TestToolRegistrations(t *testing.T) {
	readArray := func(file, name string) string {
		t.Helper()
		src, err := os.ReadFile("../../web/src/" + file)
		if err != nil {
			t.Fatal(err)
		}
		code := regexp.MustCompile(`(?s)/\*.*?\*/|(?:^|\s)//[^\n]*`).ReplaceAllString(string(src), "")
		array := regexp.MustCompile(`(?s)\bconst ` + name + `\b[^=]*=\s*\[(.*?)\];`).FindStringSubmatch(code)
		if array == nil {
			t.Fatalf("cannot find %s in web/src/%s", name, file)
		}
		return array[1]
	}

	tools := readArray("tools.ts", "TOOLS")
	entry := regexp.MustCompile(`\{\s*id:\s*"([^"]+)",[^{}]*\bhref:\s*"([^"]+)"[^{}]*\}`)
	entries := entry.FindAllStringSubmatch(tools, -1)
	if rest := strings.Trim(entry.ReplaceAllString(tools, ""), " ,\n\r\t"); len(entries) == 0 || rest != "" {
		t.Errorf("cannot read all Tool ids and hrefs in web/src/tools.ts (unmatched %q). Check the regexp in internal/web/tools_test.go", rest)
	}

	topicFor := map[string]string{
		"soccer":          "Session links and downloads",
		"minecraft":       "Minecraft and Foundry",
		"foundry":         "Minecraft and Foundry",
		"wish":            "Wish Lists",
		"minecraft-admin": "Minecraft and Foundry",
		"foundry-admin":   "Minecraft and Foundry",
		"lobby-admin":     "Signing in",
	}
	titles := map[string]bool{}
	topics := readArray("Privacy.tsx", "TOPICS")
	topic := regexp.MustCompile(`\{\s*id:\s*"[^"]+",\s*title:\s*"([^"]+)",\s*keep:`)
	for _, m := range topic.FindAllStringSubmatch(topics, -1) {
		titles[m[1]] = true
	}

	pages := fstest.MapFS{}
	for _, m := range entries {
		file := m[1] + ".html"
		pages[file] = &fstest.MapFile{Data: []byte(file)}
	}
	r := chi.NewRouter()
	h := &Handler{UI: pages, Log: slog.Default()}
	h.Routes(r)
	getPaths := map[string]bool{}
	err := chi.Walk(r, func(method, path string, _ http.Handler, _ ...func(http.Handler) http.Handler) error {
		if method == http.MethodGet {
			getPaths[path] = true
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}

	for _, m := range entries {
		id, href := m[1], m[2]
		if !getPaths[href] {
			t.Errorf("%s: register GET %s in Handler.Routes in internal/web/web.go", id, href)
		} else {
			w := httptest.NewRecorder()
			r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, href, nil))
			if want := id + ".html"; w.Code != http.StatusOK || w.Body.String() != want {
				t.Errorf("%s: GET %s returned %d %q, want 200 %q. Check internal/web/ui.go", id, href, w.Code, w.Body.String(), want)
			}
		}

		// Let's Plan Soccer is public. returnTo handles /soccer separately to keep the ?after= query.
		if (id != "soccer" || href != "/soccer") && !returnPaths[href] {
			t.Errorf("%s: add %s to returnPaths in internal/web/web.go", id, href)
		}
		if title, ok := topicFor[id]; !ok {
			t.Errorf("%s (%s): map its web/src/Privacy.tsx topic in internal/web/tools_test.go", id, href)
		} else if !titles[title] {
			t.Errorf("%s (%s): no topic %q in web/src/Privacy.tsx. Check the mapping in internal/web/tools_test.go", id, href, title)
		}
	}
}
