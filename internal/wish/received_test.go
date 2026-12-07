package wish

import (
	"context"
	"fmt"
	"maps"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

func (s *site) receive(cookie *http.Cookie, l listJSON, wishID, action string) answer {
	s.t.Helper()
	return s.post(ReceivedPath, cookie, map[string]any{"id": l.ID, "kind": l.Kind, "revision": l.Revision, "wish_id": wishID, "action": action})
}

func titles(wishes []wishJSON) []string {
	out := []string{}
	for _, w := range wishes {
		out = append(out, w.Title)
	}
	return out
}

// listNamed is the list with this name in what cookie's Member sees.
func (s *site) listNamed(cookie *http.Cookie, name string) listJSON {
	s.t.Helper()
	for _, l := range s.family(cookie).Lists {
		if l.Name == name {
			return l
		}
	}
	s.t.Fatalf("no list %q", name)
	return listJSON{}
}

// The recipient receives a wish a shopper marked. It leaves the list for
// every shopper and the public link at once, with its mark, and shows only
// to the editor, notes and tags kept. A save keeps it there and can't put it
// back. Put back, it is the list's last wish and unmarked; removed, it is
// gone. The log names no list or wish.
func TestReceivedWishesAreTheEditorsAlone(t *testing.T) {
	s := newSite(t)
	kid, sib := s.signIn(kidEmail), s.signIn(sibEmail)
	const notes = "Sizes on this list"
	kite := wishJSON{ID: wish1, Title: "Secret Kite", URL: "https://shop.example/kite", Notes: "The red one", Occasion: "Birthday", Priority: "high", Category: "Toys", Budget: "25-49", Quantity: 4}
	l := requireList(t, s.save(kid, input{ID: listA, Kind: store.WishPersonal, Name: "Kid", Notes: new(notes), Wishes: []wishJSON{kite, {ID: wish2, Title: "A book"}}}))
	// The editor reads the kite back with the time the site first saved it.
	kite.AddedAt = openedAt
	if l.Received == nil || len(l.Received) != 0 {
		t.Fatalf("a new list's editor should get an empty Received: %+v", l)
	}
	l = requireList(t, s.shareNotes(kid, l, "enable", true, true))
	token := requireShare(t, l)
	guest := requireGuest(t, s.shared(token, nil))
	requireList(t, s.claim(PurchasePath, "id", l.ID, wish1, sib, 2))
	requireShared(t, s.claim(SharedPurchasePath, "token", token, wish1, guest, 1))
	requireList(t, s.purchase(PurchasePath, "id", l.ID, wish2, sib, true))

	a := s.receive(kid, l, wish1, "receive")
	got := requireList(t, a)
	if got.Revision != l.Revision+1 || got.Notes != notes || got.Share == nil || *got.Share != *l.Share ||
		!slices.Equal(titles(got.Wishes), []string{"A book"}) || !slices.Equal(got.Received, []wishJSON{kite}) {
		t.Fatalf("receive: %s", a.body)
	}
	for _, private := range []string{`"purchase"`, `"purchased"`} {
		if strings.Contains(a.body, private) {
			t.Errorf("the recipient was told %s: %s", private, a.body)
		}
	}
	if f := s.listNamed(kid, "Kid"); !slices.Equal(f.Received, []wishJSON{kite}) || f.Revision != got.Revision {
		t.Fatalf("the editor's family view: %+v", f)
	}
	for who, view := range map[string]answer{
		"a shopper":                   s.do(http.MethodGet, FamilyPath, sib, ""),
		"the public link":             s.shared(token, nil),
		"the recipient's public link": s.shared(token, kid),
	} {
		if view.status != http.StatusOK || strings.Contains(view.body, "Secret Kite") || strings.Contains(view.body, "The red one") ||
			strings.Contains(view.body, `"received"`) || !strings.Contains(view.body, "A book") || !strings.Contains(view.body, notes) {
			t.Errorf("%s sees %d %s", who, view.status, view.body)
		}
	}
	if a := s.purchase(PurchasePath, "id", l.ID, wish1, sib, false); a.status != http.StatusNotFound || strings.Contains(a.body, "Kite") {
		t.Errorf("a shopper's undo of a received wish: %d %s", a.status, a.body)
	}

	// A save keeps Received as it is, and refuses to put a received wish back.
	saved := requireList(t, s.save(kid, input{ID: l.ID, Kind: l.Kind, Name: "Kid", Revision: got.Revision, Wishes: []wishJSON{{ID: wish2, Title: "A book"}}}))
	if !slices.Equal(saved.Received, []wishJSON{kite}) {
		t.Fatalf("a save dropped Received: %+v", saved)
	}
	if a := s.save(kid, input{ID: l.ID, Kind: l.Kind, Name: "Kid", Revision: saved.Revision, Wishes: []wishJSON{{ID: wish2, Title: "A book"}, kite}}); a.status != http.StatusConflict || a.code() != "conflict" {
		t.Fatalf("a save holding a received wish: %d %s", a.status, a.body)
	}

	back := requireList(t, s.receive(kid, saved, wish1, "restore"))
	if !slices.Equal(titles(back.Wishes), []string{"A book", "Secret Kite"}) || back.Received == nil || len(back.Received) != 0 {
		t.Fatalf("restore: %+v", back)
	}
	shopped := s.listNamed(sib, "Kid")
	if shopped.Received != nil || shopped.Wishes[1].Quantity != kite.Quantity || counted(t, shopped.Wishes[1]) != want(false, 0, 0) ||
		counted(t, shopped.Wishes[0]) != want(true, 1, 1) {
		t.Fatalf("a shopper sees the wish put back as %+v", shopped)
	}
	if got := requireShared(t, s.shared(token, guest)); !slices.Equal(titles(got.Wishes), []string{"A book", "Secret Kite"}) ||
		got.Wishes[1].Quantity != kite.Quantity || counted(t, got.Wishes[1]) != want(false, 0, 0) || counted(t, got.Wishes[0]) != want(true, 1, 0) {
		t.Fatalf("the public link shows the wish put back as %+v", got)
	}

	again := requireList(t, s.receive(kid, back, wish1, "receive"))
	gone := requireList(t, s.receive(kid, again, wish1, "remove"))
	if !slices.Equal(titles(gone.Wishes), []string{"A book"}) || len(gone.Received) != 0 {
		t.Fatalf("remove: %+v", gone)
	}
	if a := s.receive(kid, gone, wish1, "restore"); a.status != http.StatusConflict {
		t.Fatalf("a removed wish put back: %d %s", a.status, a.body)
	}

	logged := s.log.String()
	if !strings.Contains(logged, "wish lists: received changed") || !strings.Contains(logged, "action=remove") {
		t.Fatalf("the changes weren't logged: %s", logged)
	}
	for _, private := range []string{"Secret", "shop.example", "@example.com", l.ID, wish1, token} {
		if strings.Contains(logged, private) {
			t.Errorf("the log carries %q", private)
		}
	}
}

// A wish received and put back has the time it was first saved, for its
// editor while it is received, and for the family and the link once it is
// back, however late it comes back. While it is received, a save that gives
// it again, as a new wish with a new time, is refused.
func TestAReceivedWishKeepsWhenItWasAdded(t *testing.T) {
	s := newSite(t)
	kid, sib := s.signIn(kidEmail), s.signIn(sibEmail)
	l := requireList(t, s.save(kid, input{ID: listA, Kind: store.WishPersonal, Name: "Kid", Wishes: []wishJSON{{ID: wish1, Title: "Kite"}}}))
	bookAt := s.at("2026-12-08T09:00:00Z")
	l = requireList(t, s.save(kid, input{ID: l.ID, Kind: l.Kind, Name: l.Name, Revision: l.Revision, Wishes: append(l.Wishes, wishJSON{ID: wish2, Title: "A book"})}))
	l = requireList(t, s.share(kid, l, "enable", false))
	token := requireShare(t, l)

	s.at("2026-12-20T12:00:00Z")
	a := s.receive(kid, l, wish1, "receive")
	got := requireList(t, a)
	if len(got.Received) != 1 || got.Received[0].AddedAt != openedAt || !maps.Equal(added(t, a), map[string]string{wish2: bookAt}) {
		t.Fatalf("receive: %s", a.body)
	}
	if f := s.listNamed(kid, "Kid"); len(f.Received) != 1 || f.Received[0].AddedAt != openedAt {
		t.Fatalf("the editor's family view: %+v", f)
	}
	if a := s.save(kid, input{ID: l.ID, Kind: l.Kind, Name: l.Name, Revision: got.Revision, Wishes: []wishJSON{{ID: wish2, Title: "A book"}, {ID: wish1, Title: "Kite"}}}); a.status != http.StatusConflict {
		t.Fatalf("a save giving the received wish as new: %d %s", a.status, a.body)
	}

	s.at("2026-12-24T18:00:00Z")
	a = s.receive(kid, got, wish1, "restore")
	want := map[string]string{wish1: openedAt, wish2: bookAt}
	if got := added(t, a); !maps.Equal(got, want) {
		t.Fatalf("restore answered %v, want %v", got, want)
	}
	for who, a := range map[string]answer{
		"the editor":     s.do(http.MethodGet, FamilyPath, kid, ""),
		"another Member": s.do(http.MethodGet, FamilyPath, sib, ""),
		"a guest":        s.shared(token, nil),
	} {
		if got := added(t, a); !maps.Equal(got, want) {
			t.Errorf("after the restore %s sees %v, want %v", who, got, want)
		}
	}
}

// The Owner edits a managed list and shops from it too: the wishes they
// see carry marks, and the received ones never do.
func TestTheOwnerReceivesFromAManagedList(t *testing.T) {
	s := newSite(t)
	owner, sib := s.signIn(ownerEmail), s.signIn(sibEmail)
	l := requireList(t, s.save(owner, input{ID: listA, Kind: store.WishManaged, Name: "Baby", Wishes: []wishJSON{{ID: wish1, Title: "Rattle"}, {ID: wish2, Title: "Blocks"}}}))
	requireList(t, s.purchase(PurchasePath, "id", l.ID, wish1, sib, true))
	l = s.listNamed(owner, "Baby")
	if p := l.Wishes[0].Purchase; p == nil || !p.Purchased {
		t.Fatalf("the Owner should see the mark: %+v", l)
	}
	got := requireList(t, s.receive(owner, l, wish1, "receive"))
	if len(got.Received) != 1 || got.Received[0].Purchase != nil || got.Wishes[0].Purchase == nil {
		t.Fatalf("receive: %+v", got)
	}
	if f := s.listNamed(sib, "Baby"); f.Received != nil || !slices.Equal(titles(f.Wishes), []string{"Blocks"}) {
		t.Fatalf("a shopper sees %+v", f)
	}
	back := requireList(t, s.receive(owner, got, wish1, "restore"))
	if p := back.Wishes[1].Purchase; back.Wishes[1].ID != wish1 || p == nil || p.Purchased {
		t.Fatalf("the wish came back marked: %+v", back)
	}
}

// What can't be done changes nothing and says nothing of Received: a list
// moved on, a wish not where the action needs it, another Member's personal
// list, a managed list without the grant, a request from elsewhere or not
// whole. A full destination says which is full.
func TestReceivedChangesThatCannotBeMade(t *testing.T) {
	s := newSite(t)
	kid, sib, owner, plain := s.signIn(kidEmail), s.signIn(sibEmail), s.signIn(ownerEmail), s.signIn(plainEmail)
	l := requireList(t, s.save(kid, input{ID: listA, Kind: store.WishPersonal, Name: "Kid", Wishes: []wishJSON{{ID: wish1, Title: "Secret Kite"}, {ID: wish2, Title: "A book"}}}))
	l = requireList(t, s.receive(kid, l, wish1, "receive"))
	requireList(t, s.save(sib, input{ID: listB, Kind: store.WishPersonal, Name: "Sib", Wishes: []wishJSON{}}))
	managed := requireList(t, s.save(owner, input{ID: listC, Kind: store.WishManaged, Name: "Baby", Wishes: []wishJSON{{ID: wish1, Title: "Rattle"}}}))
	stale := l
	stale.Revision--
	body := func(action string) string {
		return fmt.Sprintf(`{"id":%q,"kind":"personal","revision":%d,"wish_id":%q,"action":%q}`, l.ID, l.Revision, wish1, action)
	}
	for name, c := range map[string]struct {
		a      answer
		status int
		code   string
	}{
		"an older revision":         {s.receive(kid, stale, wish1, "restore"), http.StatusConflict, "conflict"},
		"received twice":            {s.receive(kid, l, wish1, "receive"), http.StatusConflict, "conflict"},
		"an active wish put back":   {s.receive(kid, l, wish2, "restore"), http.StatusConflict, "conflict"},
		"an active wish removed":    {s.receive(kid, l, wish2, "remove"), http.StatusConflict, "conflict"},
		"a wish on no list":         {s.receive(kid, l, listB, "receive"), http.StatusConflict, "conflict"},
		"another's personal list":   {s.receive(sib, l, wish1, "restore"), http.StatusConflict, "conflict"},
		"the Owner on the kid's":    {s.receive(owner, l, wish1, "remove"), http.StatusConflict, "conflict"},
		"a managed list by the kid": {s.receive(kid, managed, wish1, "receive"), http.StatusForbidden, "not_editable"},
		"no grant":                  {s.receive(plain, l, wish1, "restore"), http.StatusForbidden, "no_access"},
		"a Visitor":                 {s.receive(nil, l, wish1, "restore"), http.StatusUnauthorized, "signed_out"},
		"another site":              {s.do(http.MethodPost, ReceivedPath, kid, body("restore"), "Sec-Fetch-Site", "cross-site"), http.StatusForbidden, "cross_site"},
		"not JSON":                  {s.do(http.MethodPost, ReceivedPath, kid, body("restore"), "Content-Type", "text/plain"), http.StatusUnsupportedMediaType, "bad_request"},
		"an unknown action":         {s.receive(kid, l, wish1, "archive"), http.StatusBadRequest, "bad_request"},
		"no action":                 {s.post(ReceivedPath, kid, map[string]any{"id": l.ID, "kind": l.Kind, "revision": l.Revision, "wish_id": wish1}), http.StatusBadRequest, "bad_request"},
		"a wish id not made here":   {s.receive(kid, l, "kite", "receive"), http.StatusBadRequest, "bad_request"},
		"an unsaved list":           {s.receive(kid, listJSON{ID: l.ID, Kind: l.Kind}, wish1, "restore"), http.StatusBadRequest, "bad_request"},
		"an unknown kind":           {s.receive(kid, listJSON{ID: l.ID, Kind: "shared", Revision: l.Revision}, wish1, "restore"), http.StatusBadRequest, "bad_request"},
		"two bodies":                {s.do(http.MethodPost, ReceivedPath, kid, body("restore")+body("restore")), http.StatusBadRequest, "bad_request"},
	} {
		if c.a.status != c.status || c.a.code() != c.code || strings.Contains(c.a.body, "Secret") || strings.Contains(c.a.body, `"received"`) {
			t.Errorf("%s: %d %s, want %d %s", name, c.a.status, c.a.body, c.status, c.code)
		}
	}
	if f := s.listNamed(kid, "Kid"); f.Revision != l.Revision || !slices.Equal(titles(f.Received), []string{"Secret Kite"}) || !slices.Equal(titles(f.Wishes), []string{"A book"}) {
		t.Fatalf("a refused change changed the list: %+v", f)
	}
}

// Received and the active list each have a limit. A full destination is refused
// with its own code and a message for the editor; a remove makes room.
func TestReceivedAndTheListAreBounded(t *testing.T) {
	s := newSite(t)
	kid := s.signIn(kidEmail)
	many := func(from, n int) []store.Wish {
		var out []store.Wish
		for i := from; i < from+n; i++ {
			out = append(out, store.Wish{ID: fmt.Sprintf("%032x", i), Title: "Gift"})
		}
		return out
	}
	if err := s.store.PutWishList(context.Background(), store.WishList{ID: listA, Kind: store.WishPersonal, Name: "Kid", Revision: 1, Owner: kidEmail, OwnerGeneration: "kid-1",
		Wishes: many(0, store.MaxWishes), Received: many(store.MaxWishes, store.MaxReceived)}); err != nil {
		t.Fatal(err)
	}
	l := s.listNamed(kid, "Kid")
	active, received := l.Wishes[0].ID, l.Received[0].ID
	if a := s.receive(kid, l, active, "receive"); a.status != http.StatusConflict || a.code() != "received_full" || !strings.Contains(a.body, strconv.Itoa(store.MaxReceived)) {
		t.Fatalf("receive into a full Received: %d %s", a.status, a.body)
	}
	if a := s.receive(kid, l, received, "restore"); a.status != http.StatusConflict || a.code() != "list_full" || !strings.Contains(a.body, strconv.Itoa(store.MaxWishes)) {
		t.Fatalf("restore into a full list: %d %s", a.status, a.body)
	}
	if f := s.listNamed(kid, "Kid"); f.Revision != 1 || len(f.Wishes) != store.MaxWishes || len(f.Received) != store.MaxReceived {
		t.Fatalf("a full destination changed the list: revision %d, %d wishes, %d received", f.Revision, len(f.Wishes), len(f.Received))
	}
	l = requireList(t, s.receive(kid, l, received, "remove"))
	l = requireList(t, s.receive(kid, l, active, "receive"))
	if len(l.Wishes) != store.MaxWishes-1 || len(l.Received) != store.MaxReceived {
		t.Fatalf("after a remove made room: %d wishes, %d received", len(l.Wishes), len(l.Received))
	}
	if a := s.save(kid, input{ID: l.ID, Kind: l.Kind, Name: "Kid", Revision: l.Revision, Wishes: append(l.Wishes, wishJSON{ID: listB, Title: "One more"})}); a.status != http.StatusOK {
		t.Fatalf("a save up to the limit: %d %s", a.status, a.body)
	}
}
