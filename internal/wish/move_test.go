package wish

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/CraigDevJohnson/the-lobby/internal/members"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

func (r *racing) MoveWish(ctx context.Context, by store.WishEditor, source, destination store.WishList, wishID string) (store.WishList, store.WishList, error) {
	r.first()
	return r.Store.MoveWish(ctx, by, source, destination, wishID)
}

func ref(l listJSON) map[string]any {
	return map[string]any{"id": l.ID, "kind": l.Kind, "revision": l.Revision}
}

func (s *site) move(cookie *http.Cookie, from, to listJSON, wishID string) answer {
	s.t.Helper()
	return s.post(MovePath, cookie, map[string]any{"source": ref(from), "destination": ref(to), "wish_id": wishID})
}

func requireMoved(t *testing.T, a answer) (listJSON, listJSON) {
	t.Helper()
	var moved movedJSON
	if a.status != http.StatusOK || json.Unmarshal([]byte(a.body), &moved) != nil || moved.Source.ID == "" || moved.Destination.ID == "" {
		t.Fatalf("want both lists: %d %s", a.status, a.body)
	}
	return moved.Source, moved.Destination
}

func TestTheOwnerMovesAWishBetweenTheListsTheyEdit(t *testing.T) {
	s, f := newFindingSite(t)
	owner, sib := s.signIn(ownerEmail), s.signIn(sibEmail)
	rattle := wishJSON{ID: wish1, Title: "Secret Rattle", URL: kiteLink, Notes: "The red one", Occasion: "Birthday", Priority: "high", Category: "Toys", Budget: "25-49", Quantity: 3}
	baby := requireList(t, s.save(owner, input{ID: listA, Kind: store.WishManaged, Name: "Baby", Wishes: []wishJSON{rattle}}))
	rattle.AddedAt, rattle.Image = openedAt, kiteImage
	s.at("2026-12-09T08:00:00Z")
	baby = requireList(t, s.save(owner, input{ID: baby.ID, Kind: baby.Kind, Name: baby.Name, Revision: baby.Revision, Wishes: append(baby.Wishes, wishJSON{ID: wish2, Title: "Blocks"})}))
	baby = requireList(t, s.shareNotes(owner, baby, "enable", true, false))
	grandpa := requireList(t, s.save(owner, input{ID: listB, Kind: store.WishManaged, Name: "Grandpa", Wishes: []wishJSON{{ID: listC, Title: "Socks"}}}))
	grandpa = requireList(t, s.share(owner, grandpa, "enable", false))
	own := requireList(t, s.save(owner, input{ID: listC, Kind: store.WishPersonal, Name: "Owner", Wishes: []wishJSON{{ID: listA, Title: "Scarf"}}}))
	babyLink, grandpaLink := requireShare(t, baby), requireShare(t, grandpa)
	requireList(t, s.claim(PurchasePath, "id", baby.ID, wish1, sib, 2))
	requireList(t, s.purchase(PurchasePath, "id", baby.ID, wish2, sib, true))
	requireList(t, s.purchase(PurchasePath, "id", grandpa.ID, listC, sib, true))
	asked := f.links()

	s.at("2026-12-20T12:00:00Z")
	a := s.move(owner, baby, grandpa, wish1)
	from, to := requireMoved(t, a)
	unmarked := func(w wishJSON) wishJSON { w.Purchase = nil; return w }
	if from.ID != baby.ID || from.Revision != baby.Revision+1 || !slices.Equal(titles(from.Wishes), []string{"Blocks"}) || counted(t, from.Wishes[0]) != want(true, 1, 0) ||
		from.Share == nil || *from.Share != *baby.Share || !from.Editable {
		t.Fatalf("the source: %s", a.body)
	}
	if to.ID != grandpa.ID || to.Revision != grandpa.Revision+1 || len(to.Wishes) != 2 || to.Wishes[0].Title != "Socks" || counted(t, to.Wishes[0]) != want(true, 1, 0) ||
		unmarked(to.Wishes[1]) != rattle || counted(t, to.Wishes[1]) != want(false, 0, 0) || to.Share == nil || *to.Share != *grandpa.Share || !to.Editable {
		t.Fatalf("the destination: %s", a.body)
	}
	if !slices.Equal(f.links(), asked) {
		t.Fatalf("the move looked for a picture: %v", f.links())
	}
	if f := s.family(owner); !slices.Equal(titles(s.listNamed(owner, "Baby").Wishes), []string{"Blocks"}) || !slices.Equal(titles(s.listNamed(owner, "Grandpa").Wishes), []string{"Socks", "Secret Rattle"}) || len(f.Lists) != 3 {
		t.Fatalf("the Owner's family view: %+v", f)
	}

	shopped := s.listNamed(sib, "Grandpa")
	if counted(t, shopped.Wishes[1]) != want(false, 0, 0) || shopped.Wishes[1].Quantity != 3 || counted(t, shopped.Wishes[0]) != want(true, 1, 1) ||
		counted(t, s.listNamed(sib, "Baby").Wishes[0]) != want(true, 1, 1) {
		t.Fatalf("a shopper sees %+v", shopped)
	}
	public := s.shared(grandpaLink, nil)
	if got := requireShared(t, public); !slices.Equal(titles(got.Wishes), []string{"Socks", "Secret Rattle"}) || got.Wishes[1].Image != kiteImage || strings.Contains(public.body, "The red one") {
		t.Fatalf("the destination's link: %s", public.body)
	}
	if left := s.shared(babyLink, nil); strings.Contains(left.body, "Secret Rattle") || !strings.Contains(left.body, "Blocks") {
		t.Fatalf("the source's link: %s", left.body)
	}
	if a := s.claim(PurchasePath, "id", baby.ID, wish1, sib, 0); a.status != http.StatusNotFound {
		t.Fatalf("an undo on the list the wish left: %d %s", a.status, a.body)
	}
	requireList(t, s.claim(PurchasePath, "id", grandpa.ID, wish1, sib, 1))

	to, from = requireMoved(t, s.move(owner, s.listNamed(owner, "Grandpa"), from, wish1))
	if !slices.Equal(titles(from.Wishes), []string{"Blocks", "Secret Rattle"}) || counted(t, from.Wishes[1]) != want(false, 0, 0) || len(to.Wishes) != 1 {
		t.Fatalf("moved back: %+v, %+v", to, from)
	}
	if again := s.shared(babyLink, nil); !strings.Contains(again.body, "The red one") {
		t.Fatalf("the link that shows notes: %s", again.body)
	}

	requireList(t, s.purchase(PurchasePath, "id", baby.ID, wish1, sib, true))
	a = s.move(owner, from, own, wish1)
	from, to = requireMoved(t, a)
	if to.Kind != store.WishPersonal || !slices.Equal(titles(to.Wishes), []string{"Scarf", "Secret Rattle"}) || to.Wishes[1] != rattle || to.Wishes[0].Purchase != nil {
		t.Fatalf("to the Owner's list: %s", a.body)
	}
	if got := s.listNamed(sib, "Owner"); counted(t, got.Wishes[1]) != want(false, 0, 0) {
		t.Fatalf("a shopper sees the Owner's list as %+v", got)
	}
	to, from = requireMoved(t, s.move(owner, to, from, listA))
	if !slices.Equal(titles(to.Wishes), []string{"Secret Rattle"}) || !slices.Equal(titles(from.Wishes), []string{"Blocks", "Scarf"}) {
		t.Fatalf("from the Owner's list: %+v, %+v", to, from)
	}

	logged := s.log.String()
	if !strings.Contains(logged, "wish lists: wish moved") || !strings.Contains(logged, "from=managed to=personal") || !strings.Contains(logged, "from=personal to=managed") {
		t.Fatalf("the moves weren't logged: %s", logged)
	}
	for _, private := range []string{"Secret", "shop.example", "@example.com", baby.ID, wish1, babyLink} {
		if strings.Contains(logged, private) {
			t.Errorf("the log carries %q", private)
		}
	}
}

