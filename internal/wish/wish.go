// Package wish serves the family's gift ideas at /wish and individual
// lists their editors choose to share (ADR 0019).
//
// A Member with the grant reads every list and edits their own personal
// list. The Owner's lobby-admin grant also makes, edits and deletes the
// managed lists, for people who do not sign in, and names co-editors, who
// edit one managed list without it. An active share link opens one list and
// lets guests mark wishes as purchased.
package wish

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"

	"github.com/CraigDevJohnson/the-lobby/internal/members"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

// Grant is Wish Lists' grant. ManageGrant, Lobby Admin's, also makes, edits
// and deletes the managed lists and names their co-editors, who need Grant
// alone.
const (
	Grant       = store.WishGrant
	ManageGrant = members.Grant
)

// The routes.
const (
	FamilyPath   = "/api/wish"
	ListsPath    = "/api/wish/lists"
	ReceivedPath = "/api/wish/received"
)

// The limits on what a list holds, which the page holds to as well. Names,
// titles and notes count characters, and a link counts bytes.
const (
	maxName     = 80
	maxTitle    = 120
	maxNotes    = 500
	maxLink     = 2048
	maxWishes   = store.MaxWishes
	maxTag      = 40
	maxQuantity = store.MaxWishQuantity
	// maxRevision is the largest whole number the page reads exactly.
	maxRevision = 1<<53 - 1
	maxBody     = 400 << 10
)

const (
	maxLinks      = store.MaxWishLinks
	maxLinksBytes = store.MaxWishLinksBytes
)

// Tool serves Wish Lists' routes.
type Tool struct {
	Store         store.Store
	SecureCookies bool
	// Check says who is asking: their Member record as the access check read
	// it, ok false for a Visitor, or an error when access couldn't be
	// checked (web.Handler.CurrentMember).
	Check func(w http.ResponseWriter, r *http.Request) (m store.Member, ok bool, err error)
	Log   *slog.Logger
	// FindImage looks for a picture of the product at a wish's link. It
	// answers an https address, or an error that is safe to log. When it is
	// nil the site makes no lookups and keeps the pictures it has.
	FindImage func(ctx context.Context, link string) (string, error)
	// BuyerKey reads the secret used to key Member buyer hashes. Nil means no
	// secret is configured and Member buyer keys use the unkeyed SHA-256 form.
	BuyerKey func(context.Context) (Secret, error)
	// Game offers Whose wish? on the page.
	Game bool
	// Now is the clock; nil means time.Now.
	Now func() time.Time
}

func (t *Tool) now() time.Time {
	if t.Now != nil {
		return t.Now()
	}
	return time.Now()
}

func (t *Tool) Routes(r chi.Router) {
	r.Get(FamilyPath, t.family)
	r.Put(ListsPath, t.save)
	r.Delete(ListsPath, t.remove)
	r.Post(ReceivedPath, t.received)
	r.Post(MovePath, t.move)
	r.Get(EditorsPath, t.editors)
	r.Post(EditorsPath, t.setEditors)
	r.Post(SharePath, t.setShare)
	r.Post(PurchasePath, t.purchase)
	r.Post(HoldPath, t.hold)
	r.Post(SharedPath, t.shared)
	r.Post(SharedPurchasePath, t.sharedPurchase)
}

type wishJSON struct {
	ID       string        `json:"id"`
	Title    string        `json:"title"`
	URL      string        `json:"url,omitempty"`
	Notes    string        `json:"notes,omitempty"`
	Occasion string        `json:"occasion,omitempty"`
	Priority string        `json:"priority,omitempty"`
	Category string        `json:"category,omitempty"`
	Budget   string        `json:"budget,omitempty"`
	Quantity quantity      `json:"quantity,omitempty"`
	AddedAt  string        `json:"added_at,omitempty"`
	Purchase *purchaseJSON `json:"purchase,omitempty"`

	Image       string `json:"image,omitempty"`
	RemoveImage bool   `json:"remove_image,omitempty"`
}

