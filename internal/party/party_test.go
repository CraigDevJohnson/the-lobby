package party

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"io"
	"log/slog"
	"maps"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

const (
	testWorld    = "lantern-world-secret"
	otherWorld   = "harbor-world-secret"
	thirdWorld   = "meadow-world-secret"
	testExportID = "c9491f50-391f-46e9-a955-8577665723e2"
	testExportAt = "2026-12-28T19:05:00Z"

	playerEmail   = "marlow@example.test"
	outsiderEmail = "bexley@example.test"
	adminEmail    = "quill@example.test"
	ownerEmail    = "owner@example.test"
)

const sampleExport = `{
  "export": "` + testExportID + `",
  "exported_at": "` + testExportAt + `",
  "members": [
    {
      "id": "m1",
      "name": "Skylark",
      "summary": "Level 5 dwarf cleric",
      "portrait": true,
      "companions": [{"id": "m1c1", "name": "Reed", "portrait": false}, {"id": "m1c2", "name": "Pebble", "portrait": true}]
    },
    {
      "id": "m2",
      "name": "Bramble",
      "portrait": false,
      "companions": []
    }
  ]
}`

func makeJPEG(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 8, 8))
	for y := range 8 {
		for x := range 8 {
			img.Set(x, y, color.RGBA{R: uint8(x * 30), G: uint8(y * 30), B: 180, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 80}); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

type backendCall struct {
	path, email string
	hasDeadline bool
	remaining   time.Duration
}

type failingStore struct {
	*store.Memory
	failRecap error
}

func (s *failingStore) GetFoundryRecap(ctx context.Context, group string) (store.FoundryRecap, error) {
	if s.failRecap != nil {
		return store.FoundryRecap{}, s.failRecap
	}
	return s.Memory.GetFoundryRecap(ctx, group)
}

type harness struct {
	t      *testing.T
	st     *failingStore
	tool   *Tool
	router http.Handler
	logged *bytes.Buffer

	mu      sync.Mutex
	calls   []backendCall
	member  store.Member
	signed  bool
	authErr error
	onCheck func(n int) (store.Member, bool, error)
	checks  int
	answer  func(ctx context.Context, path, email string) (*http.Response, error)
}

func newHarness(t *testing.T) *harness {
	t.Helper()
	ctx := context.Background()
	st := &failingStore{Memory: store.NewMemory()}
	for _, m := range []store.Member{
		{Email: ownerEmail, Tools: []string{"lobby-admin"}, Generation: "o1"},
		{Email: playerEmail, Tools: []string{store.FoundryGrant}, Generation: "m1"},
		{Email: outsiderEmail, Tools: []string{store.FoundryGrant}, Generation: "b1"},
		{Email: adminEmail, Tools: []string{store.FoundryGrant, "foundry-admin"}, Generation: "q1"},
	} {
		if err := st.PutMember(ctx, m); err != nil {
			t.Fatal(err)
		}
	}
	h := &harness{
		t:      t,
		st:     st,
		logged: &bytes.Buffer{},
		member: store.Member{Email: playerEmail, Tools: []string{store.FoundryGrant}, Generation: "m1"},
		signed: true,
	}
	h.setWorld(testWorld)
	h.tool = &Tool{
		Store:     st,
		Campaigns: map[string]string{testWorld: "Lantern Road", otherWorld: "Harbor Watch"},
		Current: func(_ http.ResponseWriter, _ *http.Request) (store.Member, bool, error) {
			h.mu.Lock()
			h.checks++
			n := h.checks
			fn := h.onCheck
			m, ok, err := h.member, h.signed, h.authErr
			h.mu.Unlock()
			if fn != nil {
				return fn(n)
			}
			return m, ok, err
		},
		Get: func(ctx context.Context, path, email string) (*http.Response, error) {
			dl, has := ctx.Deadline()
			h.mu.Lock()
			h.calls = append(h.calls, backendCall{path: path, email: email, hasDeadline: has, remaining: time.Until(dl)})
			fn := h.answer
			h.mu.Unlock()
			if fn == nil {
				return httpResponse(http.StatusNotFound, `{"code":"no_party"}`), nil
			}
			return fn(ctx, path, email)
		},
		Log: slog.New(slog.NewTextHandler(h.logged, nil)),
	}
	r := chi.NewRouter()
	h.tool.Routes(r)
	h.router = r
	return h
}

func (h *harness) setWorld(world string) {
	h.t.Helper()
	ctx := context.Background()
	cur, err := h.st.GetFoundryRecap(ctx, store.RecapGroup)
	if err != nil {
		h.t.Fatal(err)
	}
	owner := store.WishEditor{Email: ownerEmail, Generation: "o1", Need: []string{"lobby-admin"}}
	to := store.RecapGroupSettings{
		Name:    "Lantern Road",
		World:   world,
		Members: []store.RecapMember{store.NewRecapMember(playerEmail, "m1")},
	}
	if _, err := h.st.SetFoundryRecapGroup(ctx, owner, cur, to, time.Now()); err != nil {
		h.t.Fatal(err)
	}
}

func (h *harness) get(target string) *httptest.ResponseRecorder {
	h.t.Helper()
	h.mu.Lock()
	h.checks = 0
	h.mu.Unlock()
	rec := httptest.NewRecorder()
	h.router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, target, nil))
	return rec
}

