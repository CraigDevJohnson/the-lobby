package minecraft

import (
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
)

const (
	restorePath = "/api/minecraft/admin/restore"
	aReceipt    = `{"archive":"20261129T120000Z.tar.gz","accepted_at":"2026-12-23T10:00:00Z","outcome":"accepted"}`
	// What the backend answers an accepted restore with: the world's status.
	startingStatus = `{"name":"Family server","state":"starting","connection":{"java":{"address":"mc.example.net"}}}`
)

// answers is a backend that always gives the same answer.
func answers(status int, body string) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}
}

// The receipt reaches the page in the site's own shape, with whether the
// world may be restored only when the page asked. The backend is asked the
// same question and told no Member.
func TestTheLastRestoreReachesTheAdmin(t *testing.T) {
	for _, c := range []struct {
		name, query, answer, want string
	}{
		{"never restored", "?world=creative", `{"world":"creative","receipt":null}`, `{"world":"creative","receipt":null}`},
		{"a receipt", "?world=creative", `{"world":"creative","receipt":` + aReceipt + `}`, `{"world":"creative","receipt":` + aReceipt + `}`},
		{"may be restored", "?world=creative&check=1", `{"world":"creative","receipt":null,"eligible":true}`, `{"world":"creative","receipt":null,"eligible":true}`},
		{"may not be", "?world=creative&check=1", `{"world":"creative","receipt":` + aReceipt + `,"eligible":false}`, `{"world":"creative","receipt":` + aReceipt + `,"eligible":false}`},
		{"not asked for", "?world=creative", `{"world":"creative","receipt":null,"eligible":true}`, `{"world":"creative","receipt":null}`},
		{"a kept archive", "?world=creative", `{"world":"creative","receipt":` + strings.Replace(aReceipt, "2026", "keep/2026", 1) + `}`,
			`{"world":"creative","receipt":` + strings.Replace(aReceipt, "2026", "keep/2026", 1) + `}`},
		{"a finer time", "?world=creative", `{"world":"creative","receipt":` + strings.Replace(aReceipt, "00Z\",\"out", "00.25Z\",\"out", 1) + `}`,
			`{"world":"creative","receipt":` + strings.Replace(aReceipt, "00Z\",\"out", "00.25Z\",\"out", 1) + `}`},
		{"more than the page may see", "?world=creative&check=1",
			`{"world":"creative","eligible":false,"state":"ready","players":2,"connection":{"java":{"address":"mc.example.net"}},` +
				`"receipt":{"member":"kid@example.com","restore_key":"instances/creative/crafty/x","command_id":"c-1","detail":"no space left",` + aReceipt[1:] + `}`,
			`{"world":"creative","receipt":` + aReceipt + `,"eligible":false}`},
	} {
		var query string
		site, calls := modsSite(t, []string{AdminGrant}, func(w http.ResponseWriter, r *http.Request) {
			query = "?" + r.URL.RawQuery
			answers(http.StatusOK, c.answer)(w, r)
		})
		res, body := call(t, http.MethodGet, site.URL+restorePath+c.query, nil)
		if res.StatusCode != http.StatusOK || strings.TrimSpace(body) != c.want || res.Header.Get("Cache-Control") != "no-store" {
			t.Errorf("%s: %d %s, want %s", c.name, res.StatusCode, body, c.want)
		}
		if want := (modsCall{http.MethodGet, "/server/restore", "", ""}); len(*calls) != 1 || (*calls)[0] != want || query != c.query {
			t.Errorf("%s: backend saw %+v with %q", c.name, *calls, query)
		}
	}
}

func TestABadReceiptQueryIsRefusedBeforeTheBackend(t *testing.T) {
	site, calls := modsSite(t, []string{AdminGrant}, answers(http.StatusOK, `{"world":"creative","receipt":null,"eligible":true}`))
	for _, query := range []string{
		"", "?world=", "?world=Creative", "?world=a%26b", "?check=1",
		"?world=creative&world=survival", "?world=creative&world=creative",
		"?world=creative&check=", "?world=creative&check=0", "?world=creative&check=true", "?world=creative&check=1&check=1",
		"?world=creative&archive=20261016T031500Z.tar.gz", "?world=creative&check=1&force=1", "?world=creative&bad=%zz", "?world=creative;check=1",
	} {
		res, body := call(t, http.MethodGet, site.URL+restorePath+query, nil)
		if res.StatusCode != http.StatusBadRequest || code(t, body) != "bad_request" {
			t.Errorf("%q: %d %s, want 400 bad_request", query, res.StatusCode, body)
		}
	}
	if len(*calls) != 0 {
		t.Fatalf("backend was asked: %+v", *calls)
	}
}

