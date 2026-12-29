package web

import (
	"context"
	"encoding/json"
	"errors"
	"image/png"
	"io"
	"log/slog"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"slices"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/CraigDevJohnson/the-lobby/internal/access"
	"github.com/CraigDevJohnson/the-lobby/internal/session"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
	"github.com/CraigDevJohnson/the-lobby/internal/useragent"
)

type fakeAccess struct{ emails map[string]string }

func (f fakeAccess) Verify(_ context.Context, tok string) (access.Identity, error) {
	if e, ok := f.emails[tok]; ok {
		return access.Identity{Email: e}, nil
	}
	return access.Identity{}, errors.New("bad token")
}

var testUI = fstest.MapFS{
	"index.html":               {Data: []byte("welcome")},
	"welcome-failed.html":      {Data: []byte("welcome failed")},
	"welcome-not-invited.html": {Data: []byte("welcome not-invited __SIGNIN_ADDRESS__")},
	"welcome-unavailable.html": {Data: []byte("welcome unavailable")},
	"checking.html":            {Data: []byte("checking")},
	"privacy.html":             {Data: []byte("privacy")},
	"account.html":             {Data: []byte("account")},
	"soccer.html":              {Data: []byte("soccer")},
	"soccer-member.html":       {Data: []byte("soccer for a member")},
	"minecraft.html":           {Data: []byte("minecraft")},
	"minecraft-admin.html":     {Data: []byte("minecraft/admin")},
	"foundry.html":             {Data: []byte("foundry")},
	"lobby-admin.html":         {Data: []byte("lobby/admin")},
	"wish.html":                {Data: []byte("wish")},
	"wish-shared.html":         {Data: []byte("shared wish list")},
	"signed-out.html":          {Data: []byte("signed out")},
	"not-found.html":           {Data: []byte("page not found")},
	"favicon.svg":              {Data: []byte("<svg/>")},
	"assets/index-abc123.js":   {Data: []byte("app")},
}

// signinOutcome asserts a redirect to the Landing page with the outcome it explains.
func signinOutcome(t *testing.T, res *http.Response, want string) {
	t.Helper()
	if res.StatusCode != http.StatusSeeOther {
		t.Fatalf("status %d, want 303", res.StatusCode)
	}
	loc, err := url.Parse(res.Header.Get("Location"))
	if err != nil || loc.Path != "/lobby" || loc.Query().Get("signin") != want {
		t.Fatalf("redirect to %q, want /lobby?signin=%s", res.Header.Get("Location"), want)
	}
	if len(res.Cookies()) != 0 {
		t.Fatalf("a failed sign-in set cookies: %v", res.Cookies())
	}
}

func newServer(t *testing.T, verifier access.Verifier) (*httptest.Server, *store.Memory) {
	t.Helper()
	st := store.NewMemory()
	h := &Handler{Env: "test", Store: st, Sessions: &session.Manager{Store: st}, Access: verifier, UI: testUI, Log: slog.Default()}
	r := chi.NewRouter()
	h.Routes(r)
	srv := httptest.NewServer(r)
	t.Cleanup(srv.Close)
	return srv, st
}

// Minecraft Admin takes these answers and no others as the site's own
// (web/src/minecraft/launcherAccess.ts).
func TestWhoIsAskingIsARoleAndForAMemberAnAddressAndTheirTools(t *testing.T) {
	srv, st := newServer(t, fakeAccess{})
	says := func(want string, cookies ...*http.Cookie) {
		t.Helper()
		if res, body := get(t, srv, "/api/me", cookies...); res.StatusCode != http.StatusOK || body != want+"\n" {
			t.Errorf("%d %s, want 200 %s", res.StatusCode, body, want)
		}
	}
	says(`{"role":"visitor"}`)

	ctx := context.Background()
	member := store.Member{Email: "sam@family.test", Tools: []string{"minecraft", "minecraft-admin"}}
	_ = st.PutMember(ctx, member)
	rec := httptest.NewRecorder()
	if _, err := (&session.Manager{Store: st}).Start(ctx, rec, httptest.NewRequest(http.MethodGet, "/signin", nil), member.Email); err != nil {
		t.Fatal(err)
	}
	says(`{"role":"member","email":"sam@family.test","tools":["minecraft","minecraft-admin"]}`, rec.Result().Cookies()...)
	member.Tools = nil
	_ = st.PutMember(ctx, member)
	says(`{"role":"member","email":"sam@family.test"}`, rec.Result().Cookies()...)
}

func TestVisitorThenMember(t *testing.T) {
	srv, st := newServer(t, fakeAccess{emails: map[string]string{"good": "craig@example.com", "stranger": "nobody@example.com"}})
	_ = st.PutMember(context.Background(), store.Member{Email: "craig@example.com", Tools: []string{"soccer"}})
	client := srv.Client()
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }

	me := func(cookies []*http.Cookie) whoami {
		req, _ := http.NewRequest(http.MethodGet, srv.URL+"/api/me", nil)
		for _, c := range cookies {
			req.AddCookie(c)
		}
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var w whoami
		_ = json.NewDecoder(res.Body).Decode(&w)
		return w
	}
	if got := me(nil); got.Role != "visitor" {
		t.Fatalf("no cookie: %+v", got)
	}

	// Sign-in without Access's token is refused.
	res, _ := client.Get(srv.URL + "/signin")
	signinOutcome(t, res, "failed")

	// So is a token Access did not issue.
	req, _ := http.NewRequest(http.MethodGet, srv.URL+"/signin", nil)
	req.Header.Set(access.Header, "forged")
	res, _ = client.Do(req)
	signinOutcome(t, res, "failed")

	// A verified stranger is refused: Access proves identity, the site decides membership.
	req, _ = http.NewRequest(http.MethodGet, srv.URL+"/signin", nil)
	req.Header.Set(access.Header, "stranger")
	res, _ = client.Do(req)
	signinOutcome(t, res, "not-invited")

	// A Member gets a session and is redirected home.
	req, _ = http.NewRequest(http.MethodGet, srv.URL+"/signin", nil)
	req.Header.Set(access.Header, "good")
	res, _ = client.Do(req)
	if res.StatusCode != http.StatusSeeOther {
		t.Fatalf("member signin: %d", res.StatusCode)
	}
	cookies := res.Cookies()
	got := me(cookies)
	if got.Role != "member" || got.Email != "craig@example.com" || len(got.Tools) != 1 {
		t.Fatalf("member: %+v", got)
	}

	// Removing the Member takes effect on the next request, and the stale
	// cookie is cleared so later visits start at the public welcome.
	_ = st.DeleteMember(context.Background(), "craig@example.com")
	if got := me(cookies); got.Role != "visitor" {
		t.Fatalf("removed member still recognised: %+v", got)
	}
	res, _ = get(t, srv, "/api/me", cookies...)
	cleared := false
	for _, c := range res.Cookies() {
		if c.Name == session.CookieName && c.MaxAge < 0 {
			cleared = true
		}
	}
	if !cleared {
		t.Fatalf("stale session cookie not cleared: %v", res.Cookies())
	}
}

