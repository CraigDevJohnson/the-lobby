// Package recap is the "Previously on…" card of one Foundry group (ADR 0023).
// The group's writer and Foundry Admins type it, they and the group's players
// read it on the Foundry page whether or not the server is on, and the Owner
// and Foundry Admins name the group and its writer (#465). Who may do what is
// store.FoundryRecap's to say.
//
// Members with the foundry grant itself. A record that holds foundry-admin
// without it is refused:
//
//	GET  /api/foundry/recap           what this Member may read
//	GET  /api/foundry/recap/draft     the shared draft
//	PUT  /api/foundry/recap/draft     {"revision": N, "draft": {...the five parts...}}
//	POST /api/foundry/recap/publish   {"revision": N}
//	POST /api/foundry/recap/withdraw  {"revision": N}
//
// The first answers {"recap": null}, or while a card is published, for a
// player of the group or a Foundry Admin, {"recap": {"session": 11,
// "played_on": "2026-12-12", "last_decision": ..., "objective": ...,
// "open_question": ...}}. Any other Member gets the same bytes as a player
// with nothing published. "writer": true is added for whoever can write now,
// card or no card, and "admin": true beside it for a Foundry Admin. Nobody
// else gets either key.
//
// The other four are for the writer and Foundry Admins, and each answers
// {"draft": {...}, "standing": {"kind": "draft"|"published"|"withdrawn",
// "at": RFC 3339 or null}, "changed": true|false, "revision": N}. A draft's
// session is a number or null, and its other parts are "" when empty. changed
// says that a card is published and the draft differs from it. A draft is
// stored as store.NewRecapCard reads it, so the answer can differ from what
// was sent. Publish takes no card: it publishes the stored draft.
//
// The group's settings, for the Owner with the lobby-admin grant, and for a
// Foundry Admin on the Foundry page. Neither grant opens the other's route:
//
//	GET  /api/lobby/recap          who is in the group and its campaign
//	POST /api/lobby/recap          {"revision": N, "name": ..., "members": [address, ...], "writer": address or "", "campaign": name or null (optional)}
//	GET  /api/foundry/recap/group  the same, with the roster
//	POST /api/foundry/recap/group  the same change
//
// All answer {"name": ..., "members": [address, ...], "writer": address or
// "", "published": true|false, "draft": true|false, "revision": N,
// "campaign": name or null, "campaigns": [name, ...]}, with the addresses of
// current memberships alone, sorted, and the campaign names a save may pick,
// sorted. draft says that the draft holds anything. The answer never has a
// card's text, session, day or world ID, or who published it.
//
// A Foundry Admin is told of Members with foundry alone. Their answer adds
// "roster": [address, ...], all of those, sorted, and leaves anyone else out
// of members and writer. Their change can name nobody else, keeps the places
// it was not told of, and with "writer": "" keeps a writer it was not told of.
//
// Refusals, in this order: 401 signed_out, 403 no_access without the grants,
// and on a changing route 403 cross_site. Then 503 unavailable when the
// record can't be read, the same for everyone who may ask, and 403 no_access
// on a draft's route for anyone who can't write now. Then 415 or 400
// bad_request for a body that can't be read, 409 conflict when the revision
// sent is not the record's or another change got in first, and last what the
// change itself refuses: 400 {"code": "incomplete", "missing": [part, ...]}
// or 409 not_published. A group change reads its body before the record, and
// refuses an address it can't name with 404 not_member, whatever the reason.
//
// An answer with a card, a draft or a roster leaves only after the first two
// are checked a second time, once the records are read. Someone whose access
// ended while the request was on its way gets the refusal and none of it. A
// Foundry Admin's change is saved before its answer is made, so a refusal or
// a 503 there can follow a change that the next read has.
//
// A card's text leaves in the first two answers above alone. Nothing here
// logs a card's text or an address, and nothing here can reach Foundry's
// backend: a recap is only a record in the site's own table.
package recap

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"slices"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/CraigDevJohnson/the-lobby/internal/members"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

