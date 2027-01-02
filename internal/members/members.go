// Package members is Lobby Admin, the Owner's screen at /lobby/admin for the
// Members and the Tools each may use (ADR 0004, ADR 0013). It changes the
// same Member records as `site member`, in the environment's own table, and
// it needs the lobby-admin grant.
//
//	GET  /api/lobby/members           every Member, with when each was last here
//	POST /api/lobby/members/add       {"email": ..., "tools": [...]}
//	POST /api/lobby/members/remove    {"email": ...}
//	POST /api/lobby/members/grant     {"email": ..., "tool": ..., "granted": true|false}
//	POST /api/lobby/members/sign-out  {"email": ...}
//	POST /api/lobby/members/invite    {"email": ...}
//	GET  /api/lobby/status            the Site card: this environment, its
//	                                  version and each Tool's backend
//	                                  (status.go)
//
// Every answer to a Members route that succeeds is the whole list as the
// table now has it, so the page shows what was stored rather than what was
// asked. An add also emails the new Member their invite where the site
// sends email (ADR 0014), the invite route emails it again, and both answers
// say whether it went. No route
// gives or takes lobby-admin, or removes a Member who holds it: only the
// Owner command does (ADR 0013). An admin Tool brings the Tool it runs, which
// can't be taken while the admin Tool is held (tools.WithIncluded, #356).
// Nothing here logs a Member's address.
package members

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/CraigDevJohnson/the-lobby/internal/invite"
	"github.com/CraigDevJohnson/the-lobby/internal/session"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
	"github.com/CraigDevJohnson/the-lobby/internal/tools"
)

// Grant is Lobby Admin's own grant. Only the Owner command gives or takes
// it; the page's routes refuse to (ownerCommand).
const Grant = "lobby-admin"

// Grants are the Tools a Member record may hold, in display order.
var Grants = func() []string {
	ids := make([]string, len(tools.All))
	for i, tool := range tools.All {
		ids[i] = tool.ID
	}
	return ids
}()

// The routes. ListPath answers GET; the rest are changes.
const (
	ListPath    = "/api/lobby/members"
	AddPath     = "/api/lobby/members/add"
	RemovePath  = "/api/lobby/members/remove"
	GrantPath   = "/api/lobby/members/grant"
	SignOutPath = "/api/lobby/members/sign-out"
	InvitePath  = "/api/lobby/members/invite"
)

// maxBody bounds a change's body; the largest is an add naming every Tool.
const maxBody = 4 << 10

// Tool serves Lobby Admin's routes.
type Tool struct {
	Store store.Store
	// Check says who is asking: the Member's email and grants, an empty
	// email for a Visitor, or an error when access couldn't be checked
	// (web.Handler.Member).
	Check func(w http.ResponseWriter, r *http.Request) (email string, tools []string, err error)
	Log   *slog.Logger
	// Now is the clock; nil means time.Now.
	Now func() time.Time
	// The Site card's facts: SITE_ENV, whether GOOGLE_PARAMETERS is set,
	// which decides whether Add to Google Calendar and Add to iCloud
	// Calendar are offered, and each Tool's backend in the order the page
	// lists them.
	Environment string
	Calendars   bool
	Backends    []Backend
	// Invite sends a Member their invite email (internal/invite). Nil
	// sends none, as on a developer's computer or before SMTP_PARAMETERS is
	// set.
	Invite func(ctx context.Context, e invite.Email) error
	// BaseURL is the site's own address for the invite (SITE_BASE_URL).
	BaseURL string
	// Worlds reads the Minecraft worlds' addresses for the invite of a
	// Member with the Launcher's grant. Nil, or an error, links the email
	// to the Launcher instead.
	Worlds func(ctx context.Context) ([]invite.World, error)
}

func (t *Tool) Routes(r chi.Router) {
	r.Get(ListPath, t.list)
	r.Post(AddPath, t.add)
	r.Post(RemovePath, t.remove)
	r.Post(GrantPath, t.grant)
	r.Post(SignOutPath, t.signOut)
	r.Post(InvitePath, t.inviteAgain)
	r.Get(StatusPath, t.status)
}

