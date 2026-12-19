package wish

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

func (r *racing) HoldWish(ctx context.Context, l store.WishList, shopper store.WishEditor, h store.WishHold) (store.WishList, error) {
	r.first()
	return r.Store.HoldWish(ctx, l, shopper, h)
}

func (r *racing) ReleaseWishHold(ctx context.Context, l store.WishList, shopper store.WishEditor, h store.WishHold) (store.WishList, error) {
	r.first()
	return r.Store.ReleaseWishHold(ctx, l, shopper, h)
}

// failing makes the next purchase fail as a table that stops answering does.
type failing struct {
	store.Store
	mu   sync.Mutex
	next bool
}

func (f *failing) SetWishPurchase(ctx context.Context, l store.WishList, token string, shopper *store.WishEditor, p store.WishPurchase) (store.WishList, error) {
	f.mu.Lock()
	fail := f.next
	f.next = false
	f.mu.Unlock()
	if fail {
		return store.WishList{}, errors.New("the table stopped answering")
	}
	return f.Store.SetWishPurchase(ctx, l, token, shopper, p)
}

func (s *site) hold(cookie *http.Cookie, l listJSON, wishID, action string) answer {
	s.t.Helper()
	return s.post(HoldPath, cookie, map[string]any{"id": l.ID, "wish_id": wishID, "action": action})
}

// seen is what a shopper sees of one wish in the family view, and what a
// visitor sees of it through the link.
func (s *site) seen(cookie *http.Cookie, listName, wishID string) purchaseJSON {
	s.t.Helper()
	for _, w := range s.listNamed(cookie, listName).Wishes {
		if w.ID == wishID {
			return counted(s.t, w)
		}
	}
	s.t.Fatalf("%s has no wish %s", listName, wishID)
	return purchaseJSON{}
}

func (s *site) seenShared(token string, cookie *http.Cookie, wishID string) purchaseJSON {
	s.t.Helper()
	for _, w := range requireShared(s.t, s.shared(token, cookie)).Wishes {
		if w.ID == wishID {
			return counted(s.t, w)
		}
	}
	s.t.Fatalf("the shared list has no wish %s", wishID)
	return purchaseJSON{}
}

// recipientSees is every answer the recipient gets about their list, whole:
// status, headers but the date, and body.
func (s *site) recipientSees(kid *http.Cookie, l listJSON, token string) string {
	s.t.Helper()
	var out strings.Builder
	for _, a := range []answer{
		s.do(http.MethodGet, FamilyPath, kid, ""),
		s.shared(token, kid),
		s.hold(kid, l, wish2, "reserve"),
		s.hold(kid, l, wish2, "release"),
		s.purchase(PurchasePath, "id", l.ID, wish2, kid, true),
	} {
		a.header.Del("Date")
		fmt.Fprintf(&out, "%d %v\n%s\n", a.status, a.header, a.body)
	}
	return out.String()
}

func hours(h int) string {
	return time.Date(2026, 12, 10, 9, 0, 0, 0, time.UTC).Add(time.Duration(h) * time.Hour).Format(time.RFC3339)
}

const shoppingBegins = "2026-12-10T09:00:00Z"

