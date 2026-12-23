package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestGoPatch(t *testing.T) {
	const releases = `[
		{"version":"go1.28.0","stable":true},
		{"version":"go1.27rc1","stable":false},
		{"version":"go1.27.11","stable":false},
		{"version":"go1.27.8","stable":true},
		{"version":"go1.27.10","stable":true},
		{"version":"go1.27.9","stable":true}
	]`
	for _, tt := range []struct {
		name, directive string
		status          int
		feed, wantError string
	}{
		{"current", "go 1.27.10 // pinned", 200, releases, ""},
		{"ignore toolchain and comments", "// go 1.27.4\ngo\t1.27.10\ntoolchain go1.28.0", 200, releases, ""},
		{"ahead of feed", "go 1.27.12", 200, releases, "newer than"},
		{"behind", "go 1.27.9", 200, releases, "go mod edit -go=1.27.10"},
		{"previous pin", "go 1.27.4", 200, `[{"version":"go1.27.5","stable":true}]`, "go mod edit -go=1.27.5"},
		{"older supported line", "go 1.26.12", 200, `[{"version":"go1.27.5","stable":true},{"version":"go1.26.12","stable":true}]`, ""},
		{"missing directive", "", 200, releases, "go.mod"},
		{"duplicate directive", "go 1.27.5\ngo 1.27.4", 200, releases, "go.mod"},
		{"missing patch", "go 1.27", 200, releases, "go.mod"},
		{"leading zero", "go 1.27.05", 200, releases, "go.mod"},
		{"preview pin", "go 1.27rc1", 200, releases, "go.mod"},
		{"other lines only", "go 1.26.0", 200, releases, "go1.26"},
		{"unavailable", "go 1.27.10", 503, releases, "503"},
		{"oversize", "go 1.27.10", 200, releases + strings.Repeat(" ", 1<<20), "exceeds"},
		{"empty feed", "go 1.27.10", 200, `[]`, "go1.27"},
		{"null feed", "go 1.27.10", 200, "null", "JSON array"},
		{"invalid JSON", "go 1.27.10", 200, releases + "!", "feed"},
		{"bad release", "go 1.27.10", 200, `[{"version":"go1.27.10","stable":true},{}]`, "feed"},
		{"missing stability", "go 1.27.10", 200, `[{"version":"go1.27.10","stable":true},{"version":"go1.27.11"}]`, "feed"},
		{"invalid stable patch", "go 1.27.10", 200, `[{"version":"go1.27","stable":true}]`, "invalid stable version"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Chdir(t.TempDir())
			if err := os.WriteFile("go.mod", []byte("module example.org/test\n"+tt.directive+"\n"), 0600); err != nil {
				t.Fatal(err)
			}
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(tt.status)
				io.WriteString(w, tt.feed)
			}))
			defer server.Close()
			err := check(server.URL)
			if tt.wantError == "" {
				if err != nil {
					t.Fatal(err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), tt.wantError) {
				t.Fatalf("got %v, want an error containing %q", err, tt.wantError)
			}
		})
	}
}
