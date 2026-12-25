package account

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/CraigDevJohnson/the-lobby/internal/session"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
	"github.com/CraigDevJohnson/the-lobby/internal/web"
)

const (
	kid   = "kid@example.com"
	other = "other@example.com"
)

type site struct {
	t        *testing.T
	store    *store.Memory
	sessions *session.Manager
	handler  http.Handler
	log      *bytes.Buffer
}

// newSite serves the account routes over a memory store, with the access
// check the real server uses (web.Handler.CurrentMember). kid holds no Tool.
func newSite(t *testing.T) *site {
	t.Helper()
	return newSiteOver(t, store.NewMemory(), nil)
}

func newSiteOver(t *testing.T, st *store.Memory, over func(*store.Memory) store.Store) *site {
	t.Helper()
	var logged bytes.Buffer
	log := slog.New(slog.NewTextHandler(&logged, nil))
	sessions := &session.Manager{Store: st}
	h := &web.Handler{Store: st, Sessions: sessions, Log: log}
	var routes store.Store = st
	if over != nil {
		routes = over(st)
	}
	r := chi.NewRouter()
	(&Tool{Store: routes, Current: h.CurrentMember, Log: log}).Routes(r)
	ctx := context.Background()
	_ = st.PutMember(ctx, store.Member{Email: kid, Generation: "first"})
	_ = st.PutMember(ctx, store.Member{Email: other, Tools: []string{"wish"}, Generation: "first"})
	return &site{t: t, store: st, sessions: sessions, handler: r, log: &logged}
}

// signIn starts a Sign-in session for email and returns its cookie.
func (s *site) signIn(email string) *http.Cookie {
	s.t.Helper()
	rec := httptest.NewRecorder()
	if _, err := s.sessions.Start(context.Background(), rec, httptest.NewRequest(http.MethodGet, "/signin", nil), email); err != nil {
		s.t.Fatal(err)
	}
	return rec.Result().Cookies()[0]
}

// signInLastUsed is a session for email that was last used ago ago.
func (s *site) signInLastUsed(email string, ago time.Duration) *http.Cookie {
	s.t.Helper()
	c := s.signIn(email)
	got, err := s.store.GetSession(context.Background(), c.Value)
	if err != nil {
		s.t.Fatal(err)
	}
	if err := s.store.RenewSession(context.Background(), c.Value, got.ExpiresAt, time.Now().Add(session.Lifetime-ago), got.Device); err != nil {
		s.t.Fatal(err)
	}
	return c
}

type reply struct {
	code int
	raw  string
	body map[string]any
}

func (s *site) do(method, path string, cookie *http.Cookie, header map[string]string) reply {
	s.t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(`{}`))
	req.Header.Set("Content-Type", "application/json")
	for k, v := range header {
		if v == "" {
			req.Header.Del(k)
		} else {
			req.Header.Set(k, v)
		}
	}
	if cookie != nil {
		req.AddCookie(cookie)
	}
	rec := httptest.NewRecorder()
	s.handler.ServeHTTP(rec, req)
	var body map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &body)
	if cc := rec.Header().Get("Cache-Control"); cc != "no-store" {
		s.t.Errorf("%s %s: Cache-Control %q, want no-store", method, path, cc)
	}
	return reply{rec.Code, rec.Body.String(), body}
}

func (s *site) signedIn(c *http.Cookie) bool {
	s.t.Helper()
	_, err := s.store.GetSession(context.Background(), c.Value)
	return err == nil
}

func others(t *testing.T, r reply) []string {
	t.Helper()
	list, ok := r.body["others"].([]any)
	if !ok {
		t.Fatalf("no list of other devices in %q", r.raw)
	}
	var days []string
	for _, each := range list {
		entry := each.(map[string]any)
		if len(entry) != 1 {
			t.Errorf("a device says more than the day it was last used: %v", entry)
		}
		day, _ := entry["last_used"].(string)
		days = append(days, day[:10])
	}
	return days
}

func day(ago time.Duration) string { return time.Now().Add(-ago).UTC().Format("2006-01-02") }