func (h *harness) seenCalls() []backendCall {
	h.mu.Lock()
	defer h.mu.Unlock()
	return slices.Clone(h.calls)
}

func httpResponse(status int, body string) *http.Response {
	return &http.Response{
		StatusCode: status,
		Status:     fmt.Sprintf("%d %s", status, http.StatusText(status)),
		Header:     http.Header{"Content-Type": []string{"application/json"}},
		Body:       io.NopCloser(strings.NewReader(body)),
	}
}

func binaryResponse(status int, body []byte) *http.Response {
	return &http.Response{
		StatusCode: status,
		Status:     fmt.Sprintf("%d %s", status, http.StatusText(status)),
		Header:     http.Header{"Content-Type": []string{"image/jpeg"}},
		Body:       io.NopCloser(bytes.NewReader(body)),
	}
}

func assertNoPrivateData(t *testing.T, label, text string) {
	t.Helper()
	for _, secret := range []string{testWorld, otherWorld, thirdWorld, playerEmail, outsiderEmail, adminEmail, ownerEmail, "Skylark", "Bramble", "Reed", "Pebble", "Lantern Road", "Harbor Watch"} {
		if strings.Contains(text, secret) {
			t.Errorf("%s leaked %q:\n%s", label, secret, text)
		}
	}
}

func TestPartyAccessRefusalsComeFirst(t *testing.T) {
	for _, target := range []string{Path, PortraitPrefix + testExportID + "/m1"} {
		for _, c := range []struct {
			name    string
			member  store.Member
			signed  bool
			authErr error
			nilAuth bool
			status  int
			code    string
		}{
			{"signed out", store.Member{}, false, nil, false, http.StatusUnauthorized, "signed_out"},
			{"no grant", store.Member{Email: playerEmail, Tools: []string{"soccer"}, Generation: "m1"}, true, nil, false, http.StatusForbidden, "no_access"},
			{"foundry-admin without foundry", store.Member{Email: adminEmail, Tools: []string{"foundry-admin"}, Generation: "q1"}, true, nil, false, http.StatusForbidden, "no_access"},
			{"access error", store.Member{}, false, errors.New("store down"), false, http.StatusServiceUnavailable, "access_unavailable"},
			{"nil Current", store.Member{}, false, nil, true, http.StatusServiceUnavailable, "access_unavailable"},
		} {
			t.Run(target+"/"+c.name, func(t *testing.T) {
				h := newHarness(t)
				h.member, h.signed, h.authErr = c.member, c.signed, c.authErr
				if c.nilAuth {
					h.tool.Current = nil
				}
				rec := h.get(target)
				var body struct{ Code string }
				_ = json.Unmarshal(rec.Body.Bytes(), &body)
				if c.status == 0 {
					// A Member who lost only the place in the group gets
					// what anyone who may not read gets.
					if target == Path {
						if rec.Code != http.StatusOK || !bytes.Equal(rec.Body.Bytes(), nullParty) {
							t.Errorf("got %d %q, want 200 and the null answer", rec.Code, rec.Body.String())
						}
					} else if rec.Code != http.StatusNotFound || body.Code != "no_portrait" {
						t.Errorf("got %d %q, want 404 no_portrait", rec.Code, rec.Body.String())
					}
				} else if rec.Code != c.status || body.Code != c.code {
					t.Errorf("got %d %s, want %d %s", rec.Code, rec.Body.String(), c.status, c.code)
				}
				if rec.Header().Get("Cache-Control") != "no-store" {
					t.Errorf("Cache-Control = %q", rec.Header().Get("Cache-Control"))
				}
				if len(h.seenCalls()) != 0 {
					t.Errorf("backend was called: %+v", h.seenCalls())
				}
			})
		}
	}
}