// Two Members, a guest and the recipient share one list that asks for one
// book. A Member's hold keeps the book for a day, to the second, and nobody
// else can buy it or hold it meanwhile. Nobody but the holder is told who
// holds it, and the recipient's answers never change, whatever anyone does.
// Once the day is out, the hold counts for nothing at all, and the guest buys
// the book.
func TestAHoldKeepsTheLastUnitForADayAndTheRecipientNeverKnows(t *testing.T) {
	s := newSite(t)
	kid, sib, owner := s.signIn(kidEmail), s.signIn(sibEmail), s.signIn(ownerEmail)
	l, token := kitesAndABook(t, s)
	guest := requireGuest(t, s.shared(token, nil))
	s.at(shoppingBegins)
	untouched := s.recipientSees(kid, l, token)
	if !strings.Contains(untouched, "not_shopper") {
		t.Fatalf("the recipient is not refused as a shopper: %s", untouched)
	}

	a := s.hold(sib, l, wish2, "reserve")
	if got := counted(t, requireList(t, a).Wishes[1]); got != (purchaseJSON{Held: 1, HoldEnds: hours(24)}) {
		t.Fatalf("a hold, as its holder is told: %+v", got)
	}
	if got := s.seen(owner, "Kid", wish2); got != (purchaseJSON{Held: 1}) {
		t.Fatalf("another Member sees %+v", got)
	}
	if got := s.seenShared(token, guest, wish2); got != (purchaseJSON{Held: 1}) {
		t.Fatalf("the guest sees %+v", got)
	}
	if got := s.seenShared(token, sib, wish2); got != (purchaseJSON{Held: 1, HoldEnds: hours(24)}) {
		t.Fatalf("the holder, through the link, sees %+v", got)
	}
	sibKey := memberBuyer(store.Member{Email: sibEmail, Generation: "sib-1"})
	for name, a := range map[string]answer{
		"the guest": s.shared(token, guest), "the Member": s.do(http.MethodGet, FamilyPath, owner, ""),
		"the visitor": s.shared(token, nil), "the recipient": s.do(http.MethodGet, FamilyPath, kid, ""),
	} {
		if strings.Contains(a.body, sibEmail) || strings.Contains(a.body, sibKey) || strings.Contains(a.body, "hold_ends") {
			t.Errorf("%s was told who holds the book: %s", name, a.body)
		}
	}
	if got := s.recipientSees(kid, l, token); got != untouched {
		t.Fatalf("a hold changed what the recipient is told:\n%s\nwas\n%s", got, untouched)
	}

	// The hold keeps the book from everyone else, the guest, a Member
	// through the link and another Member, and holding it again keeps its time.
	s.at("2026-12-10T10:00:00Z")
	for name, a := range map[string]answer{
		"a guest buying":   s.purchase(SharedPurchasePath, "token", token, wish2, guest, true),
		"a Member buying":  s.purchase(PurchasePath, "id", l.ID, wish2, owner, true),
		"a Member holding": s.hold(owner, l, wish2, "reserve"),
	} {
		if a.status != http.StatusConflict || a.code() != "held" || !strings.Contains(a.body, "holding the remaining units") {
			t.Errorf("%s: %d %s", name, a.status, a.body)
		}
	}
	if got := counted(t, requireList(t, s.hold(sib, l, wish2, "reserve")).Wishes[1]); got != (purchaseJSON{Held: 1, HoldEnds: hours(24)}) {
		t.Fatalf("holding again moved the end: %+v", got)
	}
	if got := s.recipientSees(kid, l, token); got != untouched {
		t.Fatalf("what the recipient is told changed while the book was held:\n%s", got)
	}

	// One second before it ends the hold still keeps the book, and at its
	// end it keeps nothing, with nothing having cleaned it up.
	s.at("2026-12-11T08:59:59Z")
	if a := s.purchase(SharedPurchasePath, "token", token, wish2, guest, true); a.status != http.StatusConflict || a.code() != "held" {
		t.Fatalf("a purchase a second early: %d %s", a.status, a.body)
	}
	s.at(hours(24))
	if got := s.seen(owner, "Kid", wish2); got != (purchaseJSON{}) {
		t.Fatalf("a hold that ended still counts: %+v", got)
	}
	if got := s.seenShared(token, sib, wish2); got != (purchaseJSON{}) {
		t.Fatalf("the holder, past its end, sees %+v", got)
	}
	if got := s.recipientSees(kid, l, token); got != untouched {
		t.Fatalf("what the recipient is told changed when the hold ended:\n%s", got)
	}
	got := counted(t, requireShared(t, s.purchase(SharedPurchasePath, "token", token, wish2, guest, true)).Wishes[1])
	if got != want(true, 1, 1) {
		t.Fatalf("the guest's purchase: %+v", got)
	}

	// Every view, read again, tells the same: the book is bought, once, by
	// the guest, and nobody holds it.
	for name, c := range map[string]struct {
		got  purchaseJSON
		want purchaseJSON
	}{
		"the guest":               {s.seenShared(token, guest, wish2), want(true, 1, 1)},
		"a visitor":               {s.seenShared(token, nil, wish2), want(true, 1, 0)},
		"the holder":              {s.seen(sib, "Kid", wish2), want(true, 1, 0)},
		"the holder, by the link": {s.seenShared(token, sib, wish2), want(true, 1, 0)},
		"another Member":          {s.seen(owner, "Kid", wish2), want(true, 1, 0)},
	} {
		if c.got != c.want {
			t.Errorf("%s: %+v, want %+v", name, c.got, c.want)
		}
	}
	if a := s.hold(sib, l, wish2, "reserve"); a.status != http.StatusConflict || a.code() != "already_purchased" {
		t.Fatalf("a hold on a bought wish: %d %s", a.status, a.body)
	}
	if got := s.recipientSees(kid, l, token); got != untouched {
		t.Fatalf("a purchase changed what the recipient is told:\n%s", got)
	}
}

