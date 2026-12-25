package wish

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"regexp"
	"slices"
	"time"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

const (
	SharePath          = "/api/wish/share"
	PurchasePath       = "/api/wish/purchase"
	HoldPath           = "/api/wish/hold"
	SharedPath         = "/api/wish/shared"
	SharedPurchasePath = SharedPath + "/purchase"
	guestCookie        = "wish_guest"
)

var secretPattern = regexp.MustCompile(`^[0-9a-f]{64}$`)

type shareJSON struct {
	Token         string `json:"token"`
	ShowNotes     bool   `json:"show_notes"`
	ShowListNotes bool   `json:"show_list_notes"`
}

type sharedJSON struct {
	Name   string     `json:"name"`
	Notes  string     `json:"notes,omitempty"`
	Links  []string   `json:"links,omitempty"`
	Wishes []wishJSON `json:"wishes"`
}

// wishShopper is who is shopping: key is their buyer key, a Member's own
// when they are signed in with the grant, and guestKey their browser's on a
// shared list, which they own as well. Neither is set for the recipient.
type wishShopper struct {
	key      string
	guestKey string
	member   *store.WishEditor
}

func (s wishShopper) buyers() []string {
	if s.guestKey == "" || s.guestKey == s.key {
		return []string{s.key}
	}
	return []string{s.key, s.guestKey}
}

// purchaseAsk is what a purchase request asks: purchased, as before
// quantities, for at least one unit or none, or the quantity the shopper
// holds afterwards. It names exactly one.
type purchaseAsk struct {
	Purchased *bool `json:"purchased"`
	Quantity  *int  `json:"quantity"`
}

func (a purchaseAsk) purchase(wishID string) (store.WishPurchase, bool) {
	p := store.WishPurchase{WishID: wishID}
	switch {
	case a.Purchased != nil && a.Quantity == nil:
		if *a.Purchased {
			p.Units, p.AtLeast = 1, true
		}
	case a.Purchased == nil && a.Quantity != nil && *a.Quantity >= 0 && *a.Quantity <= maxQuantity:
		p.Units = *a.Quantity
	default:
		return p, false
	}
	return p, true
}

func (t *Tool) setShare(w http.ResponseWriter, r *http.Request) {
	m, ok := t.change(w, r)
	if !ok {
		return
	}
	// A page made before list notes sends no show_list_notes, and its
	// change keeps the link's setting, which a new link starts without.
	var body struct {
		ID            string `json:"id"`
		Kind          string `json:"kind"`
		Revision      int64  `json:"revision"`
		Action        string `json:"action"`
		ShowNotes     bool   `json:"show_notes"`
		ShowListNotes *bool  `json:"show_list_notes"`
	}
	if !decode(w, r, &body) || !opaqueID(body.ID) || !kind(body.Kind) || body.Revision < 1 || body.Revision >= maxRevision {
		writeError(w, http.StatusBadRequest, "bad_request", "send a saved list and a share action")
		return
	}
	by, ok := t.editor(w, r, m, editLists, listRef{ID: body.ID, Kind: body.Kind})
	if !ok {
		return
	}
	l, err := t.familyList(r.Context(), body.ID)
	if err != nil {
		t.wishReadError(w, err)
		return
	}
	if l.Kind != body.Kind || l.Kind == store.WishPersonal && !recipient(l, m) {
		writeError(w, http.StatusForbidden, "not_editable", "you can't change this list")
		return
	}
	active := l.Share.Token != ""
	if l.Revision != body.Revision || body.Action == "enable" && active ||
		(body.Action == "update" || body.Action == "replace") && !active {
		t.refused(w, r, by, "change sharing", store.ErrConflict)
		return
	}
	share := store.WishShare{}
	listNotes := ptrOr(body.ShowListNotes, l.Share.ShowListNotes)
	switch body.Action {
	case "enable", "replace":
		share = store.WishShare{Token: newSecret(), ShowNotes: body.ShowNotes, ShowListNotes: listNotes}
	case "update":
		share = store.WishShare{Token: l.Share.Token, ShowNotes: body.ShowNotes, ShowListNotes: listNotes}
	case "revoke":
	default:
		writeError(w, http.StatusBadRequest, "bad_request", "choose a share action")
		return
	}
	saved, err := t.Store.SetWishShare(r.Context(), by, l, share)
	if err != nil {
		t.refused(w, r, by, "change sharing", err)
		return
	}
	writeJSON(w, http.StatusOK, shown(saved, m, t.now()))
}

func (t *Tool) shared(w http.ResponseWriter, r *http.Request) {
	if !sharedRequest(w, r) {
		return
	}
	var body struct {
		Token string `json:"token"`
	}
	if !decode(w, r, &body) || !secretPattern.MatchString(body.Token) {
		t.wishReadError(w, store.ErrNotFound)
		return
	}
	m, ok := t.sharedMember(w, r)
	if !ok {
		return
	}
	l, err := t.Store.GetSharedWishList(r.Context(), body.Token)
	if err != nil {
		t.wishReadError(w, err)
		return
	}
	buyer := t.sharedBuyer(w, r, l, m)
	writeJSON(w, http.StatusOK, showShared(l, buyer, t.now()))
}