func (t *Tool) now() time.Time {
	if t.Now != nil {
		return t.Now()
	}
	return time.Now()
}

// Listed is one Member as the page shows them. LastHere is when one of their
// Sign-in sessions was last renewed, which happens at most once a day, so it
// is right to the day; empty when they aren't signed in anywhere. Devices
// counts the browsers they're signed in on. Removing says that their removal
// stopped part way: they can't sign in, no device of theirs counts, and
// removing them again finishes it. It is left out for everyone else.
type Listed struct {
	Email    string   `json:"email"`
	Tools    []string `json:"tools"`
	AddedAt  string   `json:"added_at,omitempty"`
	LastHere string   `json:"last_here,omitempty"`
	Devices  int      `json:"devices"`
	Removing bool     `json:"removing,omitempty"`
}

// List is every answer that succeeds: who is asking, so the page can mark
// them and keep them from locking themselves out, and every Member, A to Z.
// SendsEmail is whether the site can email an invite, so the page offers to
// only where it can. The answer to an add, or to an invite sent again, also
// says whether the email went: "sent" or "failed", left out where the site
// sends no email.
type List struct {
	You        string   `json:"you"`
	Members    []Listed `json:"members"`
	SendsEmail bool     `json:"sends_email"`
	Invite     string   `json:"invite,omitempty"`
}

func (t *Tool) list(w http.ResponseWriter, r *http.Request) {
	you, ok := t.allow(w, r)
	if !ok {
		return
	}
	t.answer(w, r.Context(), you, "")
}

// answer writes the list as the table has it now, with how an invite email
// this request sent went.
func (t *Tool) answer(w http.ResponseWriter, ctx context.Context, you, invited string) {
	members, err := t.Store.ListMembers(ctx)
	if err != nil {
		t.Log.Error("lobby admin: list members", "err", err)
		writeError(w, http.StatusServiceUnavailable, "unavailable", "the Members couldn't be read")
		return
	}
	sessions, err := t.Store.ListSessions(ctx)
	if err != nil {
		t.Log.Error("lobby admin: list sessions", "err", err)
		writeError(w, http.StatusServiceUnavailable, "unavailable", "the Members couldn't be read")
		return
	}
	list := listOf(you, members, sessions, t.now())
	list.SendsEmail = t.Invite != nil
	list.Invite = invited
	writeJSON(w, http.StatusOK, list)
}

// listOf joins the Members to their live Sign-in sessions. A session counts
// only for the invitation it began under, its address and its generation
// both, as the access check has it (web.Handler): one left from before the
// address was removed and added again is not the new Member's device. Nor does
// any session of a Member who is being removed count, since none lets them in.
// A session's ID never leaves here.
func listOf(you string, members []store.Member, sessions []store.Session, now time.Time) List {
	type invitation struct{ email, generation string }
	type seen struct {
		last    time.Time
		devices int
	}
	by := map[invitation]seen{}
	for _, s := range sessions {
		if !s.ExpiresAt.After(now) {
			continue
		}
		of := invitation{store.NormalizeEmail(s.Email), s.MemberGeneration}
		last := LastUsed(s, now)
		b := by[of]
		b.devices++
		if last.After(b.last) {
			b.last = last
		}
		by[of] = b
	}
	out := List{You: you, Members: make([]Listed, 0, len(members))}
	for _, m := range members {
		email := store.NormalizeEmail(m.Email)
		l := Listed{Email: email, Tools: ordered(m.Tools), Removing: m.Removing}
		if !m.AddedAt.IsZero() {
			l.AddedAt = m.AddedAt.UTC().Format(time.RFC3339)
		}
		if b, ok := by[invitation{email, m.Generation}]; ok && !m.Removing {
			l.LastHere = b.last.UTC().Format(time.RFC3339)
			l.Devices = b.devices
		}
		out.Members = append(out.Members, l)
	}
	sort.Slice(out.Members, func(i, j int) bool { return out.Members[i].Email < out.Members[j].Email })
	return out
}

// LastUsed is when a Sign-in session was last used, right to the day. A
// session's expiry is pushed a whole Lifetime ahead each time it is renewed,
// so the Lifetime before it is when it was last used.
func LastUsed(s store.Session, now time.Time) time.Time {
	last := s.ExpiresAt.Add(-session.Lifetime)
	if last.After(now) {
		last = now
	}
	return last
}