// A Member who holds a unit of a wish for two buys it as they hold it: the
// hold is spent on exactly one unit, the other unit is left to the others,
// and what a failed purchase leaves is the hold, which is still the
// holder's.
func TestBuyingWhatYouHoldBuysExactlyOneUnit(t *testing.T) {
	s := newSite(t)
	faulty := &failing{Store: s.wrap}
	s.tool.Store = faulty
	kid, sib, owner := s.signIn(kidEmail), s.signIn(sibEmail), s.signIn(ownerEmail)
	l := requireList(t, s.save(kid, input{ID: listA, Kind: store.WishPersonal, Name: "Kid", Wishes: []wishJSON{{ID: wish1, Title: "Kites", Quantity: 2}}}))
	l = requireList(t, s.share(kid, l, "enable", false))
	token := requireShare(t, l)
	guest := requireGuest(t, s.shared(token, nil))
	s.at(shoppingBegins)

	requireList(t, s.hold(sib, l, wish1, "reserve"))
	if got := s.seen(sib, "Kid", wish1); got != (purchaseJSON{Held: 1, HoldEnds: hours(24)}) {
		t.Fatalf("one of two held: %+v", got)
	}
	// The other unit is anyone's, and the held one is not.
	requireShared(t, s.claim(SharedPurchasePath, "token", token, wish1, guest, 1))
	if got := s.seen(owner, "Kid", wish1); got != (purchaseJSON{Total: 1, Held: 1}) {
		t.Fatalf("one bought and one held: %+v", got)
	}
	for name, a := range map[string]answer{
		"a second unit for the guest": s.claim(SharedPurchasePath, "token", token, wish1, guest, 2),
		"a Member buying":             s.purchase(PurchasePath, "id", l.ID, wish1, owner, true),
		"a Member holding":            s.hold(owner, l, wish1, "reserve"),
	} {
		if a.status != http.StatusConflict || a.code() != "held" {
			t.Errorf("%s: %d %s", name, a.status, a.body)
		}
	}

	// A purchase that fails leaves the hold as it was, to be tried again.
	faulty.mu.Lock()
	faulty.next = true
	faulty.mu.Unlock()
	if a := s.purchase(PurchasePath, "id", l.ID, wish1, sib, true); a.status != http.StatusServiceUnavailable {
		t.Fatalf("a purchase the table could not make: %d %s", a.status, a.body)
	}
	if got := s.seen(sib, "Kid", wish1); got != (purchaseJSON{Total: 1, Held: 1, HoldEnds: hours(24)}) {
		t.Fatalf("a failed purchase changed the hold: %+v", got)
	}

	// The purchase is the holder's one unit, and the hold is spent.
	got := counted(t, requireList(t, s.purchase(PurchasePath, "id", l.ID, wish1, sib, true)).Wishes[0])
	if got != want(true, 2, 1) {
		t.Fatalf("the purchase of a held unit: %+v", got)
	}
	for name, c := range map[string]struct{ got, want purchaseJSON }{
		"the holder":  {s.seen(sib, "Kid", wish1), want(true, 2, 1)},
		"the guest":   {s.seenShared(token, guest, wish1), want(true, 2, 1)},
		"the Member":  {s.seen(owner, "Kid", wish1), want(true, 2, 0)},
		"the visitor": {s.seenShared(token, nil, wish1), want(true, 2, 0)},
	} {
		if c.got != c.want {
			t.Errorf("%s, read again: %+v, want %+v", name, c.got, c.want)
		}
	}
	// Undone, the unit is anyone's again, and the hold does not come back.
	undone := counted(t, requireList(t, s.claim(PurchasePath, "id", l.ID, wish1, sib, 0)).Wishes[0])
	if undone != want(false, 1, 0) {
		t.Fatalf("the purchase undone: %+v", undone)
	}
}