// quantity leaves zero for an omitted field. A null asks for one, and
// an invalid value reads as -1 so listFrom can refuse it.
type quantity int

func (q *quantity) UnmarshalJSON(b []byte) error {
	var n int
	switch {
	case string(b) == "null":
		*q = 1
	case json.Unmarshal(b, &n) != nil || n < 1:
		*q = -1
	default:
		*q = quantity(n)
	}
	return nil
}

// purchaseJSON is a wish's purchases as a shopper sees them: how many units
// are bought in all, and how many of them are the shopper's. Purchased says
// every unit asked for is bought, and CanUndo that some are the shopper's.
// Held is how many unbought units are held now, by anyone, and HoldEnds when
// the shopper's own hold ends, when they have one. Who else holds is never
// said.
type purchaseJSON struct {
	Purchased bool   `json:"purchased"`
	CanUndo   bool   `json:"can_undo"`
	Total     int    `json:"total"`
	Yours     int    `json:"yours"`
	Held      int    `json:"held,omitempty"`
	HoldEnds  string `json:"hold_ends,omitempty"`
}

// listJSON is one list as the page shows it. It never carries the owner's
// address or generation: editable says what the page needs. Only an editor
// is sent the Received wishes, and never a purchase mark on them. Only an
// editor is sent Editors too, and only by GET /api/wish and a change to the
// co-editors: no other change touches them, so the page keeps what it has.
type listJSON struct {
	ID       string     `json:"id"`
	Kind     string     `json:"kind"`
	Name     string     `json:"name"`
	Notes    string     `json:"notes,omitempty"`
	Links    []string   `json:"links,omitempty"`
	Revision int64      `json:"revision"`
	Wishes   []wishJSON `json:"wishes"`
	Received []wishJSON `json:"received,omitzero"`
	Editable bool       `json:"editable"`
	Share    *shareJSON `json:"share,omitempty"`

	Editors *editorsJSON `json:"editors,omitempty"`
}

// GET /api/wish: every list, by name, with which the asker may edit.
func (t *Tool) family(w http.ResponseWriter, r *http.Request) {
	m, ok := t.allow(w, r)
	if !ok {
		return
	}
	buyer, ok := t.memberShopper(w, r, m)
	if !ok {
		return
	}
	lists, err := t.Store.ListWishLists(r.Context())
	if err != nil {
		t.Log.Error("wish lists: list", "err", err)
		writeError(w, http.StatusServiceUnavailable, "unavailable", "the wish lists couldn't be read")
		return
	}
	sort.Slice(lists, func(i, j int) bool {
		a, b := strings.ToLower(lists[i].Name), strings.ToLower(lists[j].Name)
		if a != b {
			return a < b
		}
		return lists[i].ID < lists[j].ID
	})
	out := struct {
		Lists     []listJSON `json:"lists"`
		CanManage bool       `json:"can_manage"`
		Game      bool       `json:"game"`
	}{Lists: make([]listJSON, 0, len(lists)), CanManage: slices.Contains(m.Tools, ManageGrant), Game: t.Game}
	now := t.now()
	for _, l := range lists {
		seen := shown(l, m, buyer, now)
		if seen.Editable && l.Kind == store.WishManaged {
			if seen.Editors, err = t.showEditors(r.Context(), l, m, lists); err != nil {
				t.wishReadError(w, err)
				return
			}
		}
		out.Lists = append(out.Lists, seen)
	}
	writeJSON(w, http.StatusOK, out)
}