// A Visitor is told to sign in and nothing is ended or said, whoever's
// cookie they don't have.
func TestAVisitorIsToldToSignIn(t *testing.T) {
	s := newSite(t)
	phone := s.signIn(kid)
	for _, route := range []struct{ method, path string }{
		{http.MethodGet, DevicesPath},
		{http.MethodPost, SignOutOthersPath},
	} {
		r := s.do(route.method, route.path, nil, nil)
		if r.code != http.StatusUnauthorized || r.body["code"] != "signed_out" || strings.Contains(r.raw, "others") {
			t.Errorf("%s %s as a Visitor: %d %s", route.method, route.path, r.code, r.raw)
		}
		stale := s.do(route.method, route.path, &http.Cookie{Name: session.CookieName, Value: "not-a-session"}, nil)
		if stale.code != http.StatusUnauthorized {
			t.Errorf("%s %s with a session the table doesn't know: %d %s", route.method, route.path, stale.code, stale.raw)
		}
	}
	if !s.signedIn(phone) {
		t.Error("a Visitor's request ended a Member's session")
	}
}

// Any Member may use it, whatever Tools they hold, including none. It says
// how many other devices and the day each was last used, newest first, and
// counts only this Member's own live sessions of their own invitation.
func TestTheOtherDevicesAreTheMembersOwnLiveSessions(t *testing.T) {
	s := newSite(t)
	ctx := context.Background()
	here := s.signIn(kid)
	if r := s.do(http.MethodGet, DevicesPath, here, nil); r.code != http.StatusOK || len(others(t, r)) != 0 {
		t.Fatalf("one device: %d %s", r.code, r.raw)
	}

	older := s.signInLastUsed(kid, 10*24*time.Hour)
	newer := s.signInLastUsed(kid, 2*24*time.Hour)
	// Not theirs: another Member's, one that has expired, and one from before
	// the address was removed and invited again.
	theirs := s.signIn(other)
	_ = s.store.PutSession(ctx, store.Session{ID: "expired", Email: kid, MemberGeneration: "first", ExpiresAt: time.Now().Add(-time.Hour)})
	_ = s.store.PutSession(ctx, store.Session{ID: "earlier-invitation", Email: kid, MemberGeneration: "before", ExpiresAt: time.Now().Add(session.Lifetime)})
	// Their address as the session holds it may be in another case.
	_ = s.store.PutSession(ctx, store.Session{ID: "shouting", Email: "KID@example.com", MemberGeneration: "first", ExpiresAt: time.Now().Add(session.Lifetime - 5*24*time.Hour)})

	r := s.do(http.MethodGet, DevicesPath, here, nil)
	if r.code != http.StatusOK {
		t.Fatalf("%d %s", r.code, r.raw)
	}
	got, want := others(t, r), []string{day(2 * 24 * time.Hour), day(5 * 24 * time.Hour), day(10 * 24 * time.Hour)}
	if !slices.Equal(got, want) {
		t.Fatalf("other devices, newest first: %v, want %v", got, want)
	}

	// Nothing that identifies a session or another person is said.
	for _, secret := range []string{here.Value, older.Value, newer.Value, theirs.Value, "expired", "earlier-invitation", "shouting", kid, other} {
		if strings.Contains(r.raw, secret) {
			t.Errorf("the answer carries %q: %s", secret, r.raw)
		}
	}
}

// DynamoDB lists a session until its TTL sweep deletes it, which can be a day
// or more after it expired. An expired session is not a device.
func TestAnExpiredSessionTheTableStillListsIsNotADevice(t *testing.T) {
	late := store.Session{ID: "expired", Email: kid, MemberGeneration: "first", ExpiresAt: time.Now().Add(-time.Hour)}
	s := newSiteOver(t, store.NewMemory(), func(st *store.Memory) store.Store {
		return failing{Store: st, late: []store.Session{late}}
	})
	here := s.signIn(kid)
	if got := others(t, s.do(http.MethodGet, DevicesPath, here, nil)); len(got) != 0 {
		t.Errorf("other devices: %v, want none", got)
	}
}