// Only the Member who holds a unit releases it or buys it with the hold.
// Another Member's release changes nothing, a guest and a visitor have no
// hold to make, and the recipient is refused as for a purchase.
func TestOnlyTheHolderReleasesTheHold(t *testing.T) {
	s := newSite(t)
	kid, sib, owner := s.signIn(kidEmail), s.signIn(sibEmail), s.signIn(ownerEmail)
	l, token := kitesAndABook(t, s)
	guest := requireGuest(t, s.shared(token, nil))
	s.at(shoppingBegins)
	requireList(t, s.hold(sib, l, wish2, "reserve"))

	if got := counted(t, requireList(t, s.hold(owner, l, wish2, "release")).Wishes[1]); got != (purchaseJSON{Held: 1}) {
		t.Fatalf("another Member's release: %+v", got)
	}
	if a := s.purchase(PurchasePath, "id", l.ID, wish2, owner, true); a.status != http.StatusConflict || a.code() != "held" {
		t.Fatalf("another Member's purchase: %d %s", a.status, a.body)
	}
	for name, cookie := range map[string]*http.Cookie{"a guest": guest, "a visitor": nil} {
		if a := s.hold(cookie, l, wish2, "release"); a.status != http.StatusUnauthorized || a.code() != "signed_out" {
			t.Errorf("%s: %d %s", name, a.status, a.body)
		}
	}
	if a := s.hold(kid, l, wish2, "release"); a.status != http.StatusForbidden || a.code() != "not_shopper" {
		t.Errorf("the recipient: %d %s", a.status, a.body)
	}
	if got := s.seen(sib, "Kid", wish2); got != (purchaseJSON{Held: 1, HoldEnds: hours(24)}) {
		t.Fatalf("the hold after all of that: %+v", got)
	}

	if got := counted(t, requireList(t, s.hold(sib, l, wish2, "release")).Wishes[1]); got != (purchaseJSON{}) {
		t.Fatalf("the holder's release: %+v", got)
	}
	if got := counted(t, requireList(t, s.hold(sib, l, wish2, "release")).Wishes[1]); got != (purchaseJSON{}) {
		t.Fatalf("a second release: %+v", got)
	}
	// Released, the unit is anyone's at once.
	requireShared(t, s.purchase(SharedPurchasePath, "token", token, wish2, guest, true))
	if got := s.seen(sib, "Kid", wish2); got != want(true, 1, 0) {
		t.Fatalf("the unit bought after the release: %+v", got)
	}
}