const (
	Path         = "/api/foundry/recap"
	DraftPath    = "/api/foundry/recap/draft"
	PublishPath  = "/api/foundry/recap/publish"
	WithdrawPath = "/api/foundry/recap/withdraw"

	GroupPath        = "/api/lobby/recap"
	FoundryGroupPath = "/api/foundry/recap/group"
)

// maxBody bounds a change's body. A draft's texts are cut to length only once
// they are read, so there is room for a longer paste.
const maxBody = 32 << 10

// Campaigns gives the group's routes the plain campaign choices for a request
// without giving this package any way to reach a backend (ADR 0023).
type Campaigns interface {
	Options(ctx context.Context, storedWorld, email string) (current string, byName map[string]string)
}

type Tool struct {
	Store store.Store
	// Current says who is asking: their Member record as read, or ok false
	// for a Visitor, or an error when access couldn't be checked
	// (web.Handler.CurrentMember).
	Current func(w http.ResponseWriter, r *http.Request) (m store.Member, ok bool, err error)
	// Campaigns is optional; nil means no campaigns are configured.
	Campaigns Campaigns
	Log       *slog.Logger
	// Now is the clock; nil means time.Now.
	Now func() time.Time
}

func (t *Tool) Routes(r chi.Router) {
	r.Get(Path, t.read)
	r.Get(DraftPath, t.draft)
	r.Put(DraftPath, t.saveDraft)
	r.Post(PublishPath, t.publish)
	r.Post(WithdrawPath, t.withdraw)
	for path, scope := range map[string]groupScope{GroupPath: ownersGroup, FoundryGroupPath: adminsGroup} {
		r.Get(path, func(w http.ResponseWriter, r *http.Request) { t.group(w, r, scope) })
		r.Post(path, func(w http.ResponseWriter, r *http.Request) { t.setGroup(w, r, scope) })
	}
}

// groupScope is what a group route lets its Member manage. The route fixes
// it, so nothing that a request sends can choose it.
type groupScope struct {
	may  func(store.Member) bool // who manages the group here
	need []string                // the grants that a save holds them to
	// only is the grant of the Members they are told of and can name, or ""
	// for every Member.
	only string
}

var (
	ownersGroup = groupScope{may: holds(members.Grant), need: []string{members.Grant}}
	// A Foundry Admin manages any group, so no record has to be read to ask.
	adminsGroup = groupScope{
		may:  store.FoundryRecap{}.MayManage,
		need: []string{store.FoundryGrant, store.FoundryAdminGrant},
		only: store.FoundryGrant,
	}
)

func (s groupScope) names(m store.Member) bool { return s.only == "" || holds(s.only)(m) }

func holds(grant string) func(store.Member) bool {
	return func(m store.Member) bool { return slices.Contains(m.Tools, grant) }
}

func (t *Tool) now() time.Time {
	if t.Now != nil {
		return t.Now()
	}
	return time.Now()
}

type cardJSON struct {
	Session      *int   `json:"session"`
	PlayedOn     string `json:"played_on"`
	LastDecision string `json:"last_decision"`
	Objective    string `json:"objective"`
	OpenQuestion string `json:"open_question"`
}

func cardOf(c store.RecapCard) *cardJSON {
	out := &cardJSON{PlayedOn: c.PlayedOn, LastDecision: c.LastDecision, Objective: c.Objective, OpenQuestion: c.OpenQuestion}
	if c.Session != 0 {
		out.Session = &c.Session
	}
	return out
}

func (t *Tool) read(w http.ResponseWriter, r *http.Request) {
	m, ok := t.allow(w, r, holds(store.FoundryGrant))
	if !ok {
		return
	}
	recap, ok := t.recap(w, r)
	if !ok {
		return
	}
	var out struct {
		Recap  *cardJSON `json:"recap"`
		Writer bool      `json:"writer,omitempty"`
		Admin  bool      `json:"admin,omitempty"`
	}
	if recap.Shown != nil && recap.MayRead(m) {
		if m, ok = t.allow(w, r, recap.MayRead); !ok {
			return
		}
		out.Recap = cardOf(*recap.Shown)
	}
	out.Writer, out.Admin = recap.MayWrite(m), recap.MayManage(m)
	writeJSON(w, http.StatusOK, out)
}

