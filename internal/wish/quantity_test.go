package wish

import (
	"net/http"
	"strconv"
	"strings"
	"testing"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

func (s *site) claim(path, listKey, list, wishID string, cookie *http.Cookie, n int) answer {
	s.t.Helper()
	return s.post(path, cookie, map[string]any{listKey: list, "wish_id": wishID, "quantity": n})
}

func counted(t *testing.T, w wishJSON) purchaseJSON {
	t.Helper()
	if w.Purchase == nil {
		t.Fatalf("%s has no purchases shown", w.Title)
	}
	return *w.Purchase
}

func want(purchased bool, total, yours int) purchaseJSON {
	return purchaseJSON{Purchased: purchased, CanUndo: yours > 0, Total: total, Yours: yours}
}

func kitesAndABook(t *testing.T, s *site) (listJSON, string) {
	t.Helper()
	kid := s.signIn(kidEmail)
	l := requireList(t, s.save(kid, input{ID: listA, Kind: store.WishPersonal, Name: "Kid", Wishes: []wishJSON{
		{ID: wish1, Title: "Kites", Quantity: 3}, {ID: wish2, Title: "A book"},
	}}))
	l = requireList(t, s.share(kid, l, "enable", false))
	return l, requireShare(t, l)
}

// A wish asks for a whole number of units from one to ten. One sent without
// a quantity asks for one, and one asking for one is sent as before
// quantities.
func TestWishQuantitiesAreWholeNumbersFromOneToTen(t *testing.T) {
	s := newSite(t)
	kid := s.signIn(kidEmail)
	body := func(revision int64, id, q string) string {
		return `{"id":"` + id + `","kind":"personal","name":"Kid","revision":` + strconv.FormatInt(revision, 10) +
			`,"wishes":[{"id":"` + wish1 + `","title":"Kites"` + q + `}]}`
	}
	for name, q := range map[string]string{
		"zero": `,"quantity":0`, "negative": `,"quantity":-1`, "eleven": `,"quantity":11`, "a fraction": `,"quantity":1.5`,
		"text": `,"quantity":"3"`, "a boolean": `,"quantity":true`, "an exponent": `,"quantity":1e1`, "huge": `,"quantity":1e30`,
	} {
		a := s.do(http.MethodPut, ListsPath, kid, body(0, listA, q))
		if a.status != http.StatusBadRequest || a.code() != "bad_request" || !strings.Contains(a.body, "quantity") {
			t.Errorf("%s: %d %s", name, a.status, a.body)
		}
	}
	if f := s.family(kid); len(f.Lists) != 0 {
		t.Fatalf("a refused quantity wrote %+v", f)
	}
	l := requireList(t, s.do(http.MethodPut, ListsPath, kid, body(0, listA, "")))
	for _, c := range []struct {
		q    string
		want quantity
	}{{`,"quantity":10`, 10}, {`,"quantity":null`, 0}, {`,"quantity":2`, 2}, {"", 2}, {`,"quantity":1`, 0}} {
		a := s.do(http.MethodPut, ListsPath, kid, body(l.Revision, l.ID, c.q))
		l = requireList(t, a)
		if l.Wishes[0].Quantity != c.want || c.want == 0 && strings.Contains(a.body, "quantity") {
			t.Errorf("sent %q: %s", c.q, a.body)
		}
	}
}

// A purchase asks either purchased, as before quantities, or for the
// shopper's count, from none to ten. Anything else changes nothing. The link's
// route answers a body it can't read as it does an inactive link.
func TestPurchaseRequestsNameOneCount(t *testing.T) {
	s := newSite(t)
	sib := s.signIn(sibEmail)
	l, token := kitesAndABook(t, s)
	guest := requireGuest(t, s.shared(token, nil))
	for name, ask := range map[string]string{
		"both":       `"purchased":true,"quantity":1`,
		"neither":    `"note":"x"`,
		"a null":     `"quantity":null`,
		"negative":   `"quantity":-1`,
		"eleven":     `"quantity":11`,
		"a fraction": `"quantity":1.5`,
		"text":       `"quantity":"1"`,
		"a boolean":  `"quantity":true`,
	} {
		if a := s.do(http.MethodPost, PurchasePath, sib, `{"id":"`+l.ID+`","wish_id":"`+wish1+`",`+ask+`}`); a.status != http.StatusBadRequest || a.code() != "bad_request" {
			t.Errorf("family, %s: %d %s", name, a.status, a.body)
		}
		a := s.do(http.MethodPost, SharedPurchasePath, guest, `{"token":"`+token+`","wish_id":"`+wish1+`",`+ask+`}`)
		if (a.status != http.StatusBadRequest || a.code() != "bad_request") && (a.status != http.StatusNotFound || a.code() != "not_found") {
			t.Errorf("shared, %s: %d %s", name, a.status, a.body)
		}
	}
	if got := counted(t, requireShared(t, s.shared(token, nil)).Wishes[0]); got != want(false, 0, 0) {
		t.Fatalf("a refused request changed the purchases: %+v", got)
	}
}

// Each shopper, a guest's browser or a signed-in Member, holds their own
// count and sees only the total beside it. Nobody gets more than the wish
// asks for, and a wish for one works as it did before quantities.
func TestShoppersEachHoldTheirOwnCount(t *testing.T) {
	s := newSite(t)
	sib, owner := s.signIn(sibEmail), s.signIn(ownerEmail)
	l, token := kitesAndABook(t, s)
	ada, bea := requireGuest(t, s.shared(token, nil)), requireGuest(t, s.shared(token, nil))
	shared := func(cookie *http.Cookie, n int) answer {
		return s.claim(SharedPurchasePath, "token", token, wish1, cookie, n)
	}
	kites := func(a answer) purchaseJSON {
		t.Helper()
		got := requireShared(t, a).Wishes[0]
		if got.Quantity != 3 {
			t.Fatalf("the kites ask for %d", got.Quantity)
		}
		return counted(t, got)
	}
	family := func(a answer) purchaseJSON {
		t.Helper()
		return counted(t, requireList(t, a).Wishes[0])
	}

	if got := kites(shared(ada, 2)); got != want(false, 2, 2) {
		t.Fatalf("a guest's two: %+v", got)
	}
	a := s.claim(PurchasePath, "id", l.ID, wish1, sib, 2)
	if a.status != http.StatusConflict || a.code() != "already_purchased" || !strings.Contains(a.body, "how many are left") {
		t.Fatalf("two more than are left: %d %s", a.status, a.body)
	}
	if got := family(s.claim(PurchasePath, "id", l.ID, wish1, sib, 1)); got != want(true, 3, 1) {
		t.Fatalf("a Member's last one: %+v", got)
	}
	if got := kites(s.shared(token, bea)); got != want(true, 3, 0) {
		t.Fatalf("another guest: %+v", got)
	}
	for name, c := range map[string]struct {
		a    answer
		code string
	}{
		"a mark":       {s.purchase(SharedPurchasePath, "token", token, wish1, bea, true), "already_purchased"},
		"a count":      {shared(bea, 1), "already_purchased"},
		"an undo":      {shared(bea, 0), "not_buyer"},
		"old undo":     {s.purchase(SharedPurchasePath, "token", token, wish1, bea, false), "not_buyer"},
		"by the Owner": {s.claim(PurchasePath, "id", l.ID, wish1, owner, 1), "already_purchased"},
	} {
		if c.a.code() != c.code {
			t.Errorf("%s with none left: %d %s", name, c.a.status, c.a.body)
		}
	}
	if got := kites(s.purchase(SharedPurchasePath, "token", token, wish1, ada, true)); got != want(true, 3, 2) {
		t.Fatalf("a mark took units from a larger count: %+v", got)
	}
	if got := kites(shared(ada, 2)); got != want(true, 3, 2) {
		t.Fatalf("the same count again: %+v", got)
	}
	if got := kites(shared(ada, 1)); got != want(false, 2, 1) {
		t.Fatalf("one fewer: %+v", got)
	}
	if got := kites(shared(bea, 1)); got != want(true, 3, 1) {
		t.Fatalf("the other guest's one: %+v", got)
	}
	if got := counted(t, s.family(owner).Lists[0].Wishes[0]); got != want(true, 3, 0) {
		t.Fatalf("a Member who bought none: %+v", got)
	}
	for _, private := range []string{ada.Value, bea.Value, sibEmail, buyerKey("guest\x00" + ada.Value), memberBuyer(store.Member{Email: sibEmail, Generation: "sib-1"})} {
		for _, a := range []answer{s.shared(token, bea), s.do(http.MethodGet, FamilyPath, owner, "")} {
			if strings.Contains(a.body, private) {
				t.Fatalf("a shopper was shown another buyer: %s", a.body)
			}
		}
	}

	// A wish for one: Mark purchased and Undo purchased, as before.
	book := func(a answer) purchaseJSON {
		t.Helper()
		got := requireShared(t, a).Wishes[1]
		if got.Quantity != 0 {
			t.Fatalf("the book was sent a quantity: %+v", got)
		}
		return counted(t, got)
	}
	if got := book(s.purchase(SharedPurchasePath, "token", token, wish2, ada, true)); got != want(true, 1, 1) {
		t.Fatalf("a guest's mark: %+v", got)
	}
	if a := s.purchase(PurchasePath, "id", l.ID, wish2, sib, true); a.status != http.StatusConflict || a.code() != "already_purchased" || !strings.Contains(a.body, "someone already marked") {
		t.Fatalf("a second mark: %d %s", a.status, a.body)
	}
	if a := s.purchase(PurchasePath, "id", l.ID, wish2, sib, false); a.status != http.StatusForbidden || a.code() != "not_buyer" {
		t.Fatalf("another's undo: %d %s", a.status, a.body)
	}
	if got := book(s.purchase(SharedPurchasePath, "token", token, wish2, ada, false)); got != want(false, 0, 0) {
		t.Fatalf("the guest's undo: %+v", got)
	}
}

// An editor who asks for fewer than are bought sees their save go through:
// purchases move a revision of their own. The wish shows as purchased, and
// buyers can only take theirs back. An editor's stale save is refused.
func TestLoweringAQuantityBelowItsPurchases(t *testing.T) {
	s := newSite(t)
	kid, sib := s.signIn(kidEmail), s.signIn(sibEmail)
	l, token := kitesAndABook(t, s)
	guest := requireGuest(t, s.shared(token, nil))
	requireShared(t, s.claim(SharedPurchasePath, "token", token, wish1, guest, 2))
	requireList(t, s.claim(PurchasePath, "id", l.ID, wish1, sib, 1))
	if read := s.family(kid).Lists[0]; read.Revision != l.Revision {
		t.Fatalf("purchases moved the editor's revision from %d to %d", l.Revision, read.Revision)
	}
	lowered := input{ID: l.ID, Kind: l.Kind, Name: l.Name, Revision: l.Revision, Wishes: []wishJSON{{ID: wish1, Title: "Kites", Quantity: 1}, {ID: wish2, Title: "A book"}}}
	saved := requireList(t, s.save(kid, lowered))
	stale := lowered
	stale.Wishes = []wishJSON{{ID: wish1, Title: "Kites", Quantity: 5}, {ID: wish2, Title: "A book"}}
	if a := s.save(kid, stale); a.status != http.StatusConflict || a.code() != "conflict" {
		t.Fatalf("a stale save: %d %s", a.status, a.body)
	}
	if got := s.family(kid).Lists[0]; got.Revision != saved.Revision || got.Wishes[0].Quantity != 0 {
		t.Fatalf("after the stale save: %+v", got)
	}
	kites := func(a answer) purchaseJSON {
		t.Helper()
		return counted(t, requireShared(t, a).Wishes[0])
	}
	if got := kites(s.shared(token, guest)); got != want(true, 3, 2) {
		t.Fatalf("after lowering: %+v", got)
	}
	if a := s.claim(PurchasePath, "id", l.ID, wish1, sib, 2); a.code() != "already_purchased" {
		t.Fatalf("one more after lowering: %d %s", a.status, a.body)
	}
	if got := kites(s.claim(SharedPurchasePath, "token", token, wish1, guest, 1)); got != want(true, 2, 1) {
		t.Fatalf("one fewer after lowering: %+v", got)
	}
	if got := kites(s.claim(SharedPurchasePath, "token", token, wish1, guest, 0)); got != want(true, 1, 0) {
		t.Fatalf("an undo after lowering: %+v", got)
	}
	if got := counted(t, requireList(t, s.claim(PurchasePath, "id", l.ID, wish1, sib, 0)).Wishes[0]); got != want(false, 0, 0) {
		t.Fatalf("the last undo: %+v", got)
	}
}

// Replacing or turning off the link keeps every count and whose it is.
func TestCountsSurviveShareChanges(t *testing.T) {
	s := newSite(t)
	kid, sib := s.signIn(kidEmail), s.signIn(sibEmail)
	l, token := kitesAndABook(t, s)
	guest := requireGuest(t, s.shared(token, nil))
	requireShared(t, s.claim(SharedPurchasePath, "token", token, wish1, guest, 2))
	requireList(t, s.claim(PurchasePath, "id", l.ID, wish1, sib, 1))
	l = requireList(t, s.share(kid, l, "replace", false))
	if a := s.claim(SharedPurchasePath, "token", token, wish1, guest, 1); a.status != http.StatusNotFound {
		t.Fatalf("the replaced link changed a count: %d %s", a.status, a.body)
	}
	token = requireShare(t, l)
	if got := counted(t, requireShared(t, s.shared(token, guest)).Wishes[0]); got != want(true, 3, 2) {
		t.Fatalf("after replacing the link: %+v", got)
	}
	l = requireList(t, s.share(kid, l, "revoke", false))
	if got := counted(t, s.family(sib).Lists[0].Wishes[0]); got != want(true, 3, 1) {
		t.Fatalf("after turning sharing off: %+v", got)
	}
	token = requireShare(t, requireList(t, s.share(kid, l, "enable", false)))
	if got := counted(t, requireShared(t, s.claim(SharedPurchasePath, "token", token, wish1, guest, 1)).Wishes[0]); got != want(false, 2, 1) {
		t.Fatalf("after sharing again: %+v", got)
	}
}

// The signed-in recipient sees how many they asked for, never what was
// bought, on either route, and can't change it. Signed out, they are a
// guest like any other.
func TestTheRecipientNeverSeesCounts(t *testing.T) {
	s := newSite(t)
	kid, sib := s.signIn(kidEmail), s.signIn(sibEmail)
	l, token := kitesAndABook(t, s)
	requireList(t, s.claim(PurchasePath, "id", l.ID, wish1, sib, 2))
	for name, a := range map[string]answer{
		"the family":   s.do(http.MethodGet, FamilyPath, kid, ""),
		"their link":   s.shared(token, kid),
		"a count":      s.claim(PurchasePath, "id", l.ID, wish1, kid, 1),
		"a link count": s.claim(SharedPurchasePath, "token", token, wish1, kid, 1),
		"an undo":      s.claim(SharedPurchasePath, "token", token, wish1, kid, 0),
	} {
		if strings.Contains(a.body, `"purchase":`) || strings.Contains(a.body, `"total"`) || strings.Contains(a.body, `"yours"`) {
			t.Errorf("%s showed purchases: %s", name, a.body)
		}
		if strings.Contains(name, "count") || name == "an undo" {
			if a.status != http.StatusForbidden || a.code() != "not_shopper" {
				t.Errorf("%s: %d %s", name, a.status, a.body)
			}
		} else if !strings.Contains(a.body, `"quantity":3`) {
			t.Errorf("%s hid the quantity: %s", name, a.body)
		}
	}
	if got := counted(t, requireShared(t, s.shared(token, nil)).Wishes[0]); got != want(false, 2, 0) {
		t.Fatalf("signed out: %+v", got)
	}
}

// A signed-in Member's browser count is theirs on the link too: they see
// both their counts together, and a change sets that total under the key
// that holds some, never adding to it or losing it.
func TestASignedInShopperHoldsTheirBrowsersCount(t *testing.T) {
	s := newSite(t)
	sib := s.signIn(sibEmail)
	l, token := kitesAndABook(t, s)
	guest := requireGuest(t, s.shared(token, nil))
	requireShared(t, s.claim(SharedPurchasePath, "token", token, wish1, guest, 1))
	cookies := sib.Name + "=" + sib.Value + "; " + guest.Name + "=" + guest.Value
	both := func(body string) purchaseJSON {
		t.Helper()
		return counted(t, requireShared(t, s.do(http.MethodPost, SharedPurchasePath, nil, body, "Cookie", cookies)).Wishes[0])
	}
	count := func(n int) string {
		return `{"token":"` + token + `","wish_id":"` + wish1 + `","quantity":` + strconv.Itoa(n) + `}`
	}
	if got := both(`{"token":"` + token + `","wish_id":"` + wish1 + `","purchased":true}`); got != want(false, 1, 1) {
		t.Fatalf("a mark beside the browser's: %+v", got)
	}
	if got := both(count(2)); got != want(false, 2, 2) {
		t.Fatalf("the browser's count, raised signed in: %+v", got)
	}
	if got := counted(t, s.family(sib).Lists[0].Wishes[0]); got != want(false, 2, 0) {
		t.Fatalf("the browser's count is the browser's: %+v", got)
	}
	requireList(t, s.claim(PurchasePath, "id", l.ID, wish1, sib, 1))
	if got := both(count(3)); got != want(true, 3, 3) {
		t.Fatalf("with both holding some: %+v", got)
	}
	if got := both(count(2)); got != want(false, 2, 2) {
		t.Fatalf("one fewer, with both holding some: %+v", got)
	}
	if got := counted(t, s.family(sib).Lists[0].Wishes[0]); got != want(false, 2, 2) {
		t.Fatalf("the change went to the Member's key: %+v", got)
	}
	if got := counted(t, requireShared(t, s.shared(token, guest)).Wishes[0]); got != want(false, 2, 0) {
		t.Fatalf("signed out after the change: %+v", got)
	}
	if got := both(count(0)); got != want(false, 0, 0) {
		t.Fatalf("an undo of both: %+v", got)
	}
}

// Guests racing for a wish's last units never get more than it asks for.
func TestRacingShoppersNeverOversell(t *testing.T) {
	s := newSite(t)
	_, token := kitesAndABook(t, s)
	guests := make([]*http.Cookie, 6)
	for i := range guests {
		guests[i] = requireGuest(t, s.shared(token, nil))
	}
	answers := make(chan answer, len(guests))
	start := make(chan struct{})
	for _, guest := range guests {
		go func() {
			<-start
			answers <- s.claim(SharedPurchasePath, "token", token, wish1, guest, 1)
		}()
	}
	close(start)
	ok := 0
	for range guests {
		switch a := <-answers; {
		case a.status == http.StatusOK:
			ok++
		case a.code() != "already_purchased":
			t.Errorf("a racing claim: %d %s", a.status, a.body)
		}
	}
	if got := counted(t, requireShared(t, s.shared(token, nil)).Wishes[0]); ok != 3 || got != want(true, 3, 0) {
		t.Fatalf("%d claims accepted, %+v kept", ok, got)
	}
}