// An answer that doesn't say what was asked is trouble. It never reads as a
// world without a receipt, or as one that may be restored.
func TestAnUnreadableReceiptIsReportedNotGuessed(t *testing.T) {
	with := func(old, new string) string {
		return `{"world":"creative","eligible":true,"receipt":` + strings.Replace(aReceipt, old, new, 1) + `}`
	}
	for name, answer := range map[string]string{
		"not an object":        `null`,
		"no receipt field":     `{"world":"creative","eligible":true}`,
		"another world":        `{"world":"survival","eligible":true,"receipt":null}`,
		"no world":             `{"eligible":true,"receipt":null}`,
		"no check":             `{"world":"creative","receipt":null}`,
		"an empty check":       `{"world":"creative","eligible":null,"receipt":null}`,
		"a check in words":     `{"world":"creative","eligible":"true","receipt":null}`,
		"a receipt in words":   `{"world":"creative","eligible":true,"receipt":"accepted"}`,
		"an empty receipt":     `{"world":"creative","eligible":true,"receipt":{}}`,
		"an S3 key":            with("2026", "instances/creative/crafty/2026"),
		"a day no month has":   with("20261129T", "20260230T"),
		"an hour no day has":   with("T120000Z", "T250000Z"),
		"backup year zero":     with("20261129T", "00001129T"),
		"outside UTC range":    with("2026-12-23T10:00:00Z", "9999-12-31T23:30:00-01:00"),
		"another file":         with(".tar.gz", ".tar.zst"),
		"no time":              with(`"accepted_at":"2026-12-23T10:00:00Z",`, ""),
		"Go's zero time":       with("2026-12-23T10:00:00Z", "0001-01-01T00:00:00Z"),
		"a time in words":      with("2026-12-23T10:00:00Z", "this morning"),
		"an outcome in words":  with(`"accepted"}`, `"no space left on device"}`),
		"no outcome":           with(`,"outcome":"accepted"`, ""),
		"the launcher's phase": with(`"accepted"}`, `"restoring"}`),
	} {
		site, _ := modsSite(t, []string{AdminGrant}, answers(http.StatusOK, answer))
		res, body := call(t, http.MethodGet, site.URL+restorePath+"?world=creative&check=1", nil)
		if res.StatusCode != http.StatusServiceUnavailable || code(t, body) != "tool_unavailable" {
			t.Errorf("%s: %d %s", name, res.StatusCode, body)
		}
	}
}

// Only a world the backend doesn't have is a refusal the page can read. A
// backend from before the route answers 405 in words.
func TestReceiptTroubleIsReported(t *testing.T) {
	for _, c := range []struct {
		status     int
		answer     string
		wantStatus int
		wantCode   string
	}{
		{http.StatusConflict, `{"code":"unknown_world","worlds":["survival"]}`, http.StatusConflict, "unknown_world"},
		{http.StatusConflict, `{"code":"not_stopped","state":"ready"}`, http.StatusServiceUnavailable, "tool_unavailable"},
		{http.StatusMethodNotAllowed, "Method Not Allowed\n", http.StatusServiceUnavailable, "tool_unavailable"},
		{http.StatusNotFound, "404 page not found\n", http.StatusServiceUnavailable, "tool_unavailable"},
		{http.StatusNotFound, `{"code":"no_server"}`, http.StatusServiceUnavailable, "tool_unavailable"},
		{http.StatusBadRequest, `{"code":"bad_request"}`, http.StatusServiceUnavailable, "tool_unavailable"},
		{http.StatusBadGateway, `{"code":"restore_unconfirmed"}`, http.StatusServiceUnavailable, "tool_unavailable"},
		{http.StatusAccepted, `{"world":"creative","receipt":null,"eligible":true}`, http.StatusServiceUnavailable, "tool_unavailable"},
	} {
		site, _ := modsSite(t, []string{AdminGrant}, answers(c.status, c.answer))
		res, body := call(t, http.MethodGet, site.URL+restorePath+"?world=creative&check=1", nil)
		if res.StatusCode != c.wantStatus || code(t, body) != c.wantCode || strings.Contains(body, "survival") {
			t.Errorf("%d %s: got %d %s", c.status, c.answer, res.StatusCode, body)
		}
	}
}