// ordered puts a Member's grants in the page's order, any the site no longer
// knows last, without duplicates. It never drops one: a grant the page has
// no box for stays on the record.
func ordered(tools []string) []string {
	out := []string{}
	for _, g := range Grants {
		if slices.Contains(tools, g) {
			out = append(out, g)
		}
	}
	for _, g := range tools {
		if !slices.Contains(out, g) {
			out = append(out, g)
		}
	}
	return out
}

// saved is what a record is given for ids: they and the Tools that come with
// them, in the page's order.
func saved(ids []string) []string { return ordered(tools.WithIncluded(ids)) }

// POST /api/lobby/members/add: a new Member with the Tools ticked, and the
// Tools that come with those. An
// address that already has a record is refused, so an add never quietly
// replaces someone's Tools, and so is one whose removal has not finished,
// until Remove has been pressed again and gone through. Once the record is
// saved the new Member is emailed their invite; the add stands whether or
// not the email goes.
func (t *Tool) add(w http.ResponseWriter, r *http.Request) {
	you, ok := t.change(w, r)
	if !ok {
		return
	}
	var body struct {
		Email *string  `json:"email"`
		Tools []string `json:"tools"`
	}
	if !decode(w, r, &body) || body.Email == nil {
		writeError(w, http.StatusBadRequest, "bad_request", "send the address and the Cabinets")
		return
	}
	email, valid := address(*body.Email)
	if !valid {
		writeError(w, http.StatusBadRequest, "invalid_email", "that isn't an email address")
		return
	}
	tools := []string{}
	for _, g := range body.Tools {
		if !slices.Contains(Grants, g) {
			writeError(w, http.StatusBadRequest, "unknown_tool", "that isn't one of the site's Cabinets")
			return
		}
		if !slices.Contains(tools, g) {
			tools = append(tools, g)
		}
	}
	if slices.Contains(tools, Grant) {
		ownerCommand(w)
		return
	}
	ctx := r.Context()
	switch _, err := t.Store.GetMember(ctx, email); {
	case err == nil:
		writeError(w, http.StatusConflict, "already_member", "that address is already a Member")
		return
	case !errors.Is(err, store.ErrNotFound):
		t.unavailable(w, "add", err)
		return
	}
	granted := saved(tools)
	member, err := store.NewMember(email, granted, t.now().UTC())
	if err != nil {
		t.unavailable(w, "add", err)
		return
	}
	switch err := t.Store.CreateMember(ctx, member); {
	case errors.Is(err, store.ErrConflict):
		// Someone else added the address after the check above.
		writeError(w, http.StatusConflict, "already_member", "that address is already a Member")
		return
	case err != nil:
		t.unavailable(w, "add", err)
		return
	}
	t.Log.Info("lobby admin: member added", "tools", strings.Join(granted, ","))
	t.answer(w, ctx, you, t.sendInvite(ctx, email, granted))
}

// sendInvite emails a Member their invite and says how it went: "sent",
// "failed", or "" where the site sends no email. A Member with the
// Launcher's grant gets the worlds' addresses when the backend can give
// them, and a link to the Launcher when it can't. A failed send is logged
// by its stage and the server's reply code (invite.Error), which never
// carry the address.
func (t *Tool) sendInvite(ctx context.Context, email string, tools []string) string {
	if t.Invite == nil {
		return ""
	}
	var worlds []invite.World
	if t.Worlds != nil && slices.Contains(tools, "minecraft") {
		var err error
		if worlds, err = t.Worlds(ctx); err != nil {
			t.Log.Warn("lobby admin: the invite links to the Minecraft Launcher, whose worlds couldn't be read", "err", err)
		}
	}
	if err := t.Invite(ctx, invite.New(t.BaseURL, email, tools, worlds)); err != nil {
		t.Log.Error("lobby admin: invite email not sent", "err", err)
		return "failed"
	}
	t.Log.Info("lobby admin: invite email sent")
	return "sent"
}