// Signing in on a browser that is already signed in takes the old Sign-in
// session's place, so one browser is one device. Another browser's session
// stays, a refused sign-in ends nothing, and a browser that changes hands
// holds only the new Member's.
func TestSigningInAgainReplacesTheBrowsersSession(t *testing.T) {
	const kid, craig = "kid@example.com", "craig@example.com"
	srv, st := newServer(t, fakeAccess{emails: map[string]string{"kid": kid, "craig": craig, "stranger": "nobody@example.com"}})
	for _, email := range []string{kid, craig} {
		_ = st.PutMember(t.Context(), store.Member{Email: email})
	}
	client := srv.Client()
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	signIn := func(token string, held []*http.Cookie) []*http.Cookie {
		t.Helper()
		req, _ := http.NewRequest(http.MethodGet, srv.URL+"/signin", nil)
		req.Header.Set(access.Header, token)
		req.Header.Set("User-Agent", "Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0")
		for _, c := range held {
			req.AddCookie(c)
		}
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		_ = res.Body.Close()
		return res.Cookies()
	}
	live := func() map[string]string {
		t.Helper()
		sessions, err := st.ListSessions(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		by := map[string]string{}
		for _, s := range sessions {
			by[s.ID] = s.Email
			if want := (useragent.Device{System: useragent.Linux, Browser: useragent.Firefox}); s.Device != want {
				t.Errorf("a session signed in with Firefox on Linux keeps %+v", s.Device)
			}
		}
		return by
	}

	laptop, phone := signIn("kid", nil), signIn("kid", nil)
	if got := live(); len(got) != 2 {
		t.Fatalf("control, two browsers: %d sessions, want 2", len(got))
	}
	again := signIn("kid", phone)
	if got := live(); len(got) != 2 || got[again[0].Value] != kid || got[laptop[0].Value] != kid || got[phone[0].Value] != "" {
		t.Errorf("after the phone signed in again: %d sessions, want the laptop's and the phone's new one", len(got))
	}
	if got := signIn("stranger", again); len(got) != 0 || live()[again[0].Value] != kid {
		t.Error("a refused sign-in ended the browser's session or set a cookie")
	}
	handed := signIn("craig", again)
	if got := live(); len(got) != 2 || got[handed[0].Value] != craig || got[laptop[0].Value] != kid {
		t.Errorf("after another Member signed in on the phone: %d sessions, want the laptop's and the new Member's", len(got))
	}
}

// A Sign-in session belongs to the membership that created it, not merely
// the address. Even if removal leaves the session item behind, adding the
// address again does not revive that earlier proof of identity.
func TestEarlierMembershipSessionStaysInvalidAfterReAdd(t *testing.T) {
	ctx := context.Background()
	st := store.NewMemory()
	_ = st.PutMember(ctx, store.Member{Email: "member@example.com", Generation: "first-membership"})
	_ = st.PutSession(ctx, store.Session{
		ID:               "old-cookie",
		Email:            "member@example.com",
		MemberGeneration: "first-membership",
		ExpiresAt:        time.Now().Add(time.Hour),
	})
	_ = st.DeleteMember(ctx, "member@example.com")
	_ = st.PutMember(ctx, store.Member{Email: "member@example.com", Generation: "second-membership"})

	h := &Handler{Store: st, Sessions: &session.Manager{Store: st}, Log: slog.Default()}
	req := httptest.NewRequest(http.MethodGet, "/api/me", nil)
	req.AddCookie(&http.Cookie{Name: session.CookieName, Value: "old-cookie"})
	who, err := h.identify(ctx, httptest.NewRecorder(), req)
	if err != nil || who.Role != "visitor" {
		t.Fatalf("old session after re-add: %+v, %v", who, err)
	}
	if _, err := st.GetSession(ctx, "old-cookie"); !errors.Is(err, store.ErrNotFound) {
		t.Fatalf("old session was not ended: %v", err)
	}
}

// CurrentMember is the same check as Member, giving the record it checked:
// with its generation for a live session of that membership, ok false (and
// the session ended) for one from an earlier invitation of the address or
// none, and an error when the check could not be made. Member answers as it
// always has.
func TestCurrentMemberIsTheCheckedMembership(t *testing.T) {
	ctx := context.Background()
	st := store.NewMemory()
	h := &Handler{Store: st, Sessions: &session.Manager{Store: st}, Log: slog.Default()}
	_ = st.PutMember(ctx, store.Member{Email: "member@example.com", Tools: []string{"wish"}, Generation: "first"})
	rec := httptest.NewRecorder()
	if _, err := h.Sessions.Start(ctx, rec, httptest.NewRequest(http.MethodGet, "/signin", nil), "Member@example.com"); err != nil {
		t.Fatal(err)
	}
	cookie := rec.Result().Cookies()[0]
	ask := func() (store.Member, bool, error) {
		req := httptest.NewRequest(http.MethodGet, "/api/wish", nil)
		req.AddCookie(cookie)
		return h.CurrentMember(httptest.NewRecorder(), req)
	}
	m, ok, err := ask()
	if err != nil || !ok || m.Email != "member@example.com" || m.Generation != "first" || len(m.Tools) != 1 || m.Tools[0] != "wish" {
		t.Fatalf("a live session: %+v %v %v", m, ok, err)
	}
	req := httptest.NewRequest(http.MethodGet, "/api/wish", nil)
	req.AddCookie(cookie)
	if email, tools, err := h.Member(httptest.NewRecorder(), req); err != nil || email != "member@example.com" || len(tools) != 1 {
		t.Fatalf("Member: %q %v %v", email, tools, err)
	}
	if m, ok, err := h.CurrentMember(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/api/wish", nil)); err != nil || ok || m.Email != "" {
		t.Fatalf("no cookie: %+v %v %v", m, ok, err)
	}

	_ = st.DeleteMember(ctx, "member@example.com")
	_ = st.PutMember(ctx, store.Member{Email: "member@example.com", Tools: []string{"wish"}, Generation: "second"})
	if m, ok, err := ask(); err != nil || ok || m.Email != "" {
		t.Fatalf("an earlier invitation's session: %+v %v %v", m, ok, err)
	}
	if _, err := st.GetSession(ctx, cookie.Value); !errors.Is(err, store.ErrNotFound) {
		t.Fatalf("the earlier invitation's session was not ended: %v", err)
	}

	broken := &Handler{Store: failingMembers{st}, Sessions: &session.Manager{Store: st}, Log: slog.Default()}
	rec = httptest.NewRecorder()
	if _, err := broken.Sessions.Start(ctx, rec, httptest.NewRequest(http.MethodGet, "/signin", nil), "member@example.com"); err != nil {
		t.Fatal(err)
	}
	req = httptest.NewRequest(http.MethodGet, "/api/wish", nil)
	req.AddCookie(rec.Result().Cookies()[0])
	if _, ok, err := broken.CurrentMember(httptest.NewRecorder(), req); err == nil || ok {
		t.Fatalf("a failed check: %v %v", ok, err)
	}
}

type failingMembers struct{ store.Store }

func (failingMembers) GetMember(context.Context, string) (store.Member, error) {
	return store.Member{}, errors.New("the table stopped answering")
}

// A removal that fails after it has marked the Member's record leaves a
// Member with no access, though their record is still there. The cookie they
// had is a Visitor's, and its Sign-in session is ended. Sign-in turns them
// away like any address with no Member record and starts no Sign-in session.
// That holds until the Owner removes them again, which finishes the removal.
func TestAMemberBeingRemovedHasNoAccess(t *testing.T) {
	srv, st := newServer(t, fakeAccess{emails: map[string]string{"good": "craig@example.com"}})
	ctx := context.Background()
	_ = st.PutMember(ctx, store.Member{Email: "craig@example.com", Tools: []string{"soccer"}, Generation: "first"})
	client := srv.Client()
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	signIn := func() *http.Response {
		req, _ := http.NewRequest(http.MethodGet, srv.URL+"/signin", nil)
		req.Header.Set(access.Header, "good")
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		return res
	}
	cookies := signIn().Cookies()
	if _, body := get(t, srv, "/api/me", cookies...); !strings.Contains(body, `"role":"member"`) {
		t.Fatalf("before the removal: %s", body)
	}

	// The store's own removal, so the Sign-in session is still kept: the
	// mark alone has to end the access.
	st.FailCleanup(errors.New("the table stopped answering"))
	if err := st.DeleteMember(ctx, "craig@example.com"); err == nil {
		t.Fatal("the removal didn't fail")
	}
	res, body := get(t, srv, "/api/me", cookies...)
	if body != `{"role":"visitor"}`+"\n" {
		t.Fatalf("the cookie from before the removal: %s", body)
	}
	cleared := false
	for _, c := range res.Cookies() {
		if c.Name == session.CookieName && c.MaxAge < 0 {
			cleared = true
		}
	}
	if sessions, _ := st.ListSessions(ctx); !cleared || len(sessions) != 0 {
		t.Fatalf("the Sign-in session wasn't ended: cookies %v, %d sessions", res.Cookies(), len(sessions))
	}
	signinOutcome(t, signIn(), "not-invited")
	if sessions, _ := st.ListSessions(ctx); len(sessions) != 0 {
		t.Fatalf("sign-in started %d Sign-in sessions for a Member being removed", len(sessions))
	}

	// Removed again, the address has no record, and is still turned away.
	st.FailCleanup(nil)
	if err := st.DeleteMember(ctx, "craig@example.com"); err != nil {
		t.Fatal(err)
	}
	if all, _ := st.ListMembers(ctx); len(all) != 0 {
		t.Fatalf("the Member's record stayed: %+v", all)
	}
	signinOutcome(t, signIn(), "not-invited")
}

// Sign-out ends the Sign-in session, marks the browser as just signed out,
// and lands on the signed-out page, which ends Cloudflare Access's sign-in
// too. Without that mark, or with a Sign-in session, the page is not shown,
// so opening it directly or from another site ends nothing and claims nothing.
func TestSignoutLandsOnTheSignedOutPage(t *testing.T) {
	srv, st := newServer(t, fakeAccess{emails: map[string]string{"good": "craig@example.com"}})
	_ = st.PutMember(context.Background(), store.Member{Email: "craig@example.com", Tools: []string{"soccer"}})
	client := srv.Client()
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }

	req, _ := http.NewRequest(http.MethodGet, srv.URL+"/signin", nil)
	req.Header.Set(access.Header, "good")
	res, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	signedIn := res.Cookies()

	req, _ = http.NewRequest(http.MethodPost, srv.URL+"/signout", nil)
	for _, c := range signedIn {
		req.AddCookie(c)
	}
	res, err = client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != http.StatusSeeOther || res.Header.Get("Location") != "/signed-out" {
		t.Fatalf("sign-out: %d to %q, want 303 to /signed-out", res.StatusCode, res.Header.Get("Location"))
	}
	cleared := false
	var mark, hold *http.Cookie
	for _, c := range res.Cookies() {
		if c.Name == session.CookieName && c.MaxAge < 0 {
			cleared = true
		}
		if c.Name == signedOutCookie {
			mark = c
		}
		if c.Name == signedOutHoldCookie {
			hold = c
		}
	}
	if !cleared {
		t.Fatalf("session cookie not cleared: %v", res.Cookies())
	}
	if mark == nil || mark.Value != "1" || mark.MaxAge != 60 || !mark.HttpOnly || mark.SameSite != http.SameSiteLaxMode || mark.Path != "/" {
		t.Fatalf("signed-out mark: %+v", mark)
	}
	// The page's own copy lasts as long and goes where the mark goes, and the
	// page can read it.
	if hold == nil || hold.Value != "1" || hold.MaxAge != mark.MaxAge || hold.HttpOnly || hold.SameSite != mark.SameSite || hold.Path != mark.Path || hold.Secure != mark.Secure {
		t.Fatalf("the signed-out page's copy of the hold: %+v, mark %+v", hold, mark)
	}
	for _, c := range signedIn {
		if c.Name == session.CookieName {
			if _, err := st.GetSession(context.Background(), c.Value); !errors.Is(err, store.ErrNotFound) {
				t.Fatalf("session record left behind: %v", err)
			}
		}
	}

	res, body := get(t, srv, "/signed-out", mark)
	if res.StatusCode != http.StatusOK || body != "signed out" {
		t.Fatalf("just signed out: %d %q", res.StatusCode, body)
	}
	if cc := res.Header.Get("Cache-Control"); cc != "no-store" {
		t.Fatalf("cache-control %q", cc)
	}

	for _, cookies := range [][]*http.Cookie{nil, signedIn, append([]*http.Cookie{mark}, signedIn...)} {
		req, _ := http.NewRequest(http.MethodGet, srv.URL+"/signed-out", nil)
		for _, c := range cookies {
			req.AddCookie(c)
		}
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != http.StatusSeeOther || res.Header.Get("Location") != "/" {
			t.Fatalf("without the mark or with a session, cookies %v: %d to %q, want 303 to /", cookies, res.StatusCode, res.Header.Get("Location"))
		}
	}
}