type standingJSON struct {
	Kind store.RecapStanding `json:"kind"`
	At   *time.Time          `json:"at"`
}

// draftJSON is the answer to whoever can write.
type draftJSON struct {
	Draft    *cardJSON    `json:"draft"`
	Standing standingJSON `json:"standing"`
	Changed  bool         `json:"changed"`
	Revision int64        `json:"revision"`
}

func writeDraft(w http.ResponseWriter, r store.FoundryRecap) {
	out := draftJSON{
		Draft:    cardOf(r.Draft),
		Standing: standingJSON{Kind: r.Standing()},
		Changed:  r.Shown != nil && *r.Shown != r.Draft,
		Revision: r.Revision,
	}
	if !r.At.IsZero() {
		out.Standing.At = &r.At
	}
	writeJSON(w, http.StatusOK, out)
}

func (t *Tool) draft(w http.ResponseWriter, r *http.Request) {
	m, ok := t.allow(w, r, holds(store.FoundryGrant))
	if !ok {
		return
	}
	recap, ok := t.written(w, r, m)
	if !ok {
		return
	}
	if _, ok := t.allow(w, r, recap.MayWrite); ok {
		writeDraft(w, recap)
	}
}

func (t *Tool) saveDraft(w http.ResponseWriter, r *http.Request) {
	by, recap, ok := t.writer(w, r)
	if !ok {
		return
	}
	var sent struct {
		Revision *int64               `json:"revision"`
		Draft    *store.SentRecapCard `json:"draft"`
	}
	if !decode(w, r, &sent) {
		return
	}
	if sent.Revision == nil || sent.Draft == nil {
		badBody(w)
		return
	}
	if !current(w, recap, *sent.Revision) {
		return
	}
	next, err := t.Store.SaveFoundryRecapDraft(r.Context(), by, recap, store.NewRecapCard(*sent.Draft))
	if err != nil {
		t.refuse(w, "save the draft", err)
		return
	}
	t.Log.Info("recap: draft saved")
	writeDraft(w, next)
}

func (t *Tool) publish(w http.ResponseWriter, r *http.Request) {
	by, recap, ok := t.writer(w, r)
	if !ok || !sentCurrent(w, r, recap) {
		return
	}
	next, err := t.Store.PublishFoundryRecap(r.Context(), by, recap, t.now())
	switch {
	case errors.Is(err, store.ErrRecapIncomplete):
		writeJSON(w, http.StatusBadRequest, map[string]any{"code": "incomplete", "missing": recap.Draft.Missing()})
	case err != nil:
		t.refuse(w, "publish", err)
	default:
		t.Log.Info("recap: published")
		writeDraft(w, next)
	}
}

func (t *Tool) withdraw(w http.ResponseWriter, r *http.Request) {
	by, recap, ok := t.writer(w, r)
	if !ok || !sentCurrent(w, r, recap) {
		return
	}
	next, err := t.Store.WithdrawFoundryRecap(r.Context(), by, recap, t.now())
	switch {
	case errors.Is(err, store.ErrRecapNotPublished):
		writeError(w, http.StatusConflict, "not_published", "no recap is published")
	case err != nil:
		t.refuse(w, "withdraw", err)
	default:
		t.Log.Info("recap: withdrawn")
		writeDraft(w, next)
	}
}

// groupJSON is the answer to whoever manages the group. Roster is nil, and
// left out, on the Owner's route.
type groupJSON struct {
	Name      string   `json:"name"`
	Members   []string `json:"members"`
	Writer    string   `json:"writer"`
	Published bool     `json:"published"`
	Draft     bool     `json:"draft"`
	Revision  int64    `json:"revision"`
	Campaign  *string  `json:"campaign"`
	Campaigns []string `json:"campaigns"`
	Roster    []string `json:"roster,omitzero"`
}

func (t *Tool) campaignOptions(ctx context.Context, storedWorld, email string) (string, map[string]string) {
	if t.Campaigns == nil {
		return "", nil
	}
	return t.Campaigns.Options(ctx, storedWorld, email)
}