func TestPartyPresentAnswer(t *testing.T) {
	h := newHarness(t)
	h.answer = func(_ context.Context, path, email string) (*http.Response, error) {
		if path != "/parties/"+testWorld {
			t.Errorf("unexpected path %q", path)
		}
		if email != playerEmail {
			t.Errorf("unexpected email %q", email)
		}
		return httpResponse(http.StatusOK, sampleExport), nil
	}

	rec := h.get(Path)
	want := `{"party":{"as_of":"` + testExportAt + `","members":[{"name":"Skylark","summary":"Level 5 dwarf cleric","portrait":"/api/foundry/party/portraits/` + testExportID + `/m1","companions":[{"name":"Reed","portrait":null},{"name":"Pebble","portrait":"/api/foundry/party/portraits/` + testExportID + `/m1c2"}]},{"name":"Bramble","portrait":null,"companions":[]}]}}` + "\n"
	if rec.Code != http.StatusOK || rec.Body.String() != want {
		t.Fatalf("got %d:\n%s\nwant 200:\n%s", rec.Code, rec.Body.String(), want)
	}
	if rec.Header().Get("Content-Type") != "application/json" || rec.Header().Get("Cache-Control") != "no-store" {
		t.Errorf("headers = %v", rec.Header())
	}
	calls := h.seenCalls()
	if len(calls) != 1 || !calls[0].hasDeadline || calls[0].remaining > defaultTimeout || calls[0].remaining < defaultTimeout-time.Second {
		t.Errorf("backend call = %+v, want 5s deadline", calls)
	}
	logged := h.logged.String()
	if !strings.Contains(logged, "outcome=ok") || !strings.Contains(logged, "members=2") || !strings.Contains(logged, "companions=2") {
		t.Errorf("unexpected log: %s", logged)
	}
	assertNoPrivateData(t, "log", logged)
	if strings.Contains(rec.Body.String(), testWorld) {
		t.Errorf("response leaked world ID: %s", rec.Body.String())
	}
}

func TestPartyGoesToAFoundryAdminOutsideTheGroup(t *testing.T) {
	h := newHarness(t)
	h.answer = func(context.Context, string, string) (*http.Response, error) {
		return httpResponse(http.StatusOK, sampleExport), nil
	}
	player := h.get(Path)
	h.member = store.Member{Email: adminEmail, Tools: []string{store.FoundryGrant, store.FoundryAdminGrant}, Generation: "q1"}
	admin := h.get(Path)
	if admin.Code != http.StatusOK || !strings.Contains(admin.Body.String(), "Skylark") || !bytes.Equal(admin.Body.Bytes(), player.Body.Bytes()) {
		t.Errorf("a Foundry Admin got %d %q, want what a player gets: %q", admin.Code, admin.Body.String(), player.Body.String())
	}
	h.member.Tools = []string{store.FoundryGrant}
	if once := h.get(Path); once.Code != http.StatusOK || once.Body.String() != "{\"party\":null}\n" {
		t.Errorf("with Foundry Admin taken: %d %q", once.Code, once.Body.String())
	}
}

