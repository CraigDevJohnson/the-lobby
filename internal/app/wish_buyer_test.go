package app

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/CraigDevJohnson/the-lobby/internal/session"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
	"github.com/CraigDevJohnson/the-lobby/internal/wish"
)

func encodedWishSecret(seed byte) string {
	var raw [32]byte
	for i := range raw {
		raw[i] = seed + byte(i)
	}
	return base64.StdEncoding.EncodeToString(raw[:])
}

func TestConfigFromEnvReadsWishBuyerKeySettings(t *testing.T) {
	t.Setenv("WISH_PARAMETERS", "/the-lobby/dev/wish/")
	t.Setenv("WISH_BUYER_KEY", "abc")
	cfg := ConfigFromEnv()
	if cfg.WishParameters != "/the-lobby/dev/wish/" || cfg.WishBuyerKey != "abc" {
		t.Fatalf("ConfigFromEnv() = %+v", cfg)
	}
}

func TestWishBuyerKeyConfigurationRules(t *testing.T) {
	valid := encodedWishSecret(11)
	const bad = "not-a-valid-32-byte-secret"

	t.Run("both set stops startup", func(t *testing.T) {
		_, err := New(t.Context(), Config{Env: "local", WishParameters: "/the-lobby/dev/wish/", WishBuyerKey: valid}, slog.New(slog.DiscardHandler))
		if err == nil || !strings.Contains(err.Error(), "WISH_PARAMETERS") || !strings.Contains(err.Error(), "WISH_BUYER_KEY") {
			t.Fatalf("got %v, want error naming both settings", err)
		}
		if strings.Contains(err.Error(), valid) {
			t.Fatalf("error quoted WISH_BUYER_KEY: %v", err)
		}
	})

	t.Run("malformed WISH_BUYER_KEY stops startup without quoting value", func(t *testing.T) {
		_, err := New(t.Context(), Config{Env: "local", WishBuyerKey: bad}, slog.New(slog.DiscardHandler))
		if err == nil || !strings.Contains(err.Error(), "32 bytes in base64") {
			t.Fatalf("got %v, want malformed key error", err)
		}
		if strings.Contains(err.Error(), bad) {
			t.Fatalf("error quoted malformed WISH_BUYER_KEY: %v", err)
		}
	})

	t.Run("neither set logs one warning and uses unkeyed keys", func(t *testing.T) {
		var logged bytes.Buffer
		log := slog.New(slog.NewTextHandler(&logged, nil))
		st := store.NewMemory()
		site, err := newSite(t.Context(), Config{Env: "local"}, st, log)
		if err != nil {
			t.Fatal(err)
		}
		if n := strings.Count(logged.String(), "WISH_PARAMETERS and WISH_BUYER_KEY are unset"); n != 1 {
			t.Fatalf("warning logged %d times, want 1: %s", n, logged.String())
		}
		_ = st.PutMember(t.Context(), store.Member{Email: "sib@example.com", Tools: []string{wish.Grant}, Generation: "sib-1"})
		rec := httptest.NewRecorder()
		sm := &session.Manager{Store: st}
		if _, err := sm.Start(t.Context(), rec, httptest.NewRequest(http.MethodGet, "/signin", nil), "sib@example.com"); err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(http.MethodGet, wish.FamilyPath, nil)
		req.AddCookie(rec.Result().Cookies()[0])
		out := httptest.NewRecorder()
		site.ServeHTTP(out, req)
		if out.Code != http.StatusOK {
			t.Fatalf("GET /api/wish with neither set: %d %s", out.Code, out.Body.String())
		}
	})

	t.Run("direct WISH_BUYER_KEY works without warning", func(t *testing.T) {
		var logged bytes.Buffer
		log := slog.New(slog.NewTextHandler(&logged, nil))
		st := store.NewMemory()
		site, err := newSite(t.Context(), Config{Env: "local", WishBuyerKey: valid}, st, log)
		if err != nil {
			t.Fatal(err)
		}
		if strings.Contains(logged.String(), "WISH_PARAMETERS and WISH_BUYER_KEY are unset") {
			t.Fatalf("unexpected warning when WISH_BUYER_KEY is set: %s", logged.String())
		}
		_ = st.PutMember(t.Context(), store.Member{Email: "kid@example.com", Tools: []string{wish.Grant}, Generation: "kid-1"})
		_ = st.PutMember(t.Context(), store.Member{Email: "sib@example.com", Tools: []string{wish.Grant}, Generation: "sib-1"})
		_ = st.PutWishList(t.Context(), store.WishList{
			ID: "0123456789abcdef0123456789abcdef", Kind: store.WishPersonal, Name: "Kid", Revision: 1,
			Owner: "kid@example.com", OwnerGeneration: "kid-1",
			Wishes: []store.Wish{{ID: "11111111111111111111111111111111", Title: "Kite"}},
		})
		sm := &session.Manager{Store: st}
		started := httptest.NewRecorder()
		if _, err := sm.Start(t.Context(), started, httptest.NewRequest(http.MethodGet, "/signin", nil), "sib@example.com"); err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(http.MethodPost, wish.PurchasePath, strings.NewReader(`{"id":"0123456789abcdef0123456789abcdef","wish_id":"11111111111111111111111111111111","purchased":true}`))
		req.Header.Set("Content-Type", "application/json")
		req.AddCookie(started.Result().Cookies()[0])
		out := httptest.NewRecorder()
		site.ServeHTTP(out, req)
		if out.Code != http.StatusOK {
			t.Fatalf("purchase with WISH_BUYER_KEY: %d %s", out.Code, out.Body.String())
		}
		lists, _ := st.ListWishLists(t.Context())
		unkeyed, _ := wish.MemberBuyer(t.Context(), nil, store.Member{Email: "sib@example.com", Generation: "sib-1"})
		if lists[0].Purchases["11111111111111111111111111111111"][unkeyed.Key] != 0 {
			t.Fatalf("purchase wrote unkeyed buyer key: %v", lists[0].Purchases)
		}
	})
}