// A hold and a purchase that race for the last unit leave one winner, in
// whichever order the table sees them, and the loser is told why.
func TestRacingForTheLastUnitHasOneWinner(t *testing.T) {
	setUp := func(t *testing.T) (*site, listJSON, string, *http.Cookie, *http.Cookie, *http.Cookie) {
		s := newSite(t)
		sib, owner := s.signIn(sibEmail), s.signIn(ownerEmail)
		l, token := kitesAndABook(t, s)
		s.at(shoppingBegins)
		return s, l, token, sib, owner, requireGuest(t, s.shared(token, nil))
	}
	t.Run("the hold lands between a purchase's read and its write", func(t *testing.T) {
		s, l, token, sib, owner, guest := setUp(t)
		s.wrap.mu.Lock()
		s.wrap.before = func() { requireList(t, s.hold(owner, l, wish2, "reserve")) }
		s.wrap.mu.Unlock()
		if a := s.purchase(SharedPurchasePath, "token", token, wish2, guest, true); a.status != http.StatusConflict || a.code() != "held" {
			t.Fatalf("the purchase: %d %s", a.status, a.body)
		}
		if got := s.seen(sib, "Kid", wish2); got != (purchaseJSON{Held: 1}) {
			t.Fatalf("after the race: %+v", got)
		}
	})
	t.Run("the purchase lands between a hold's read and its write", func(t *testing.T) {
		s, l, token, sib, owner, guest := setUp(t)
		s.wrap.mu.Lock()
		s.wrap.before = func() { requireShared(t, s.purchase(SharedPurchasePath, "token", token, wish2, guest, true)) }
		s.wrap.mu.Unlock()
		if a := s.hold(owner, l, wish2, "reserve"); a.status != http.StatusConflict || a.code() != "already_purchased" {
			t.Fatalf("the hold: %d %s", a.status, a.body)
		}
		if got := s.seen(sib, "Kid", wish2); got != want(true, 1, 0) {
			t.Fatalf("after the race: %+v", got)
		}
	})
	t.Run("one hold lands between another's read and its write", func(t *testing.T) {
		s, l, _, sib, owner, _ := setUp(t)
		s.wrap.mu.Lock()
		s.wrap.before = func() { requireList(t, s.hold(sib, l, wish2, "reserve")) }
		s.wrap.mu.Unlock()
		if a := s.hold(owner, l, wish2, "reserve"); a.status != http.StatusConflict || a.code() != "held" {
			t.Fatalf("the second hold: %d %s", a.status, a.body)
		}
		if got := s.seen(sib, "Kid", wish2); got != (purchaseJSON{Held: 1, HoldEnds: hours(24)}) {
			t.Fatalf("after the race: %+v", got)
		}
	})
	t.Run("all at once", func(t *testing.T) {
		s, l, token, sib, owner, _ := setUp(t)
		var wg sync.WaitGroup
		results := make(chan answer, 8)
		ask := func(f func() answer) {
			wg.Add(1)
			go func() { defer wg.Done(); results <- f() }()
		}
		ask(func() answer { return s.hold(sib, l, wish2, "reserve") })
		ask(func() answer { return s.hold(owner, l, wish2, "reserve") })
		for range 3 {
			ask(func() answer { return s.purchase(SharedPurchasePath, "token", token, wish2, nil, true) })
		}
		ask(func() answer { return s.purchase(PurchasePath, "id", l.ID, wish2, sib, true) })
		wg.Wait()
		close(results)
		won := 0
		for a := range results {
			switch {
			case a.status == http.StatusOK:
				won++
			case a.status != http.StatusConflict || a.code() != "held" && a.code() != "already_purchased":
				t.Errorf("a loser was told %d %s", a.status, a.body)
			}
		}
		// A holder who then buys is two winners in turn, but a unit is never
		// both held and bought.
		got := s.seen(owner, "Kid", wish2)
		if won < 1 || won > 2 || got.Total+got.Held != 1 {
			t.Fatalf("%d winners, and the unit reads %+v", won, got)
		}
	})
}