func TestPartyNullReasonsAreByteIdentical(t *testing.T) {
	type reason struct {
		name         string
		wantOutcome  string
		expectCalled bool
		setup        func(h *harness)
	}
	reasons := []reason{
		{
			name: "outsider with foundry", wantOutcome: "not_reader", expectCalled: false,
			setup: func(h *harness) {
				h.member = store.Member{Email: outsiderEmail, Tools: []string{store.FoundryGrant}, Generation: "b1"}
			},
		},
		{
			name: "re-invited member with new generation", wantOutcome: "not_reader", expectCalled: false,
			setup: func(h *harness) {
				h.member = store.Member{Email: playerEmail, Tools: []string{store.FoundryGrant}, Generation: "m2"}
			},
		},
		{
			name: "no world set", wantOutcome: "no_world", expectCalled: false,
			setup: func(h *harness) { h.setWorld("") },
		},
		{
			name: "world not in map", wantOutcome: "not_in_map", expectCalled: false,
			setup: func(h *harness) { h.setWorld(thirdWorld) },
		},
		{
			name: "no export (backend 404)", wantOutcome: "no_export", expectCalled: true,
			setup: func(h *harness) {
				h.answer = func(context.Context, string, string) (*http.Response, error) {
					return httpResponse(http.StatusNotFound, `{"code":"no_party"}`), nil
				}
			},
		},
		{
			name: "backend 503", wantOutcome: "backend_failed", expectCalled: true,
			setup: func(h *harness) {
				h.answer = func(context.Context, string, string) (*http.Response, error) {
					return httpResponse(http.StatusServiceUnavailable, `{"code":"unavailable"}`), nil
				}
			},
		},
		{
			name: "backend transport error", wantOutcome: "backend_failed", expectCalled: true,
			setup: func(h *harness) {
				h.answer = func(context.Context, string, string) (*http.Response, error) {
					return nil, errors.New("dial tcp: refused for " + testWorld)
				}
			},
		},
		{
			name: "slow backend timeout", wantOutcome: "backend_failed", expectCalled: true,
			setup: func(h *harness) {
				h.tool.timeout = 20 * time.Millisecond
				h.answer = func(ctx context.Context, _, _ string) (*http.Response, error) {
					<-ctx.Done()
					return nil, ctx.Err()
				}
			},
		},
		{
			name: "nil Get", wantOutcome: "backend_failed", expectCalled: false,
			setup: func(h *harness) { h.tool.Get = nil },
		},
		{
			name: "store failure", wantOutcome: "backend_failed", expectCalled: false,
			setup: func(h *harness) { h.st.failRecap = errors.New("dynamo unavailable") },
		},
		{
			name: "malformed JSON", wantOutcome: "malformed", expectCalled: true,
			setup: func(h *harness) {
				h.answer = func(context.Context, string, string) (*http.Response, error) {
					return httpResponse(http.StatusOK, `{not json`), nil
				}
			},
		},
		{
			name: "oversized body", wantOutcome: "malformed", expectCalled: true,
			setup: func(h *harness) {
				h.answer = func(context.Context, string, string) (*http.Response, error) {
					return httpResponse(http.StatusOK, `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[],"pad":"`+strings.Repeat("a", maxPartyBody)+`"}`), nil
				}
			},
		},
		{
			name: "empty party", wantOutcome: "empty", expectCalled: true,
			setup: func(h *harness) {
				h.answer = func(context.Context, string, string) (*http.Response, error) {
					return httpResponse(http.StatusOK, `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[]}`), nil
				}
			},
		},
	}

	var baselineBody []byte
	var baselineHeader http.Header
	for i, c := range reasons {
		t.Run(c.name, func(t *testing.T) {
			h := newHarness(t)
			c.setup(h)
			rec := h.get(Path)
			if rec.Code != http.StatusOK || rec.Body.String() != "{\"party\":null}\n" {
				t.Fatalf("got %d %q, want 200 %q", rec.Code, rec.Body.String(), "{\"party\":null}\n")
			}
			if i == 0 {
				baselineBody = slices.Clone(rec.Body.Bytes())
				baselineHeader = rec.Header().Clone()
			} else if !bytes.Equal(rec.Body.Bytes(), baselineBody) || !reflect.DeepEqual(rec.Header(), baselineHeader) {
				t.Errorf("differs from baseline: body=%q headers=%v", rec.Body.String(), rec.Header())
			}
			if gotCalled := len(h.seenCalls()) > 0; gotCalled != c.expectCalled {
				t.Errorf("backend called = %t, want %t", gotCalled, c.expectCalled)
			}
			logged := h.logged.String()
			if !strings.Contains(logged, "outcome="+c.wantOutcome) {
				t.Errorf("log missing outcome=%s: %s", c.wantOutcome, logged)
			}
			assertNoPrivateData(t, "log", logged)
		})
	}
}