func TestMovesThatCannotBeMade(t *testing.T) {
	s := newSite(t)
	ctx := context.Background()
	kid, owner, plain := s.signIn(kidEmail), s.signIn(ownerEmail), s.signIn(plainEmail)
	kids := requireList(t, s.save(kid, input{ID: listA, Kind: store.WishPersonal, Name: "Kid", Wishes: []wishJSON{{ID: wish2, Title: "Secret Ball"}}}))
	baby := requireList(t, s.save(owner, input{ID: listB, Kind: store.WishManaged, Name: "Baby", Wishes: []wishJSON{{ID: wish1, Title: "Secret Rattle"}, {ID: listA, Title: "Secret Blocks"}}}))
	baby = requireList(t, s.receive(owner, baby, listA, "receive"))
	grandpa := requireList(t, s.save(owner, input{ID: listC, Kind: store.WishManaged, Name: "Grandpa", Wishes: []wishJSON{{ID: wish2, Title: "Secret Socks"}}}))
	own := requireList(t, s.save(owner, input{ID: listA, Kind: store.WishPersonal, Name: "Owner", Wishes: []wishJSON{{ID: listB, Title: "Secret Scarf"}}}))
	many := make([]store.Wish, store.MaxWishes)
	for i := range many {
		many[i] = store.Wish{ID: fmt.Sprintf("%032x", i), Title: "Gift"}
	}
	for _, l := range []store.WishList{
		{ID: "ffffffffffffffffffffffffffffffff", Kind: store.WishManaged, Name: "Full", Revision: 1, Wishes: many},
		{ID: "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee", Kind: store.WishManaged, Name: "Holding", Revision: 1, Wishes: []store.Wish{{ID: wish1, Title: "Other rattle"}}, Received: []store.Wish{{ID: wish2, Title: "Old socks"}}},
	} {
		if err := s.store.PutWishList(ctx, l); err != nil {
			t.Fatal(err)
		}
	}
	full, holding := s.listNamed(owner, "Full"), s.listNamed(owner, "Holding")
	before := s.do(http.MethodGet, FamilyPath, owner, "").body
	at := func(l listJSON, revision int64) listJSON { l.Revision = revision; return l }
	body := fmt.Sprintf(`{"source":{"id":%q,"kind":"managed","revision":%d},"destination":{"id":%q,"kind":"managed","revision":%d},"wish_id":%q}`, baby.ID, baby.Revision, grandpa.ID, grandpa.Revision, wish1)
	for name, c := range map[string]struct {
		a      answer
		status int
		code   string
	}{
		"an older source":               {s.move(owner, at(baby, baby.Revision-1), grandpa, wish1), http.StatusConflict, "conflict"},
		"an older destination":          {s.move(owner, baby, at(grandpa, grandpa.Revision+1), wish1), http.StatusConflict, "conflict"},
		"a wish on neither list":        {s.move(owner, baby, grandpa, listC), http.StatusConflict, "conflict"},
		"a received wish":               {s.move(owner, baby, grandpa, listA), http.StatusConflict, "conflict"},
		"a list that isn't there":       {s.move(owner, baby, listJSON{ID: wish1, Kind: store.WishManaged, Revision: 1}, wish1), http.StatusConflict, "conflict"},
		"one list twice":                {s.move(owner, baby, baby, wish1), http.StatusBadRequest, "bad_request"},
		"the Owner's list twice":        {s.move(owner, own, own, listB), http.StatusBadRequest, "bad_request"},
		"two personal lists":            {s.move(owner, own, kids, listB), http.StatusBadRequest, "bad_request"},
		"from another's personal list":  {s.move(owner, kids, baby, wish2), http.StatusConflict, "conflict"},
		"to another's personal list":    {s.move(owner, baby, kids, wish1), http.StatusConflict, "conflict"},
		"a wish the destination has":    {s.move(owner, baby, holding, wish1), http.StatusConflict, "wish_on_list"},
		"a wish it has received":        {s.move(owner, grandpa, holding, wish2), http.StatusConflict, "wish_on_list"},
		"a full destination":            {s.move(owner, baby, full, wish1), http.StatusConflict, "list_full"},
		"a Member's own list out":       {s.move(kid, kids, baby, wish2), http.StatusForbidden, "not_editable"},
		"a Member's own list in":        {s.move(kid, baby, kids, wish1), http.StatusForbidden, "not_editable"},
		"no grant":                      {s.move(plain, baby, grandpa, wish1), http.StatusForbidden, "no_access"},
		"a Visitor":                     {s.move(nil, baby, grandpa, wish1), http.StatusUnauthorized, "signed_out"},
		"another site":                  {s.do(http.MethodPost, MovePath, owner, body, "Sec-Fetch-Site", "cross-site"), http.StatusForbidden, "cross_site"},
		"not JSON":                      {s.do(http.MethodPost, MovePath, owner, body, "Content-Type", "text/plain"), http.StatusUnsupportedMediaType, "bad_request"},
		"two bodies":                    {s.do(http.MethodPost, MovePath, owner, body+body), http.StatusBadRequest, "bad_request"},
		"no destination":                {s.post(MovePath, owner, map[string]any{"source": ref(baby), "wish_id": wish1}), http.StatusBadRequest, "bad_request"},
		"no wish":                       {s.post(MovePath, owner, map[string]any{"source": ref(baby), "destination": ref(grandpa)}), http.StatusBadRequest, "bad_request"},
		"a wish id not made here":       {s.move(owner, baby, grandpa, "rattle"), http.StatusBadRequest, "bad_request"},
		"an unsaved source":             {s.move(owner, at(baby, 0), grandpa, wish1), http.StatusBadRequest, "bad_request"},
		"an unsaved destination":        {s.move(owner, baby, at(grandpa, 0), wish1), http.StatusBadRequest, "bad_request"},
		"an overflowing revision":       {s.move(owner, baby, at(own, maxRevision), wish1), http.StatusBadRequest, "bad_request"},
		"the same id with another kind": {s.move(owner, baby, listJSON{ID: baby.ID, Kind: store.WishPersonal, Revision: 1}, wish1), http.StatusBadRequest, "bad_request"},
		"an unknown kind":               {s.move(owner, baby, listJSON{ID: grandpa.ID, Kind: "shared", Revision: 1}, wish1), http.StatusBadRequest, "bad_request"},
	} {
		if c.a.status != c.status || c.a.code() != c.code || strings.Contains(c.a.body, "Secret") || strings.Contains(c.a.body, `"wishes"`) {
			t.Errorf("%s: %d %s, want %d %s", name, c.a.status, c.a.body, c.status, c.code)
		}
	}
	if a := s.move(owner, baby, full, wish1); !strings.Contains(a.body, strconv.Itoa(store.MaxWishes)) {
		t.Errorf("a full destination doesn't say how many it holds: %s", a.body)
	}
	if after := s.do(http.MethodGet, FamilyPath, owner, "").body; after != before {
		t.Fatalf("a refused move changed a list:\n got %s\nwant %s", after, before)
	}
	if got := s.listNamed(kid, "Kid"); got.Revision != kids.Revision || !slices.Equal(titles(got.Wishes), []string{"Secret Ball"}) {
		t.Fatalf("a refused move changed another Member's list: %+v", got)
	}
}