// Holds count against a wish only as far as the wish asks for units now. An
// editor who lowers the quantity keeps the holds, which keep nothing past the
// quantity, earliest first, and count again if the quantity rises. A wish
// removed, received and restored, or moved is a wish with no holds.
func TestHoldsFollowTheQuantityAndNeverTheWish(t *testing.T) {
	s := newSite(t)
	kid, sib, owner := s.signIn(kidEmail), s.signIn(sibEmail), s.signIn(ownerEmail)
	kites := func(n int) wishJSON { return wishJSON{ID: wish1, Title: "Kites", Quantity: quantity(n)} }
	l := requireList(t, s.save(kid, input{ID: listA, Kind: store.WishPersonal, Name: "Kid", Wishes: []wishJSON{kites(2), {ID: wish2, Title: "A book"}}}))
	l = requireList(t, s.share(kid, l, "enable", false))
	token := requireShare(t, l)
	guest := requireGuest(t, s.shared(token, nil))
	s.at(shoppingBegins)
	requireList(t, s.hold(sib, l, wish1, "reserve"))
	s.at("2026-12-10T09:30:00Z")
	requireList(t, s.hold(owner, l, wish1, "reserve"))
	const first, second = "2026-12-11T09:00:00Z", "2026-12-11T09:30:00Z"
	both := func(a, b purchaseJSON) {
		t.Helper()
		if got := s.seen(sib, "Kid", wish1); got != a {
			t.Errorf("the first holder sees %+v, not %+v", got, a)
		}
		if got := s.seen(owner, "Kid", wish1); got != b {
			t.Errorf("the second holder sees %+v, not %+v", got, b)
		}
	}
	both(purchaseJSON{Held: 2, HoldEnds: first}, purchaseJSON{Held: 2, HoldEnds: second})

	l = requireList(t, s.save(kid, input{ID: l.ID, Kind: l.Kind, Name: l.Name, Revision: l.Revision, Wishes: []wishJSON{kites(1), {ID: wish2, Title: "A book"}}}))
	both(purchaseJSON{Held: 1, HoldEnds: first}, purchaseJSON{Held: 1})
	if got := s.seenShared(token, guest, wish1); got != (purchaseJSON{Held: 1}) {
		t.Fatalf("the guest, with the quantity lowered: %+v", got)
	}
	// The second shopper's hold keeps nothing now, so asking for one again is
	// refused, not answered as though a unit were theirs.
	if a := s.hold(owner, l, wish1, "reserve"); a.status != http.StatusConflict || a.code() != "held" {
		t.Fatalf("holding again past the quantity: %d %s", a.status, a.body)
	}
	l = requireList(t, s.save(kid, input{ID: l.ID, Kind: l.Kind, Name: l.Name, Revision: l.Revision, Wishes: []wishJSON{kites(2), {ID: wish2, Title: "A book"}}}))
	both(purchaseJSON{Held: 2, HoldEnds: first}, purchaseJSON{Held: 2, HoldEnds: second})

	// Taken off the list and put back, it is a new wish with no holds.
	l = requireList(t, s.save(kid, input{ID: l.ID, Kind: l.Kind, Name: l.Name, Revision: l.Revision, Wishes: []wishJSON{{ID: wish2, Title: "A book"}}}))
	l = requireList(t, s.save(kid, input{ID: l.ID, Kind: l.Kind, Name: l.Name, Revision: l.Revision, Wishes: []wishJSON{kites(2), {ID: wish2, Title: "A book"}}}))
	both(purchaseJSON{}, purchaseJSON{})

	// Received and restored, the same.
	requireList(t, s.hold(sib, l, wish1, "reserve"))
	l = requireList(t, s.receive(kid, l, wish1, "receive"))
	l = requireList(t, s.receive(kid, l, wish1, "restore"))
	both(purchaseJSON{}, purchaseJSON{})
	if got := s.seenShared(token, guest, wish1); got != (purchaseJSON{}) {
		t.Fatalf("the guest, with the wish restored: %+v", got)
	}
}

// A wish moved to another list, and back, brings no hold with it.
func TestAHoldDoesNotMoveWithItsWish(t *testing.T) {
	s := newSite(t)
	owner, sib := s.signIn(ownerEmail), s.signIn(sibEmail)
	baby := requireList(t, s.save(owner, input{ID: listA, Kind: store.WishManaged, Name: "Baby", Wishes: []wishJSON{{ID: wish1, Title: "Rattle"}}}))
	grandpa := requireList(t, s.save(owner, input{ID: listB, Kind: store.WishManaged, Name: "Grandpa", Wishes: []wishJSON{{ID: wish2, Title: "Socks"}}}))
	s.at(shoppingBegins)
	requireList(t, s.hold(sib, baby, wish1, "reserve"))
	if got := s.seen(sib, "Baby", wish1); got != (purchaseJSON{Held: 1, HoldEnds: hours(24)}) {
		t.Fatalf("the hold: %+v", got)
	}
	baby, grandpa = requireMoved(t, s.move(owner, baby, grandpa, wish1))
	if got := s.seen(sib, "Grandpa", wish1); got != (purchaseJSON{}) {
		t.Fatalf("the moved wish: %+v", got)
	}
	requireMoved(t, s.move(owner, grandpa, baby, wish1))
	if got := s.seen(sib, "Baby", wish1); got != (purchaseJSON{}) {
		t.Fatalf("the wish moved back: %+v", got)
	}
	// And on a managed list a Member may hold, as they may buy, with no
	// grant of their own beyond the Tool's.
	requireList(t, s.hold(sib, baby, wish1, "reserve"))
	if got := s.seen(owner, "Baby", wish1); got != (purchaseJSON{Held: 1}) {
		t.Fatalf("a hold on a managed list: %+v", got)
	}
}

