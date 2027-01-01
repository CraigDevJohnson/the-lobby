package minecraft

import (
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
)

const (
	restorePath = "/api/minecraft/admin/restore"
	aReceipt    = `{"archive":"20261129T120000Z.tar.gz","accepted_at":"2026-12-23T10:00:00Z","outcome":"accepted"}`

	startingStatus = `{"name":"Family server","state":"starting","connection":{"java":{"address":"mc.example.net"}}}`
)

func answers(status int, body string) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}
}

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

func TestAReleaseIsOnlyTheAnswerThatNamesTheCopy(t *testing.T) {
	const (
		released    = `{"world":"creative","released":"keep/20261213T110000Z.tar.gz"}`
		unavailable = `{"code":"tool_unavailable","message":"the Minecraft server's status can't be checked right now"}`
	)
	for _, c := range []struct {
		status     int
		answer     string
		wantStatus int
		want       string
	}{
		{http.StatusOK, released, http.StatusOK, released},
		{http.StatusOK, `{"bucket":"backups.example.net",` + released[1:], http.StatusOK, released},
		{http.StatusNotFound, `{"code":"archive_not_found","key":"instances/creative"}`, http.StatusNotFound, `{"code":"archive_not_found"}`},
		{http.StatusConflict, `{"code":"unknown_world"}`, http.StatusConflict, `{"code":"unknown_world"}`},
		{http.StatusConflict, `{"code":"no_newer_archive"}`, http.StatusConflict, `{"code":"no_newer_archive"}`},
		{http.StatusConflict, `{"code":"restore_in_progress"}`, http.StatusConflict, `{"code":"restore_in_progress"}`},
		{http.StatusOK, strings.Replace(released, "20261213", "20261214", 1), http.StatusServiceUnavailable, unavailable},
		{http.StatusOK, strings.Replace(released, "keep/", "", 1), http.StatusServiceUnavailable, unavailable},
		{http.StatusOK, strings.Replace(released, "creative", "survival", 1), http.StatusServiceUnavailable, unavailable},
		{http.StatusOK, `{"released":"keep/20261213T110000Z.tar.gz"}`, http.StatusServiceUnavailable, unavailable},
		{http.StatusOK, `{"world":"creative","released":true}`, http.StatusServiceUnavailable, unavailable},
		{http.StatusOK, `{"code":"no_newer_archive"}`, http.StatusServiceUnavailable, unavailable},
		{http.StatusOK, `null`, http.StatusServiceUnavailable, unavailable},
		{http.StatusOK, released[:30], http.StatusServiceUnavailable, unavailable},
		{http.StatusAccepted, released, http.StatusServiceUnavailable, unavailable},
		{http.StatusConflict, `{"code":"not_stopped"}`, http.StatusServiceUnavailable, unavailable},
		{http.StatusConflict, `{"code":"archive_not_found"}`, http.StatusServiceUnavailable, unavailable},
		{http.StatusNotFound, "404 page not found\n", http.StatusServiceUnavailable, unavailable},
		{http.StatusBadRequest, `{"code":"bad_request"}`, http.StatusServiceUnavailable, unavailable},
		{http.StatusBadGateway, `{"code":"release_unconfirmed"}`, http.StatusServiceUnavailable, unavailable},
		{http.StatusBadGateway, `{"code":"archives_unconfirmed"}`, http.StatusServiceUnavailable, unavailable},
	} {
		site, calls := modsSite(t, []string{AdminGrant}, answers(c.status, c.answer))
		res, body := adminCall(t, site.URL, releaseRoute)
		if res.StatusCode != c.wantStatus || strings.TrimSpace(body) != c.want || res.Header.Get("Cache-Control") != "no-store" {
			t.Errorf("%d %s: got %d %s, want %d %s", c.status, c.answer, res.StatusCode, body, c.wantStatus, c.want)
		}
		if want := (modsCall{releaseRoute.method, releaseRoute.backendPath, "", releaseRoute.backendBody}); len(*calls) != 1 || (*calls)[0] != want {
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
	for _, route := range append(slices.Clone(restoreRoutes), releaseRoute) {
		if res, body := adminCall(t, site.URL, route); res.StatusCode != http.StatusServiceUnavailable || code(t, body) != "not_configured" {
			t.Errorf("%s: %d %s", route.method, res.StatusCode, body)
		}
	}
}