// The first device is the one asking, so with a second the answer is one.
func TestTheDeviceAskingIsNotAnotherDevice(t *testing.T) {
	s := newSite(t)
	phone := s.signIn(kid)
	laptop := s.signInLastUsed(kid, 3*24*time.Hour)
	// Asking is using: a session unused for a day is renewed by the request,
	// so the laptop is asked second.
	if got := others(t, s.do(http.MethodGet, DevicesPath, phone, nil)); len(got) != 1 || got[0] != day(3*24*time.Hour) {
		t.Errorf("from the phone: %v, want the laptop, used 3 days ago", got)
	}
	if got := others(t, s.do(http.MethodGet, DevicesPath, laptop, nil)); len(got) != 1 || got[0] != day(0) {
		t.Errorf("from the laptop: %v, want the phone, used today", got)
	}
}

// Signing out the other devices ends each of them, keeps the one asking, and
// leaves other Members, and the Member's own record, alone.
func TestSignOutOthersKeepsThisDevice(t *testing.T) {
	s := newSite(t)
	ctx := context.Background()
	here := s.signIn(kid)
	tablet, laptop := s.signIn(kid), s.signIn(kid)
	theirs := s.signIn(other)
	_ = s.store.PutSession(ctx, store.Session{ID: "earlier-invitation", Email: kid, MemberGeneration: "before", ExpiresAt: time.Now().Add(session.Lifetime)})

	r := s.do(http.MethodPost, SignOutOthersPath, here, nil)
	if r.code != http.StatusOK || len(others(t, r)) != 0 {
		t.Fatalf("sign out others: %d %s", r.code, r.raw)
	}
	for name, c := range map[string]*http.Cookie{"tablet": tablet, "laptop": laptop} {
		if s.signedIn(c) {
			t.Errorf("the %s stayed signed in", name)
		}
	}
	if _, err := s.store.GetSession(ctx, "earlier-invitation"); err == nil {
		t.Error("a session from an earlier invitation stayed")
	}
	if !s.signedIn(here) {
		t.Error("this device was signed out")
	}
	if !s.signedIn(theirs) {
		t.Error("another Member's session was ended")
	}
	if m, err := s.store.GetMember(ctx, kid); err != nil || m.Generation != "first" {
		t.Errorf("the Member record: %+v, %v", m, err)
	}

	// The browsers that were signed out now meet the site as a Visitor, and
	// this one still knows who it is.
	if r := s.do(http.MethodGet, DevicesPath, tablet, nil); r.code != http.StatusUnauthorized {
		t.Errorf("the tablet after: %d %s", r.code, r.raw)
	}
	if r := s.do(http.MethodGet, DevicesPath, here, nil); r.code != http.StatusOK {
		t.Errorf("this device after: %d %s", r.code, r.raw)
	}
	// With none left, ask again: nothing to end, and still fine.
	if r := s.do(http.MethodPost, SignOutOthersPath, here, nil); r.code != http.StatusOK || len(others(t, r)) != 0 {
		t.Errorf("signing out no other device: %d %s", r.code, r.raw)
	}
}

// Another site's page can't sign a Member's devices out with their cookie,
// and neither can a request that isn't JSON, as with Lobby Admin's changes.
func TestSignOutOthersIsRefusedFromAnotherSite(t *testing.T) {
	s := newSite(t)
	here, tablet := s.signIn(kid), s.signIn(kid)
	for _, from := range []string{"cross-site", "same-site", "none"} {
		r := s.do(http.MethodPost, SignOutOthersPath, here, map[string]string{"Sec-Fetch-Site": from})
		if r.code != http.StatusForbidden || r.body["code"] != "cross_site" {
			t.Errorf("from %s: %d %s", from, r.code, r.raw)
		}
	}
	for _, kind := range []string{"", "text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x"} {
		r := s.do(http.MethodPost, SignOutOthersPath, here, map[string]string{"Content-Type": kind})
		if r.code != http.StatusUnsupportedMediaType {
			t.Errorf("content type %q: %d %s", kind, r.code, r.raw)
		}
	}
	if !s.signedIn(tablet) || !s.signedIn(here) {
		t.Error("a refused request ended a session")
	}
	// The same request from The Lobby's own pages goes through, so the
	// refusals above were about where it came from.
	if r := s.do(http.MethodPost, SignOutOthersPath, here, map[string]string{"Sec-Fetch-Site": "same-origin"}); r.code != http.StatusOK {
		t.Errorf("from The Lobby: %d %s", r.code, r.raw)
	}
	if s.signedIn(tablet) {
		t.Error("the tablet stayed signed in")
	}
}