func (t *Tool) purchase(w http.ResponseWriter, r *http.Request) {
	m, ok := t.change(w, r)
	if !ok {
		return
	}
	var body struct {
		ID     string `json:"id"`
		WishID string `json:"wish_id"`
		purchaseAsk
	}
	valid := decode(w, r, &body) && opaqueID(body.ID) && opaqueID(body.WishID)
	p, asked := body.purchase(body.WishID)
	if !valid || !asked {
		writeError(w, http.StatusBadRequest, "bad_request", "send the list, wish, and purchase action")
		return
	}
	resolve := func() (store.WishList, error) { return t.familyList(r.Context(), body.ID) }
	t.setPurchase(w, r, resolve, m, "", p)
}

func (t *Tool) sharedPurchase(w http.ResponseWriter, r *http.Request) {
	if !sharedRequest(w, r) {
		return
	}
	var body struct {
		Token  string `json:"token"`
		WishID string `json:"wish_id"`
		purchaseAsk
	}
	if !decode(w, r, &body) || !secretPattern.MatchString(body.Token) {
		t.wishReadError(w, store.ErrNotFound)
		return
	}
	p, asked := body.purchase(body.WishID)
	if !opaqueID(body.WishID) || !asked {
		writeError(w, http.StatusBadRequest, "bad_request", "send the wish and purchase action")
		return
	}
	m, ok := t.sharedMember(w, r)
	if !ok {
		return
	}
	resolve := func() (store.WishList, error) { return t.Store.GetSharedWishList(r.Context(), body.Token) }
	t.setPurchase(w, r, resolve, m, body.Token, p)
}

func (t *Tool) setPurchase(w http.ResponseWriter, r *http.Request, resolve func() (store.WishList, error), m store.Member, token string, p store.WishPurchase) {
	var buyer wishShopper
	for range 3 {
		p.Now = t.now()
		l, err := resolve()
		if err != nil {
			t.wishReadError(w, err)
			return
		}
		if recipient(l, m) {
			writeError(w, http.StatusForbidden, "not_shopper", "purchase marks are hidden on your own list")
			return
		}
		if buyer.key == "" {
			if token == "" {
				buyer = memberShopper(m)
			} else {
				buyer = t.sharedBuyer(w, r, l, m)
			}
		}
		p.Buyers = buyer.buyers()
		saved, err := t.Store.SetWishPurchase(r.Context(), l, token, buyer.member, p)
		switch {
		case err == nil:
			if token == "" {
				writeJSON(w, http.StatusOK, shown(saved, m, p.Now))
			} else {
				writeJSON(w, http.StatusOK, showShared(saved, buyer, p.Now))
			}
			return
		case errors.Is(err, store.ErrConflict):
			continue
		case errors.Is(err, store.ErrWishPurchased):
			message := "someone already marked this wish purchased"
			if i := slices.IndexFunc(l.Wishes, func(x store.Wish) bool { return x.ID == p.WishID }); i >= 0 && l.Wishes[i].Wanted() > 1 {
				message = "other shoppers already marked some of this wish purchased; check how many are left"
			}
			writeError(w, http.StatusConflict, "already_purchased", message)
		case errors.Is(err, store.ErrWishHeld):
			writeError(w, http.StatusConflict, "held", heldMessage)
		case errors.Is(err, store.ErrWishNotBuyer):
			writeError(w, http.StatusForbidden, "not_buyer", "only the shopper who marked this wish can undo it")
		case errors.Is(err, store.ErrNotFound):
			t.wishReadError(w, err)
		case errors.Is(err, store.ErrAccessChanged) && buyer.member != nil:
			t.refused(w, r, *buyer.member, "change purchase", err)
		default:
			t.unavailable(w, "change purchase", err)
		}
		return
	}
	writeError(w, http.StatusConflict, "conflict", "that list has changed; refresh and try again")
}

const heldMessage = "other shoppers are holding the remaining units for now"