// shown is a list as m sees it at now: a personal list is editable only by
// the membership that made it, and a managed list by whoever may manage
// lists and by its co-editors.
func shown(l store.WishList, m store.Member, buyer wishShopper, now time.Time) listJSON {
	isRecipient := recipient(l, m)
	editable := isRecipient || l.Kind == store.WishManaged &&
		(slices.Contains(m.Tools, ManageGrant) || slices.Contains(l.Editors, store.NewWishCoEditor(m.Email, m.Generation)))
	if isRecipient {
		buyer = wishShopper{}
	}
	out := listJSON{ID: l.ID, Kind: l.Kind, Name: l.Name, Notes: ptrOr(l.Notes, ""), Links: slices.Clone(ptrOr(l.Links, nil)), Revision: l.Revision, Wishes: shownWishes(l, l.Wishes, buyer, true, now), Editable: editable}
	if editable {
		out.Received = shownWishes(store.WishList{}, l.Received, wishShopper{}, true, now)
	}
	if editable && l.Share.Token != "" {
		out.Share = &shareJSON{Token: l.Share.Token, ShowNotes: l.Share.ShowNotes, ShowListNotes: l.Share.ShowListNotes}
	}
	return out
}

// shownWishes is list as buyer sees it at now, with the purchases and holds
// l keeps for them. Nobody is shown them when the buyer is nobody, as the
// recipient is not.
func shownWishes(l store.WishList, list []store.Wish, buyer wishShopper, showNotes bool, now time.Time) []wishJSON {
	wishes := make([]wishJSON, 0, len(list))
	mine := buyer.buyers()
	for _, x := range list {
		wanted := x.Wanted()
		item := wishJSON{ID: x.ID, Title: x.Title, URL: x.URL, Occasion: x.Occasion, Priority: x.Priority, Category: x.Category, Budget: x.Budget, Image: x.Image}
		if wanted > 1 {
			item.Quantity = quantity(wanted)
		}
		if showNotes {
			item.Notes = x.Notes
		}
		if x.AddedAt != 0 {
			item.AddedAt = time.Unix(x.AddedAt, 0).UTC().Format(time.RFC3339)
		}
		if buyer.Key != "" {
			l, _ := l.Adopt(x.ID, buyer.Old, buyer.Key)
			total, yours := 0, 0
			for key, n := range l.Purchases[x.ID] {
				total += n
				if slices.Contains(mine, key) {
					yours += n
				}
			}
			item.Purchase = &purchaseJSON{Purchased: total >= wanted, CanUndo: yours > 0, Total: total, Yours: yours}
			held := l.ActiveHolds(x.ID, now)
			item.Purchase.Held = len(held)
			if i := slices.IndexFunc(held, func(h store.Hold) bool { return slices.Contains(mine, h.Buyer) }); i >= 0 {
				item.Purchase.HoldEnds = time.Unix(held[i].Until, 0).UTC().Format(time.RFC3339)
			}
		}
		wishes = append(wishes, item)
	}
	return wishes
}

// PUT /api/wish/lists: one list, saved whole. A personal list is always the
// asker's own, and each membership has one. A managed list needs
// ManageGrant, or a place among its co-editors once it is there. A save
// without notes, from a page made before list notes, preserves the saved
// list notes.
func (t *Tool) save(w http.ResponseWriter, r *http.Request) {
	m, ok := t.change(w, r)
	if !ok {
		return
	}
	var body struct {
		ID       *string     `json:"id"`
		Kind     *string     `json:"kind"`
		Name     *string     `json:"name"`
		Notes    *string     `json:"notes"`
		Links    *[]string   `json:"links"`
		Revision *int64      `json:"revision"`
		Wishes   *[]wishJSON `json:"wishes"`
	}
	if !decode(w, r, &body) || body.ID == nil || body.Kind == nil || body.Name == nil || body.Revision == nil || body.Wishes == nil {
		writeError(w, http.StatusBadRequest, "bad_request", "send the list's id, kind, name, revision and wishes")
		return
	}
	l, problem := listFrom(*body.ID, *body.Kind, *body.Name, body.Notes, body.Links, *body.Revision, *body.Wishes, t.now().Unix())
	if problem != "" {
		writeError(w, http.StatusBadRequest, "bad_request", problem)
		return
	}
	do := editLists
	if l.Revision == 0 {
		do, l.ID = manageLists, createdListID(l, m)
	}
	by, ok := t.editor(w, r, m, do, listRef{ID: l.ID, Kind: l.Kind})
	if !ok {
		return
	}
	buyer, ok := t.memberShopper(w, r, m)
	if !ok {
		return
	}
	if err := t.setImages(r.Context(), &l, *body.Wishes); err != nil {
		t.unavailable(w, "save", err)
		return
	}
	saved, err := t.Store.SaveWishList(r.Context(), by, l)
	if err != nil {
		t.refused(w, r, by, "save", err)
		return
	}
	t.Log.Info("wish lists: list saved", "kind", saved.Kind)
	writeJSON(w, http.StatusOK, shown(saved, m, buyer, t.now()))
}

