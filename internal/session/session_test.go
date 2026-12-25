package session

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
	"github.com/CraigDevJohnson/the-lobby/internal/useragent"
)

func TestLifecycle(t *testing.T) {
	ctx := context.Background()
	// The memory store compares a session's expiry with the real clock, so
	// the test's clock starts there too: a fixed date would expire.
	clock := time.Now()
	st := store.NewMemory()
	_ = st.PutMember(ctx, store.Member{Email: "craig@example.com", Generation: "membership-1"})
	m := &Manager{Store: st, Now: func() time.Time { return clock }}

	rec := httptest.NewRecorder()
	s, err := m.Start(ctx, rec, httptest.NewRequest(http.MethodGet, "/signin", nil), "Craig@Example.com")
	if err != nil {
		t.Fatal(err)
	}
	if s.Email != "craig@example.com" {
		t.Fatalf("email not normalised: %q", s.Email)
	}
	if s.MemberGeneration != "membership-1" {
		t.Fatalf("membership generation not copied: %q", s.MemberGeneration)
	}
	cookies := rec.Result().Cookies()
	if len(cookies) != 1 || cookies[0].Name != CookieName || !cookies[0].HttpOnly {
		t.Fatalf("unexpected cookies: %+v", cookies)
	}

	withCookie := func() *http.Request {
		r := httptest.NewRequest(http.MethodGet, "/", nil)
		r.AddCookie(cookies[0])
		return r
	}

	// Same day: found, not renewed.
	rec2 := httptest.NewRecorder()
	got, err := m.Current(ctx, rec2, withCookie())
	if err != nil || got.ID != s.ID {
		t.Fatalf("current: %v %+v", err, got)
	}
	if len(rec2.Result().Cookies()) != 0 {
		t.Fatal("cookie must not be rewritten within a day")
	}

	// Two days later: renewed, cookie rewritten, expiry moved.
	clock = clock.Add(48 * time.Hour)
	rec3 := httptest.NewRecorder()
	got, err = m.Current(ctx, rec3, withCookie())
	if err != nil {
		t.Fatal(err)
	}
	if got.ExpiresAt != clock.Add(Lifetime) {
		t.Fatalf("not renewed: %v", got.ExpiresAt)
	}
	if len(rec3.Result().Cookies()) != 1 {
		t.Fatal("renewal must rewrite the cookie")
	}

	// 91 days of silence: gone.
	clock = clock.Add(91 * 24 * time.Hour)
	if _, err := m.Current(ctx, httptest.NewRecorder(), withCookie()); err != store.ErrNotFound {
		t.Fatalf("expired session returned: %v", err)
	}

	// Sign out clears the cookie.
	rec4 := httptest.NewRecorder()
	if err := m.End(ctx, rec4, withCookie()); err != nil {
		t.Fatal(err)
	}
	if c := rec4.Result().Cookies(); len(c) != 1 || c[0].MaxAge >= 0 {
		t.Fatalf("cookie not cleared: %+v", c)
	}
}

type deleteBeforeRenewStore struct{ store.Store }

func (s deleteBeforeRenewStore) RenewSession(ctx context.Context, id string, currentExpiresAt, expiresAt time.Time, device useragent.Device) error {
	if err := s.Store.DeleteSession(ctx, id); err != nil {
		return err
	}
	return s.Store.RenewSession(ctx, id, currentExpiresAt, expiresAt, device)
}

type renewBeforeRenewStore struct{ store.Store }

func (s renewBeforeRenewStore) RenewSession(ctx context.Context, id string, currentExpiresAt, expiresAt time.Time, device useragent.Device) error {
	if err := s.Store.RenewSession(ctx, id, currentExpiresAt, expiresAt, device); err != nil {
		return err
	}
	return s.Store.RenewSession(ctx, id, currentExpiresAt, expiresAt, device)
}