func TestWishParametersLazyCachingRetryAndConcurrency(t *testing.T) {
	valid := encodedWishSecret(55)
	const badValue = "secret-not-base64!"
	var (
		mu    sync.Mutex
		mode  = "error"
		calls atomic.Int32
		gate  chan struct{}
	)
	ssmSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		body, _ := io.ReadAll(r.Body)
		if r.Header.Get("X-Amz-Target") != "AmazonSSM.GetParameters" {
			t.Errorf("unexpected target %q", r.Header.Get("X-Amz-Target"))
		}
		var req struct {
			Names          []string
			WithDecryption bool
		}
		_ = json.Unmarshal(body, &req)
		if !req.WithDecryption || len(req.Names) != 1 || req.Names[0] != "/the-lobby/dev/wish/buyer-key" {
			t.Errorf("unexpected SSM request: %s", body)
		}
		mu.Lock()
		cur, ch := mode, gate
		mu.Unlock()
		if ch != nil {
			<-ch
		}
		w.Header().Set("Content-Type", "application/x-amz-json-1.1")
		switch cur {
		case "error":
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = io.WriteString(w, `{"__type":"InternalServerError","message":"ssm outage"}`)
		case "missing":
			_, _ = io.WriteString(w, `{"Parameters":[],"InvalidParameters":["/the-lobby/dev/wish/buyer-key"]}`)
		case "malformed":
			_, _ = io.WriteString(w, `{"Parameters":[{"Name":"/the-lobby/dev/wish/buyer-key","Type":"SecureString","Value":"`+badValue+`"}],"InvalidParameters":[]}`)
		case "ok":
			_, _ = io.WriteString(w, `{"Parameters":[{"Name":"/the-lobby/dev/wish/buyer-key","Type":"SecureString","Value":"`+valid+`"}],"InvalidParameters":[]}`)
		}
	}))
	defer ssmSrv.Close()

	t.Setenv("AWS_ENDPOINT_URL", ssmSrv.URL)
	t.Setenv("AWS_REGION", "us-west-2")
	t.Setenv("AWS_ACCESS_KEY_ID", "AKIDEXAMPLE")
	t.Setenv("AWS_SECRET_ACCESS_KEY", "stand-in")
	t.Setenv("AWS_EC2_METADATA_DISABLED", "true")

	var logged bytes.Buffer
	log := slog.New(slog.NewTextHandler(&logged, nil))
	st := store.NewMemory()
	site, err := newSite(t.Context(), Config{Env: "local", WishParameters: "/the-lobby/dev/wish/"}, st, log)
	if err != nil {
		t.Fatal(err)
	}
	if calls.Load() != 0 {
		t.Fatalf("key was read at startup (%d calls), want lazy read", calls.Load())
	}

	_ = st.PutMember(t.Context(), store.Member{Email: "sib@example.com", Tools: []string{wish.Grant}, Generation: "sib-1"})
	sm := &session.Manager{Store: st}
	started := httptest.NewRecorder()
	if _, err := sm.Start(t.Context(), started, httptest.NewRequest(http.MethodGet, "/signin", nil), "sib@example.com"); err != nil {
		t.Fatal(err)
	}
	cookie := started.Result().Cookies()[0]

	ask := func() *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, wish.FamilyPath, nil)
		req.AddCookie(cookie)
		rec := httptest.NewRecorder()
		site.ServeHTTP(rec, req)
		return rec
	}

	for _, m := range []string{"error", "missing", "malformed"} {
		mu.Lock()
		mode = m
		mu.Unlock()
		rec := ask()
		if rec.Code != http.StatusServiceUnavailable || !strings.Contains(rec.Body.String(), `"code":"unavailable"`) {
			t.Fatalf("mode %s: got %d %s, want 503 unavailable", m, rec.Code, rec.Body.String())
		}
	}
	if strings.Contains(logged.String(), badValue) {
		t.Fatalf("malformed secret leaked to logs: %s", logged.String())
	}
	beforeSuccess := calls.Load()
	if beforeSuccess < 3 {
		t.Fatalf("expected retries on each failure, got %d SSM calls", beforeSuccess)
	}

	ch := make(chan struct{})
	mu.Lock()
	mode = "ok"
	gate = ch
	mu.Unlock()

	var wg sync.WaitGroup
	codes := make(chan int, 12)
	for range 12 {
		wg.Go(func() {
			codes <- ask().Code
		})
	}
	close(ch)
	wg.Wait()
	close(codes)
	for code := range codes {
		if code != http.StatusOK {
			t.Fatalf("concurrent request got %d, want 200", code)
		}
	}
	if got := calls.Load() - beforeSuccess; got != 1 {
		t.Fatalf("concurrent success made %d SSM calls, want 1", got)
	}

	mu.Lock()
	mode = "error"
	gate = nil
	mu.Unlock()
	if rec := ask(); rec.Code != http.StatusOK {
		t.Fatalf("cached key did not serve subsequent request: %d %s", rec.Code, rec.Body.String())
	}
	if got := calls.Load() - beforeSuccess; got != 1 {
		t.Fatalf("cached key hit SSM again: %d calls", got)
	}
}