// Another site's form, and a browser that isn't signed in, sign nothing out:
// no session is ended, no sign-in is held, and the signed-out page, which
// ends Cloudflare's sign-in, is not reached.
func TestOnlyASignedInBrowserOnTheSiteSignsOut(t *testing.T) {
	srv, st := newServer(t, nil)
	_ = st.PutMember(context.Background(), store.Member{Email: "craig@example.com"})
	if err := st.PutSession(context.Background(), store.Session{ID: "live", Email: "craig@example.com", ExpiresAt: time.Now().Add(time.Hour)}); err != nil {
		t.Fatal(err)
	}
	client := srv.Client()
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }

	for name, req := range map[string]func() *http.Request{
		"cross-site form": func() *http.Request {
			req, _ := http.NewRequest(http.MethodPost, srv.URL+"/signout", nil)
			req.Header.Set("Sec-Fetch-Site", "cross-site")
			req.AddCookie(&http.Cookie{Name: session.CookieName, Value: "live"})
			return req
		},
		"same-site form": func() *http.Request {
			req, _ := http.NewRequest(http.MethodPost, srv.URL+"/signout", nil)
			req.Header.Set("Sec-Fetch-Site", "same-site")
			req.AddCookie(&http.Cookie{Name: session.CookieName, Value: "live"})
			return req
		},
		"no session cookie": func() *http.Request {
			req, _ := http.NewRequest(http.MethodPost, srv.URL+"/signout", nil)
			req.Header.Set("Sec-Fetch-Site", "same-origin")
			return req
		},
	} {
		res, err := client.Do(req())
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != http.StatusSeeOther || res.Header.Get("Location") != "/" || len(res.Cookies()) != 0 {
			t.Fatalf("%s: %d to %q with cookies %v, want 303 to / with none", name, res.StatusCode, res.Header.Get("Location"), res.Cookies())
		}
		if _, err := st.GetSession(context.Background(), "live"); err != nil {
			t.Fatalf("%s: session ended: %v", name, err)
		}
	}
}