func createdListID(l store.WishList, m store.Member) string {
	scope := l.Kind
	if l.Kind == store.WishPersonal {
		scope += "#" + m.Generation + "#" + store.NormalizeEmail(m.Email)
	}
	id := sha256.Sum256([]byte(scope + "\x00" + l.ID))
	return hex.EncodeToString(id[:16])
}

// DELETE /api/wish/lists: one list, at the revision read.
func (t *Tool) remove(w http.ResponseWriter, r *http.Request) {
	m, ok := t.change(w, r)
	if !ok {
		return
	}
	var body struct {
		ID       *string `json:"id"`
		Kind     *string `json:"kind"`
		Revision *int64  `json:"revision"`
	}
	if !decode(w, r, &body) || body.ID == nil || body.Kind == nil || body.Revision == nil {
		writeError(w, http.StatusBadRequest, "bad_request", "send the list's id, kind and revision")
		return
	}
	if !opaqueID(*body.ID) || !kind(*body.Kind) || *body.Revision < 1 || *body.Revision > maxRevision {
		writeError(w, http.StatusBadRequest, "bad_request", "that isn't a saved list")
		return
	}
	by, ok := t.editor(w, r, m, manageLists, listRef{ID: *body.ID, Kind: *body.Kind})
	if !ok {
		return
	}
	if err := t.Store.DeleteWishList(r.Context(), by, store.WishList{ID: *body.ID, Kind: *body.Kind, Revision: *body.Revision}); err != nil {
		t.refused(w, r, by, "delete", err)
		return
	}
	t.Log.Info("wish lists: list deleted", "kind", *body.Kind)
	w.WriteHeader(http.StatusNoContent)
}

// POST /api/wish/received: one wish moved to the list's Received wishes,
// put back on the list, or removed from Received, at the revision read.
// Like a save, a personal list is always the asker's own.
func (t *Tool) received(w http.ResponseWriter, r *http.Request) {
	m, ok := t.change(w, r)
	if !ok {
		return
	}
	var body struct {
		ID       string `json:"id"`
		Kind     string `json:"kind"`
		Revision int64  `json:"revision"`
		WishID   string `json:"wish_id"`
		Action   string `json:"action"`
	}
	if !decode(w, r, &body) || !opaqueID(body.ID) || !kind(body.Kind) || body.Revision < 1 || body.Revision >= maxRevision || !opaqueID(body.WishID) {
		writeError(w, http.StatusBadRequest, "bad_request", "send a saved list, a wish and a received action")
		return
	}
	action := store.ReceivedAction(body.Action)
	switch action {
	case store.WishReceive, store.WishRestore, store.WishRemove:
	default:
		writeError(w, http.StatusBadRequest, "bad_request", "choose receive, restore or remove")
		return
	}
	by, ok := t.editor(w, r, m, editLists, listRef{ID: body.ID, Kind: body.Kind})
	if !ok {
		return
	}
	buyer, ok := t.memberShopper(w, r, m)
	if !ok {
		return
	}
	saved, err := t.Store.ChangeReceivedWish(r.Context(), by, store.WishList{ID: body.ID, Kind: body.Kind, Revision: body.Revision}, body.WishID, action)
	switch {
	case errors.Is(err, store.ErrReceivedFull):
		writeError(w, http.StatusConflict, "received_full", "Received holds at most "+strconv.Itoa(store.MaxReceived)+" wishes. Make room before moving another wish.")
		return
	case errors.Is(err, store.ErrListFull):
		writeError(w, http.StatusConflict, "list_full", "The active list holds at most "+strconv.Itoa(maxWishes)+" wishes. Make room before putting a wish back.")
		return
	case err != nil:
		t.refused(w, r, by, "change received", err)
		return
	}
	t.Log.Info("wish lists: received changed", "action", action, "kind", saved.Kind)
	writeJSON(w, http.StatusOK, shown(saved, m, buyer, t.now()))
}