// POST /api/lobby/members/invite: the Member's invite email again, listing
// the Tools they hold now. It changes nothing and has no limit of its own,
// since only someone with lobby-admin can ask (ADR 0014). A Member being
// removed can't sign in, so they are answered as not a Member.
func (t *Tool) inviteAgain(w http.ResponseWriter, r *http.Request) {
	you, ok := t.change(w, r)
	if !ok {
		return
	}
	email, ok := t.named(w, r)
	if !ok {
		return
	}
	if t.Invite == nil {
		writeError(w, http.StatusConflict, "no_email", "this site sends no email")
		return
	}
	ctx := r.Context()
	m, err := t.Store.GetMember(ctx, email)
	switch {
	case errors.Is(err, store.ErrNotFound):
		writeError(w, http.StatusNotFound, "not_member", "that address isn't a Member")
		return
	case err != nil:
		t.unavailable(w, "invite again", err)
		return
	}
	t.answer(w, ctx, you, t.sendInvite(ctx, email, m.Tools))
}

// POST /api/lobby/members/remove: the Member record goes, with their Let's
// Plan Soccer calendar, calendar access and personal wish list
// (store.DeleteMember), and so do their Sign-in sessions (Remove). A Member
// whose removal stopped after the mark, before their record was deleted, is
// still on the list, without access, and is removed here again. Nobody
// removes themselves here, and nobody removes a Member who holds
// lobby-admin, which would take it from them, nor finishes such a removal
// the Owner command began: only the Owner command does (ADR 0013). The
// removal's mark refuses them, so one given lobby-admin after the read here
// is refused too, with nothing removed and no session ended. The list shows
// the asker who holds it, so the refusal tells them nothing more.
func (t *Tool) remove(w http.ResponseWriter, r *http.Request) {
	you, ok := t.change(w, r)
	if !ok {
		return
	}
	email, ok := t.named(w, r)
	if !ok {
		return
	}
	if email == you {
		writeError(w, http.StatusConflict, "self", "you can't remove yourself")
		return
	}
	ctx := r.Context()
	if !t.exists(w, ctx, "remove", email) {
		return
	}
	switch err := Remove(ctx, t.Store, email, Grant); {
	case errors.Is(err, store.ErrConflict):
		ownerCommand(w)
		return
	case err != nil:
		t.unavailable(w, "remove", err)
		return
	}
	t.Log.Info("lobby admin: member removed")
	t.answer(w, ctx, you, "")
}

// POST /api/lobby/members/grant: one Tool on or off for one Member. The
// record is read and written whole, so their other grants and the day they
// were added stay as they were, and written only over the record that was
// read (store.ReplaceMember). When another writer, such as the Owner command
// giving or taking lobby-admin, changed their Tools in between, the record is
// read again and the one Tool changed on what it now holds, once: the two
// changes touch different Tools, so both stand. Nobody gives or takes
// lobby-admin here, their own included. Giving an admin Tool also gives the
// Tool that comes with it. That Tool can't be taken while the admin Tool is
// held, and stays when the admin Tool is taken, since the record doesn't say
// why it was given (#356).
func (t *Tool) grant(w http.ResponseWriter, r *http.Request) {
	you, ok := t.change(w, r)
	if !ok {
		return
	}
	var body struct {
		Email   *string `json:"email"`
		Tool    *string `json:"tool"`
		Granted *bool   `json:"granted"`
	}
	if !decode(w, r, &body) || body.Email == nil || body.Tool == nil || body.Granted == nil {
		writeError(w, http.StatusBadRequest, "bad_request", "send the address, the Cabinet and whether access is granted")
		return
	}
	email := store.NormalizeEmail(*body.Email)
	tool := *body.Tool
	if !slices.Contains(Grants, tool) {
		writeError(w, http.StatusBadRequest, "unknown_tool", "that isn't one of the site's Cabinets")
		return
	}
	if tool == Grant {
		ownerCommand(w)
		return
	}
	ctx := r.Context()
	read, err := t.Store.GetMember(ctx, email)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_member", "that address isn't a Member")
		return
	}
	if err != nil {
		t.unavailable(w, "grant", err)
		return
	}
	invitation := read.Generation
	for tries := 1; ; tries++ {
		// Asked of each read, so an admin Tool given meanwhile counts.
		if !*body.Granted && tools.IncludedBy(tool, read.Tools) {
			writeError(w, http.StatusConflict, "included", "that Cabinet comes with their admin access. Take that away first")
			return
		}
		m := read
		m.Tools = slices.DeleteFunc(slices.Clone(read.Tools), func(g string) bool { return g == tool })
		if *body.Granted {
			m.Tools = append(m.Tools, tool)
		}
		m.Tools = saved(m.Tools)
		err := t.Store.ReplaceMember(ctx, read, m)
		if err == nil {
			break
		}
		if !errors.Is(err, store.ErrConflict) {
			t.unavailable(w, "grant", err)
			return
		}
		read, err = t.Store.GetMember(ctx, email)
		switch {
		case errors.Is(err, store.ErrNotFound), err == nil && read.Generation != invitation:
			// The Member read above was removed since, or removed and
			// invited again. Either way the Member this change was for is
			// gone, and writing it would bring them back or replace the new
			// invitation.
			writeError(w, http.StatusNotFound, "not_member", "that address isn't a Member")
			return
		case err != nil:
			t.unavailable(w, "grant", err)
			return
		case tries == 2:
			t.unavailable(w, "grant", errors.New("their access changed again while this ran"))
			return
		}
	}
	t.Log.Info("lobby admin: grant changed", "tool", tool, "granted", *body.Granted)
	t.answer(w, ctx, you, "")
}