// POST /api/wish/hold: the asking Member holds one unit of a wish for a
// day, or lets their hold go. The recipient of a personal list shops for
// nobody on it, so they are refused as a purchase is.
func (t *Tool) hold(w http.ResponseWriter, r *http.Request) {
	m, ok := t.change(w, r)
	if !ok {
		return
	}
	var body struct {
		ID     string `json:"id"`
		WishID string `json:"wish_id"`
		Action string `json:"action"`
	}
	if !decode(w, r, &body) || !opaqueID(body.ID) || !opaqueID(body.WishID) || body.Action != "reserve" && body.Action != "release" {
		writeError(w, http.StatusBadRequest, "bad_request", "send the list, wish, and whether to reserve or release")
		return
	}
	buyer := memberShopper(m)
	h := store.WishHold{WishID: body.WishID, Buyer: buyer.key}
	for range 3 {
		l, err := t.familyList(r.Context(), body.ID)
		if err != nil {
			t.wishReadError(w, err)
			return
		}
		if recipient(l, m) {
			writeError(w, http.StatusForbidden, "not_shopper", "purchase marks are hidden on your own list")
			return
		}
		h.Now = t.now()
		var saved store.WishList
		if body.Action == "reserve" {
			saved, err = t.Store.HoldWish(r.Context(), l, *buyer.member, h)
		} else {
			saved, err = t.Store.ReleaseWishHold(r.Context(), l, *buyer.member, h)
		}
		switch {
		case err == nil:
			writeJSON(w, http.StatusOK, shown(saved, m, h.Now))
		case errors.Is(err, store.ErrConflict):
			continue
		case errors.Is(err, store.ErrWishPurchased):
			writeError(w, http.StatusConflict, "already_purchased", "every unit of this wish is already marked purchased")
		case errors.Is(err, store.ErrWishHeld):
			writeError(w, http.StatusConflict, "held", heldMessage)
		case errors.Is(err, store.ErrNotFound):
			t.wishReadError(w, err)
		default:
			t.refused(w, r, *buyer.member, "change hold", err)
		}
		return
	}
	writeError(w, http.StatusConflict, "conflict", "that list has changed; refresh and try again")
}

func (t *Tool) familyList(ctx context.Context, id string) (store.WishList, error) {
	lists, err := t.Store.ListWishLists(ctx)
	if err != nil {
		return store.WishList{}, err
	}
	for _, l := range lists {
		if l.ID == id {
			return l, nil
		}
	}
	return store.WishList{}, store.ErrNotFound
}

func (t *Tool) wishReadError(w http.ResponseWriter, err error) {
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "this wish or list is unavailable")
		return
	}
	t.Log.Error("wish lists: read", "err", err)
	writeError(w, http.StatusServiceUnavailable, "unavailable", "the wish list couldn't be read")
}

func sharedRequest(w http.ResponseWriter, r *http.Request) bool {
	w.Header().Set("X-Robots-Tag", "noindex, nofollow")
	w.Header().Set("Referrer-Policy", "no-referrer")
	return sameOriginJSON(w, r)
}

func (t *Tool) sharedMember(w http.ResponseWriter, r *http.Request) (store.Member, bool) {
	if t.Check != nil && t.Store != nil {
		m, signedIn, err := t.Check(w, r)
		if err == nil {
			if !signedIn {
				return store.Member{}, true
			}
			return m, true
		}
		t.Log.Error("wish lists access check", "err", err)
	}
	writeError(w, http.StatusServiceUnavailable, "access_unavailable", "access could not be checked")
	return store.Member{}, false
}

func showShared(l store.WishList, buyer wishShopper, now time.Time) sharedJSON {
	out := sharedJSON{Name: l.Name, Links: slices.Clone(ptrOr(l.Links, nil)), Wishes: shownWishes(l, l.Wishes, buyer, l.Share.ShowNotes, now)}
	if l.Share.ShowListNotes {
		out.Notes = ptrOr(l.Notes, "")
	}
	return out
}

func recipient(l store.WishList, m store.Member) bool {
	return m.Email != "" && l.Kind == store.WishPersonal &&
		l.Owner == store.NormalizeEmail(m.Email) && l.OwnerGeneration == m.Generation
}

func memberBuyer(m store.Member) string {
	return buyerKey("member\x00" + store.NormalizeEmail(m.Email) + "\x00" + m.Generation)
}

func memberShopper(m store.Member) wishShopper {
	return wishShopper{key: memberBuyer(m), member: &store.WishEditor{Email: m.Email, Generation: m.Generation, Need: []string{Grant}}}
}

func (t *Tool) sharedBuyer(w http.ResponseWriter, r *http.Request, l store.WishList, m store.Member) wishShopper {
	if recipient(l, m) {
		return wishShopper{}
	}
	var buyer wishShopper
	if slices.Contains(m.Tools, Grant) {
		buyer = memberShopper(m)
	}
	secret := ""
	if cookie, err := r.Cookie(guestCookie); err == nil && secretPattern.MatchString(cookie.Value) {
		secret = cookie.Value
	}
	if secret == "" {
		if buyer.key != "" {
			return buyer
		}
		secret = newSecret()
	}
	http.SetCookie(w, &http.Cookie{
		Name: guestCookie, Value: secret, Path: SharedPath, MaxAge: 365 * 24 * 60 * 60,
		HttpOnly: true, Secure: t.SecureCookies, SameSite: http.SameSiteLaxMode,
	})
	buyer.guestKey = buyerKey("guest\x00" + secret)
	if buyer.key == "" {
		buyer.key = buyer.guestKey
	}
	return buyer
}

func buyerKey(scope string) string {
	digest := sha256.Sum256([]byte(scope))
	return hex.EncodeToString(digest[:])
}

func newSecret() string {
	var secret [32]byte
	rand.Read(secret[:])
	return hex.EncodeToString(secret[:])
}