// action is what a request does to the lists it names.
type action int

const (
	// editLists changes what is on lists that are there.
	editLists action = iota
	// manageLists makes or deletes a list, or names its co-editors.
	manageLists
)

// editorFor is who the store must still find m to be when it makes the
// change, or false when m may not make it. A managed list takes ManageGrant,
// or for editLists alone a place among its co-editors, which only the store
// knows. Which personal list is m's own is the store's to check too.
func editorFor(m store.Member, do action, lists ...listRef) (store.WishEditor, bool) {
	by := store.WishEditor{Email: m.Email, Generation: m.Generation, Need: []string{Grant}}
	var managed []string
	for _, l := range lists {
		if l.Kind == store.WishManaged {
			managed = append(managed, l.ID)
		}
	}
	switch {
	case len(managed) == 0:
	case slices.Contains(m.Tools, ManageGrant):
		by.Need = append(by.Need, ManageGrant)
	case do == editLists:
		by.CoEdits = managed
	default:
		return store.WishEditor{}, false
	}
	return by, true
}

// editor answers the request itself unless m may make the change now.
func (t *Tool) editor(w http.ResponseWriter, r *http.Request, m store.Member, do action, lists ...listRef) (store.WishEditor, bool) {
	by, ok := editorFor(m, do, lists...)
	if ok {
		var err error
		if ok, err = t.coEdits(r.Context(), m, by.CoEdits); err != nil {
			t.unavailable(w, "read co-editors", err)
			return store.WishEditor{}, false
		}
	}
	if !ok {
		writeError(w, http.StatusForbidden, "not_editable", "you can't change this list")
	}
	return by, ok
}

// coEdits reports whether m is a co-editor of every managed list in ids.
func (t *Tool) coEdits(ctx context.Context, m store.Member, ids []string) (bool, error) {
	for _, id := range ids {
		editors, err := t.Store.WishCoEditors(ctx, id)
		if err != nil || !slices.Contains(editors, store.NewWishCoEditor(m.Email, m.Generation)) {
			return false, err
		}
	}
	return true, nil
}

// refused answers a write the store didn't make. A list changed since it
// was read is a conflict. When the asker's access changed between the check
// and the write, the check is made again to say what changed, and if
// nothing has by then, the page refreshes as for a conflict.
func (t *Tool) refused(w http.ResponseWriter, r *http.Request, by store.WishEditor, verb string, err error) {
	switch {
	case errors.Is(err, store.ErrConflict):
		writeError(w, http.StatusConflict, "conflict", "that list has changed; refresh and try again")
		return
	case !errors.Is(err, store.ErrAccessChanged):
		t.unavailable(w, verb, err)
		return
	}
	m, ok, err := t.Check(w, r)
	may := err == nil && holds(m.Tools, by.Need)
	if may {
		may, err = t.coEdits(r.Context(), m, by.CoEdits)
	}
	switch {
	case err != nil:
		t.Log.Error("wish lists access check", "err", err)
		writeError(w, http.StatusServiceUnavailable, "access_unavailable", "access could not be checked")
	case !ok:
		writeError(w, http.StatusUnauthorized, "signed_out", "sign in to use Wish Lists")
	case !slices.Contains(m.Tools, Grant):
		writeError(w, http.StatusForbidden, "no_access", "you don't have access to this Cabinet")
	case !may:
		writeError(w, http.StatusForbidden, "not_editable", "you can't change this list")
	default:
		writeError(w, http.StatusConflict, "conflict", "that list has changed; refresh and try again")
	}
}