// Cloudflare may still accept the Access sign-in for up to 30 seconds after
// its logout. A sign-in in the minute after signing out goes back to the
// signed-out page, which ends Access's sign-in again, instead of starting a
// Sign-in session without a new code.
func TestSigninJustAfterSignoutGoesBackToTheSignedOutPage(t *testing.T) {
	srv, st := newServer(t, fakeAccess{emails: map[string]string{"good": "craig@example.com"}})
	_ = st.PutMember(context.Background(), store.Member{Email: "craig@example.com", Tools: []string{"soccer"}})
	client := srv.Client()
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }

	req, _ := http.NewRequest(http.MethodGet, srv.URL+"/signin", nil)
	req.Header.Set(access.Header, "good")
	req.AddCookie(&http.Cookie{Name: signedOutCookie, Value: "1"})
	res, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != http.StatusSeeOther || res.Header.Get("Location") != "/signed-out" {
		t.Fatalf("sign-in just after sign-out: %d to %q, want 303 to /signed-out", res.StatusCode, res.Header.Get("Location"))
	}
	if len(res.Cookies()) != 0 {
		t.Fatalf("a held sign-in set cookies: %v", res.Cookies())
	}
}

type undeletableStore struct{ store.Store }

func (undeletableStore) DeleteSession(context.Context, string) error {
	return errors.New("dynamodb unavailable")
}

// When the session can't be ended, the browser is still signed in, so
// sign-out goes back to The VIP Lobby rather than to the page that says it
// is signed out, and no sign-in is held.
func TestAFailedSignoutDoesNotClaimToHaveSignedOut(t *testing.T) {
	st := undeletableStore{store.NewMemory()}
	h := &Handler{Store: st, Sessions: &session.Manager{Store: st}, UI: testUI, Log: slog.New(slog.NewTextHandler(io.Discard, nil))}
	r := chi.NewRouter()
	h.Routes(r)
	srv := httptest.NewServer(r)
	t.Cleanup(srv.Close)
	client := srv.Client()
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }

	req, _ := http.NewRequest(http.MethodPost, srv.URL+"/signout", nil)
	req.AddCookie(&http.Cookie{Name: session.CookieName, Value: "anything"})
	res, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != http.StatusSeeOther || res.Header.Get("Location") != "/" {
		t.Fatalf("failed sign-out: %d to %q, want 303 to /", res.StatusCode, res.Header.Get("Location"))
	}
	for _, c := range res.Cookies() {
		if c.Name == signedOutCookie || c.Name == signedOutHoldCookie {
			t.Fatalf("a failed sign-out marked the browser as signed out: %+v", c)
		}
	}
}

// The signed-out page's copy of the hold is for the page alone. Without the
// mark, a sign-in goes ahead and the signed-out page is not shown, whatever
// the copy says.
func TestTheHoldsCopyHoldsNothing(t *testing.T) {
	srv, st := newServer(t, fakeAccess{emails: map[string]string{"good": "member@example.test"}})
	_ = st.PutMember(context.Background(), store.Member{Email: "member@example.test", Tools: []string{"soccer"}})
	client := srv.Client()
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	copyOnly := &http.Cookie{Name: signedOutHoldCookie, Value: "1"}

	req, _ := http.NewRequest(http.MethodGet, srv.URL+"/signin", nil)
	req.Header.Set(access.Header, "good")
	req.AddCookie(copyOnly)
	res, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusSeeOther || res.Header.Get("Location") != "/vip" {
		t.Fatalf("sign-in with only the copy: %d to %q, want 303 to /vip", res.StatusCode, res.Header.Get("Location"))
	}
	started := false
	for _, c := range res.Cookies() {
		started = started || (c.Name == session.CookieName && c.Value != "")
	}
	if !started {
		t.Fatalf("sign-in with only the copy started no Sign-in session: %v", res.Cookies())
	}

	req, _ = http.NewRequest(http.MethodGet, srv.URL+"/signed-out", nil)
	req.AddCookie(copyOnly)
	res, err = client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusSeeOther || res.Header.Get("Location") != "/" {
		t.Fatalf("the signed-out page with only the copy: %d to %q, want 303 to /", res.StatusCode, res.Header.Get("Location"))
	}
}