// A hold request is checked as a purchase is: signed in with the grant, from
// The Lobby, as JSON, for a list and a wish that are there, and for a Member
// who shops, which a list's recipient does not.
func TestHoldRequestsAreCheckedLikePurchases(t *testing.T) {
	s := newSite(t)
	sib, plain := s.signIn(sibEmail), s.signIn(plainEmail)
	l, _ := kitesAndABook(t, s)
	s.at(shoppingBegins)
	good := `{"id":"` + l.ID + `","wish_id":"` + wish2 + `","action":"reserve"`
	for name, c := range map[string]struct {
		cookie *http.Cookie
		body   string
		header []string
		status int
		code   string
	}{
		"a visitor":          {nil, good + `}`, nil, http.StatusUnauthorized, "signed_out"},
		"no grant":           {plain, good + `}`, nil, http.StatusForbidden, "no_access"},
		"another site":       {sib, good + `}`, []string{"Sec-Fetch-Site", "cross-site"}, http.StatusForbidden, "cross_site"},
		"a sibling site":     {sib, good + `}`, []string{"Sec-Fetch-Site", "same-site"}, http.StatusForbidden, "cross_site"},
		"no action":          {sib, `{"id":"` + l.ID + `","wish_id":"` + wish2 + `"}`, nil, http.StatusBadRequest, "bad_request"},
		"another action":     {sib, `{"id":"` + l.ID + `","wish_id":"` + wish2 + `","action":"keep"}`, nil, http.StatusBadRequest, "bad_request"},
		"a list that isn't":  {sib, `{"id":"nope","wish_id":"` + wish2 + `","action":"reserve"}`, nil, http.StatusBadRequest, "bad_request"},
		"a wish that isn't":  {sib, `{"id":"` + l.ID + `","wish_id":"nope","action":"reserve"}`, nil, http.StatusBadRequest, "bad_request"},
		"an unknown list":    {sib, `{"id":"` + listC + `","wish_id":"` + wish2 + `","action":"reserve"}`, nil, http.StatusNotFound, "not_found"},
		"an unknown wish":    {sib, `{"id":"` + l.ID + `","wish_id":"` + listC + `","action":"reserve"}`, nil, http.StatusNotFound, "not_found"},
		"not JSON":           {sib, `{"id":`, nil, http.StatusBadRequest, "bad_request"},
		"an unknown release": {sib, `{"id":"` + l.ID + `","wish_id":"` + listC + `","action":"release"}`, nil, http.StatusNotFound, "not_found"},
	} {
		if a := s.do(http.MethodPost, HoldPath, c.cookie, c.body, c.header...); a.status != c.status || a.code() != c.code {
			t.Errorf("%s: %d %s, want %d %s", name, a.status, a.body, c.status, c.code)
		}
	}
	req, _ := http.NewRequest(http.MethodPost, s.srv.URL+HoldPath, strings.NewReader(good+`}`))
	req.Header.Set("Content-Type", "text/plain")
	req.AddCookie(sib)
	res, err := s.srv.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusUnsupportedMediaType {
		t.Errorf("text: %d", res.StatusCode)
	}
	if got := s.seen(sib, "Kid", wish2); got != (purchaseJSON{}) {
		t.Fatalf("a refused request held a unit: %+v", got)
	}
}