func (t *Tool) unavailable(w http.ResponseWriter, verb string, err error) {
	t.Log.Error("wish lists: "+verb, "err", err)
	writeError(w, http.StatusServiceUnavailable, "unavailable", "the change couldn't be made")
}

// change checks a change before its body is read: it must come from The
// Lobby's own pages as JSON, which another site's form can't send, and from
// someone with the grant.
func (t *Tool) change(w http.ResponseWriter, r *http.Request) (store.Member, bool) {
	if !sameOriginJSON(w, r) {
		return store.Member{}, false
	}
	return t.allow(w, r)
}

func sameOriginJSON(w http.ResponseWriter, r *http.Request) bool {
	w.Header().Set("Cache-Control", "no-store")
	if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" {
		writeError(w, http.StatusForbidden, "cross_site", "change wish lists from The Lobby")
		return false
	}
	if mt, _, err := mime.ParseMediaType(r.Header.Get("Content-Type")); err != nil || mt != "application/json" {
		writeError(w, http.StatusUnsupportedMediaType, "bad_request", "send JSON")
		return false
	}
	return true
}

// allow answers the request itself unless the asker holds the grant.
// Nothing about the lists is said to anyone who doesn't.
func (t *Tool) allow(w http.ResponseWriter, r *http.Request) (store.Member, bool) {
	w.Header().Set("Cache-Control", "no-store")
	if t.Check == nil || t.Store == nil {
		t.Log.Error("wish lists: not configured")
		writeError(w, http.StatusServiceUnavailable, "access_unavailable", "access could not be checked")
		return store.Member{}, false
	}
	m, ok, err := t.Check(w, r)
	switch {
	case err != nil:
		t.Log.Error("wish lists access check", "err", err)
		writeError(w, http.StatusServiceUnavailable, "access_unavailable", "access could not be checked")
	case !ok:
		writeError(w, http.StatusUnauthorized, "signed_out", "sign in to use Wish Lists")
	case !slices.Contains(m.Tools, Grant):
		writeError(w, http.StatusForbidden, "no_access", "you don't have access to this Cabinet")
	default:
		return m, true
	}
	return store.Member{}, false
}

func ptrOr[T any](p *T, fallback T) T {
	if p == nil {
		return fallback
	}
	return *p
}