// writeGroup answers with r's group, whose memberships are all current and
// the asker's to see.
func writeGroup(w http.ResponseWriter, r store.FoundryRecap, roster []string, current string, byName map[string]string) {
	out := groupJSON{
		Name:      r.Name,
		Members:   []string{},
		Writer:    r.Writer.Email,
		Published: r.Shown != nil,
		Draft:     r.Draft != store.RecapCard{},
		Revision:  r.Revision,
		Campaigns: make([]string, 0, len(byName)),
		Roster:    roster,
	}
	if current != "" {
		out.Campaign = &current
	}
	for name := range byName {
		out.Campaigns = append(out.Campaigns, name)
	}
	slices.Sort(out.Campaigns)
	for _, m := range r.Members {
		out.Members = append(out.Members, m.Email)
	}
	slices.Sort(out.Members)
	writeJSON(w, http.StatusOK, out)
}

func (t *Tool) group(w http.ResponseWriter, r *http.Request, scope groupScope) {
	m, ok := t.allow(w, r, scope.may)
	if !ok {
		return
	}
	recap, ok := t.recap(w, r)
	if !ok {
		return
	}
	cur, byName := t.campaignOptions(r.Context(), recap.World, m.Email)
	if scope.only != "" {
		t.answerWithRoster(w, r, scope, recap, cur, byName)
		return
	}
	live, err := t.live(r.Context(), groupAddresses(recap))
	if err != nil {
		t.unavailable(w, "read the group's Members", err)
		return
	}
	writeGroup(w, groupOf(recap, live), nil, cur, byName)
}

// answerWithRoster answers with everyone the scope can name, and the part of
// the group that is among them. The addresses leave only for someone who
// manages the group now.
func (t *Tool) answerWithRoster(w http.ResponseWriter, r *http.Request, scope groupScope, recap store.FoundryRecap, current string, byName map[string]string) {
	all, err := t.Store.ListMembers(r.Context())
	if err != nil {
		t.unavailable(w, "list the Members", err)
		return
	}
	emails := make([]string, len(all))
	for i, each := range all {
		emails[i] = each.Email
	}
	// ListMembers has Members who are being removed as well.
	live, err := t.live(r.Context(), emails)
	if err != nil {
		t.unavailable(w, "read the roster", err)
		return
	}
	live = slices.DeleteFunc(live, func(m store.Member) bool { return !scope.names(m) })
	roster := []string{}
	for _, each := range live {
		roster = append(roster, each.Email)
	}
	slices.Sort(roster)
	if _, ok := t.allow(w, r, scope.may); ok {
		writeGroup(w, groupOf(recap, live), slices.Compact(roster), current, byName)
	}
}

// live is the Members these addresses have now. One being removed has none.
func (t *Tool) live(ctx context.Context, emails []string) ([]store.Member, error) {
	var out []store.Member
	for _, email := range emails {
		m, err := t.Store.GetMember(ctx, email)
		switch {
		case errors.Is(err, store.ErrNotFound):
		case err != nil:
			return nil, err
		default:
			out = append(out, m)
		}
	}
	return out, nil
}

// groupAddresses is everyone the group's record names.
func groupAddresses(r store.FoundryRecap) []string {
	emails := []string{r.Writer.Email}
	for _, m := range r.Members {
		emails = append(emails, m.Email)
	}
	return emails
}

func membershipOf(m store.Member) store.RecapMember {
	return store.NewRecapMember(m.Email, m.Generation)
}

// groupOf is r with only the places and the writer that these Members hold. A
// place that a later invitation of the address does not have is left out.
func groupOf(r store.FoundryRecap, live []store.Member) store.FoundryRecap {
	gone := func(each store.RecapMember) bool {
		return !slices.ContainsFunc(live, func(m store.Member) bool { return membershipOf(m) == each })
	}
	r.Members = slices.DeleteFunc(slices.Clone(r.Members), gone)
	if gone(r.Writer) {
		r.Writer = store.RecapMember{}
	}
	return r
}

// sentCampaign distinguishes an absent campaign field from an explicit null or
// a chosen campaign name in a group change.
type sentCampaign struct {
	set  bool
	name *string
}