func TestSigninUnconfigured(t *testing.T) {
	srv, _ := newServer(t, nil)
	client := srv.Client()
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	res, _ := client.Get(srv.URL + "/signin")
	signinOutcome(t, res, "unavailable")
}

func get(t *testing.T, srv *httptest.Server, path string, cookies ...*http.Cookie) (*http.Response, string) {
	t.Helper()
	req, _ := http.NewRequest(http.MethodGet, srv.URL+path, nil)
	for _, c := range cookies {
		req.AddCookie(c)
	}
	res, err := srv.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var b strings.Builder
	_, _ = io.Copy(&b, res.Body)
	return res, b.String()
}

// A sign-in outcome gets the Landing page prerendered with its explanation,
// so the explanation is there at first paint instead of pushing Sign in down
// once the page has loaded (#197). Any other value gets the plain page. With a
// Sign-in session cookie the outcome goes along to The VIP Lobby's checking
// state, which shows it if the answer is Visitor.
func TestTheLandingPageExplainsASigninOutcome(t *testing.T) {
	srv, _ := newServer(t, nil)

	for outcome, want := range map[string]string{
		"failed":      "welcome failed",
		"unavailable": "welcome unavailable",
		"not-invited": "welcome not-invited That address",
		// The masked address the site sends is named.
		"not-invited&as=j%E2%80%A6%40example.test": "welcome not-invited j…@example.test",
		// An as= in any other shape is never written into the page.
		"not-invited&as=%3Cscript%3Ealert(1)%3C%2Fscript%3E":            "welcome not-invited That address",
		"not-invited&as=jane%40example.test":                            "welcome not-invited That address",
		"not-invited&as=J%E2%80%A6%40example.test":                      "welcome not-invited That address",
		"not-invited&as=j%E2%80%A6%40example.test%3Cimg%20src%3Dx%3E":   "welcome not-invited That address",
		"not-invited&as=j%E2%80%A6%40example.test%0A":                   "welcome not-invited That address",
		"not-invited&as=%3Csvg%20onload%3Dalert(1)%3Ea%E2%80%A6%40b.cd": "welcome not-invited That address",
		// 29 characters is the longest mask, counted as the screens count it.
		"not-invited&as=j%E2%80%A6%40aaaaaaaaaaaaaaaaaaaaa.test":  "welcome not-invited j…@aaaaaaaaaaaaaaaaaaaaa.test",
		"not-invited&as=j%E2%80%A6%40aaaaaaaaaaaaaaaaaaaaaa.test": "welcome not-invited That address",
		// A domain may hold only letters, digits, hyphens and dots.
		"not-invited&as=j%E2%80%A6%40exam_ple.test":          "welcome not-invited That address",
		"not-invited&as=j%E2%80%A6%40Example.test":           "welcome not-invited That address",
		"not-invited&as=j%E2%80%A6%40localhost":              "welcome not-invited That address",
		"not-invited&as=j%E2%80%A6%40example..test":          "welcome not-invited That address",
		"not-invited&as=7%E2%80%A6%40my-school.example.test": "welcome not-invited 7…@my-school.example.test",
		// Only the ellipsis stands between the first character and the @.
		"not-invited&as=j%3C%40example.test": "welcome not-invited That address",
	} {
		res, body := get(t, srv, "/lobby?signin="+outcome)
		if res.StatusCode != http.StatusOK || body != want {
			t.Fatalf("?signin=%s: %d %q", outcome, res.StatusCode, body)
		}
		if cc := res.Header.Get("Cache-Control"); cc != "no-store" {
			t.Fatalf("?signin=%s cache-control %q", outcome, cc)
		}
	}

	if _, body := get(t, srv, "/lobby?signin=elsewhere"); body != "welcome" {
		t.Fatalf("unknown outcome: %q", body)
	}

	// An address from before the pages had their own.
	if _, body := get(t, srv, "/?signin=not-invited&as=j%E2%80%A6%40example.test"); body != "welcome not-invited j…@example.test" {
		t.Fatalf("an old address: %q", body)
	}

	res, body := get(t, srv, "/lobby?signin=failed", &http.Cookie{Name: session.CookieName, Value: "anything"})
	if at := res.Request.URL.RequestURI(); body != "checking" || at != "/vip?signin=failed" {
		t.Fatalf("outcome with cookie: %q at %s", body, at)
	}
}

// Each front page has one address. The Sign-in session cookie, which is not
// looked up, says which is the browser's own; the other one and / send it
// there, with the query kept.
func TestTheSessionCookiePicksTheFrontPage(t *testing.T) {
	srv, _ := newServer(t, nil)
	srv.Client().CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	for _, c := range []struct {
		name    string
		cookies []*http.Cookie
		own     string
		page    string
	}{
		{"no cookie", nil, "/lobby", "welcome"},
		{"an empty cookie", []*http.Cookie{{Name: session.CookieName, Value: ""}}, "/lobby", "welcome"},
		{"a cookie", []*http.Cookie{{Name: session.CookieName, Value: "anything"}}, "/vip", "checking"},
	} {
		for _, path := range []string{"/", "/lobby", "/vip"} {
			for _, query := range []string{"", "?b=2&a=%2F%2Fevil.example&b=1"} {
				res, body := get(t, srv, path+query, c.cookies...)
				if cc := res.Header.Get("Cache-Control"); cc != "no-store" {
					t.Errorf("%s, %s: Cache-Control %q, want no-store", c.name, path+query, cc)
				}
				if path == c.own {
					if res.StatusCode != http.StatusOK || body != c.page {
						t.Errorf("%s, %s: %d %q, want 200 %q", c.name, path+query, res.StatusCode, body, c.page)
					}
				} else if to := res.Header.Get("Location"); res.StatusCode != http.StatusSeeOther || to != c.own+query {
					t.Errorf("%s, %s: %d to %q, want 303 to %q", c.name, path+query, res.StatusCode, to, c.own+query)
				}
			}
		}
	}
}