// A Member being removed has no devices to manage: their sessions count for
// nothing, so they are a Visitor here too.
func TestARemovedMemberIsAVisitor(t *testing.T) {
	s := newSite(t)
	here := s.signIn(kid)
	if err := s.store.DeleteMember(context.Background(), kid); err != nil {
		t.Fatal(err)
	}
	if r := s.do(http.MethodGet, DevicesPath, here, nil); r.code != http.StatusUnauthorized {
		t.Errorf("a removed Member: %d %s", r.code, r.raw)
	}
}

type failing struct {
	store.Store
	list, del error
	// late are sessions the table still lists after they expired, as
	// DynamoDB does until its TTL sweep deletes them.
	late []store.Session
}

func (f failing) ListSessions(ctx context.Context) ([]store.Session, error) {
	if f.list != nil {
		return nil, f.list
	}
	sessions, err := f.Store.ListSessions(ctx)
	return append(sessions, f.late...), err
}

func (f failing) DeleteSession(ctx context.Context, id string) error {
	if f.del != nil {
		return f.del
	}
	return f.Store.DeleteSession(ctx, id)
}

// A table that can't be read is not "no other devices", and a sign-out that
// couldn't finish says so. Neither logs an address or a session's ID.
func TestAFailingTableIsSaidNotHidden(t *testing.T) {
	broken := errors.New("the table stopped answering")
	for name, over := range map[string]failing{
		"list":   {list: broken},
		"delete": {del: broken},
	} {
		t.Run(name, func(t *testing.T) {
			s := newSiteOver(t, store.NewMemory(), func(st *store.Memory) store.Store {
				over.Store = st
				return over
			})
			here := s.signIn(kid)
			tablet := s.signIn(kid)
			get := s.do(http.MethodGet, DevicesPath, here, nil)
			post := s.do(http.MethodPost, SignOutOthersPath, here, nil)
			if name == "list" && (get.code != http.StatusServiceUnavailable || get.body["code"] != "unavailable") {
				t.Errorf("reading: %d %s", get.code, get.raw)
			}
			if post.code != http.StatusServiceUnavailable || post.body["code"] != "unavailable" || strings.Contains(post.raw, "others") {
				t.Errorf("signing out: %d %s", post.code, post.raw)
			}
			if !s.signedIn(here) || !s.signedIn(tablet) {
				t.Error("a failed sign-out changed what is signed in")
			}
			for _, secret := range []string{kid, here.Value, tablet.Value} {
				if strings.Contains(s.log.String(), secret) {
					t.Errorf("the log carries %q: %s", secret, s.log)
				}
			}
		})
	}
}

// An access check that fails is not a Visitor: it is said, so the page can
// offer to try again instead of asking someone signed in to sign in.
func TestAnAccessCheckThatFailsIsNotAVisitor(t *testing.T) {
	r := chi.NewRouter()
	(&Tool{Store: store.NewMemory(), Current: func(http.ResponseWriter, *http.Request) (store.Member, bool, error) {
		return store.Member{}, false, errors.New("could not check")
	}, Log: slog.New(slog.DiscardHandler)}).Routes(r)
	for _, method := range []string{http.MethodGet, http.MethodPost} {
		path := DevicesPath
		if method == http.MethodPost {
			path = SignOutOthersPath
		}
		req := httptest.NewRequest(method, path, strings.NewReader(`{}`))
		req.Header.Set("Content-Type", "application/json")
		got := httptest.NewRecorder()
		r.ServeHTTP(got, req)
		if got.Code != http.StatusServiceUnavailable || !strings.Contains(got.Body.String(), "access_unavailable") {
			t.Errorf("%s: a failed access check: %d %s", method, got.Code, got.Body)
		}
	}
}