// An accepted restore is acknowledged without the world's status, which the
// backend answers it with, and a refusal is its reason alone.
func TestARestoreNeverAnswersWithTheWorldsStatus(t *testing.T) {
	const (
		accepted    = `{"accepted":true}`
		unavailable = `{"code":"tool_unavailable","message":"the Minecraft server's status can't be checked right now"}`
	)
	for _, c := range []struct {
		status     int
		answer     string
		wantStatus int
		want       string
	}{
		{http.StatusAccepted, startingStatus, http.StatusAccepted, accepted},
		{http.StatusConflict, `{"code":"not_stopped","state":"ready"}`, http.StatusConflict, `{"code":"not_stopped"}`},
		{http.StatusConflict, `{"code":"unknown_world"}`, http.StatusConflict, `{"code":"unknown_world"}`},
		{http.StatusConflict, `{"code":"archive_incomplete"}`, http.StatusConflict, `{"code":"archive_incomplete"}`},
		{http.StatusNotFound, `{"code":"archive_not_found","connection":{"java":{"address":"mc.example.net"}}}`, http.StatusNotFound, `{"code":"archive_not_found"}`},
		{http.StatusNotFound, `{"code":"no_server","message":"mc.example.net is gone"}`, http.StatusNotFound, `{"code":"no_server"}`},
		// Nothing below says the restore began, or why it didn't.
		{http.StatusOK, startingStatus, http.StatusServiceUnavailable, unavailable},
		{http.StatusOK, `{"code":"not_stopped"}`, http.StatusServiceUnavailable, unavailable},
		{http.StatusAccepted, startingStatus[:30], http.StatusServiceUnavailable, unavailable},
		{http.StatusConflict, `{"code":"the game at mc.example.net is ready"}`, http.StatusServiceUnavailable, unavailable},
		{http.StatusConflict, `{"state":"ready"}`, http.StatusServiceUnavailable, unavailable},
		{http.StatusNotFound, "404 page not found\n", http.StatusServiceUnavailable, unavailable},
		{http.StatusBadGateway, `{"code":"restore_unconfirmed","state":"ready"}`, http.StatusServiceUnavailable, unavailable},
	} {
		site, calls := modsSite(t, []string{AdminGrant}, answers(c.status, c.answer))
		r := restoreRoutes[1]
		res, body := adminCall(t, site.URL, r)
		if res.StatusCode != c.wantStatus || strings.TrimSpace(body) != c.want || res.Header.Get("Cache-Control") != "no-store" {
			t.Errorf("%d %s: got %d %s, want %d %s", c.status, c.answer, res.StatusCode, body, c.wantStatus, c.want)
		}
		if want := (modsCall{r.method, r.backendPath, "", r.backendBody}); len(*calls) != 1 || (*calls)[0] != want {
			t.Errorf("backend saw %+v, want %+v", *calls, want)
		}
	}
}

func TestRestoreWithoutABackendSaysSo(t *testing.T) {
	tool := &Tool{
		Check: func(http.ResponseWriter, *http.Request, ...string) (Access, string, error) {
			return Granted, "craig@example.com", nil
		},
		Log: slog.New(slog.NewTextHandler(io.Discard, nil)),
	}
	r := chi.NewRouter()
	tool.Routes(r)
	site := httptest.NewServer(r)
	t.Cleanup(site.Close)
	for _, route := range restoreRoutes {
		if res, body := adminCall(t, site.URL, route); res.StatusCode != http.StatusServiceUnavailable || code(t, body) != "not_configured" {
			t.Errorf("%s: %d %s", route.method, res.StatusCode, body)
		}
	}
}