func TestParseExportRejectsMalformedAnswers(t *testing.T) {
	validMember := func(id string) string {
		return fmt.Sprintf(`{"id":%q,"name":"Skylark","portrait":false,"companions":[]}`, id)
	}
	thirteen := make([]string, 13)
	for i := range thirteen {
		thirteen[i] = validMember(fmt.Sprintf("m%d", i+1))
	}
	fiveCompanions := `[{"id":"m1c1","name":"A","portrait":false},{"id":"m1c2","name":"B","portrait":false},{"id":"m1c3","name":"C","portrait":false},{"id":"m1c4","name":"D","portrait":false},{"id":"m1c5","name":"E","portrait":false}]`
	long81 := strings.Repeat("é", 81)

	bad := map[string]string{
		"empty":                  ``,
		"null":                   `null`,
		"trailing token":         sampleExport + ` {}`,
		"duplicate key":          `{"export":"e1","export":"e2","exported_at":"2026-12-28T19:05:00Z","members":[]}`,
		"missing export":         `{"exported_at":"2026-12-28T19:05:00Z","members":[]}`,
		"bad export chars":       `{"export":"bad/export","exported_at":"2026-12-28T19:05:00Z","members":[]}`,
		"export over 40":         `{"export":"` + strings.Repeat("a", 41) + `","exported_at":"2026-12-28T19:05:00Z","members":[]}`,
		"bad exported_at":        `{"export":"e1","exported_at":"yesterday","members":[]}`,
		"missing members":        `{"export":"e1","exported_at":"2026-12-28T19:05:00Z"}`,
		"null members":           `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":null}`,
		"13 members":             `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[` + strings.Join(thirteen, ",") + `]}`,
		"member id m0":           `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[` + validMember("m0") + `]}`,
		"member id m13":          `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[` + validMember("m13") + `]}`,
		"member id companion":    `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[` + validMember("m1c1") + `]}`,
		"duplicate member id":    `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[` + validMember("m1") + `,` + validMember("m1") + `]}`,
		"empty name":             `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[{"id":"m1","name":"","portrait":false,"companions":[]}]}`,
		"blank name":             `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[{"id":"m1","name":"   ","portrait":false,"companions":[]}]}`,
		"name over 80":           `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[{"id":"m1","name":"` + long81 + `","portrait":false,"companions":[]}]}`,
		"name newline":           `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[{"id":"m1","name":"Sky\nlark","portrait":false,"companions":[]}]}`,
		"name control":           `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[{"id":"m1","name":"Sky\u0007lark","portrait":false,"companions":[]}]}`,
		"name line sep":          `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[{"id":"m1","name":"Sky\u2028lark","portrait":false,"companions":[]}]}`,
		"summary over 80":        `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[{"id":"m1","name":"Skylark","summary":"` + long81 + `","portrait":false,"companions":[]}]}`,
		"summary newline":        `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[{"id":"m1","name":"Skylark","summary":"Level 5\ncleric","portrait":false,"companions":[]}]}`,
		"summary null":           `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[{"id":"m1","name":"Skylark","summary":null,"portrait":false,"companions":[]}]}`,
		"summary non-string":     `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[{"id":"m1","name":"Skylark","summary":5,"portrait":false,"companions":[]}]}`,
		"missing portrait":       `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[{"id":"m1","name":"Skylark","companions":[]}]}`,
		"missing companions":     `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[{"id":"m1","name":"Skylark","portrait":false}]}`,
		"null companions":        `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[{"id":"m1","name":"Skylark","portrait":false,"companions":null}]}`,
		"5 companions":           `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[{"id":"m1","name":"Skylark","portrait":false,"companions":` + fiveCompanions + `}]}`,
		"wrong owner companion":  `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[{"id":"m1","name":"Skylark","portrait":false,"companions":[{"id":"m2c1","name":"Reed","portrait":false}]}]}`,
		"companion id c0":        `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[{"id":"m1","name":"Skylark","portrait":false,"companions":[{"id":"m1c0","name":"Reed","portrait":false}]}]}`,
		"duplicate companion id": `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[{"id":"m1","name":"Skylark","portrait":false,"companions":[{"id":"m1c1","name":"A","portrait":false},{"id":"m1c1","name":"B","portrait":false}]}]}`,
		"companion bad name":     `{"export":"e1","exported_at":"2026-12-28T19:05:00Z","members":[{"id":"m1","name":"Skylark","portrait":false,"companions":[{"id":"m1c1","name":"Reed\r","portrait":false}]}]}`,
	}
	for name, raw := range bad {
		if exp, ok := parseExport([]byte(raw)); ok || exp != nil {
			t.Errorf("%s: accepted malformed export: %+v", name, exp)
		}
	}

	// Boundary valid case: 12 members, 4 companions each, 80-rune name and summary.
	exact80 := strings.Repeat("é", 80)
	twelve := make([]string, 12)
	for i := range twelve {
		id := fmt.Sprintf("m%d", i+1)
		comps := make([]string, 4)
		for j := range comps {
			comps[j] = fmt.Sprintf(`{"id":"%sc%d","name":%q,"portrait":true}`, id, j+1, exact80)
		}
		twelve[i] = fmt.Sprintf(`{"id":%q,"name":%q,"summary":%q,"portrait":true,"companions":[%s]}`, id, exact80, exact80, strings.Join(comps, ","))
	}
	maxValid := fmt.Sprintf(`{"export":%q,"exported_at":"2026-12-28T19:05:00Z","members":[%s]}`, strings.Repeat("A", 40), strings.Join(twelve, ","))
	exp, ok := parseExport([]byte(maxValid))
	if !ok || len(exp.members) != 12 || exp.companionCount() != 48 {
		t.Fatalf("boundary valid export rejected: ok=%t exp=%+v", ok, exp)
	}
}