// A browser whose Sign-in session has ended is never sent back and forth, not
// even when the site can't delete the session and so leaves the cookie.
func TestAnEndedSessionNeverBouncesBetweenTheFrontPages(t *testing.T) {
	for _, c := range []struct {
		name  string
		st    store.Store
		after string // the front page once /api/me has answered Visitor
	}{
		{"the delete works", store.NewMemory(), "/lobby"},
		{"the delete fails", undeletableStore{store.NewMemory()}, "/vip"},
	} {
		t.Run(c.name, func(t *testing.T) {
			h := &Handler{Store: c.st, Sessions: &session.Manager{Store: c.st}, UI: testUI, Log: slog.New(slog.DiscardHandler)}
			r := chi.NewRouter()
			h.Routes(r)
			srv := httptest.NewServer(r)
			t.Cleanup(srv.Close)
			site, _ := url.Parse(srv.URL)
			jar, _ := cookiejar.New(nil)
			jar.SetCookies(site, []*http.Cookie{{Name: session.CookieName, Value: "ended"}})
			client, sent := srv.Client(), 0
			client.Jar = jar
			client.CheckRedirect = func(_ *http.Request, via []*http.Request) error {
				if sent = len(via); sent > 1 {
					return http.ErrUseLastResponse
				}
				return nil
			}
			open := func(want string) {
				t.Helper()
				for _, path := range []string{"/", "/lobby", "/vip"} {
					sent = 0
					res, _ := get(t, srv, path)
					if at := res.Request.URL.Path; res.StatusCode != http.StatusOK || at != want || sent > 1 {
						t.Errorf("%s: %d at %s after %d redirects, want 200 at %s after one at most", path, res.StatusCode, at, sent, want)
					}
				}
			}
			open("/vip")
			if _, body := get(t, srv, "/api/me"); body != `{"role":"visitor"}`+"\n" {
				t.Fatalf("/api/me: %s", body)
			}
			open(c.after)
		})
	}
}

// Privacy is public: the same page with or without a Sign-in session, and
// still readable when the session store is failing.
func TestPrivacyIsPublic(t *testing.T) {
	srv, _ := newServer(t, nil)
	for _, cookies := range [][]*http.Cookie{nil, {{Name: session.CookieName, Value: "expired"}}} {
		res, body := get(t, srv, "/privacy", cookies...)
		if res.StatusCode != http.StatusOK || body != "privacy" {
			t.Fatalf("cookies %v: %d %q", cookies, res.StatusCode, body)
		}
		if ct := res.Header.Get("Content-Type"); !strings.HasPrefix(ct, "text/html") {
			t.Fatalf("content-type %q", ct)
		}
	}

	st := failingStore{store.NewMemory()}
	h := &Handler{Store: st, Sessions: &session.Manager{Store: st}, UI: testUI, Log: slog.Default()}
	r := chi.NewRouter()
	h.Routes(r)
	failing := httptest.NewServer(r)
	t.Cleanup(failing.Close)
	res, body := get(t, failing, "/privacy", &http.Cookie{Name: session.CookieName, Value: "anything"})
	if res.StatusCode != http.StatusOK || body != "privacy" {
		t.Fatalf("failing store: %d %q", res.StatusCode, body)
	}
}

// The devices page is one page for everyone, as a Tool's is: it holds nothing
// private, and its own request, /api/me/devices, is what turns a Visitor away.
// An expired session or a failing store doesn't stop it loading.
func TestTheDevicesPageHoldsNothingPrivate(t *testing.T) {
	srv, _ := newServer(t, nil)
	for _, cookies := range [][]*http.Cookie{nil, {{Name: session.CookieName, Value: "expired"}}} {
		res, body := get(t, srv, "/account", cookies...)
		if res.StatusCode != http.StatusOK || body != "account" {
			t.Fatalf("cookies %v: %d %q", cookies, res.StatusCode, body)
		}
		if ct := res.Header.Get("Content-Type"); !strings.HasPrefix(ct, "text/html") {
			t.Fatalf("content-type %q", ct)
		}
		if cache := res.Header.Get("Cache-Control"); cache != "no-store" {
			t.Fatalf("Cache-Control %q", cache)
		}
	}
}

// Let's Plan Soccer is public too: no Sign-in session is needed, and an
// expired one or a failing session store does not get in the way. A request
// with a Sign-in session cookie gets the page opening with a Member's header,
// without the cookie being looked up.
func TestLetsPlanSoccerIsPublic(t *testing.T) {
	srv, _ := newServer(t, nil)
	for _, c := range []struct {
		cookies []*http.Cookie
		want    string
	}{
		{nil, "soccer"},
		{[]*http.Cookie{{Name: session.CookieName, Value: ""}}, "soccer"},
		{[]*http.Cookie{{Name: session.CookieName, Value: "expired"}}, "soccer for a member"},
	} {
		res, body := get(t, srv, "/soccer", c.cookies...)
		if res.StatusCode != http.StatusOK || body != c.want || res.Header.Get("Cache-Control") != "no-store" {
			t.Fatalf("cookies %v: %d %q, want %q", c.cookies, res.StatusCode, body, c.want)
		}
	}

	st := failingStore{store.NewMemory()}
	h := &Handler{Store: st, Sessions: &session.Manager{Store: st}, UI: testUI, Log: slog.Default()}
	r := chi.NewRouter()
	h.Routes(r)
	failing := httptest.NewServer(r)
	t.Cleanup(failing.Close)
	res, body := get(t, failing, "/soccer", &http.Cookie{Name: session.CookieName, Value: "anything"})
	if res.StatusCode != http.StatusOK || body != "soccer for a member" {
		t.Fatalf("failing store: %d %q", res.StatusCode, body)
	}
}

// An opening of the page from a Team link or an ended Session's notice is
// counted, for a Visitor and a Member alike, once the page was sent (#344). The
// line says only that the address held a Team.
func TestAnOpeningFromATeamLinkIsCounted(t *testing.T) {
	const teamLink, notice = `"msg":"soccer: counted","option":"team-link-visit","client":"none"}`, `"msg":"soccer: counted","option":"next-session-visit","client":"none"}`
	member := &http.Cookie{Name: session.CookieName, Value: "anything"}
	for _, c := range []struct {
		path    string
		ui      fstest.MapFS
		cookies []*http.Cookie
		want    []string
	}{
		{"/soccer?team=910101&team=910102", testUI, nil, []string{teamLink}},
		{"/soccer?team=910101", testUI, []*http.Cookie{member}, []string{teamLink}},
		{"/soccer?after=910101", testUI, nil, []string{notice}},
		// The redirect to the page's own address is no opening; the page is.
		{"/Soccer/?team=910101", testUI, nil, []string{teamLink}},
		{"/soccer", testUI, nil, nil},
		{"/soccer?google=connected", testUI, []*http.Cookie{member}, nil},
		{"/soccer?team=rovers", testUI, nil, nil},
		{"/privacy?team=910101", testUI, nil, nil},
		{"/foundry?team=910101", testUI, nil, nil},
		{"/soccer?team=910101", fstest.MapFS{}, nil, nil},
	} {
		var logged strings.Builder
		st := store.NewMemory()
		h := &Handler{Store: st, Sessions: &session.Manager{Store: st}, UI: c.ui, Log: slog.New(slog.NewJSONHandler(&logged, nil))}
		r := chi.NewRouter()
		h.Routes(r)
		srv := httptest.NewServer(r)
		get(t, srv, c.path, c.cookies...)
		srv.Close()
		var lines []string
		for line := range strings.Lines(logged.String()) {
			if _, counted, ok := strings.Cut(line, `"level":"INFO",`); ok {
				lines = append(lines, strings.TrimSpace(counted))
			}
		}
		if !slices.Equal(lines, c.want) {
			t.Errorf("%s logged %q, want %q", c.path, lines, c.want)
		}
	}
}

