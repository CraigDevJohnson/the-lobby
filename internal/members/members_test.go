package members

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/CraigDevJohnson/the-lobby/internal/invite"
	"github.com/CraigDevJohnson/the-lobby/internal/session"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
	"github.com/CraigDevJohnson/the-lobby/internal/web"
)

const (
	owner = "owner@example.com"
	kid   = "kid@example.com"
)

type site struct {
	t        *testing.T
	store    *store.Memory
	sessions *session.Manager
	handler  http.Handler
	log      *bytes.Buffer
	// later is the store meanwhile serves the routes over.
	later *changedAfterRead
}

// newSite serves Lobby Admin's routes over a memory store, with the access
// check the real server uses (web.Handler.Member).
func newSite(t *testing.T) *site {
	t.Helper()
	st := store.NewMemory()
	var logged bytes.Buffer
	log := slog.New(slog.NewTextHandler(&logged, nil))
	sessions := &session.Manager{Store: st}
	h := &web.Handler{Store: st, Sessions: sessions, Log: log}
	r := chi.NewRouter()
	(&Tool{Store: st, Check: h.Member, Log: log}).Routes(r)
	ctx := context.Background()
	_ = st.PutMember(ctx, store.Member{Email: owner, Tools: []string{"soccer", Grant}, AddedAt: time.Date(2026, 10, 5, 0, 0, 0, 0, time.UTC)})
	_ = st.PutMember(ctx, store.Member{Email: kid, Tools: []string{"minecraft"}, AddedAt: time.Date(2026, 11, 6, 0, 0, 0, 0, time.UTC)})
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

func (s *site) do(method, path string, cookie *http.Cookie, body string) (int, map[string]any) {
	s.t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	if cookie != nil {
		req.AddCookie(cookie)
	}
	rec := httptest.NewRecorder()
	s.handler.ServeHTTP(rec, req)
	var out map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return rec.Code, out
}

func (s *site) member(email string) store.Member {
	s.t.Helper()
	m, err := s.store.GetMember(context.Background(), email)
	if err != nil {
		s.t.Fatalf("%s: %v", email, err)
	}
	return m
}

func listed(body map[string]any, email string) map[string]any {
	members, _ := body["members"].([]any)
	for _, m := range members {
		if e, _ := m.(map[string]any); e["email"] == email {
			return e
		}
	}
	return nil
}

// Every route needs lobby-admin: a Visitor is told to sign in, a Member
// without it is refused, and nothing about the Members reaches either.
func TestEveryRouteNeedsLobbyAdmin(t *testing.T) {
	s := newSite(t)
	kidCookie := s.signIn(kid)
	routes := []struct{ method, path, body string }{
		{http.MethodGet, ListPath, ""},
		{http.MethodPost, AddPath, `{"email":"new@example.com","tools":[]}`},
		{http.MethodPost, RemovePath, `{"email":"owner@example.com"}`},
		{http.MethodPost, GrantPath, `{"email":"kid@example.com","tool":"lobby-admin","granted":true}`},
		{http.MethodPost, SignOutPath, `{"email":"owner@example.com"}`},
		{http.MethodPost, InvitePath, `{"email":"owner@example.com"}`},
	}
	for _, r := range routes {
		code, body := s.do(r.method, r.path, nil, r.body)
		if code != http.StatusUnauthorized || body["code"] != "signed_out" {
			t.Errorf("%s %s signed out: %d %v", r.method, r.path, code, body)
		}
		code, body = s.do(r.method, r.path, kidCookie, r.body)
		if code != http.StatusForbidden || body["code"] != "no_access" {
			t.Errorf("%s %s without the grant: %d %v", r.method, r.path, code, body)
		}
		if _, ok := body["members"]; ok {
			t.Errorf("%s %s without the grant listed the Members", r.method, r.path)
		}
	}
	if m := s.member(kid); slices.Contains(m.Tools, Grant) {
		t.Error("a Member without lobby-admin gave themselves it")
	}
	if _, err := s.store.GetMember(context.Background(), "new@example.com"); err == nil {
		t.Error("a Member without lobby-admin added someone")
	}
}

// The list names every Member A to Z with their Tools in the page's order,
// when they were added, when they were last here and on how many browsers,
// and who is asking. A session's ID, the cookie's value, never appears.
func TestTheListShowsWhenEachMemberWasLastHere(t *testing.T) {
	s := newSite(t)
	cookie := s.signIn(owner)
	kidPhone := s.signIn(kid)
	s.signIn(kid)
	// A session last renewed three days ago.
	ctx := context.Background()
	_ = s.store.PutSession(ctx, store.Session{ID: "old", Email: kid, CreatedAt: time.Now().Add(-10 * 24 * time.Hour), ExpiresAt: time.Now().Add(session.Lifetime - 72*time.Hour)})
	_ = s.store.PutMember(ctx, store.Member{Email: "never@example.com", Tools: []string{"foundry-admin", "soccer"}})

	code, body := s.do(http.MethodGet, ListPath, cookie, "")
	if code != http.StatusOK {
		t.Fatalf("list: %d %v", code, body)
	}
	if body["you"] != owner {
		t.Errorf("you: %v", body["you"])
	}
	var order []string
	for _, m := range body["members"].([]any) {
		order = append(order, m.(map[string]any)["email"].(string))
	}
	if !slices.Equal(order, []string{"kid@example.com", "never@example.com", owner}) {
		t.Errorf("order: %v", order)
	}
	k := listed(body, kid)
	if k["devices"] != float64(3) || k["added_at"] != "2026-11-06T00:00:00Z" {
		t.Errorf("kid: %v", k)
	}
	last, err := time.Parse(time.RFC3339, k["last_here"].(string))
	if err != nil || time.Since(last) > time.Minute {
		t.Errorf("kid last here %v (%v), want just now", k["last_here"], err)
	}
	n := listed(body, "never@example.com")
	if n["devices"] != float64(0) || n["last_here"] != nil {
		t.Errorf("never signed in: %v", n)
	}
	if tools := n["tools"].([]any); len(tools) != 2 || tools[0] != "soccer" || tools[1] != "foundry-admin" {
		t.Errorf("tools in the page's order: %v", tools)
	}
	raw, _ := json.Marshal(body)
	for _, id := range []string{cookie.Value, kidPhone.Value, `"old"`} {
		if strings.Contains(string(raw), id) {
			t.Errorf("the list carries a session ID %q: %s", id, raw)
		}
	}
}

// A Sign-in session left from before an address was removed and added again
// is not the new Member's: it isn't one of their devices and doesn't say when
// they were last here, just as it no longer lets anyone in.
func TestAnEarlierInvitationsSessionIsNotShownUnderTheNewOne(t *testing.T) {
	s := newSite(t)
	cookie := s.signIn(owner)
	ctx := context.Background()
	_ = s.store.PutMember(ctx, store.Member{Email: kid, Tools: []string{"minecraft"}, Generation: "second"})
	// Left behind by the removal, and used a moment ago.
	_ = s.store.PutSession(ctx, store.Session{ID: "left", Email: kid, MemberGeneration: "first", ExpiresAt: time.Now().Add(session.Lifetime)})

	code, body := s.do(http.MethodGet, ListPath, cookie, "")
	if k := listed(body, kid); code != http.StatusOK || k["devices"] != float64(0) || k["last_here"] != nil {
		t.Fatalf("with only the earlier invitation's session: %d %v", code, k)
	}

	// Their own, last renewed three days ago, is the only one that counts.
	_ = s.store.PutSession(ctx, store.Session{ID: "theirs", Email: kid, MemberGeneration: "second", ExpiresAt: time.Now().Add(session.Lifetime - 72*time.Hour)})
	_, body = s.do(http.MethodGet, ListPath, cookie, "")
	k := listed(body, kid)
	here, _ := k["last_here"].(string)
	last, err := time.Parse(time.RFC3339, here)
	if ago := time.Since(last); k["devices"] != float64(1) || err != nil || ago < 71*time.Hour || ago > 73*time.Hour {
		t.Errorf("with a session of their own: %v (%v)", k, err)
	}
}

// An add writes a new record with the Tools ticked, and refuses an address
// that is already a Member, so it never replaces anyone's Tools, as well as
// anything that isn't an address or a Tool.
func TestAddInvitesANewMemberOnly(t *testing.T) {
	s := newSite(t)
	cookie := s.signIn(owner)
	code, body := s.do(http.MethodPost, AddPath, cookie, `{"email":"  New@Example.com ","tools":["foundry","soccer","foundry"]}`)
	if code != http.StatusOK || listed(body, "new@example.com") == nil {
		t.Fatalf("add: %d %v", code, body)
	}
	if _, ok := body["invite"]; ok {
		t.Errorf("a site that sends no email answered about one: %v", body["invite"])
	}
	m := s.member("new@example.com")
	if !slices.Equal(m.Tools, []string{"foundry", "soccer"}) || m.AddedAt.IsZero() || m.Generation == "" {
		t.Errorf("added: %+v", m)
	}

	code, body = s.do(http.MethodPost, AddPath, cookie, `{"email":"kid@example.com","tools":[]}`)
	if code != http.StatusConflict || body["code"] != "already_member" {
		t.Errorf("add an existing Member: %d %v", code, body)
	}
	if !slices.Equal(s.member(kid).Tools, []string{"minecraft"}) {
		t.Errorf("an add replaced a Member's Tools: %v", s.member(kid).Tools)
	}

	for _, c := range []struct{ body, code string }{
		{`{"email":"not-an-address","tools":[]}`, "invalid_email"},
		{`{"email":"a@b","tools":[]}`, "invalid_email"},
		{`{"email":"two words@example.com","tools":[]}`, "invalid_email"},
		{`{"email":"a@b@example.com","tools":[]}`, "invalid_email"},
		{`{"email":"x@example.com","tools":["admin"]}`, "unknown_tool"},
		{`{"tools":[]}`, "bad_request"},
		{`{"email":"x@example.com","tools":[]} {}`, "bad_request"},
	} {
		code, body := s.do(http.MethodPost, AddPath, cookie, c.body)
		if code/100 != 4 || body["code"] != c.code {
			t.Errorf("%s: %d %v, want %s", c.body, code, body, c.code)
		}
	}
	if _, err := s.store.GetMember(context.Background(), "x@example.com"); err == nil {
		t.Error("a refused add wrote a record")
	}
}

// outbox stands in for the invite sender: it keeps each email it is given
// and answers with err.
type outbox struct {
	emails []invite.Email
	err    error
}

// withInvites serves s's routes again with o as the invite sender and
// worlds as the Minecraft worlds' reader.
func (s *site) withInvites(o *outbox, worlds func(context.Context) ([]invite.World, error)) {
	log := slog.New(slog.NewTextHandler(s.log, nil))
	h := &web.Handler{Store: s.store, Sessions: s.sessions, Log: log}
	r := chi.NewRouter()
	(&Tool{
		Store:   s.store,
		Check:   h.Member,
		Log:     log,
		BaseURL: "https://next.example.com",
		Invite: func(_ context.Context, e invite.Email) error {
			o.emails = append(o.emails, e)
			return o.err
		},
		Worlds: worlds,
	}).Routes(r)
	s.handler = r
}

// An add emails the new Member their invite, with the worlds' addresses for
// the Launcher's grant, and says so. A later change to their Tools sends
// nothing, and the log never names them.
func TestAddEmailsTheNewMemberTheirInvite(t *testing.T) {
	s := newSite(t)
	cookie := s.signIn(owner)
	o := &outbox{}
	reads := 0
	s.withInvites(o, func(context.Context) ([]invite.World, error) {
		reads++
		return []invite.World{{Name: "Survival", JavaAddress: "survival.mc.example.net", BedrockAddress: "survival.mc.example.net", BedrockPort: 19132}}, nil
	})

	code, body := s.do(http.MethodPost, AddPath, cookie, `{"email":"New@example.com","tools":["minecraft"]}`)
	if code != http.StatusOK || body["invite"] != "sent" || listed(body, "new@example.com") == nil {
		t.Fatalf("add: %d %v", code, body)
	}
	if len(o.emails) != 1 || reads != 1 {
		t.Fatalf("%d emails, worlds read %d times", len(o.emails), reads)
	}
	e := o.emails[0]
	for _, want := range []string{"Enter new@example.com.", "- Minecraft: https://next.example.com/minecraft", "- Survival: survival.mc.example.net (Bedrock: port 19132)"} {
		if e.To != "new@example.com" || !strings.Contains(e.Body, want) {
			t.Errorf("to %q, missing %q in:\n%s", e.To, want, e.Body)
		}
	}

	code, body = s.do(http.MethodPost, GrantPath, cookie, `{"email":"new@example.com","tool":"foundry","granted":true}`)
	if code != http.StatusOK || len(o.emails) != 1 || body["invite"] != nil {
		t.Errorf("a grant change: %d, %d emails, invite %v", code, len(o.emails), body["invite"])
	}
	if !strings.Contains(s.log.String(), "invite email sent") || strings.Contains(s.log.String(), "new@example.com") {
		t.Errorf("log: %s", s.log.String())
	}
}

// The add stands when the email doesn't go, and the answer says so. The log
// says at which stage and with which reply, not to whom. Without the
// Launcher's grant the worlds aren't read.
func TestAFailedInviteKeepsTheAdd(t *testing.T) {
	s := newSite(t)
	cookie := s.signIn(owner)
	o := &outbox{err: &invite.Error{Stage: "rcpt", Code: 550}}
	s.withInvites(o, func(context.Context) ([]invite.World, error) {
		t.Error("the worlds were read for a Member without the Launcher")
		return nil, nil
	})

	code, body := s.do(http.MethodPost, AddPath, cookie, `{"email":"new@example.com","tools":["foundry"]}`)
	if code != http.StatusOK || body["invite"] != "failed" || listed(body, "new@example.com") == nil {
		t.Fatalf("add: %d %v", code, body)
	}
	s.member("new@example.com")
	if log := s.log.String(); !strings.Contains(log, "invite email not sent") || !strings.Contains(log, "rcpt: 550") || strings.Contains(log, "new@example.com") {
		t.Errorf("log: %s", log)
	}
}

// When the worlds can't be read the invite still goes, linking to the
// Launcher instead.
func TestAnInviteWithoutTheWorldsLinksToTheLauncher(t *testing.T) {
	s := newSite(t)
	cookie := s.signIn(owner)
	o := &outbox{}
	s.withInvites(o, func(context.Context) ([]invite.World, error) { return nil, errors.New("the backend answered 503") })

	code, body := s.do(http.MethodPost, AddPath, cookie, `{"email":"new@example.com","tools":["minecraft"]}`)
	if code != http.StatusOK || body["invite"] != "sent" || len(o.emails) != 1 {
		t.Fatalf("add: %d %v, %d emails", code, body, len(o.emails))
	}
	if !strings.Contains(o.emails[0].Body, "The page shows each world’s address:\nhttps://next.example.com/minecraft\n") {
		t.Errorf("body:\n%s", o.emails[0].Body)
	}
}

// An invite sent again lists the Tools the Member holds then, changes nothing
// about them, and goes as often as it is asked for. The log never names them.
func TestAnInviteIsSentAgainWithTheToolsHeldNow(t *testing.T) {
	s := newSite(t)
	cookie := s.signIn(owner)
	o := &outbox{err: &invite.Error{Stage: "dial"}}
	s.withInvites(o, func(context.Context) ([]invite.World, error) {
		return []invite.World{{Name: "Survival", JavaAddress: "survival.mc.example.net"}}, nil
	})
	if code, body := s.do(http.MethodPost, AddPath, cookie, `{"email":"new@example.com","tools":["minecraft"]}`); code != http.StatusOK || body["invite"] != "failed" || body["sends_email"] != true {
		t.Fatalf("add: %d %v", code, body)
	}
	s.do(http.MethodPost, GrantPath, cookie, `{"email":"new@example.com","tool":"foundry","granted":true}`)
	before := s.member("new@example.com")

	o.emails, o.err = nil, nil
	for range 2 {
		code, body := s.do(http.MethodPost, InvitePath, cookie, `{"email":" New@Example.com "}`)
		if code != http.StatusOK || body["invite"] != "sent" || listed(body, "new@example.com") == nil {
			t.Fatalf("invite again: %d %v", code, body)
		}
	}
	if len(o.emails) != 2 {
		t.Fatalf("%d emails, want 2", len(o.emails))
	}
	for _, want := range []string{"- Minecraft: https://next.example.com/minecraft", "- Foundry: https://next.example.com/foundry", "- Survival: survival.mc.example.net"} {
		if e := o.emails[0]; e.To != "new@example.com" || !strings.Contains(e.Body, want) {
			t.Errorf("to %q, missing %q in:\n%s", e.To, want, e.Body)
		}
	}
	if after := s.member("new@example.com"); !slices.Equal(after.Tools, before.Tools) || !after.AddedAt.Equal(before.AddedAt) || after.Generation != before.Generation {
		t.Errorf("sending changed the Member: %+v, was %+v", after, before)
	}
	if strings.Contains(strings.ToLower(s.log.String()), "new@example.com") {
		t.Errorf("log: %s", s.log.String())
	}
}

// An invite that can't go says so: the send failed, the address isn't a
// Member's, the Member is being removed, or the site sends no email.
func TestAnInviteSentAgainSaysWhenItDidNotGo(t *testing.T) {
	s := newSite(t)
	cookie := s.signIn(owner)
	if code, body := s.do(http.MethodPost, InvitePath, cookie, `{"email":"kid@example.com"}`); code != http.StatusConflict || body["code"] != "no_email" {
		t.Errorf("a site that sends no email: %d %v", code, body)
	}
	if _, body := s.do(http.MethodGet, ListPath, cookie, ""); body["sends_email"] != false {
		t.Errorf("a site that sends no email lists sends_email %v", body["sends_email"])
	}

	o := &outbox{err: &invite.Error{Stage: "rcpt", Code: 550}}
	s.withInvites(o, nil)
	code, body := s.do(http.MethodPost, InvitePath, cookie, `{"email":"kid@example.com"}`)
	if code != http.StatusOK || body["invite"] != "failed" {
		t.Errorf("a refused email: %d %v", code, body)
	}
	if log := s.log.String(); !strings.Contains(log, "rcpt: 550") || strings.Contains(log, kid) {
		t.Errorf("log: %s", log)
	}

	o.emails = nil
	for _, c := range []struct {
		body, code string
		status     int
	}{
		{`{"email":"gone@example.com"}`, "not_member", http.StatusNotFound},
		{`{}`, "bad_request", http.StatusBadRequest},
	} {
		if code, body := s.do(http.MethodPost, InvitePath, cookie, c.body); code != c.status || body["code"] != c.code {
			t.Errorf("%s: %d %v, want %d %s", c.body, code, body, c.status, c.code)
		}
	}
	// A removal that stopped part way leaves the Member listed, without access.
	s.store.FailCleanup(errors.New("the table stopped answering"))
	if err := Remove(context.Background(), s.store, kid); err == nil {
		t.Fatal("the test's removal finished")
	}
	if code, body := s.do(http.MethodPost, InvitePath, cookie, `{"email":"kid@example.com"}`); code != http.StatusNotFound || body["code"] != "not_member" {
		t.Errorf("a Member being removed: %d %v, want 404 not_member", code, body)
	}
	if len(o.emails) != 0 {
		t.Errorf("%d emails went to addresses that can't sign in", len(o.emails))
	}
}

// A change must come from The Lobby's own pages as JSON: another site's
// request, or a form, changes nothing.
func TestAChangeComesFromTheLobbyAsJSON(t *testing.T) {
	s := newSite(t)
	cookie := s.signIn(owner)
	req := httptest.NewRequest(http.MethodPost, AddPath, strings.NewReader(`{"email":"x@example.com","tools":[]}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Sec-Fetch-Site", "cross-site")
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	s.handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden || !strings.Contains(rec.Body.String(), "cross_site") {
		t.Errorf("cross-site: %d %s", rec.Code, rec.Body.String())
	}

	req = httptest.NewRequest(http.MethodPost, AddPath, strings.NewReader("email=x%40example.com"))
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	s.handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnsupportedMediaType {
		t.Errorf("a form: %d %s", rec.Code, rec.Body.String())
	}
	if _, err := s.store.GetMember(context.Background(), "x@example.com"); err == nil {
		t.Error("a refused change wrote a record")
	}
}

// A grant goes on or off by itself: the Member's other Tools, any the page
// has no box for, and the day they were added stay, and an address that
// isn't a Member is said so.
func TestAGrantChangesOneToolAndKeepsTheRest(t *testing.T) {
	s := newSite(t)
	cookie := s.signIn(owner)
	ctx := context.Background()
	added := time.Date(2026, 11, 6, 0, 0, 0, 0, time.UTC)
	_ = s.store.PutMember(ctx, store.Member{Email: kid, Tools: []string{"minecraft", "retired-tool"}, AddedAt: added, Generation: "membership-1"})

	code, body := s.do(http.MethodPost, GrantPath, cookie, `{"email":"Kid@example.com","tool":"foundry","granted":true}`)
	if code != http.StatusOK {
		t.Fatalf("grant: %d %v", code, body)
	}
	if m := s.member(kid); !slices.Equal(m.Tools, []string{"foundry", "minecraft", "retired-tool"}) || !m.AddedAt.Equal(added) || m.Generation != "membership-1" {
		t.Errorf("after granting foundry: %+v", m)
	}
	if tools := listed(body, kid)["tools"].([]any); len(tools) != 3 {
		t.Errorf("the answer's list: %v", tools)
	}
	code, _ = s.do(http.MethodPost, GrantPath, cookie, `{"email":"kid@example.com","tool":"minecraft","granted":false}`)
	if m := s.member(kid); code != http.StatusOK || !slices.Equal(m.Tools, []string{"foundry", "retired-tool"}) {
		t.Errorf("after taking minecraft: %d %v", code, m.Tools)
	}
	// Granting what they hold, or taking what they don't, changes nothing.
	s.do(http.MethodPost, GrantPath, cookie, `{"email":"kid@example.com","tool":"foundry","granted":true}`)
	s.do(http.MethodPost, GrantPath, cookie, `{"email":"kid@example.com","tool":"soccer","granted":false}`)
	if m := s.member(kid); !slices.Equal(m.Tools, []string{"foundry", "retired-tool"}) {
		t.Errorf("a repeated change changed something: %v", m.Tools)
	}

	// Your own Tools are yours to change.
	if code, _ := s.do(http.MethodPost, GrantPath, cookie, `{"email":"owner@example.com","tool":"soccer","granted":false}`); code != http.StatusOK {
		t.Errorf("taking your own soccer: %d", code)
	}

	for _, c := range []struct{ body, code string }{
		{`{"email":"nobody@example.com","tool":"soccer","granted":true}`, "not_member"},
		{`{"email":"kid@example.com","tool":"retired-tool","granted":true}`, "unknown_tool"},
		{`{"email":"kid@example.com","tool":"soccer"}`, "bad_request"},
	} {
		code, body := s.do(http.MethodPost, GrantPath, cookie, c.body)
		if code/100 != 4 || body["code"] != c.code {
			t.Errorf("%s: %d %v, want %s", c.body, code, body, c.code)
		}
	}
}

// An admin Tool brings the Tool it runs, by invite and by checkbox, never the
// reverse. That Tool can't be taken while the admin Tool is held, and stays
// when the admin Tool is taken (#356).
func TestAnAdminToolBringsItsTool(t *testing.T) {
	for _, c := range []struct{ admin, tool, line string }{
		{"minecraft-admin", "minecraft", "- Minecraft: https://next.example.com/minecraft (you can also manage it on its Admin tab)"},
		{"foundry-admin", "foundry", "- Foundry: https://next.example.com/foundry (you can also start and stop it)"},
	} {
		t.Run(c.admin, func(t *testing.T) {
			s := newSite(t)
			ctx := context.Background()
			cookie := s.signIn(owner)
			o := &outbox{}
			s.withInvites(o, nil)
			change := func(tool string, granted bool) (int, map[string]any) {
				t.Helper()
				return s.do(http.MethodPost, GrantPath, cookie, fmt.Sprintf(`{"email":%q,"tool":%q,"granted":%t}`, kid, tool, granted))
			}
			holds := func(email string, want ...string) {
				t.Helper()
				if m := s.member(email); !slices.Equal(m.Tools, want) {
					t.Fatalf("%s holds %v, want %v", email, m.Tools, want)
				}
			}

			// By invite, and the email lists both.
			code, body := s.do(http.MethodPost, AddPath, cookie, fmt.Sprintf(`{"email":"new@example.com","tools":[%q]}`, c.admin))
			if code != http.StatusOK || len(listed(body, "new@example.com")["tools"].([]any)) != 2 {
				t.Fatalf("add: %d %v", code, body)
			}
			holds("new@example.com", c.tool, c.admin)
			if len(o.emails) != 1 || !strings.Contains(o.emails[0].Body, c.line+"\n") || strings.Count(o.emails[0].Body, "\n- ") != 2 {
				t.Errorf("want just soccer and %q in the invite, got %v", c.line, o.emails)
			}

			// By checkbox, and the Tool alone brings nothing.
			_ = s.store.PutMember(ctx, store.Member{Email: kid, Tools: []string{}, Generation: "first"})
			change(c.tool, true)
			holds(kid, c.tool)
			change(c.tool, false)
			holds(kid)
			change(c.admin, true)
			holds(kid, c.tool, c.admin)

			if code, body := change(c.tool, false); code != http.StatusConflict || body["code"] != "included" {
				t.Errorf("taking the Tool alone: %d %v", code, body)
			}
			holds(kid, c.tool, c.admin)
			change(c.admin, false)
			holds(kid, c.tool)

			// An admin Tool given while the Tool is being taken keeps it too.
			s.meanwhile(func() {
				read := s.member(kid)
				given := read
				given.Tools = []string{c.tool, c.admin}
				_ = s.store.ReplaceMember(ctx, read, given)
			})
			if code, body := change(c.tool, false); code != http.StatusConflict || body["code"] != "included" {
				t.Errorf("taking the Tool as its admin Tool is given: %d %v", code, body)
			}
			holds(kid, c.tool, c.admin)
		})
	}
}

// Lobby Admin is given and taken only with the Owner command (ADR 0013).
// The page's routes refuse every change to it, for anyone, before they read
// a record, so the refusal is the same whoever is named, and a refused add
// writes nothing.
func TestLobbyAdminIsGivenAndTakenOnlyWithTheOwnerCommand(t *testing.T) {
	s := newSite(t)
	cookie := s.signIn(owner)
	ctx := context.Background()
	const deputy = "deputy@example.com"
	if err := s.store.PutMember(ctx, store.Member{Email: deputy, Tools: []string{"soccer", Grant}}); err != nil {
		t.Fatal(err)
	}

	for _, c := range []struct{ name, path, body string }{
		{"giving it to a Member", GrantPath, `{"email":"kid@example.com","tool":"lobby-admin","granted":true}`},
		{"taking it from another Member", GrantPath, `{"email":"deputy@example.com","tool":"lobby-admin","granted":false}`},
		{"taking your own", GrantPath, `{"email":"owner@example.com","tool":"lobby-admin","granted":false}`},
		{"giving your own again", GrantPath, `{"email":"owner@example.com","tool":"lobby-admin","granted":true}`},
		// Without the check first, these would be not_member and already_member.
		{"giving it to someone who isn't a Member", GrantPath, `{"email":"nobody@example.com","tool":"lobby-admin","granted":true}`},
		{"adding a Member with it", AddPath, `{"email":"new@example.com","tools":["soccer","lobby-admin"]}`},
		{"adding an existing Member with it", AddPath, `{"email":"kid@example.com","tools":["lobby-admin"]}`},
	} {
		code, body := s.do(http.MethodPost, c.path, cookie, c.body)
		if code != http.StatusForbidden || body["code"] != "owner_command" {
			t.Errorf("%s: %d %v, want 403 owner_command", c.name, code, body)
		}
	}

	for email, want := range map[string][]string{kid: {"minecraft"}, deputy: {"soccer", Grant}, owner: {"soccer", Grant}} {
		if got := s.member(email).Tools; !slices.Equal(got, want) {
			t.Errorf("%s holds %v after the refusals, want %v", email, got, want)
		}
	}
	for _, email := range []string{"new@example.com", "nobody@example.com"} {
		if _, err := s.store.GetMember(ctx, email); !errors.Is(err, store.ErrNotFound) {
			t.Errorf("a refused change wrote a record for %s: %v", email, err)
		}
	}
	if log := s.log.String(); strings.Contains(log, "grant changed") || strings.Contains(log, "member added") {
		t.Errorf("a refused change logged a change:\n%s", log)
	}

	// Every other Tool is still the page's to give.
	if code, body := s.do(http.MethodPost, GrantPath, cookie, `{"email":"deputy@example.com","tool":"foundry-admin","granted":true}`); code != http.StatusOK {
		t.Errorf("giving foundry-admin: %d %v", code, body)
	}
}

// changedAfterRead is a store where something else changes the Members just
// after Lobby Admin has read one: then runs once, after the first GetMember.
type changedAfterRead struct {
	store.Store
	then func()
}

func (c *changedAfterRead) GetMember(ctx context.Context, email string) (store.Member, error) {
	m, err := c.Store.GetMember(ctx, email)
	if then := c.then; then != nil {
		c.then = nil
		then()
	}
	return m, err
}

// meanwhile serves s's routes again over a store where then happens between
// the next change's read of a Member and its write. The access check keeps
// reading s's own store.
func (s *site) meanwhile(then func()) {
	log := slog.New(slog.NewTextHandler(s.log, nil))
	h := &web.Handler{Store: s.store, Sessions: s.sessions, Log: log}
	r := chi.NewRouter()
	s.later = &changedAfterRead{Store: s.store, then: then}
	(&Tool{Store: s.later, Check: h.Member, Log: log}).Routes(r)
	s.handler = r
}

// A change is written only over the record it read. A grant for a Member who
// was removed meanwhile doesn't bring them back, one for a Member who was
// removed and invited again leaves the new invitation's Tools and generation
// alone, and an add that another add beat leaves the other's record: each is
// refused the way a change to someone who isn't, or already is, a Member is.
func TestALateChangeNeverWritesOverAnotherInvitation(t *testing.T) {
	ctx := context.Background()
	grant := `{"email":"kid@example.com","tool":"foundry","granted":true}`
	// The Member a grant reads is one made before generations, or one with.
	for _, generation := range []string{"", "first"} {
		s := newSite(t)
		cookie := s.signIn(owner)
		_ = s.store.PutMember(ctx, store.Member{Email: kid, Tools: []string{"minecraft"}, Generation: generation})

		s.meanwhile(func() { _ = s.store.DeleteMember(ctx, kid) })
		code, body := s.do(http.MethodPost, GrantPath, cookie, grant)
		if code != http.StatusNotFound || body["code"] != "not_member" {
			t.Errorf("generation %q, a grant for a Member removed meanwhile: %d %v", generation, code, body)
		}
		if m, err := s.store.GetMember(ctx, kid); !errors.Is(err, store.ErrNotFound) {
			t.Errorf("generation %q, the grant brought the removed Member back: %+v, %v", generation, m, err)
		}

		_ = s.store.PutMember(ctx, store.Member{Email: kid, Tools: []string{"minecraft"}, Generation: generation})
		s.meanwhile(func() {
			_ = s.store.DeleteMember(ctx, kid)
			_ = s.store.PutMember(ctx, store.Member{Email: kid, Tools: []string{"soccer"}, Generation: "second"})
		})
		code, body = s.do(http.MethodPost, GrantPath, cookie, grant)
		if code != http.StatusNotFound || body["code"] != "not_member" {
			t.Errorf("generation %q, a grant for a Member invited again meanwhile: %d %v", generation, code, body)
		}
		if m := s.member(kid); m.Generation != "second" || !slices.Equal(m.Tools, []string{"soccer"}) {
			t.Errorf("generation %q, the grant wrote over the new invitation: %+v", generation, m)
		}
	}

	s := newSite(t)
	cookie := s.signIn(owner)
	s.meanwhile(func() {
		_ = s.store.PutMember(ctx, store.Member{Email: "new@example.com", Tools: []string{"soccer"}, Generation: "theirs"})
	})
	code, body := s.do(http.MethodPost, AddPath, cookie, `{"email":"new@example.com","tools":["foundry"]}`)
	if code != http.StatusConflict || body["code"] != "already_member" {
		t.Errorf("an add another add beat: %d %v", code, body)
	}
	if m := s.member("new@example.com"); m.Generation != "theirs" || !slices.Equal(m.Tools, []string{"soccer"}) {
		t.Errorf("the add wrote over the other's record: %+v", m)
	}
}

// A Tool saved on the page never undoes what the Owner command changed
// between the page's read and its write. Giving or taking lobby-admin there
// meanwhile stands, and the page's Tool is saved on top of it, as both asked.
func TestAToolSaveKeepsAnOwnerCommandChangeMadeMeanwhile(t *testing.T) {
	ctx := context.Background()
	const deputy = "deputy@example.com"
	for _, c := range []struct {
		name        string
		held, owner []string
		want        []string
	}{
		{"given meanwhile", []string{"minecraft"}, []string{"minecraft", Grant}, []string{"foundry", "minecraft", Grant}},
		{"taken meanwhile", []string{"soccer", Grant}, []string{"soccer"}, []string{"foundry", "soccer"}},
	} {
		s := newSite(t)
		cookie := s.signIn(owner)
		_ = s.store.PutMember(ctx, store.Member{Email: deputy, Tools: c.held, Generation: "first"})
		s.meanwhile(func() {
			// What `site member add` does: read, then write over what it read.
			read := s.member(deputy)
			changed := read
			changed.Tools = c.owner
			if err := s.store.ReplaceMember(ctx, read, changed); err != nil {
				t.Fatalf("%s: the Owner command's write: %v", c.name, err)
			}
		})
		code, body := s.do(http.MethodPost, GrantPath, cookie, `{"email":"deputy@example.com","tool":"foundry","granted":true}`)
		if code != http.StatusOK {
			t.Fatalf("%s: grant: %d %v", c.name, code, body)
		}
		if got := s.member(deputy).Tools; !slices.Equal(got, c.want) {
			t.Errorf("%s: stored %v, want %v", c.name, got, c.want)
		}
		if tools, _ := listed(body, deputy)["tools"].([]any); len(tools) != len(c.want) {
			t.Errorf("%s: the answer's list has %v, want what the table has, %v", c.name, tools, c.want)
		}
	}
}

// A Tool save that loses to another writer twice in a row writes nothing and
// says the change couldn't be made, so the page reads the list again.
func TestAToolSaveThatKeepsLosingWritesNothing(t *testing.T) {
	ctx := context.Background()
	s := newSite(t)
	cookie := s.signIn(owner)
	writes := 0
	var other func()
	other = func() {
		writes++
		read := s.member(kid)
		changed := read
		changed.Tools = append(slices.Clone(read.Tools), []string{"wish", "soccer"}[writes-1])
		_ = s.store.ReplaceMember(ctx, read, changed)
		if writes < 2 {
			s.later.then = other
		}
	}
	s.meanwhile(other)
	code, body := s.do(http.MethodPost, GrantPath, cookie, `{"email":"kid@example.com","tool":"foundry","granted":true}`)
	if code != http.StatusServiceUnavailable || body["code"] != "unavailable" {
		t.Fatalf("grant: %d %v", code, body)
	}
	if got := s.member(kid).Tools; !slices.Equal(got, []string{"minecraft", "wish", "soccer"}) {
		t.Errorf("stored %v, want only the other writer's changes", got)
	}
}

// Removing a Member deletes their record, their calendar and their Sign-in
// sessions. Nobody removes themselves.
func TestRemoveEndsTheMemberAndTheirSessions(t *testing.T) {
	s := newSite(t)
	cookie := s.signIn(owner)
	kidCookie := s.signIn(kid)
	ctx := context.Background()
	_ = s.store.PutSoccer(ctx, store.Soccer{Email: kid, Secret: "s1"})
	_ = s.store.PutSoccerLink(ctx, "s1", kid)

	code, body := s.do(http.MethodPost, RemovePath, cookie, `{"email":"kid@example.com"}`)
	if code != http.StatusOK || listed(body, kid) != nil {
		t.Fatalf("remove: %d %v", code, body)
	}
	if _, err := s.store.GetMember(ctx, kid); err == nil {
		t.Error("the record stayed")
	}
	if _, err := s.store.GetSession(ctx, kidCookie.Value); err == nil {
		t.Error("their session stayed")
	}
	if _, err := s.store.SoccerLink(ctx, "s1"); err == nil {
		t.Error("their Member link still works")
	}

	code, body = s.do(http.MethodPost, RemovePath, cookie, `{"email":"Owner@Example.com"}`)
	if code != http.StatusConflict || body["code"] != "self" {
		t.Errorf("removing yourself: %d %v", code, body)
	}
	code, body = s.do(http.MethodPost, RemovePath, cookie, `{"email":"kid@example.com"}`)
	if code != http.StatusNotFound || body["code"] != "not_member" {
		t.Errorf("removing someone who isn't a Member: %d %v", code, body)
	}
	if strings.Contains(s.log.String(), kid) {
		t.Errorf("the log names a Member: %s", s.log.String())
	}
}

// Removing a Member who holds Lobby Admin would end their Lobby Admin with
// their membership, so only the Owner command does it: the page's route
// refuses, and their record and Sign-in sessions stay. The list already
// shows the asker who holds it, so the refusal says nothing more.
func TestRemovingALobbyAdminIsTheOwnerCommands(t *testing.T) {
	s := newSite(t)
	cookie := s.signIn(owner)
	ctx := context.Background()
	const deputy = "deputy@example.com"
	if err := s.store.PutMember(ctx, store.Member{Email: deputy, Tools: []string{"soccer", Grant}, Generation: "first"}); err != nil {
		t.Fatal(err)
	}
	deputyCookie := s.signIn(deputy)

	code, body := s.do(http.MethodPost, RemovePath, cookie, `{"email":"Deputy@example.com"}`)
	if code != http.StatusForbidden || body["code"] != "owner_command" {
		t.Fatalf("removing a Lobby Admin: %d %v, want 403 owner_command", code, body)
	}
	if m := s.member(deputy); !slices.Equal(m.Tools, []string{"soccer", Grant}) || m.Generation != "first" {
		t.Errorf("their record after the refusal: %+v", m)
	}
	if _, err := s.store.GetSession(ctx, deputyCookie.Value); err != nil {
		t.Errorf("their Sign-in session after the refusal: %v", err)
	}
	if strings.Contains(s.log.String(), "member removed") {
		t.Errorf("a refused removal logged one:\n%s", s.log.String())
	}

	// A removal the Owner command began and that stopped part way is the
	// Owner command's to finish too: the page lists them still, with no
	// Remove, and the route refuses it the same way.
	s.store.FailCleanup(errors.New("the table stopped answering"))
	if err := Remove(ctx, s.store, deputy); err == nil {
		t.Fatal("the test's removal finished")
	}
	s.store.FailCleanup(nil)
	code, body = s.do(http.MethodPost, RemovePath, cookie, `{"email":"deputy@example.com"}`)
	if code != http.StatusForbidden || body["code"] != "owner_command" {
		t.Fatalf("finishing a Lobby Admin's removal on the page: %d %v, want 403 owner_command", code, body)
	}
	if _, err := s.store.GetMember(ctx, deputy); !errors.Is(err, store.ErrRemoving) {
		t.Fatalf("after the refusal: %v, want still being removed", err)
	}
	if err := Remove(ctx, s.store, deputy); err != nil {
		t.Fatalf("the Owner command finishing it: %v", err)
	}
	if _, err := s.store.GetMember(ctx, deputy); !errors.Is(err, store.ErrNotFound) || errors.Is(err, store.ErrRemoving) {
		t.Errorf("after the Owner command finished it: %v, want gone", err)
	}
}

// The refusal holds at the instant of the removal's mark, not only at the
// route's read: a Member the Owner command gives Lobby Admin between the two
// is refused the same way, and their record, Sign-in sessions and calendar
// are as they were.
func TestARemovalNeverTakesALobbyAdminGivenMeanwhile(t *testing.T) {
	s := newSite(t)
	cookie := s.signIn(owner)
	kidCookie := s.signIn(kid)
	ctx := context.Background()
	_ = s.store.PutSoccer(ctx, store.Soccer{Email: kid, Secret: "s1"})
	_ = s.store.PutSoccerLink(ctx, "s1", kid)
	s.meanwhile(func() {
		// What `site member add kid@example.com minecraft lobby-admin` does.
		read := s.member(kid)
		given := read
		given.Tools = []string{"minecraft", Grant}
		if err := s.store.ReplaceMember(ctx, read, given); err != nil {
			t.Fatalf("the Owner command's write: %v", err)
		}
	})

	code, body := s.do(http.MethodPost, RemovePath, cookie, `{"email":"kid@example.com"}`)
	if code != http.StatusForbidden || body["code"] != "owner_command" {
		t.Fatalf("removing a Member given Lobby Admin meanwhile: %d %v, want 403 owner_command", code, body)
	}
	if m := s.member(kid); !slices.Equal(m.Tools, []string{"minecraft", Grant}) {
		t.Errorf("their record after the refusal: %+v", m)
	}
	if _, err := s.store.GetSession(ctx, kidCookie.Value); err != nil {
		t.Errorf("their Sign-in session after the refusal: %v", err)
	}
	if email, err := s.store.SoccerLink(ctx, "s1"); err != nil || email != kid {
		t.Errorf("their Member link after the refusal: %q, %v", email, err)
	}
	if strings.Contains(s.log.String(), "member removed") {
		t.Errorf("a refused removal logged one:\n%s", s.log.String())
	}
}

// A removal whose mark couldn't be made changed nothing: the route answers
// that the change couldn't be made, and the Member keeps their record and
// their Sign-in sessions. Their access was never taken, so ending their
// sessions would only sign them out, and here would sign out a Member who
// holds Lobby Admin, whom the mark would have refused.
func TestARemovalWhoseMarkFailedSignsNobodyOut(t *testing.T) {
	s := newSite(t)
	cookie := s.signIn(owner)
	ctx := context.Background()
	const deputy = "deputy@example.com"
	if err := s.store.PutMember(ctx, store.Member{Email: deputy, Tools: []string{"soccer", Grant}, Generation: "first"}); err != nil {
		t.Fatal(err)
	}
	deputyCookie := s.signIn(deputy)
	kidCookie := s.signIn(kid)

	s.store.FailMark(errors.New("the table is throttling"))
	for _, who := range []struct {
		email  string
		cookie *http.Cookie
	}{{deputy, deputyCookie}, {kid, kidCookie}} {
		code, body := s.do(http.MethodPost, RemovePath, cookie, `{"email":"`+who.email+`"}`)
		if code != http.StatusServiceUnavailable || body["code"] != "unavailable" {
			t.Fatalf("removing %s when the mark fails: %d %v, want 503 unavailable", who.email, code, body)
		}
		if _, err := s.store.GetSession(ctx, who.cookie.Value); err != nil {
			t.Errorf("%s's Sign-in session after a removal whose mark failed: %v", who.email, err)
		}
		if _, err := s.store.GetMember(ctx, who.email); err != nil {
			t.Errorf("%s's record after a removal whose mark failed: %v, want as it was", who.email, err)
		}
	}
	if err := Remove(ctx, s.store, kid); !errors.Is(err, store.ErrMarkUnconfirmed) {
		t.Errorf("the Owner command's removal when the mark fails: %v, want ErrMarkUnconfirmed", err)
	} else if strings.Contains(err.Error(), "not marked") {
		// DynamoDB can make the mark and still answer with a failure.
		t.Errorf("the Owner command's error claims the record is not marked: %v", err)
	}
	if _, err := s.store.GetSession(ctx, kidCookie.Value); err != nil {
		t.Errorf("the Owner command's removal whose mark failed ended a session: %v", err)
	}
}

// A removal that fails once the Member's record is marked answers that the
// change couldn't be made, and leaves the Member on the list, as the one
// being removed, with no access: their Sign-in sessions are ended, they can't
// start another, and one left behind is not their device. Until Remove
// goes through, the address can't be added again and a grant changes
// nothing, so nothing takes the mark off. Pressing Remove again finishes it:
// the record and what was left of their calendar go, and the address added
// after that is a new Member with none of it.
func TestARemovalThatFailedPartWayIsFinishedByRemovingAgain(t *testing.T) {
	s := newSite(t)
	cookie := s.signIn(owner)
	kidCookie := s.signIn(kid)
	ctx := context.Background()
	_ = s.store.PutSoccer(ctx, store.Soccer{Email: kid, Secret: "s1"})
	_ = s.store.PutSoccerLink(ctx, "s1", kid)
	_ = s.store.PutGoogle(ctx, store.Google{Email: kid, Token: "sealed", ConnectionID: "google-1"})

	s.store.FailCleanup(errors.New("the table stopped answering"))
	code, body := s.do(http.MethodPost, RemovePath, cookie, `{"email":"kid@example.com"}`)
	if code != http.StatusServiceUnavailable || body["code"] != "unavailable" {
		t.Fatalf("a removal whose cleanup fails: %d %v", code, body)
	}
	code, body = s.do(http.MethodGet, ListPath, cookie, "")
	if code != http.StatusOK || listed(body, kid)["removing"] != true {
		t.Fatalf("the list after the failed removal: %d %v", code, body)
	}
	if said, has := listed(body, owner)["removing"]; has {
		t.Errorf("the list says removing %v of a Member who is not", said)
	}
	if _, err := s.store.GetSession(ctx, kidCookie.Value); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("their Sign-in session stayed: %v", err)
	}
	if _, err := s.sessions.Start(ctx, httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/signin", nil), kid); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("a new Sign-in session for a Member being removed: %v", err)
	}
	if sessions, _ := s.store.ListSessions(ctx); len(sessions) != 1 || sessions[0].Email != owner {
		t.Errorf("the Sign-in sessions kept: %+v", sessions)
	}
	// A session of theirs that the removal could not end.
	_ = s.store.PutSession(ctx, store.Session{ID: "left", Email: kid, ExpiresAt: time.Now().Add(session.Lifetime)})
	_, body = s.do(http.MethodGet, ListPath, cookie, "")
	if k := listed(body, kid); k["devices"] != float64(0) || k["last_here"] != nil {
		t.Errorf("a Member being removed, with a session left behind: %v", k)
	}

	code, body = s.do(http.MethodPost, AddPath, cookie, `{"email":"kid@example.com","tools":["soccer"]}`)
	if code != http.StatusConflict || body["code"] != "already_member" {
		t.Errorf("adding the address meanwhile: %d %v", code, body)
	}
	code, body = s.do(http.MethodPost, GrantPath, cookie, `{"email":"kid@example.com","tool":"soccer","granted":true}`)
	if code != http.StatusNotFound || body["code"] != "not_member" {
		t.Errorf("a grant meanwhile: %d %v", code, body)
	}
	if _, err := s.store.GetMember(ctx, kid); !errors.Is(err, store.ErrRemoving) {
		t.Fatalf("the add or the grant took the mark off: %v", err)
	}
	if g, err := s.store.GetGoogle(ctx, kid); err != nil || g.ConnectionID != "google-1" {
		t.Fatalf("the test's failed removal deleted the Google connection: %+v, %v", g, err)
	}

	s.store.FailCleanup(nil)
	code, body = s.do(http.MethodPost, RemovePath, cookie, `{"email":"kid@example.com"}`)
	if code != http.StatusOK || listed(body, kid) != nil {
		t.Fatalf("removing again: %d %v", code, body)
	}
	code, body = s.do(http.MethodPost, AddPath, cookie, `{"email":"kid@example.com","tools":["soccer"]}`)
	if code != http.StatusOK || listed(body, kid) == nil {
		t.Fatalf("adding the address once the removal finished: %d %v", code, body)
	}
	if _, err := s.store.GetGoogle(ctx, kid); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("the new Member has the old one's Google connection: %v", err)
	}
	if _, err := s.store.SoccerLink(ctx, "s1"); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("the old Member link still works: %v", err)
	}
	if _, err := s.store.GetSoccer(ctx, kid); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("the new Member has the old one's calendar: %v", err)
	}
	if strings.Contains(s.log.String(), kid) {
		t.Errorf("the log names a Member: %s", s.log.String())
	}
}

// noSessions is a store whose Sign-in sessions can't be listed.
type noSessions struct{ store.Store }

func (noSessions) ListSessions(context.Context) ([]store.Session, error) {
	return nil, errors.New("scan failed")
}

// A removal whose Sign-in sessions can't be ended still removes the Member,
// so they can't sign in again, and the session left behind grants nothing.
// Before #134 the sessions went first, and a failure there left the Member
// with full access.
func TestRemoveEndsAccessWhenTheirSessionsCanNotBeEnded(t *testing.T) {
	s := newSite(t)
	cookie := s.signIn(owner)
	kidCookie := s.signIn(kid)
	h := &web.Handler{Store: s.store, Sessions: s.sessions, Log: slog.New(slog.NewTextHandler(s.log, nil))}
	r := chi.NewRouter()
	(&Tool{Store: noSessions{s.store}, Check: h.Member, Log: slog.New(slog.NewTextHandler(s.log, nil))}).Routes(r)
	s.handler = r

	code, body := s.do(http.MethodPost, RemovePath, cookie, `{"email":"kid@example.com"}`)
	if code != http.StatusServiceUnavailable || body["code"] != "unavailable" {
		t.Fatalf("remove: %d %v", code, body)
	}
	ctx := context.Background()
	if _, err := s.store.GetMember(ctx, kid); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("the Member after the removal: %v, want ErrNotFound", err)
	}
	if _, err := s.sessions.Start(ctx, httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/signin", nil), kid); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("a new Sign-in session for the removed Member: %v", err)
	}
	req := httptest.NewRequest(http.MethodGet, ListPath, nil)
	req.AddCookie(kidCookie)
	if email, _, err := h.Member(httptest.NewRecorder(), req); err != nil || email != "" {
		t.Errorf("their old Sign-in session: %q, %v, want a Visitor", email, err)
	}
	if err := Remove(ctx, noSessions{s.store}, kid); err == nil {
		t.Error("Remove kept quiet about the sessions it couldn't end")
	}
}

// Sign out everywhere ends every one of a Member's sessions and keeps their
// record; for the person asking, it keeps the browser they asked from.
func TestSignOutEndsSessionsButTheOneAsking(t *testing.T) {
	s := newSite(t)
	cookie := s.signIn(owner)
	otherOwner := s.signIn(owner)
	kidA, kidB := s.signIn(kid), s.signIn(kid)
	ctx := context.Background()

	code, body := s.do(http.MethodPost, SignOutPath, cookie, `{"email":"kid@example.com"}`)
	if code != http.StatusOK || listed(body, kid)["devices"] != float64(0) {
		t.Fatalf("sign out: %d %v", code, body)
	}
	for _, c := range []*http.Cookie{kidA, kidB} {
		if _, err := s.store.GetSession(ctx, c.Value); err == nil {
			t.Error("a session stayed")
		}
	}
	if !slices.Equal(s.member(kid).Tools, []string{"minecraft"}) {
		t.Error("signing out changed the record")
	}

	code, body = s.do(http.MethodPost, SignOutPath, cookie, `{"email":"owner@example.com"}`)
	if code != http.StatusOK || listed(body, owner)["devices"] != float64(1) {
		t.Fatalf("sign out your other browsers: %d %v", code, body)
	}
	if _, err := s.store.GetSession(ctx, cookie.Value); err != nil {
		t.Error("the browser asking was signed out")
	}
	if _, err := s.store.GetSession(ctx, otherOwner.Value); err == nil {
		t.Error("your other browser stayed signed in")
	}
}