func TestRenewalCannotRestoreDeletedSession(t *testing.T) {
	ctx := context.Background()
	// The store checks a session's expiry against the real clock, so the
	// test's clock starts from it and not from a fixed date.
	clock := time.Now()
	kept := store.NewMemory()
	_ = kept.PutMember(ctx, store.Member{Email: "craig@example.com"})
	m := &Manager{Store: deleteBeforeRenewStore{Store: kept}, Now: func() time.Time { return clock }}
	rec := httptest.NewRecorder()
	s, err := m.Start(ctx, rec, httptest.NewRequest(http.MethodGet, "/signin", nil), "craig@example.com")
	if err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest(http.MethodGet, "/", nil)
	r.AddCookie(rec.Result().Cookies()[0])

	clock = clock.Add(48 * time.Hour)
	if _, err := m.Current(ctx, httptest.NewRecorder(), r); !errors.Is(err, store.ErrNotFound) {
		t.Fatalf("renewal after deletion: %v, want ErrNotFound", err)
	}
	if _, err := kept.GetSession(ctx, s.ID); !errors.Is(err, store.ErrNotFound) {
		t.Fatalf("renewal restored the deleted session: %v", err)
	}
}

func TestConcurrentRenewalKeepsSession(t *testing.T) {
	ctx := context.Background()
	// As above: the store checks expiry against the real clock.
	clock := time.Now()
	kept := store.NewMemory()
	_ = kept.PutMember(ctx, store.Member{Email: "craig@example.com"})
	m := &Manager{Store: renewBeforeRenewStore{Store: kept}, Now: func() time.Time { return clock }}
	rec := httptest.NewRecorder()
	s, err := m.Start(ctx, rec, httptest.NewRequest(http.MethodGet, "/signin", nil), "craig@example.com")
	if err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest(http.MethodGet, "/", nil)
	r.AddCookie(rec.Result().Cookies()[0])

	clock = clock.Add(48 * time.Hour)
	renewed := httptest.NewRecorder()
	got, err := m.Current(ctx, renewed, r)
	if err != nil || got.ID != s.ID {
		t.Fatalf("current after another renewal: %+v, %v", got, err)
	}
	if len(renewed.Result().Cookies()) != 1 {
		t.Fatal("successful concurrent renewal must rewrite the cookie")
	}
}

const (
	safari     = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"
	homeScreen = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148"
)

// A session says what its browser said it was, from the sign-in on. Each
// renewal says it again: a session from before the site kept it gains it, a
// browser that changed is named as it is now, and one that no longer says
// is no longer named. Between renewals nothing is written.
func TestASessionKeepsWhatItsBrowserSaysItIs(t *testing.T) {
	ctx := context.Background()
	clock := time.Now()
	st := store.NewMemory()
	_ = st.PutMember(ctx, store.Member{Email: "craig@example.com"})
	m := &Manager{Store: st, Now: func() time.Time { return clock }}

	rec := httptest.NewRecorder()
	signin := httptest.NewRequest(http.MethodGet, "/signin", nil)
	signin.Header.Set("User-Agent", safari)
	s, err := m.Start(ctx, rec, signin, "craig@example.com")
	if err != nil {
		t.Fatal(err)
	}
	kept := func() useragent.Device {
		t.Helper()
		got, err := st.GetSession(ctx, s.ID)
		if err != nil {
			t.Fatal(err)
		}
		return got.Device
	}
	if want := (useragent.Device{System: useragent.IPhone, Browser: useragent.Safari}); kept() != want {
		t.Fatalf("at sign-in: %+v, want %+v", kept(), want)
	}

	// As a session from before the site kept its device.
	s.Device = useragent.Device{}
	_ = st.PutSession(ctx, s)
	use := func(after time.Duration, userAgent string) {
		t.Helper()
		clock = clock.Add(after)
		r := httptest.NewRequest(http.MethodGet, "/", nil)
		r.Header.Set("User-Agent", userAgent)
		r.AddCookie(rec.Result().Cookies()[0])
		got, err := m.Current(ctx, httptest.NewRecorder(), r)
		if err != nil {
			t.Fatal(err)
		}
		if got.Device != kept() {
			t.Fatalf("Current answered %+v and the store keeps %+v", got.Device, kept())
		}
	}
	for _, step := range []struct {
		name      string
		after     time.Duration
		userAgent string
		want      useragent.Device
	}{
		{"used the same day", time.Hour, safari, useragent.Device{}},
		{"renewed", 25 * time.Hour, safari, useragent.Device{System: useragent.IPhone, Browser: useragent.Safari}},
		{"another browser the same day", time.Hour, homeScreen, useragent.Device{System: useragent.IPhone, Browser: useragent.Safari}},
		{"another browser at the next renewal", 25 * time.Hour, homeScreen, useragent.Device{System: useragent.IPhone, Browser: useragent.HomeScreenApp}},
		{"a browser that says nothing", 25 * time.Hour, "", useragent.Device{}},
	} {
		use(step.after, step.userAgent)
		if kept() != step.want {
			t.Errorf("%s: %+v, want %+v", step.name, kept(), step.want)
		}
	}
}