// POST /api/lobby/members/sign-out: ends the Member's Sign-in sessions on
// every browser, except, for the person asking, the one they're asking
// from. Their record stays, so they can sign in again.
func (t *Tool) signOut(w http.ResponseWriter, r *http.Request) {
	you, ok := t.change(w, r)
	if !ok {
		return
	}
	email, ok := t.named(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	if !t.exists(w, ctx, "sign out", email) {
		return
	}
	keep := ""
	if email == you {
		if c, err := r.Cookie(session.CookieName); err == nil {
			keep = c.Value
		}
	}
	n, err := EndSessions(ctx, t.Store, email, keep)
	if err != nil {
		t.unavailable(w, "sign out", err)
		return
	}
	t.Log.Info("lobby admin: member signed out", "sessions", n)
	t.answer(w, ctx, you, "")
}

// Remove deletes a Member's record and calendar data, then ends their
// Sign-in sessions. Both Owner entry points use it. store.DeleteMember marks
// the record before anything else, which ends their access at once, so when
// it stops after the mark the Member is still listed, without access, and
// running Remove again finishes the removal. The sessions are ended even
// when DeleteMember fails after the mark. When ending them fails, any left
// behind grant nothing: a session counts only while its Member's record is
// there, not marked, and of the generation it began under (web.Handler). A
// Member who holds a grant in unless is left as they are, sessions and all,
// and the answer is store.ErrConflict. So is a Member whose mark's request
// failed, and the answer is store.ErrMarkUnconfirmed: they may still have
// access, and ending their sessions would then only sign them out. If the
// mark was made after all, their sessions grant nothing while it stands.
func Remove(ctx context.Context, st store.Store, email string, unless ...string) error {
	err := st.DeleteMember(ctx, email, unless...)
	if errors.Is(err, store.ErrConflict) || errors.Is(err, store.ErrMarkUnconfirmed) {
		return err
	}
	_, ended := EndSessions(ctx, st, email, "")
	return errors.Join(err, ended)
}

// EndSessions deletes email's Sign-in sessions but keep, the ID of the one
// to leave alone or empty for none, and says how many it deleted.
func EndSessions(ctx context.Context, st store.Store, email, keep string) (int, error) {
	email = store.NormalizeEmail(email)
	sessions, err := st.ListSessions(ctx)
	if err != nil {
		return 0, err
	}
	n := 0
	for _, s := range sessions {
		if store.NormalizeEmail(s.Email) != email || (keep != "" && s.ID == keep) {
			continue
		}
		if err := st.DeleteSession(ctx, s.ID); err != nil && !errors.Is(err, store.ErrNotFound) {
			return n, err
		}
		n++
	}
	return n, nil
}

// exists answers the request itself unless email has a Member record, one
// being removed included: that Member is on the list too.
func (t *Tool) exists(w http.ResponseWriter, ctx context.Context, verb, email string) bool {
	_, err := t.Store.GetMember(ctx, email)
	switch {
	case err == nil, errors.Is(err, store.ErrRemoving):
		return true
	case errors.Is(err, store.ErrNotFound):
		writeError(w, http.StatusNotFound, "not_member", "that address isn't a Member")
	default:
		t.unavailable(w, verb, err)
	}
	return false
}

// named reads a body that names one Member: {"email": ...}.
func (t *Tool) named(w http.ResponseWriter, r *http.Request) (string, bool) {
	var body struct {
		Email *string `json:"email"`
	}
	if !decode(w, r, &body) || body.Email == nil {
		writeError(w, http.StatusBadRequest, "bad_request", "send the Member's address")
		return "", false
	}
	return store.NormalizeEmail(*body.Email), true
}

// ownerCommand refuses a change to lobby-admin, which only the Owner command
// makes (ADR 0013): giving it, taking it, or removing a Member who holds it.
// A grant or an add is refused before the named record is read, so the
// answer is the same whoever it names; a removal, at its mark.
func ownerCommand(w http.ResponseWriter) {
	writeError(w, http.StatusForbidden, "owner_command", "Lobby Admin is given and taken only with the Owner command")
}

func (t *Tool) unavailable(w http.ResponseWriter, verb string, err error) {
	t.Log.Error("lobby admin: "+verb, "err", err)
	writeError(w, http.StatusServiceUnavailable, "unavailable", "the change couldn't be made")
}

// change checks a change before its body is read: it must come from The
// Lobby's own pages as JSON, which another site's form can't send, and from
// someone with lobby-admin.
func (t *Tool) change(w http.ResponseWriter, r *http.Request) (string, bool) {
	w.Header().Set("Cache-Control", "no-store")
	if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" {
		writeError(w, http.StatusForbidden, "cross_site", "change Members from The Lobby")
		return "", false
	}
	if mt, _, err := mime.ParseMediaType(r.Header.Get("Content-Type")); err != nil || mt != "application/json" {
		writeError(w, http.StatusUnsupportedMediaType, "bad_request", "send JSON")
		return "", false
	}
	return t.allow(w, r)
}