func TestPortraitServedAnd404sAreIdentical(t *testing.T) {
	jpg := makeJPEG(t)
	maxBytesJPEG := make([]byte, maxPortraitBytes)
	copy(maxBytesJPEG, jpg)
	oversizedJPEG := make([]byte, maxPortraitBytes+1)
	copy(oversizedJPEG, jpg)

	// Valid member and companion portraits, including exact 100,000-byte JPEG.
	for _, c := range []struct {
		id   string
		body []byte
	}{
		{"m1", jpg},
		{"m12c4", maxBytesJPEG},
	} {
		t.Run("ok/"+c.id, func(t *testing.T) {
			h := newHarness(t)
			h.answer = func(_ context.Context, path, email string) (*http.Response, error) {
				wantPath := "/parties/" + testWorld + "/" + testExportID + "/portraits/" + c.id
				if path != wantPath || email != playerEmail {
					t.Errorf("backend got (%q, %q), want (%q, %q)", path, email, wantPath, playerEmail)
				}
				return binaryResponse(http.StatusOK, c.body), nil
			}
			rec := h.get(PortraitPrefix + testExportID + "/" + c.id)
			if rec.Code != http.StatusOK || !bytes.Equal(rec.Body.Bytes(), c.body) {
				t.Fatalf("got %d (%d bytes), want 200 (%d bytes)", rec.Code, rec.Body.Len(), len(c.body))
			}
			if rec.Header().Get("Content-Type") != "image/jpeg" ||
				rec.Header().Get("X-Content-Type-Options") != "nosniff" ||
				rec.Header().Get("Cache-Control") != "private, max-age=86400, immutable" {
				t.Errorf("headers = %v", rec.Header())
			}
			assertNoPrivateData(t, "log", h.logged.String())
		})
	}

	// Every 404 reason must answer the exact same words and headers.
	cases := []struct {
		name         string
		target       string
		expectCalled bool
		setup        func(h *harness)
	}{
		{"invalid export id", PortraitPrefix + strings.Repeat("a", 41) + "/m1", false, func(*harness) {}},
		{"bad export char", PortraitPrefix + "bad_id/m1", false, func(*harness) {}},
		{"invalid member id m0", PortraitPrefix + testExportID + "/m0", false, func(*harness) {}},
		{"invalid member id m13", PortraitPrefix + testExportID + "/m13", false, func(*harness) {}},
		{"invalid companion id m1c5", PortraitPrefix + testExportID + "/m1c5", false, func(*harness) {}},
		{
			"outsider with copied address", PortraitPrefix + testExportID + "/m1", false,
			func(h *harness) {
				h.member = store.Member{Email: outsiderEmail, Tools: []string{store.FoundryGrant}, Generation: "b1"}
			},
		},
		{"no world", PortraitPrefix + testExportID + "/m1", false, func(h *harness) { h.setWorld("") }},
		{"world outside map", PortraitPrefix + testExportID + "/m1", false, func(h *harness) { h.setWorld(thirdWorld) }},
		{"store error", PortraitPrefix + testExportID + "/m1", false, func(h *harness) { h.st.failRecap = errors.New("down") }},
		{"nil Get", PortraitPrefix + testExportID + "/m1", false, func(h *harness) { h.tool.Get = nil }},
		{
			"backend 404", PortraitPrefix + testExportID + "/m1", true,
			func(h *harness) {
				h.answer = func(context.Context, string, string) (*http.Response, error) {
					return httpResponse(http.StatusNotFound, `{"code":"no_portrait"}`), nil
				}
			},
		},
		{
			"backend 503", PortraitPrefix + testExportID + "/m1", true,
			func(h *harness) {
				h.answer = func(context.Context, string, string) (*http.Response, error) {
					return httpResponse(http.StatusServiceUnavailable, `{"code":"unavailable"}`), nil
				}
			},
		},
		{
			"backend timeout", PortraitPrefix + testExportID + "/m1", true,
			func(h *harness) {
				h.tool.timeout = 20 * time.Millisecond
				h.answer = func(ctx context.Context, _, _ string) (*http.Response, error) {
					<-ctx.Done()
					return nil, ctx.Err()
				}
			},
		},
		{
			"not a JPEG (PNG bytes)", PortraitPrefix + testExportID + "/m1", true,
			func(h *harness) {
				h.answer = func(context.Context, string, string) (*http.Response, error) {
					return binaryResponse(http.StatusOK, []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}), nil
				}
			},
		},
		{
			"truncated JPEG header", PortraitPrefix + testExportID + "/m1", true,
			func(h *harness) {
				h.answer = func(context.Context, string, string) (*http.Response, error) {
					return binaryResponse(http.StatusOK, []byte{0xFF, 0xD8}), nil
				}
			},
		},
		{
			"oversized JPEG (100,001 bytes)", PortraitPrefix + testExportID + "/m1", true,
			func(h *harness) {
				h.answer = func(context.Context, string, string) (*http.Response, error) {
					return binaryResponse(http.StatusOK, oversizedJPEG), nil
				}
			},
		},
	}

	var baselineBody []byte
	var baselineHeader http.Header
	for i, c := range cases {
		t.Run("404/"+c.name, func(t *testing.T) {
			h := newHarness(t)
			c.setup(h)
			rec := h.get(c.target)
			if rec.Code != http.StatusNotFound {
				t.Fatalf("got %d %q, want 404", rec.Code, rec.Body.String())
			}
			if i == 0 {
				baselineBody = slices.Clone(rec.Body.Bytes())
				baselineHeader = rec.Header().Clone()
			} else if !bytes.Equal(rec.Body.Bytes(), baselineBody) || !reflect.DeepEqual(rec.Header(), baselineHeader) {
				t.Errorf("404 differed: body=%q headers=%v, want body=%q headers=%v", rec.Body.String(), rec.Header(), string(baselineBody), baselineHeader)
			}
			if gotCalled := len(h.seenCalls()) > 0; gotCalled != c.expectCalled {
				t.Errorf("backend called = %t, want %t", gotCalled, c.expectCalled)
			}
			assertNoPrivateData(t, "body", rec.Body.String())
			assertNoPrivateData(t, "log", h.logged.String())
		})
	}
}