func (c *sentCampaign) UnmarshalJSON(data []byte) error {
	c.set = true
	if bytes.Equal(data, []byte("null")) {
		c.name = nil
		return nil
	}
	var s string
	if err := json.Unmarshal(data, &s); err != nil {
		return err
	}
	c.name = &s
	return nil
}

func (t *Tool) setGroup(w http.ResponseWriter, r *http.Request, scope groupScope) {
	m, ok := t.allow(w, r, scope.may)
	if !ok || !sameSite(w, r) {
		return
	}
	var sent struct {
		Revision *int64       `json:"revision"`
		Name     *string      `json:"name"`
		Members  *[]string    `json:"members"`
		Writer   *string      `json:"writer"`
		Campaign sentCampaign `json:"campaign"`
	}
	if !decode(w, r, &sent) {
		return
	}
	if sent.Revision == nil || sent.Name == nil || sent.Members == nil || sent.Writer == nil {
		badBody(w)
		return
	}
	recap, ok := t.recap(w, r)
	if !ok || !current(w, recap, *sent.Revision) {
		return
	}
	to := store.RecapGroupSettings{Name: *sent.Name}
	var (
		cur    string
		byName map[string]string
		loaded bool
	)
	switch {
	case !sent.Campaign.set:
		to.World = recap.World
	case sent.Campaign.name == nil:
		to.World = ""
	default:
		cur, byName = t.campaignOptions(r.Context(), recap.World, m.Email)
		loaded = true
		world, ok := byName[*sent.Campaign.name]
		if !ok {
			badBody(w)
			return
		}
		to.World = world
	}
	for _, email := range *sent.Members {
		place, ok := t.membership(w, r, scope, email)
		if !ok {
			return
		}
		to.Members = append(to.Members, place)
	}
	if *sent.Writer != "" {
		if to.Writer, ok = t.membership(w, r, scope, *sent.Writer); !ok {
			return
		}
	}
	if scope.only != "" {
		// The sender was not told of these, so the change can't mean to drop them.
		live, err := t.live(r.Context(), groupAddresses(recap))
		if err != nil {
			t.unavailable(w, "read the group's Members", err)
			return
		}
		untold := groupOf(recap, slices.DeleteFunc(live, scope.names))
		to.Members = append(to.Members, untold.Members...)
		if *sent.Writer == "" {
			to.Writer = untold.Writer
		}
	}
	by := store.WishEditor{Email: m.Email, Generation: m.Generation, Need: scope.need}
	next, err := t.Store.SetFoundryRecapGroup(r.Context(), by, recap, to, t.now())
	if err != nil {
		t.refuse(w, "change the group", err)
		return
	}
	switch {
	case !loaded:
		cur, byName = t.campaignOptions(r.Context(), next.World, m.Email)
	case next.World == recap.World:
	case recap.World == "":
		cur = *sent.Campaign.name
	default:
		cur, byName = t.campaignOptions(r.Context(), next.World, m.Email)
	}
	t.Log.Info("recap: group changed", "members", len(next.Members))
	if scope.only != "" {
		t.answerWithRoster(w, r, scope, next, cur, byName)
		return
	}
	writeGroup(w, next, nil, cur, byName)
}

// membership is the one this address has now. It answers the request itself
// when there is none that the scope can name, and doesn't say which it was.
func (t *Tool) membership(w http.ResponseWriter, r *http.Request, scope groupScope, email string) (store.RecapMember, bool) {
	m, err := t.Store.GetMember(r.Context(), email)
	switch {
	case errors.Is(err, store.ErrNotFound), err == nil && !scope.names(m):
		writeError(w, http.StatusNotFound, "not_member", "that address isn't a Member")
	case err != nil:
		t.unavailable(w, "read a Member", err)
	default:
		return membershipOf(m), true
	}
	return store.RecapMember{}, false
}