// allow answers the request itself unless the person holds lobby-admin.
// Nothing about the Members is said to anyone who doesn't.
func (t *Tool) allow(w http.ResponseWriter, r *http.Request) (string, bool) {
	w.Header().Set("Cache-Control", "no-store")
	if t.Check == nil || t.Store == nil {
		t.Log.Error("lobby admin: not configured")
		writeError(w, http.StatusServiceUnavailable, "access_unavailable", "access could not be checked")
		return "", false
	}
	email, tools, err := t.Check(w, r)
	switch {
	case err != nil:
		t.Log.Error("lobby admin access check", "err", err)
		writeError(w, http.StatusServiceUnavailable, "access_unavailable", "access could not be checked")
	case email == "":
		writeError(w, http.StatusUnauthorized, "signed_out", "sign in to use Lobby Admin")
	case !slices.Contains(tools, Grant):
		writeError(w, http.StatusForbidden, "no_access", "you don't have access to Lobby Admin")
	default:
		return store.NormalizeEmail(email), true
	}
	return "", false
}

// decode reads exactly one JSON object of at most maxBody bytes into v.
func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBody))
	if err := d.Decode(v); err != nil {
		return false
	}
	_, err := d.Token()
	return err == io.EOF
}

// address is the lookup form of an email address and whether it could be
// one: a single @ with something either side, no spaces, a dot in the
// domain, and no longer than an address may be.
func address(raw string) (string, bool) {
	email := store.NormalizeEmail(raw)
	local, domain, found := strings.Cut(email, "@")
	if !found || local == "" || domain == "" || len(email) > 254 || strings.Contains(domain, "@") ||
		strings.ContainsFunc(email, func(r rune) bool { return r <= ' ' || r == 0x7f }) ||
		!strings.Contains(strings.Trim(domain, "."), ".") {
		return "", false
	}
	return email, true
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]string{"code": code, "message": message})
}