// The Minecraft Launcher's, Minecraft Admin's, Foundry's,
// Lobby Admin's and Wish Lists' pages are the same checking state for
// everyone: they carry nothing private, so they are served without looking
// at the session, and each page's own call does the access check.
func TestToolPagesHoldNothingPrivate(t *testing.T) {
	srv, _ := newServer(t, nil)
	for _, page := range []string{"minecraft", "minecraft/admin", "foundry", "lobby/admin", "wish"} {
		for _, cookies := range [][]*http.Cookie{nil, {{Name: session.CookieName, Value: "anything"}}} {
			res, body := get(t, srv, "/"+page, cookies...)
			if res.StatusCode != http.StatusOK || body != page || res.Header.Get("Cache-Control") != "no-store" {
				t.Fatalf("%s, cookies %v: %d %q", page, cookies, res.StatusCode, body)
			}
		}
	}
}

func TestFoundryAdminRedirectsToFoundry(t *testing.T) {
	srv, st := newServer(t, nil)
	srv.Client().CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	member := store.Member{Email: "host@example.test", Tools: []string{"foundry", "foundry-admin"}}
	if err := st.PutMember(t.Context(), member); err != nil {
		t.Fatal(err)
	}
	rec := httptest.NewRecorder()
	if _, err := (&session.Manager{Store: st}).Start(t.Context(), rec, httptest.NewRequest(http.MethodGet, "/signin", nil), member.Email); err != nil {
		t.Fatal(err)
	}
	for _, cookies := range [][]*http.Cookie{nil, rec.Result().Cookies()} {
		res, _ := get(t, srv, "/foundry/admin", cookies...)
		if res.StatusCode != http.StatusSeeOther || res.Header.Get("Location") != "/foundry" {
			t.Fatalf("signed in %t: got %d to %q, want 303 to /foundry", len(cookies) > 0, res.StatusCode, res.Header.Get("Location"))
		}
	}
}

func TestSharedWishListPageIsNotIndexedOrCached(t *testing.T) {
	srv, _ := newServer(t, nil)
	res, body := get(t, srv, "/wish/shared")
	if res.StatusCode != http.StatusOK || body != "shared wish list" ||
		res.Header.Get("Cache-Control") != "no-store" ||
		res.Header.Get("X-Robots-Tag") != "noindex, nofollow" ||
		res.Header.Get("Referrer-Policy") != "no-referrer" {
		t.Fatalf("shared wish list page: %d %q with headers %v", res.StatusCode, body, res.Header)
	}
}

// Sign-in comes back to the Minecraft Launcher, Minecraft Admin, Foundry,
// Lobby Admin, Wish Lists, a Member's devices at /account or
// Let's Plan Soccer (with its
// ?after=, from a Member link's notice, a Team link's ?team= and the ?signin=
// mark) when it started there, and to The VIP Lobby at /vip for anything else, so
// ?next= can never lead off the site.
func TestSigninReturnsToKnownPagesOnly(t *testing.T) {
	srv, st := newServer(t, fakeAccess{emails: map[string]string{"good": "kid@example.com"}})
	_ = st.PutMember(context.Background(), store.Member{Email: "kid@example.com", Tools: []string{"minecraft"}})
	client := srv.Client()
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	for next, want := range map[string]string{
		"/minecraft":                    "/minecraft",
		"/foundry":                      "/foundry",
		"":                              "/vip",
		"https://evil.example/":         "/vip",
		"//evil.example/":               "/vip",
		"/minecraft/admin":              "/minecraft/admin",
		"/minecraft/admin/x":            "/vip",
		"/foundry/admin":                "/foundry",
		"/foundry/admin?x=1":            "/vip",
		"/foundry/admin#stop":           "/vip",
		"/foundry/admin/x":              "/vip",
		"/lobby/admin":                  "/lobby/admin",
		"/lobby/admin/x":                "/vip",
		"/wish":                         "/wish",
		"/account":                      "/account",
		"/account/":                     "/vip",
		"/account?x=1":                  "/vip",
		"/wish/":                        "/vip",
		"/wish?list=1":                  "/vip",
		"//evil.example/wish":           "/vip",
		"/soccer":                       "/soccer",
		"/soccer?after=311111":          "/soccer?after=311111",
		"/soccer?after=311111&signin=1": "/soccer?after=311111&signin=1",
		"/soccer?team=2&team=1":         "/soccer?team=2&team=1",
		"//evil.example/soccer?after=1": "/vip",
		"https://evil.example/soccer":   "/vip",
		"/soccer/admin":                 "/vip",

		"/minecraft/admin#players":           "/minecraft/admin#players",
		"/minecraft/admin#add-player":        "/minecraft/admin#add-player",
		"/minecraft/admin#mod-survival.fawe": "/minecraft/admin#mod-survival.fawe",
		"/minecraft/admin#%67oals":           "/minecraft/admin#goals",
		"/minecraft/admin#bogus":             "/vip",
		"/minecraft/admin#mod-../../a.b":     "/vip",
		"/minecraft/admin?x=1#mods":          "/vip",
		"//other.test/minecraft/admin#mods":  "/vip",
		"/minecraft/admin#mods%0A":           "/vip",
		"/minecraft#players":                 "/vip",
	} {
		req, _ := http.NewRequest(http.MethodGet, srv.URL+"/signin?next="+url.QueryEscape(next), nil)
		req.Header.Set(access.Header, "good")
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != http.StatusSeeOther || res.Header.Get("Location") != want {
			t.Errorf("next %q: %d to %q, want %q", next, res.StatusCode, res.Header.Get("Location"), want)
		}
	}
}

func TestFrontPagesWithoutBuiltScreens(t *testing.T) {
	st := store.NewMemory()
	h := &Handler{Store: st, Sessions: &session.Manager{Store: st}, UI: fstest.MapFS{}, Log: slog.Default()}
	r := chi.NewRouter()
	h.Routes(r)
	srv := httptest.NewServer(r)
	t.Cleanup(srv.Close)
	for path, cookies := range map[string][]*http.Cookie{
		"/lobby": nil,
		"/vip":   {{Name: session.CookieName, Value: "anything"}},
	} {
		if res, _ := get(t, srv, path, cookies...); res.StatusCode != http.StatusServiceUnavailable || res.Request.URL.Path != path {
			t.Errorf("%s: got %d at %s, want 503 there", path, res.StatusCode, res.Request.URL.Path)
		}
	}
}