// listFrom is the list a save asks for, trimmed, or what is wrong with it.
func listFrom(id, k, name string, notes *string, links *[]string, revision int64, wishes []wishJSON, now int64) (store.WishList, string) {
	switch {
	case !opaqueID(id):
		return store.WishList{}, "the list's id isn't valid"
	case !kind(k):
		return store.WishList{}, "a list is personal or managed"
	case revision < 0 || revision >= maxRevision:
		return store.WishList{}, "the list's revision isn't valid"
	case len(wishes) > maxWishes:
		return store.WishList{}, "a list holds at most " + strconv.Itoa(maxWishes) + " wishes"
	}
	l := store.WishList{ID: id, Kind: k, Name: strings.TrimSpace(name), Revision: revision, Wishes: make([]store.Wish, 0, len(wishes))}
	if l.Name == "" || utf8.RuneCountInString(l.Name) > maxName {
		return store.WishList{}, "give the list a name of at most " + strconv.Itoa(maxName) + " characters"
	}
	if notes != nil {
		l.Notes = new(strings.TrimSpace(*notes))
		if utf8.RuneCountInString(*l.Notes) > maxNotes {
			return store.WishList{}, "the list notes hold at most " + strconv.Itoa(maxNotes) + " characters"
		}
	}
	if links != nil {
		cleaned, problem := linksFrom(*links)
		if problem != "" {
			return store.WishList{}, problem
		}
		l.Links = &cleaned
	}
	seen := map[string]bool{}
	for _, x := range wishes {
		wish := store.Wish{
			ID: x.ID, Title: strings.TrimSpace(x.Title), URL: strings.TrimSpace(x.URL), Notes: strings.TrimSpace(x.Notes),
			Occasion: strings.TrimSpace(x.Occasion), Priority: x.Priority, Category: strings.TrimSpace(x.Category), Budget: x.Budget, Quantity: int(x.Quantity),
			AddedAt: now,
		}
		switch {
		case !opaqueID(wish.ID) || seen[wish.ID]:
			return store.WishList{}, "each wish needs its own id"
		case wish.Title == "" || utf8.RuneCountInString(wish.Title) > maxTitle:
			return store.WishList{}, "give each wish a title of at most " + strconv.Itoa(maxTitle) + " characters"
		case utf8.RuneCountInString(wish.Notes) > maxNotes:
			return store.WishList{}, "a wish's notes hold at most " + strconv.Itoa(maxNotes) + " characters"
		case wish.URL != "" && !webLink(wish.URL):
			return store.WishList{}, "a wish's link must be a web address starting with http:// or https://"
		case utf8.RuneCountInString(wish.Occasion) > maxTag || utf8.RuneCountInString(wish.Category) > maxTag ||
			strings.ContainsFunc(wish.Occasion, unicode.IsControl) || strings.ContainsFunc(wish.Category, unicode.IsControl):
			return store.WishList{}, "an occasion or category holds at most 40 characters on one line"
		case !slices.Contains([]string{"", "high", "normal", "low"}, wish.Priority):
			return store.WishList{}, "choose a priority from the list"
		case !slices.Contains([]string{"", "under-25", "25-49", "50-99", "100-plus"}, wish.Budget):
			return store.WishList{}, "choose a budget from the list"
		case wish.Quantity < 0 || wish.Quantity > maxQuantity:
			return store.WishList{}, "a wish's quantity is a whole number from 1 to " + strconv.Itoa(maxQuantity)
		}
		seen[wish.ID] = true
		l.Wishes = append(l.Wishes, wish)
	}
	return l, ""
}

func linksFrom(links []string) ([]string, string) {
	cleaned, size := []string{}, 0
	for _, u := range links {
		u = strings.TrimSpace(u)
		if u == "" || slices.Contains(cleaned, u) {
			continue
		}
		size += len(u)
		switch {
		case !webLink(u):
			return nil, "an external wish list link must be a web address starting with http:// or https://"
		case len(cleaned) == maxLinks:
			return nil, "a list holds at most " + strconv.Itoa(maxLinks) + " external wish list links"
		case size > maxLinksBytes:
			return nil, "the external wish list links hold at most " + strconv.Itoa(maxLinksBytes) + " bytes together"
		}
		cleaned = append(cleaned, u)
	}
	return cleaned, ""
}

var idPattern = regexp.MustCompile(`^[0-9a-f]{32}$`)

// opaqueID is an id the page makes: 32 lowercase hex digits.
func opaqueID(s string) bool { return idPattern.MatchString(s) }

func kind(s string) bool { return s == store.WishPersonal || s == store.WishManaged }

func holds(tools, need []string) bool {
	for _, g := range need {
		if !slices.Contains(tools, g) {
			return false
		}
	}
	return true
}

func webLink(s string) bool {
	if len(s) > maxLink || strings.ContainsRune(s, '\\') || strings.ContainsFunc(s, unicode.IsControl) {
		return false
	}
	u, err := url.Parse(s)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Opaque != "" || u.User != nil {
		return false
	}
	host := u.Hostname()
	if host == "" || strings.ContainsAny(host, "<>^|") || strings.ContainsFunc(host, unicode.IsSpace) {
		return false
	}
	if p := u.Port(); p != "" {
		n, err := strconv.Atoi(p)
		return err == nil && n <= 65535
	}
	return true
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

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]string{"code": code, "message": message})
}
