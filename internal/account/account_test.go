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
	"github.com/CraigDevJohnson/the-lobby/internal/useragent"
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

// Browsers as they describe themselves, with made-up versions.
const (
	iPhone  = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"
	windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

// signIn starts a Sign-in session for email and returns its cookie.
func (s *site) signIn(email string) *http.Cookie {
	s.t.Helper()
	return s.signInWith(email, "")
}

func (s *site) signInWith(email, userAgent string) *http.Cookie {
	s.t.Helper()
	rec, r := httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/signin", nil)
	r.Header.Set("User-Agent", userAgent)
	if _, err := s.sessions.Start(context.Background(), rec, r, email); err != nil {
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
	return s.send(method, path, `{}`, cookie, header)
}

func (s *site) signOut(cookie *http.Cookie, key string) reply {
	s.t.Helper()
	body, _ := json.Marshal(map[string]string{"key": key})
	return s.send(http.MethodPost, SignOutPath, string(body), cookie, nil)
}

func (s *site) send(method, path, sent string, cookie *http.Cookie, header map[string]string) reply {
	s.t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(sent))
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

// listed is an answer in full. A field it doesn't name fails the test, since
// an answer that says more may say a session's ID or an address.
type listed struct {
	Here struct {
		System   string `json:"system"`
		Browser  string `json:"browser"`
		SignedIn string `json:"signed_in"`
	} `json:"here"`
	Others []struct {
		Key      string `json:"key"`
		System   string `json:"system"`
		Browser  string `json:"browser"`
		SignedIn string `json:"signed_in"`
		LastUsed string `json:"last_used"`
	} `json:"others"`
	Ended *bool `json:"ended"`
}

func list(t *testing.T, r reply) listed {
	t.Helper()
	var l listed
	d := json.NewDecoder(strings.NewReader(r.raw))
	d.DisallowUnknownFields()
	if err := d.Decode(&l); err != nil || r.code != http.StatusOK || l.Others == nil {
		t.Fatalf("not a list of devices: %d %s (%v)", r.code, r.raw, err)
	}
	return l
}

// others is the day each other device was last used, in the order answered.
func others(t *testing.T, r reply) []string {
	t.Helper()
	var days []string
	for _, o := range list(t, r).Others {
		days = append(days, o.LastUsed[:10])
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
		{http.MethodPost, SignOutPath},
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

// Any Member may use it, whatever Tools they hold, including none. It lists
// their other devices, last used first, and only this Member's own live
// sessions of their own invitation.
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

// Each device is said as its browser described itself, with the day it signed
// in. The one asking is marked and has no key. The others come last used
// first, and of two last used at once the later sign-in is first.
func TestEachDeviceSaysWhatItIsAndItsDays(t *testing.T) {
	s := newSite(t)
	ctx := context.Background()
	here := s.signInWith(kid, iPhone)
	now := time.Now()
	for id, each := range map[string]struct {
		device       useragent.Device
		signed, used time.Duration
	}{
		"windows":  {useragent.Device{System: useragent.Windows, Browser: useragent.Chrome}, 40 * 24 * time.Hour, 3 * 24 * time.Hour},
		"unsaid":   {useragent.Device{}, 20 * 24 * time.Hour, 24 * time.Hour},
		"half":     {useragent.Device{System: useragent.Mac}, 30 * 24 * time.Hour, 3 * 24 * time.Hour},
		"longtime": {useragent.Device{System: useragent.IPad, Browser: useragent.HomeScreenApp}, 60 * 24 * time.Hour, 50 * 24 * time.Hour},
	} {
		_ = s.store.PutSession(ctx, store.Session{ID: id, Email: kid, MemberGeneration: "first", Device: each.device,
			CreatedAt: now.Add(-each.signed), ExpiresAt: now.Add(session.Lifetime - each.used)})
	}

	l := list(t, s.do(http.MethodGet, DevicesPath, here, nil))
	if l.Here.System != "iPhone" || l.Here.Browser != "Safari" || l.Here.SignedIn[:10] != day(0) {
		t.Errorf("this device: %+v, want an iPhone and Safari, signed in today", l.Here)
	}
	var got []string
	keys := map[string]bool{}
	for _, o := range l.Others {
		got = append(got, strings.Join([]string{o.System, o.Browser, o.SignedIn[:10], o.LastUsed[:10]}, "|"))
		keys[o.Key] = true
	}
	want := []string{
		"||" + day(20*24*time.Hour) + "|" + day(24*time.Hour),
		"Mac||" + day(30*24*time.Hour) + "|" + day(3*24*time.Hour),
		"Windows|Chrome|" + day(40*24*time.Hour) + "|" + day(3*24*time.Hour),
		"iPad|Home Screen app|" + day(60*24*time.Hour) + "|" + day(50*24*time.Hour),
	}
	if !slices.Equal(got, want) {
		t.Errorf("the others:\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	if len(keys) != len(want) || keys[""] {
		t.Errorf("the others' keys: %v, want one each", keys)
	}
}

// A session from before the site kept its device has none to say until it
// renews, which the first request a day after its last use does.
func TestARenewalNamesADeviceThatHadNoName(t *testing.T) {
	s := newSite(t)
	put := func(id string, used time.Duration) *http.Cookie {
		_ = s.store.PutSession(context.Background(), store.Session{ID: id, Email: kid, MemberGeneration: "first",
			CreatedAt: time.Now().Add(-30 * 24 * time.Hour), ExpiresAt: time.Now().Add(session.Lifetime - used)})
		return &http.Cookie{Name: session.CookieName, Value: id}
	}
	browser := map[string]string{"User-Agent": windows}
	if l := list(t, s.do(http.MethodGet, DevicesPath, put("used-today", time.Hour), browser)); l.Here.System != "" || l.Here.Browser != "" {
		t.Errorf("control, before its renewal: %+v", l.Here)
	}
	renewed := put("used-before", 2*24*time.Hour)
	if l := list(t, s.do(http.MethodGet, DevicesPath, renewed, browser)); l.Here.System != "Windows" || l.Here.Browser != "Chrome" {
		t.Errorf("after its renewal: %+v, want Windows and Chrome", l.Here)
	}
	if l := list(t, s.do(http.MethodGet, DevicesPath, s.signIn(kid), nil)); l.Others[0].System+l.Others[1].System != "Windows" {
		t.Errorf("from another device: %+v, want one of the two named", l.Others)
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

// A device signed out from its row is a Visitor's from its next request on.
// The one asking and the rest stay signed in, and asking again, as a page
// that lost the first answer does, changes nothing more.
func TestSignOutEndsTheOneDeviceItNames(t *testing.T) {
	s := newSite(t)
	here, tablet, laptop := s.signInWith(kid, iPhone), s.signInWith(kid, windows), s.signIn(kid)
	theirs := s.signIn(other)
	var key string
	for _, o := range list(t, s.do(http.MethodGet, DevicesPath, here, nil)).Others {
		if o.System == "Windows" {
			key = o.Key
		}
	}

	for i, ended := range []bool{true, false} {
		r := s.signOut(here, key)
		l := list(t, r)
		if l.Ended == nil || *l.Ended != ended {
			t.Errorf("time %d: ended %v, want %v", i+1, r.body["ended"], ended)
		}
		if l.Here.System != "iPhone" || len(l.Others) != 1 || l.Others[0].System != "" {
			t.Errorf("time %d: %s, want this device and the laptop", i+1, r.raw)
		}
		if r := s.do(http.MethodGet, DevicesPath, tablet, nil); r.code != http.StatusUnauthorized || r.body["code"] != "signed_out" {
			t.Errorf("the tablet's next request: %d %s, want a Visitor's answer", r.code, r.raw)
		}
		for name, c := range map[string]*http.Cookie{"this device": here, "the laptop": laptop, "another Member's": theirs} {
			if r := s.do(http.MethodGet, DevicesPath, c, nil); r.code != http.StatusOK {
				t.Errorf("%s after: %d %s", name, r.code, r.raw)
			}
		}
	}
}

// A key ends only what the asker's own list holds beside the device asking.
func TestSignOutEndsNothingItsAskerDoesNotList(t *testing.T) {
	s := newSite(t)
	here, tablet, theirs := s.signIn(kid), s.signIn(kid), s.signIn(other)
	_ = s.store.PutSession(context.Background(), store.Session{ID: "earlier-invitation", Email: kid, MemberGeneration: "before", ExpiresAt: time.Now().Add(session.Lifetime)})
	for name, key := range map[string]string{
		"another Member's device": list(t, s.do(http.MethodGet, DevicesPath, s.signIn(other), nil)).Others[0].Key,
		"the device asking":       list(t, s.do(http.MethodGet, DevicesPath, tablet, nil)).Others[0].Key,
		"an earlier invitation's": session.DeviceKey("earlier-invitation"),
		"a session's own ID":      tablet.Value,
		"no device":               "nothing",
	} {
		if l := list(t, s.signOut(here, key)); l.Ended == nil || *l.Ended || len(l.Others) != 1 {
			t.Errorf("%s: %+v, want nothing ended and the tablet listed", name, l)
		}
	}
	for name, c := range map[string]*http.Cookie{"this device": here, "the tablet": tablet, "another Member's": theirs} {
		if !s.signedIn(c) {
			t.Errorf("%s was signed out", name)
		}
	}
	if _, err := s.store.GetSession(context.Background(), "earlier-invitation"); err != nil {
		t.Errorf("the earlier invitation's session: %v, want it left alone", err)
	}

	for _, sent := range []string{``, `{}`, `{"key":""}`, `{"key":7}`, `[]`, `{"key":"` + strings.Repeat("k", maxBody) + `"}`} {
		if r := s.send(http.MethodPost, SignOutPath, sent, here, nil); r.code != http.StatusBadRequest || r.body["code"] != "bad_request" {
			t.Errorf("%.20q: %d %s, want 400", sent, r.code, r.raw)
		}
	}
	if !s.signedIn(tablet) {
		t.Error("a request that names no device ended one")
	}
}

// No answer carries a Sign-in session's ID, which is its cookie, or an
// address, and neither does the log.
func TestNoAnswerCarriesASessionsID(t *testing.T) {
	s := newSite(t)
	here, tablet, laptop, theirs := s.signInWith(kid, iPhone), s.signIn(kid), s.signIn(kid), s.signIn(other)
	first := s.do(http.MethodGet, DevicesPath, here, nil)
	key := list(t, first).Others[0].Key
	for name, r := range map[string]reply{
		"the list":                     first,
		"a sign-out":                   s.signOut(here, key),
		"the same again":               s.signOut(here, key),
		"a sign-out of all the others": s.do(http.MethodPost, SignOutOthersPath, here, nil),
	} {
		for _, secret := range []string{here.Value, tablet.Value, laptop.Value, theirs.Value, kid, other} {
			if strings.Contains(r.raw, secret) || strings.Contains(s.log.String(), secret) {
				t.Errorf("%s, or the log, carries %q: %s", name, secret, r.raw)
			}
		}
	}
}

// Another device can sign this one out between the access check and the read
// of the table. This one is a Visitor's then, not a Member's with no devices.
func TestADeviceSignedOutMeanwhileIsAVisitors(t *testing.T) {
	var over *failing
	s := newSiteOver(t, store.NewMemory(), func(st *store.Memory) store.Store {
		over = &failing{Store: st}
		return over
	})
	here := s.signIn(kid)
	s.signIn(kid)
	over.gone = here.Value
	if r := s.do(http.MethodGet, DevicesPath, here, nil); r.code != http.StatusUnauthorized || r.body["code"] != "signed_out" {
		t.Errorf("%d %s, want 401 signed_out", r.code, r.raw)
	}
}

// A sign-out from another site, or one that isn't JSON, is refused before the
// site asks who sent it, so it can't renew or end anyone's session.
func TestARefusedSignOutIsNotAskedWhoSentIt(t *testing.T) {
	r := chi.NewRouter()
	(&Tool{
		Store: store.NewMemory(),
		Current: func(http.ResponseWriter, *http.Request) (store.Member, bool, error) {
			t.Error("the access check ran")
			return store.Member{}, false, nil
		},
		Log: slog.New(slog.NewTextHandler(&bytes.Buffer{}, nil)),
	}).Routes(r)
	for _, path := range []string{SignOutPath, SignOutOthersPath} {
		for want, header := range map[int][2]string{
			http.StatusForbidden:            {"Sec-Fetch-Site", "cross-site"},
			http.StatusUnsupportedMediaType: {"Content-Type", "text/plain"},
		} {
			req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(`{"key":"k"}`))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set(header[0], header[1])
			rec := httptest.NewRecorder()
			r.ServeHTTP(rec, req)
			if rec.Code != want {
				t.Errorf("%s with %s %s: %d, want %d", path, header[0], header[1], rec.Code, want)
			}
		}
	}
}

// Another site's page can't sign a Member's devices out with their cookie,
// and neither can a request that isn't JSON, as with Lobby Admin's changes.
func TestASignOutIsRefusedFromAnotherSite(t *testing.T) {
	for _, path := range []string{SignOutPath, SignOutOthersPath} {
		t.Run(path, func(t *testing.T) {
			s := newSite(t)
			here, tablet := s.signIn(kid), s.signIn(kid)
			key := list(t, s.do(http.MethodGet, DevicesPath, here, nil)).Others[0].Key
			ask := func(header map[string]string) reply {
				return s.send(http.MethodPost, path, `{"key":"`+key+`"}`, here, header)
			}
			for _, from := range []string{"cross-site", "same-site", "none"} {
				if r := ask(map[string]string{"Sec-Fetch-Site": from}); r.code != http.StatusForbidden || r.body["code"] != "cross_site" {
					t.Errorf("from %s: %d %s", from, r.code, r.raw)
				}
			}
			for _, kind := range []string{"", "text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x"} {
				if r := ask(map[string]string{"Content-Type": kind}); r.code != http.StatusUnsupportedMediaType {
					t.Errorf("content type %q: %d %s", kind, r.code, r.raw)
				}
			}
			if !s.signedIn(tablet) || !s.signedIn(here) {
				t.Error("a refused request ended a session")
			}
			// The same request from The Lobby's own pages goes through, so the
			// refusals above were about where it came from.
			if r := ask(map[string]string{"Sec-Fetch-Site": "same-origin"}); r.code != http.StatusOK {
				t.Errorf("from The Lobby: %d %s", r.code, r.raw)
			}
			if s.signedIn(tablet) {
				t.Error("the tablet stayed signed in")
			}
		})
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
	// gone is the ID of a session the table no longer lists.
	gone string
}

func (f failing) ListSessions(ctx context.Context) ([]store.Session, error) {
	if f.list != nil {
		return nil, f.list
	}
	sessions, err := f.Store.ListSessions(ctx)
	sessions = slices.DeleteFunc(sessions, func(s store.Session) bool { return s.ID == f.gone })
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
			if name == "list" && (get.code != http.StatusServiceUnavailable || get.body["code"] != "unavailable") {
				t.Errorf("reading: %d %s", get.code, get.raw)
			}
			for path, post := range map[string]reply{
				SignOutPath:       s.signOut(here, session.DeviceKey(tablet.Value)),
				SignOutOthersPath: s.do(http.MethodPost, SignOutOthersPath, here, nil),
			} {
				if post.code != http.StatusServiceUnavailable || post.body["code"] != "unavailable" || strings.Contains(post.raw, `"others"`) {
					t.Errorf("%s: %d %s", path, post.code, post.raw)
				}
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
	for path, method := range map[string]string{DevicesPath: http.MethodGet, SignOutPath: http.MethodPost, SignOutOthersPath: http.MethodPost} {
		req := httptest.NewRequest(method, path, strings.NewReader(`{}`))
		req.Header.Set("Content-Type", "application/json")
		got := httptest.NewRecorder()
		r.ServeHTTP(got, req)
		if got.Code != http.StatusServiceUnavailable || !strings.Contains(got.Body.String(), "access_unavailable") {
			t.Errorf("%s: a failed access check: %d %s", path, got.Code, got.Body)
		}
	}
}