func TestSecondAccessCheckBlocksTextAndBytes(t *testing.T) {
	jpg := makeJPEG(t)
	changes := []struct {
		name   string
		second func() (store.Member, bool, error)
		status int
		code   string
	}{
		{"signed out", func() (store.Member, bool, error) { return store.Member{}, false, nil }, http.StatusUnauthorized, "signed_out"},
		{"lost foundry", func() (store.Member, bool, error) {
			return store.Member{Email: playerEmail, Tools: []string{"minecraft"}, Generation: "m1"}, true, nil
		}, http.StatusForbidden, "no_access"},
		{"new generation", func() (store.Member, bool, error) {
			return store.Member{Email: playerEmail, Tools: []string{store.FoundryGrant}, Generation: "m2"}, true, nil
		}, 0, ""},
		{"store error", func() (store.Member, bool, error) { return store.Member{}, false, errors.New("down") }, http.StatusServiceUnavailable, "access_unavailable"},
	}

	for _, target := range []string{Path, PortraitPrefix + testExportID + "/m1"} {
		for _, c := range changes {
			t.Run(target+"/"+c.name, func(t *testing.T) {
				h := newHarness(t)
				first := h.member
				h.onCheck = func(n int) (store.Member, bool, error) {
					if n == 1 {
						return first, true, nil
					}
					return c.second()
				}
				h.answer = func(_ context.Context, path, _ string) (*http.Response, error) {
					if strings.Contains(path, "/portraits/") {
						return binaryResponse(http.StatusOK, jpg), nil
					}
					return httpResponse(http.StatusOK, sampleExport), nil
				}
				rec := h.get(target)
				var body struct{ Code string }
				_ = json.Unmarshal(rec.Body.Bytes(), &body)
				if c.status == 0 {
					// A Member who lost only the place in the group gets
					// what anyone who may not read gets.
					if target == Path {
						if rec.Code != http.StatusOK || !bytes.Equal(rec.Body.Bytes(), nullParty) {
							t.Errorf("got %d %q, want 200 and the null answer", rec.Code, rec.Body.String())
						}
					} else if rec.Code != http.StatusNotFound || body.Code != "no_portrait" {
						t.Errorf("got %d %q, want 404 no_portrait", rec.Code, rec.Body.String())
					}
				} else if rec.Code != c.status || body.Code != c.code {
					t.Errorf("got %d %q, want %d %s", rec.Code, rec.Body.String(), c.status, c.code)
				}
				if strings.Contains(rec.Body.String(), "Skylark") || bytes.Contains(rec.Body.Bytes(), jpg) {
					t.Errorf("content leaked after access changed: %q", rec.Body.Bytes())
				}
			})
		}
	}
}