type failingDeletes struct{ store.Store }

func (failingDeletes) DeleteSession(context.Context, string) error {
	return errors.New("the table stopped answering")
}

// A sign-in that can't end the session the browser had fails with nothing
// changed, so trying again can't leave a second one.
func TestASignInThatCannotReplaceTheOldSessionChangesNothing(t *testing.T) {
	ctx := context.Background()
	kept := store.NewMemory()
	_ = kept.PutMember(ctx, store.Member{Email: "craig@example.com"})
	first := httptest.NewRecorder()
	signin := httptest.NewRequest(http.MethodGet, "/signin", nil)
	s, err := (&Manager{Store: kept}).Start(ctx, first, signin, "craig@example.com")
	if err != nil {
		t.Fatal(err)
	}

	signin.AddCookie(first.Result().Cookies()[0])
	again := httptest.NewRecorder()
	if _, err := (&Manager{Store: failingDeletes{kept}}).Start(ctx, again, signin, "craig@example.com"); err == nil {
		t.Fatal("the sign-in succeeded")
	}
	if got := again.Result().Cookies(); len(got) != 0 {
		t.Errorf("the failed sign-in set %d cookies", len(got))
	}
	if live, err := kept.ListSessions(ctx); err != nil || len(live) != 1 || live[0].ID != s.ID {
		t.Errorf("%d sessions after, %v, want the first alone", len(live), err)
	}
}

// refusingLongKeys refuses an ID the table couldn't hold as a key, as DynamoDB
// does.
type refusingLongKeys struct{ store.Store }

func (s refusingLongKeys) DeleteSession(ctx context.Context, id string) error {
	if len(id) > 2000 {
		return errors.New("the key is too long")
	}
	return s.Store.DeleteSession(ctx, id)
}

// A cookie too long to be a session's ID doesn't stop a sign-in, which
// replaces it.
func TestASignInReplacesACookieThatIsNoSession(t *testing.T) {
	ctx := context.Background()
	st := store.NewMemory()
	_ = st.PutMember(ctx, store.Member{Email: "craig@example.com"})
	signin := httptest.NewRequest(http.MethodGet, "/signin", nil)
	signin.AddCookie(&http.Cookie{Name: CookieName, Value: strings.Repeat("x", 3000)})
	rec := httptest.NewRecorder()
	s, err := (&Manager{Store: refusingLongKeys{st}}).Start(ctx, rec, signin, "craig@example.com")
	if err != nil {
		t.Fatal(err)
	}
	if got := rec.Result().Cookies(); len(got) != 1 || got[0].Value != s.ID {
		t.Errorf("the sign-in set %d cookies, want the new session's", len(got))
	}
}

func TestNoCookie(t *testing.T) {
	m := &Manager{Store: store.NewMemory()}
	_, err := m.Current(context.Background(), httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/", nil))
	if err != store.ErrNotFound {
		t.Fatalf("got %v", err)
	}
}