func TestHomeScreenAssets(t *testing.T) {
	h := &Handler{UI: os.DirFS("../../web/public")}
	r := chi.NewRouter()
	h.Routes(r)
	getAsset := func(path, contentType string) io.Reader {
		t.Helper()
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
		if w.Code != http.StatusOK {
			t.Fatalf("GET %s: status %d", path, w.Code)
		}
		if got := w.Header().Get("Content-Type"); got != contentType {
			t.Errorf("%s: Content-Type %q, want %q", path, got, contentType)
		}
		if got := w.Header().Get("Cache-Control"); got != "public, max-age=3600" {
			t.Errorf("%s: Cache-Control %q", path, got)
		}
		return w.Body
	}

	var manifest struct {
		Icons []struct{ Src, Sizes, Type, Purpose string }
	}
	if err := json.NewDecoder(getAsset("/manifest.webmanifest", "application/manifest+json")).Decode(&manifest); err != nil {
		t.Fatal(err)
	}
	checkPNG := func(path string, size int) {
		t.Helper()
		cfg, err := png.DecodeConfig(getAsset(path, "image/png"))
		if err != nil {
			t.Fatalf("%s: decode PNG: %v", path, err)
		}
		if cfg.Width != size || cfg.Height != size {
			t.Errorf("%s: want %dx%d PNG, got %dx%d", path, size, size, cfg.Width, cfg.Height)
		}
	}
	checkPNG("/apple-touch-icon.png", 180)
	want := map[string]int{"192x192": 192, "512x512": 512, "512x512 maskable": 512}
	for _, icon := range manifest.Icons {
		key := icon.Sizes
		if icon.Purpose != "" && icon.Purpose != "any" {
			key += " " + icon.Purpose
		}
		if size, ok := want[key]; ok && icon.Type == "image/png" {
			checkPNG(icon.Src, size)
			delete(want, key)
		}
	}
	if len(want) > 0 {
		t.Errorf("manifest missing PNGs: %v", want)
	}
}

func TestAssetsCaching(t *testing.T) {
	srv, _ := newServer(t, nil)
	res, body := get(t, srv, "/assets/index-abc123.js")
	if res.StatusCode != http.StatusOK || body != "app" {
		t.Fatalf("asset: %d %q", res.StatusCode, body)
	}
	if cc := res.Header.Get("Cache-Control"); !strings.Contains(cc, "immutable") {
		t.Fatalf("hashed asset cache-control %q", cc)
	}
	if res, _ := get(t, srv, "/favicon.svg"); res.StatusCode != http.StatusOK {
		t.Fatalf("favicon: %d", res.StatusCode)
	}
	res, _ = get(t, srv, "/assets/missing.js")
	if res.StatusCode != http.StatusNotFound {
		t.Fatalf("missing asset: %d", res.StatusCode)
	}
	if cc := res.Header.Get("Cache-Control"); cc != "no-store" {
		t.Fatalf("missing asset cache-control %q", cc)
	}
}

type failingStore struct{ store.Store }

func (failingStore) GetSession(context.Context, string) (store.Session, error) {
	return store.Session{}, errors.New("dynamodb unavailable")
}

// A store failure must not read as "Visitor": The VIP Lobby shows a retry
// instead of signing the Member out or showing an empty collection.
func TestMeReportsAccessCheckFailure(t *testing.T) {
	st := failingStore{store.NewMemory()}
	h := &Handler{Store: st, Sessions: &session.Manager{Store: st}, UI: testUI, Log: slog.Default()}
	r := chi.NewRouter()
	h.Routes(r)
	srv := httptest.NewServer(r)
	t.Cleanup(srv.Close)

	res, body := get(t, srv, "/api/me", &http.Cookie{Name: session.CookieName, Value: "anything"})
	if res.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("got %d %q", res.StatusCode, body)
	}
	if strings.Contains(body, "visitor") {
		t.Fatalf("failure reported as a role: %q", body)
	}
}

func TestMaskAddress(t *testing.T) {
	for _, tc := range []struct {
		email, want string
		ok          bool
	}{
		{"jane@example.test", "j…@example.test", true},
		{"J@Example.TEST", "j…@example.test", true},
		{"7th.team@mail.example.test", "7…@mail.example.test", true},
		{"jane@my-school.example.test", "j…@my-school.example.test", true},
		{"jane@" + strings.Repeat("a", 21) + ".test", "j…@" + strings.Repeat("a", 21) + ".test", true},
		{"jane@" + strings.Repeat("a", 22) + ".test", "", false},
		{"", "", false},
		{"no-at-sign", "", false},
		{"@example.test", "", false},
		{"jane@", "", false},
		{"jane@localhost", "", false},
		{"a@b@example.test", "", false},
		{"<script>@example.test", "", false},
		{"_jane@example.test", "", false},
		{"émile@example.test", "", false},
		{"Kelvin@example.test", "", false},
		{"jane@exa<mple.test", "", false},
		{"jane@exa mple.test", "", false},
		{"jane@exKample.test", "", false},
		{"jane@example.test\n", "", false},
		{"jane@.example.test", "", false},
		{"jane@example..test", "", false},
	} {
		got, ok := maskAddress(tc.email)
		if got != tc.want || ok != tc.ok {
			t.Errorf("maskAddress(%q) = %q, %v, want %q, %v", tc.email, got, ok, tc.want, tc.ok)
		}
	}
}

// An address with no Member record goes back to the welcome with its masked
// form beside the outcome, so the person can see which account they used.
// One the site cannot mask goes back without it.
func TestNotInvitedCarriesTheMaskedAddress(t *testing.T) {
	srv, _ := newServer(t, fakeAccess{emails: map[string]string{"stranger": "Stranger@Example.test", "odd": "<b>@example.test"}})
	client := srv.Client()
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }

	for tok, want := range map[string][]string{"stranger": {"s…@example.test"}, "odd": nil} {
		req, _ := http.NewRequest(http.MethodGet, srv.URL+"/signin", nil)
		req.Header.Set(access.Header, tok)
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		signinOutcome(t, res, "not-invited")
		loc, _ := url.Parse(res.Header.Get("Location"))
		if got := loc.Query()["as"]; !slices.Equal(got, want) {
			t.Fatalf("%s: redirect to %q carries as=%q, want %q", tok, res.Header.Get("Location"), got, want)
		}
	}
}