// allow answers the request itself unless it comes from a Member who may. A
// read that gives out text or a roster asks it a second time, once the
// records are read, so that access that ended while the request was on its
// way is seen before any of it leaves.
func (t *Tool) allow(w http.ResponseWriter, r *http.Request, may func(store.Member) bool) (store.Member, bool) {
	m, ok, err := t.Current(w, r)
	switch {
	case err != nil:
		t.Log.Error("recap access check", "err", err)
		writeError(w, http.StatusServiceUnavailable, "access_unavailable", "access could not be checked")
	case !ok:
		writeError(w, http.StatusUnauthorized, "signed_out", "sign in to see the recap")
	case !may(m):
		noAccess(w)
	default:
		return m, true
	}
	return store.Member{}, false
}

// sameSite refuses a request the browser says came from another site.
func sameSite(w http.ResponseWriter, r *http.Request) bool {
	if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" {
		writeError(w, http.StatusForbidden, "cross_site", "change the recap from The Lobby")
		return false
	}
	return true
}

// recap reads the group's record. The words of a failure say nothing about
// the group, since everyone who may ask gets them.
func (t *Tool) recap(w http.ResponseWriter, r *http.Request) (store.FoundryRecap, bool) {
	recap, err := t.Store.GetFoundryRecap(r.Context(), store.RecapGroup)
	if err != nil {
		t.unavailable(w, "read", err)
		return store.FoundryRecap{}, false
	}
	return recap, true
}

// written is the record for m, who can write it. It answers the request itself
// for anyone who can't write now.
func (t *Tool) written(w http.ResponseWriter, r *http.Request, m store.Member) (store.FoundryRecap, bool) {
	recap, ok := t.recap(w, r)
	if !ok {
		return store.FoundryRecap{}, false
	}
	if !recap.MayWrite(m) {
		noAccess(w)
		return store.FoundryRecap{}, false
	}
	return recap, true
}

// writer lets a change to the card through to its body.
func (t *Tool) writer(w http.ResponseWriter, r *http.Request) (store.RecapMember, store.FoundryRecap, bool) {
	m, ok := t.allow(w, r, holds(store.FoundryGrant))
	if !ok || !sameSite(w, r) {
		return store.RecapMember{}, store.FoundryRecap{}, false
	}
	recap, ok := t.written(w, r, m)
	return membershipOf(m), recap, ok
}

// current answers a conflict unless the change was made from this record.
func current(w http.ResponseWriter, r store.FoundryRecap, revision int64) bool {
	if r.Revision != revision {
		conflict(w)
		return false
	}
	return true
}

// sentCurrent is current for a change that sends its revision alone.
func sentCurrent(w http.ResponseWriter, r *http.Request, recap store.FoundryRecap) bool {
	var sent struct {
		Revision *int64 `json:"revision"`
	}
	if !decode(w, r, &sent) {
		return false
	}
	if sent.Revision == nil {
		badBody(w)
		return false
	}
	return current(w, recap, *sent.Revision)
}

// refuse answers a change the store did not make.
func (t *Tool) refuse(w http.ResponseWriter, what string, err error) {
	switch {
	case errors.Is(err, store.ErrAccessChanged):
		noAccess(w)
	case errors.Is(err, store.ErrConflict):
		conflict(w)
	default:
		t.unavailable(w, what, err)
	}
}

func (t *Tool) unavailable(w http.ResponseWriter, what string, err error) {
	t.Log.Error("recap: "+what, "err", err)
	writeError(w, http.StatusServiceUnavailable, "unavailable", "the recap isn't available right now")
}

func noAccess(w http.ResponseWriter) {
	writeError(w, http.StatusForbidden, "no_access", "you don't have access to this")
}

func conflict(w http.ResponseWriter) {
	writeError(w, http.StatusConflict, "conflict", "the recap changed since it was read")
}

func badBody(w http.ResponseWriter) {
	writeError(w, http.StatusBadRequest, "bad_request", "the change couldn't be read")
}

// decode reads exactly one JSON value of at most maxBody bytes into v, and
// answers the request itself when it can't.
func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	if mt, _, err := mime.ParseMediaType(r.Header.Get("Content-Type")); err != nil || mt != "application/json" {
		writeError(w, http.StatusUnsupportedMediaType, "bad_request", "send JSON")
		return false
	}
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBody))
	if d.Decode(v) == nil {
		if _, err := d.Token(); err == io.EOF {
			return true
		}
	}
	badBody(w)
	return false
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