func TestCampaignOptions(t *testing.T) {
	ctx := context.Background()

	// Empty Campaigns makes no backend call.
	h := newHarness(t)
	h.tool.Campaigns = nil
	if cur, by := h.tool.Options(ctx, testWorld, ownerEmail); cur != "" || len(by) != 0 || len(h.seenCalls()) != 0 {
		t.Fatalf("empty map: cur=%q by=%v calls=%v", cur, by, h.seenCalls())
	}

	// Lists mapped worlds from GET /parties, drops names shared by two listed
	// worlds, ignores unmapped worlds, and deduplicates repeated world IDs.
	h = newHarness(t)
	h.tool.Campaigns = map[string]string{
		testWorld:  "Lantern Road",
		otherWorld: "Shared Name",
		thirdWorld: "Shared Name",
		"sole-one": "Harbor Watch",
		"sole-two": "Harbor Watch",
	}
	h.answer = func(_ context.Context, path, email string) (*http.Response, error) {
		if path != "/parties" || email != ownerEmail {
			t.Errorf("got (%q, %q)", path, email)
		}
		return httpResponse(http.StatusOK, `{"worlds":["`+testWorld+`","`+testWorld+`","`+otherWorld+`","`+thirdWorld+`","sole-one","unmapped-world"]}`), nil
	}
	cur, by := h.tool.Options(ctx, "", ownerEmail)
	want := map[string]string{"Lantern Road": testWorld, "Harbor Watch": "sole-one"}
	if cur != "" || !maps.Equal(by, want) {
		t.Errorf("got cur=%q by=%v, want \"\" %v", cur, by, want)
	}

	// Current campaign stays in the list and resolves to storedWorld even if
	// another listed world shares its name.
	cur, by = h.tool.Options(ctx, otherWorld, ownerEmail)
	want = map[string]string{"Lantern Road": testWorld, "Harbor Watch": "sole-one", "Shared Name": otherWorld}
	if cur != "Shared Name" || !maps.Equal(by, want) {
		t.Errorf("current shared name: got cur=%q by=%v, want %q %v", cur, by, "Shared Name", want)
	}

	// Backend failure or malformed response keeps only the group's current campaign.
	for name, resp := range map[string]func(context.Context, string, string) (*http.Response, error){
		"503": func(context.Context, string, string) (*http.Response, error) {
			return httpResponse(http.StatusServiceUnavailable, `{}`), nil
		},
		"error": func(context.Context, string, string) (*http.Response, error) {
			return nil, errors.New("unreachable " + testWorld)
		},
		"malformed": func(context.Context, string, string) (*http.Response, error) {
			return httpResponse(http.StatusOK, `{"worlds":["BAD_ID"]}`), nil
		},
		"null list": func(context.Context, string, string) (*http.Response, error) {
			return httpResponse(http.StatusOK, `{"worlds":null}`), nil
		},
		"timeout": func(ctx context.Context, _, _ string) (*http.Response, error) {
			<-ctx.Done()
			return nil, ctx.Err()
		},
	} {
		t.Run("fallback/"+name, func(t *testing.T) {
			h := newHarness(t)
			if name == "timeout" {
				h.tool.timeout = 20 * time.Millisecond
			}
			h.answer = resp
			cur, by := h.tool.Options(ctx, testWorld, ownerEmail)
			if cur != "Lantern Road" || !maps.Equal(by, map[string]string{"Lantern Road": testWorld}) {
				t.Errorf("got cur=%q by=%v", cur, by)
			}
			assertNoPrivateData(t, "log", h.logged.String())
		})
	}

	// A stored world that left the map gives current == "" and does not enter byName.
	h = newHarness(t)
	h.answer = func(context.Context, string, string) (*http.Response, error) {
		return httpResponse(http.StatusOK, `{"worlds":["`+testWorld+`"]}`), nil
	}
	cur, by = h.tool.Options(ctx, thirdWorld, ownerEmail)
	if cur != "" || !maps.Equal(by, map[string]string{"Lantern Road": testWorld}) {
		t.Errorf("removed world: cur=%q by=%v", cur, by)
	}
	assertNoPrivateData(t, "log", h.logged.String())
}