func TestAMoveHoldsToAccessAndBothListsAtTheWrite(t *testing.T) {
	ctx := context.Background()
	for _, c := range []struct {
		name   string
		before func(s *site, sib *http.Cookie, baby, grandpa listJSON)
		status int
		code   string
	}{
		{"Lobby Admin taken away", func(s *site, _ *http.Cookie, _, _ listJSON) { s.grants(ownerEmail, Grant) }, http.StatusForbidden, "not_editable"},
		{"Wish Lists taken away", func(s *site, _ *http.Cookie, _, _ listJSON) { s.grants(ownerEmail, members.Grant) }, http.StatusForbidden, "no_access"},
		{"removed", func(s *site, _ *http.Cookie, _, _ listJSON) { _ = s.store.DeleteMember(ctx, ownerEmail) }, http.StatusUnauthorized, "signed_out"},
		{"invited again", func(s *site, _ *http.Cookie, _, _ listJSON) {
			_ = s.store.DeleteMember(ctx, ownerEmail)
			s.member(ownerEmail, "owner-2", Grant, members.Grant)
		}, http.StatusUnauthorized, "signed_out"},
		{"the source edited", func(s *site, _ *http.Cookie, baby, _ listJSON) {
			if _, err := s.store.SaveWishList(ctx, store.WishEditor{Email: ownerEmail, Generation: "owner-1"}, store.WishList{ID: baby.ID, Kind: baby.Kind, Name: "Baby", Revision: baby.Revision, Wishes: []store.Wish{{ID: wish1, Title: "Rattle"}}}); err != nil {
				s.t.Error(err)
			}
		}, http.StatusConflict, "conflict"},
		{"the destination removed", func(s *site, _ *http.Cookie, _, grandpa listJSON) {
			if err := s.store.DeleteWishList(ctx, store.WishEditor{Email: ownerEmail, Generation: "owner-1"}, store.WishList{ID: grandpa.ID, Kind: grandpa.Kind, Revision: grandpa.Revision}); err != nil {
				s.t.Error(err)
			}
		}, http.StatusConflict, "conflict"},
		{"the wish marked purchased", func(s *site, sib *http.Cookie, baby, _ listJSON) {
			requireList(s.t, s.purchase(PurchasePath, "id", baby.ID, wish1, sib, true))
		}, http.StatusOK, ""},
	} {
		s := newSite(t)
		owner, sib := s.signIn(ownerEmail), s.signIn(sibEmail)
		baby := requireList(t, s.save(owner, input{ID: listA, Kind: store.WishManaged, Name: "Baby", Wishes: []wishJSON{{ID: wish1, Title: "Rattle"}, {ID: wish2, Title: "Blocks"}}}))
		grandpa := requireList(t, s.save(owner, input{ID: listB, Kind: store.WishManaged, Name: "Grandpa", Wishes: []wishJSON{}}))
		s.wrap.before = func() { c.before(s, sib, baby, grandpa) }
		a := s.move(owner, baby, grandpa, wish1)
		if a.status != c.status || a.code() != c.code {
			t.Errorf("%s: %d %s, want %d %s", c.name, a.status, a.body, c.status, c.code)
		}
		lists, err := s.store.ListWishLists(ctx)
		if err != nil {
			t.Fatal(err)
		}
		holders := 0
		for _, l := range lists {
			for _, w := range l.Wishes {
				if w.ID == wish1 {
					holders++
					if moved := l.Name == "Grandpa"; moved != (c.status == http.StatusOK) || len(l.Purchases[wish1]) != 0 && moved {
						t.Errorf("%s: the wish is on %s with marks %v", c.name, l.Name, l.Purchases[wish1])
					}
				}
			}
		}
		if holders != 1 {
			t.Errorf("%s: the wish is on %d lists", c.name, holders)
		}
	}
}
