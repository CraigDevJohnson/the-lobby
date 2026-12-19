package store

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/feature/dynamodb/attributevalue"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb/types"
)

var (
	noon    = time.Unix(1_800_000_000, 0)
	nextDay = noon.Add(WishHoldFor)
	ada     = editor("ada@example.com", "ada-1", "wish")
	bea     = editor("bea@example.com", "bea-1", "wish")
	cal     = editor("cal@example.com", "cal-1", "wish")
)

func holding(wishID, buyer string, at time.Time) WishHold {
	return WishHold{WishID: wishID, Buyer: buyer, Now: at}
}

// holdsList is the kid's list with a wish for two kites, a book and a hat, each
// asked for once, and three shoppers beside the kid.
func holdsList(t *testing.T) (*Memory, WishList) {
	t.Helper()
	ctx := context.Background()
	m := NewMemory()
	for _, who := range []Member{{Email: "kid@example.com", Generation: "first"}, {Email: "ada@example.com", Generation: "ada-1"}, {Email: "bea@example.com", Generation: "bea-1"}, {Email: "cal@example.com", Generation: "cal-1"}} {
		who.Tools = []string{WishGrant}
		if err := m.PutMember(ctx, who); err != nil {
			t.Fatal(err)
		}
	}
	l := target
	l.Wishes = []Wish{{ID: wish1, Title: "Kite", Quantity: 2}, {ID: wish2, Title: "Book"}, {ID: wish3, Title: "Hat"}}
	l.Share = WishShare{Token: "a"}
	if err := m.PutWishList(ctx, l); err != nil {
		t.Fatal(err)
	}
	return m, l
}

func heldBy(l WishList, wishID string, at time.Time) []string {
	var out []string
	for _, h := range l.ActiveHolds(wishID, at) {
		out = append(out, h.Buyer)
	}
	return out
}

func shared(t *testing.T, m *Memory) WishList {
	t.Helper()
	l, err := m.GetSharedWishList(context.Background(), "a")
	if err != nil {
		t.Fatal(err)
	}
	return l
}

// A hold keeps one unit for its shopper for a day, to the second, and takes
// it from every other shopper and from a purchase meanwhile. It moves only
// the purchase revision. A shopper who holds a wish already keeps that hold,
// ending when it did, and the list's last unit is held at most once.
func TestAHoldKeepsOneUnitForADay(t *testing.T) {
	ctx := context.Background()
	m, l := holdsList(t)

	held, err := m.HoldWish(ctx, l, ada, holding(wish1, "ada", noon))
	if err != nil || held.Holds[wish1]["ada"] != nextDay.Unix() || held.Revision != l.Revision || held.PurchaseRevision != 1 {
		t.Fatalf("hold: %+v, %v", held, err)
	}
	again, err := m.HoldWish(ctx, l, ada, holding(wish1, "ada", noon.Add(time.Hour)))
	if err != nil || again.Holds[wish1]["ada"] != nextDay.Unix() || again.PurchaseRevision != 1 {
		t.Fatalf("hold again: %+v, %v", again, err)
	}
	if _, err := m.HoldWish(ctx, l, bea, holding(wish1, "bea", noon)); err != nil {
		t.Fatal(err)
	}
	if _, err := m.HoldWish(ctx, l, cal, holding(wish1, "cal", noon)); !errors.Is(err, ErrWishHeld) {
		t.Fatalf("a third hold on a wish for two: %v, want ErrWishHeld", err)
	}
	guest := func(at time.Time) error {
		_, err := m.SetWishPurchase(ctx, l, "a", nil, WishPurchase{WishID: wish1, Buyers: []string{"guest"}, Units: 1, Now: at})
		return err
	}
	if err := guest(nextDay.Add(-time.Second)); !errors.Is(err, ErrWishHeld) {
		t.Fatalf("a purchase of a held unit: %v, want ErrWishHeld", err)
	}
	// The hold ends at its time, not a second later.
	if got := heldBy(shared(t, m), wish1, nextDay.Add(-time.Second)); !slices.Equal(got, []string{"ada", "bea"}) {
		t.Errorf("a second before: %v", got)
	}
	if got := heldBy(shared(t, m), wish1, nextDay); len(got) != 0 {
		t.Errorf("at the time: %v", got)
	}
	if err := guest(nextDay); err != nil {
		t.Fatalf("a purchase when the holds have ended: %v", err)
	}
	// A hold that has ended keeps no unit, and a new hold replaces it.
	if _, err := m.HoldWish(ctx, shared(t, m), cal, holding(wish1, "cal", nextDay)); err != nil {
		t.Fatalf("a hold when the others have ended: %v", err)
	}
	if got := shared(t, m); !maps.Equal(got.Holds[wish1], map[string]int64{"cal": nextDay.Add(WishHoldFor).Unix()}) {
		t.Errorf("holds %v: the ones that ended were kept", got.Holds)
	}
}

// Shoppers racing for a wish's last unit, by hold or by purchase, never get
// more than that unit between them, and the store alone says who has it.
func TestRacingForTheLastUnitHasOneWinner(t *testing.T) {
	ctx := context.Background()
	m, l := holdsList(t)
	shoppers := []WishEditor{ada, bea, cal}
	var wg sync.WaitGroup
	var mu sync.Mutex
	var wins []string
	for i := range 24 {
		wg.Go(func() {
			var err error
			who := fmt.Sprint("shopper-", i)
			if i%2 == 0 {
				_, err = m.HoldWish(ctx, l, shoppers[i/2%3], holding(wish2, who, noon))
			} else {
				_, err = m.SetWishPurchase(ctx, l, "a", nil, WishPurchase{WishID: wish2, Buyers: []string{who}, Units: 1, Now: noon})
			}
			switch {
			case err == nil:
				mu.Lock()
				wins = append(wins, who)
				mu.Unlock()
			case !errors.Is(err, ErrWishHeld) && !errors.Is(err, ErrWishPurchased):
				t.Error(err)
			}
		})
	}
	wg.Wait()
	got := shared(t, m)
	units := len(heldBy(got, wish2, noon))
	for _, n := range got.Purchases[wish2] {
		units += n
	}
	// A hold by a shopper who already has one wins nothing new.
	if units != 1 || len(wins) < 1 {
		t.Fatalf("%d units kept, won by %v: holds %v, purchases %v", units, wins, got.Holds[wish2], got.Purchases[wish2])
	}
}

// A shopper who holds a unit uses it first when they buy: exactly one unit
// is counted, the hold is gone, and no other shopper's hold or purchase is
// touched. Others cannot buy the unit meanwhile, release the hold or turn it
// into theirs.
func TestBuyingWhatYouHoldConvertsExactlyOneUnit(t *testing.T) {
	ctx := context.Background()
	m, l := holdsList(t)
	if _, err := m.HoldWish(ctx, l, ada, holding(wish1, "ada", noon)); err != nil {
		t.Fatal(err)
	}
	if _, err := m.HoldWish(ctx, l, bea, holding(wish1, "bea", noon)); err != nil {
		t.Fatal(err)
	}
	// Only ada's own hold lets her buy while every unit is held.
	if _, err := m.SetWishPurchase(ctx, l, "a", nil, WishPurchase{WishID: wish1, Buyers: []string{"cal"}, Units: 1, Now: noon}); !errors.Is(err, ErrWishHeld) {
		t.Fatalf("cal buys a held unit: %v", err)
	}
	if _, err := m.SetWishPurchase(ctx, l, "a", nil, WishPurchase{WishID: wish1, Buyers: []string{"cal", "guest"}, Units: 1, Now: noon}); !errors.Is(err, ErrWishHeld) {
		t.Fatalf("cal buys a held unit as a guest too: %v", err)
	}
	got, err := m.SetWishPurchase(ctx, l, "a", nil, WishPurchase{WishID: wish1, Buyers: []string{"ada"}, Units: 1, Now: noon.Add(time.Hour)})
	if err != nil || !maps.Equal(got.Purchases[wish1], map[string]int{"ada": 1}) || !maps.Equal(got.Holds[wish1], map[string]int64{"bea": nextDay.Unix()}) {
		t.Fatalf("convert: %+v, %v", got, err)
	}
	if got.PurchaseRevision != 3 || got.Revision != l.Revision {
		t.Errorf("revisions %d and %d", got.Revision, got.PurchaseRevision)
	}
	// Both units are bought or held now.
	for what, p := range map[string]WishPurchase{
		"a second unit": {WishID: wish1, Buyers: []string{"ada"}, Units: 2},
		"another buyer": {WishID: wish1, Buyers: []string{"cal"}, Units: 1},
	} {
		p.Now = noon.Add(time.Hour)
		if _, err := m.SetWishPurchase(ctx, got, "a", nil, p); !errors.Is(err, ErrWishHeld) {
			t.Errorf("%s: %v, want ErrWishHeld", what, err)
		}
	}
	// A buyer with no hold of their own and a count to add takes only units
	// nobody holds: the wish has two, ada bought one and bea holds the other.
	if _, err := m.HoldWish(ctx, got, cal, holding(wish1, "cal", noon)); !errors.Is(err, ErrWishHeld) {
		t.Errorf("a hold when the rest is held: %v", err)
	}
	// Bea buys two? She has the hold for one, and none is left for another.
	if _, err := m.SetWishPurchase(ctx, got, "a", nil, WishPurchase{WishID: wish1, Buyers: []string{"bea"}, Units: 2, Now: noon.Add(time.Hour)}); !errors.Is(err, ErrWishPurchased) {
		t.Errorf("two units when one is ada's: %v, want ErrWishPurchased", err)
	}
	last, err := m.SetWishPurchase(ctx, got, "a", nil, WishPurchase{WishID: wish1, Buyers: []string{"bea"}, Units: 1, Now: noon.Add(time.Hour)})
	if err != nil || len(last.Holds) != 0 || !maps.Equal(last.Purchases[wish1], map[string]int{"ada": 1, "bea": 1}) {
		t.Fatalf("the last unit: %+v, %v", last, err)
	}
	if left := shared(t, m); len(left.Holds) != 0 {
		t.Errorf("holds %v", left.Holds)
	}
}

// A shopper who holds a unit and buys more than that one takes the rest from
// the units nobody holds, and a conversion that is refused leaves the hold.
func TestAConversionThatFailsLeavesTheHold(t *testing.T) {
	ctx := context.Background()
	m, l := holdsList(t)
	two := func(units int) WishPurchase {
		return WishPurchase{WishID: wish1, Buyers: []string{"ada"}, Units: units, Now: noon}
	}
	if _, err := m.HoldWish(ctx, l, ada, holding(wish1, "ada", noon)); err != nil {
		t.Fatal(err)
	}
	if _, err := m.HoldWish(ctx, l, bea, holding(wish1, "bea", noon)); err != nil {
		t.Fatal(err)
	}
	if _, err := m.SetWishPurchase(ctx, l, "a", nil, two(2)); !errors.Is(err, ErrWishHeld) {
		t.Fatalf("two units when bea holds the other: %v", err)
	}
	if got := shared(t, m); len(got.Holds[wish1]) != 2 || len(got.Purchases) != 0 {
		t.Fatalf("a refused conversion changed %+v", got)
	}

	// The editor lowers the quantity, after a guest bought the unit nobody held.
	m, l = holdsList(t)
	if _, err := m.HoldWish(ctx, l, ada, holding(wish1, "ada", noon)); err != nil {
		t.Fatal(err)
	}
	if _, err := m.SetWishPurchase(ctx, l, "a", nil, WishPurchase{WishID: wish1, Buyers: []string{"guest"}, Units: 1, Now: noon}); err != nil {
		t.Fatal(err)
	}
	lowered := l
	lowered.Wishes = []Wish{{ID: wish1, Title: "Kite", Quantity: 1}, {ID: wish2, Title: "Book"}, {ID: wish3, Title: "Hat"}}
	lowered.Revision = 2
	if _, err := m.SaveWishList(ctx, kid, lowered); err != nil {
		t.Fatal(err)
	}
	got := shared(t, m)
	if held := heldBy(got, wish1, noon); len(held) != 0 {
		t.Errorf("a hold beyond the quantity still keeps a unit: %v", held)
	}
	if _, err := m.SetWishPurchase(ctx, got, "a", nil, two(1)); !errors.Is(err, ErrWishPurchased) {
		t.Fatalf("a conversion beyond the quantity: %v, want ErrWishPurchased", err)
	}
	if after := shared(t, m); after.Holds[wish1]["ada"] != nextDay.Unix() {
		t.Fatalf("the hold did not survive the refusal: %v", after.Holds)
	}
	// Raising the quantity again gives the unit back to the hold that is still there.
	raised := got
	raised.Wishes = []Wish{{ID: wish1, Title: "Kite", Quantity: 2}, {ID: wish2, Title: "Book"}, {ID: wish3, Title: "Hat"}}
	raised, err := m.SaveWishList(ctx, kid, raised)
	if err != nil {
		t.Fatal(err)
	}
	if held := heldBy(raised, wish1, noon); !slices.Equal(held, []string{"ada"}) {
		t.Fatalf("after the quantity rose: %v", held)
	}
	if _, err := m.SetWishPurchase(ctx, raised, "a", nil, two(1)); err != nil {
		t.Fatalf("the conversion once the unit is back: %v", err)
	}
}

// Only the shopper who holds a unit can release it. Releasing what is not
// held, or has ended, changes nothing a reader sees.
func TestOnlyTheHolderReleasesAHold(t *testing.T) {
	ctx := context.Background()
	m, l := holdsList(t)
	held, err := m.HoldWish(ctx, l, ada, holding(wish2, "ada", noon))
	if err != nil {
		t.Fatal(err)
	}
	same, err := m.ReleaseWishHold(ctx, l, bea, holding(wish2, "bea", noon))
	if err != nil || !slices.Equal(heldBy(same, wish2, noon), []string{"ada"}) || same.PurchaseRevision != held.PurchaseRevision {
		t.Fatalf("another shopper's release: %+v, %v", same, err)
	}
	if _, err := m.HoldWish(ctx, l, bea, holding(wish2, "bea", noon)); !errors.Is(err, ErrWishHeld) {
		t.Fatalf("bea holds ada's unit: %v", err)
	}
	released, err := m.ReleaseWishHold(ctx, l, ada, holding(wish2, "ada", noon.Add(time.Hour)))
	if err != nil || len(released.Holds) != 0 || released.PurchaseRevision != 2 {
		t.Fatalf("release: %+v, %v", released, err)
	}
	if _, err := m.HoldWish(ctx, l, bea, holding(wish2, "bea", noon.Add(time.Hour))); err != nil {
		t.Fatalf("a hold on the unit that was released: %v", err)
	}
	for what, err := range map[string]error{
		"a wish that is not there": func() error { _, err := m.ReleaseWishHold(ctx, l, ada, holding("nope", "ada", noon)); return err }(),
		"no buyer":                 func() error { _, err := m.ReleaseWishHold(ctx, l, ada, holding(wish2, "", noon)); return err }(),
	} {
		if err == nil {
			t.Errorf("a release of %s was accepted", what)
		}
	}
}

// What a hold needs of the shopper and the list.
func TestAHoldNeedsAShopperAndACurrentList(t *testing.T) {
	ctx := context.Background()
	m, l := holdsList(t)
	stale := l
	stale.Revision++
	other := editor("ada@example.com", "ada-0", "wish")
	noGrant := editor("ada@example.com", "ada-1", "wish", "lobby-admin")
	kidOwn := editor("kid@example.com", "first", "wish")
	for what, c := range map[string]struct {
		target  WishList
		shopper WishEditor
		wish    string
		want    error
	}{
		"the recipient":            {l, kidOwn, wish1, ErrAccessChanged},
		"another invitation":       {l, other, wish1, ErrAccessChanged},
		"a grant they lack":        {l, noGrant, wish1, ErrAccessChanged},
		"a list changed since":     {stale, ada, wish1, ErrConflict},
		"a wish that is not there": {l, ada, "nope", ErrNotFound},
	} {
		if _, err := m.HoldWish(ctx, c.target, c.shopper, holding(c.wish, "ada", noon)); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, want %v", what, err, c.want)
		}
	}
	if _, err := m.HoldWish(ctx, l, ada, holding(wish1, "", noon)); !errors.Is(err, ErrWishNotBuyer) {
		t.Errorf("no buyer key: %v", err)
	}
	if got := shared(t, m); len(got.Holds) != 0 || got.PurchaseRevision != 0 {
		t.Errorf("a refused hold changed %+v", got)
	}
	// Every unit purchased is a different refusal from every unit held.
	if _, err := m.SetWishPurchase(ctx, l, "a", nil, WishPurchase{WishID: wish2, Buyers: []string{"guest"}, Units: 1, Now: noon}); err != nil {
		t.Fatal(err)
	}
	if _, err := m.HoldWish(ctx, l, ada, holding(wish2, "ada", noon)); !errors.Is(err, ErrWishPurchased) {
		t.Errorf("a hold on a wish all bought: %v, want ErrWishPurchased", err)
	}
	// A wish bought down to its last unit by someone else is not held for it.
	if _, err := m.ReleaseWishHold(ctx, l, ada, holding(wish2, "ada", noon)); err != nil {
		t.Errorf("a release of nothing: %v", err)
	}
}

// A hold belongs to its wish on its list at the time it was made: nothing that
// takes the wish off the list, or ends the list, passes it on, whether the
// wish is removed, received and put back, moved, or its list is deleted and
// made again, or its recipient removed and invited again.
func TestHoldsNeverFollowAWishOrAList(t *testing.T) {
	ctx := context.Background()
	hold := func(t *testing.T) (*Memory, WishList) {
		m, l := holdsList(t)
		for _, wish := range []string{wish1, wish2} {
			if _, err := m.HoldWish(ctx, l, ada, holding(wish, "ada", noon)); err != nil {
				t.Fatal(err)
			}
		}
		l, err := m.GetSharedWishList(ctx, "a")
		if err != nil || len(l.Holds) != 2 {
			t.Fatalf("setup: %+v, %v", l, err)
		}
		return m, l
	}
	t.Run("a wish removed and added again", func(t *testing.T) {
		m, l := hold(t)
		without := l
		without.Wishes = l.Wishes[1:]
		saved, err := m.SaveWishList(ctx, kid, without)
		if err != nil || len(saved.Holds) != 1 || saved.Holds[wish2] == nil {
			t.Fatalf("removed: %+v, %v", saved.Holds, err)
		}
		saved.Wishes = l.Wishes
		again, err := m.SaveWishList(ctx, kid, saved)
		if err != nil || len(again.Holds) != 1 || again.Holds[wish1] != nil {
			t.Fatalf("added again: %+v, %v", again.Holds, err)
		}
	})
	t.Run("a wish received, put back or removed", func(t *testing.T) {
		m, l := hold(t)
		received, err := m.ChangeReceivedWish(ctx, kid, l, wish1, WishReceive)
		if err != nil || received.Holds[wish1] != nil || received.Holds[wish2] == nil {
			t.Fatalf("received: %+v, %v", received.Holds, err)
		}
		restored, err := m.ChangeReceivedWish(ctx, kid, received, wish1, WishRestore)
		if err != nil || len(restored.Holds) != 1 || len(heldBy(restored, wish1, noon)) != 0 {
			t.Fatalf("restored: %+v, %v", restored.Holds, err)
		}
	})
	t.Run("a wish moved to another list and back", func(t *testing.T) {
		m, l := hold(t)
		_ = m.PutMember(ctx, Member{Email: "owner@example.com", Tools: []string{WishGrant, "lobby-admin"}})
		owner := editor("owner@example.com", "", WishGrant, "lobby-admin")
		other, err := m.SaveWishList(ctx, owner, WishList{ID: listB, Kind: WishManaged, Name: "Baby", Wishes: []Wish{{ID: wish3, Title: "Hat"}}})
		if err != nil {
			t.Fatal(err)
		}
		_ = m.PutMember(ctx, Member{Email: "kid@example.com", Tools: []string{WishGrant, "lobby-admin"}, Generation: "first"})
		by := editor("kid@example.com", "first", WishGrant, "lobby-admin")
		from, to, err := m.MoveWish(ctx, by, l, other, wish1)
		if err != nil || from.Holds[wish1] != nil || to.Holds != nil || from.Holds[wish2] == nil {
			t.Fatalf("moved: %+v and %+v, %v", from.Holds, to.Holds, err)
		}
		back, _, err := m.MoveWish(ctx, by, to, from, wish1)
		if err != nil || len(heldBy(back, wish1, noon)) != 0 {
			t.Fatalf("moved back: %+v, %v", back.Holds, err)
		}
	})
	t.Run("a list deleted and made again", func(t *testing.T) {
		m, l := hold(t)
		if err := m.DeleteWishList(ctx, kid, l); err != nil {
			t.Fatal(err)
		}
		again, err := m.SaveWishList(ctx, kid, WishList{ID: listA, Kind: WishPersonal, Name: "Kid", Wishes: l.Wishes})
		if err != nil || len(again.Holds) != 0 {
			t.Fatalf("made again: %+v, %v", again.Holds, err)
		}
	})
	t.Run("a recipient removed and invited again", func(t *testing.T) {
		m, l := hold(t)
		if err := m.DeleteMember(ctx, "kid@example.com"); err != nil {
			t.Fatal(err)
		}
		_ = m.PutMember(ctx, Member{Email: "kid@example.com", Tools: []string{WishGrant}, Generation: "second"})
		again, err := m.SaveWishList(ctx, editor("kid@example.com", "second", WishGrant), WishList{ID: listA, Kind: WishPersonal, Name: "Kid", Wishes: l.Wishes})
		if err != nil || len(again.Holds) != 0 {
			t.Fatalf("invited again: %+v, %v", again.Holds, err)
		}
		if lists, _ := m.ListWishLists(ctx); len(lists) != 1 || len(lists[0].Holds) != 0 {
			t.Fatalf("lists %+v", lists)
		}
	})
}

// Holds are kept apart from the list's item, so the largest list measures as
// it did, and their own item has room to spare: every wish of a full list
// held to its quantity by a different shopper each.
func TestTheLargestHoldsItemFitsInOneItemWithRoomToSpare(t *testing.T) {
	ctx := context.Background()
	m := NewMemory()
	var shoppers []WishEditor
	for i := range MaxWishQuantity + 1 {
		email := fmt.Sprintf("shopper-%d@example.com", i)
		_ = m.PutMember(ctx, Member{Email: email, Tools: []string{WishGrant}, Generation: "g"})
		shoppers = append(shoppers, editor(email, "g", WishGrant))
	}
	_ = m.PutMember(ctx, Member{Email: "kid@example.com", Tools: []string{WishGrant}, Generation: "first"})
	l := target
	l.Wishes = make([]Wish, MaxWishes)
	for i := range l.Wishes {
		l.Wishes[i] = Wish{ID: fmt.Sprintf("%032x", i), Title: "Wish", Quantity: MaxWishQuantity}
	}
	if err := m.PutWishList(ctx, l); err != nil {
		t.Fatal(err)
	}
	for _, w := range l.Wishes {
		for i, who := range shoppers {
			_, err := m.HoldWish(ctx, l, who, holding(w.ID, fmt.Sprintf("%064x", i), noon))
			switch {
			case i < MaxWishQuantity && err != nil:
				t.Fatalf("hold %d on %s: %v", i, w.ID, err)
			case i == MaxWishQuantity && !errors.Is(err, ErrWishHeld):
				t.Fatalf("an eleventh hold on %s: %v, want ErrWishHeld", w.ID, err)
			}
		}
	}
	lists, err := m.ListWishLists(ctx)
	if err != nil || len(lists) != 1 {
		t.Fatalf("lists %+v, %v", lists, err)
	}
	full := lists[0]
	holds := 0
	for _, each := range full.Holds {
		holds += len(each)
	}
	if holds != MaxWishes*MaxWishQuantity {
		t.Fatalf("%d holds, want %d", holds, MaxWishes*MaxWishQuantity)
	}
	item, err := attributevalue.MarshalMap(newWishHoldsItem(kidList, full.Holds))
	if err != nil {
		t.Fatal(err)
	}
	size := 100 // DynamoDB's per-item overhead, as in TestAFullListFitsInOneItem.
	for name, v := range item {
		size += len(name) + attributeSize(v)
	}
	t.Logf("the largest holds item is %d bytes", size)
	if size > 100*1024 {
		t.Fatalf("the largest holds item is %d bytes, more than a quarter of DynamoDB's 400 KB item", size)
	}
	if expires := item["expires_at"].(*types.AttributeValueMemberN).Value; expires != fmt.Sprint(nextDay.Unix()) {
		t.Errorf("the item expires at %s, want the latest hold's end %d", expires, nextDay.Unix())
	}
}

// holdsItem is the table's holds item for wishes held by buyers until times.
func holdsItem(held map[string]map[string]int64) string {
	var last int64
	wishes := []string{}
	for wishID, buyers := range held {
		each := []string{}
		for buyer, until := range buyers {
			each = append(each, fmt.Sprintf(`"%s":{"N":"%d"}`, buyer, until))
			last = max(last, until)
		}
		wishes = append(wishes, fmt.Sprintf(`"%s":{"M":{%s}}`, wishID, strings.Join(each, ",")))
	}
	return fmt.Sprintf(`{"kind":{"S":"wishholds"},"holds":{"M":{%s}},"expires_at":{"N":"%d"}}`, strings.Join(wishes, ","), last)
}

// A hold is one transaction: the shopper's membership, the recipient's, the
// list held to both its revisions and its link, and the holds' own item,
// which carries the time the table may remove it. The list's item keeps its
// revision and gains no attribute. Nothing holds the holds' item to anything:
// the list's conditions do that, since a change to the holds moves the
// list's purchase revision.
func TestAHoldIsOneTransactionHeldToTheListsRevisions(t *testing.T) {
	ctx := context.Background()
	holdsKey := wishHoldsKey(kidList)
	d, tab := newWishTable(t)
	got, err := d.HoldWish(ctx, target, sib, holding(wish1, "sib-key", noon))
	if err != nil || got.Revision != 2 || got.PurchaseRevision != 1 || got.Holds[wish1]["sib-key"] != nextDay.Unix() {
		t.Fatalf("hold: %+v, %v", got, err)
	}
	want := []string{sibFence, kidFence, "Put " + kidList + " if list_id = " + listA + " AND revision = 2 AND share_token = a AND attribute_not_exists(purchase_revision)", "Put " + holdsKey}
	if len(tab.sent) != 1 || !slices.Equal(tab.sent[0], want) {
		t.Fatalf("sent %q, want %q", tab.sent, want)
	}
	if string(tab.put["revision"]) != `{"N":"2"}` || string(tab.put["purchase_revision"]) != `{"N":"1"}` || tab.put["holds"] != nil {
		t.Errorf("the list put %s", tab.put)
	}
	if !sameJSON(tab.holds["holds"], `{"M":{"`+wish1+`":{"M":{"sib-key":{"N":"`+fmt.Sprint(nextDay.Unix())+`"}}}}}`) ||
		string(tab.holds["expires_at"]) != `{"N":"`+fmt.Sprint(nextDay.Unix())+`"}` || string(tab.holds["kind"]) != `{"S":"wishholds"}` ||
		strings.Contains(string(tab.holds["id"]), "kid@example.com") {
		t.Errorf("the holds put %s", tab.holds)
	}

	// The same shopper again, and a release of nothing, write nothing.
	tab.sent = nil
	tab.items[holdsKey] = holdsItem(map[string]map[string]int64{wish1: {"sib-key": nextDay.Unix()}})
	tab.items[kidList] = strings.TrimSuffix(listItem(2, "a", ""), "}") + `,"purchase_revision":{"N":"1"}}`
	if _, err := d.HoldWish(ctx, target, sib, holding(wish1, "sib-key", noon.Add(time.Hour))); err != nil || len(tab.sent) != 0 {
		t.Fatalf("hold again: %v, sent %q", err, tab.sent)
	}
	if _, err := d.ReleaseWishHold(ctx, target, sib, holding(wish2, "sib-key", noon)); err != nil || len(tab.sent) != 0 {
		t.Fatalf("a release of nothing: %v, sent %q", err, tab.sent)
	}

	// The last hold released takes the holds' item with it, and the list stays.
	released, err := d.ReleaseWishHold(ctx, target, sib, holding(wish1, "sib-key", noon.Add(time.Hour)))
	if err != nil || len(released.Holds) != 0 || released.PurchaseRevision != 2 {
		t.Fatalf("release: %+v, %v", released, err)
	}
	want = []string{sibFence, kidFence, "Put " + kidList + " if list_id = " + listA + " AND revision = 2 AND share_token = a AND purchase_revision = 1", "Delete " + holdsKey}
	if len(tab.sent) != 1 || !slices.Equal(tab.sent[0], want) {
		t.Fatalf("sent %q, want %q", tab.sent, want)
	}
}

// A shopper who loses the race for the last unit is told so, not that the
// list changed: the transaction fails on the list's item, since the winner
// moved its purchase revision, and the retry reads the winner's hold.
func TestTheTableRefusesTheSecondHoldOnTheLastUnit(t *testing.T) {
	ctx := context.Background()
	d, tab := newWishTable(t)
	tab.writes = []func() string{func() string {
		tab.items[kidList] = strings.TrimSuffix(listItem(2, "a", ""), "}") + `,"purchase_revision":{"N":"1"}}`
		tab.items[wishHoldsKey(kidList)] = holdsItem(map[string]map[string]int64{wish1: {"bea-key": nextDay.Unix()}})
		return canceled("None", "None", "ConditionalCheckFailed", "None")
	}}
	_, err := d.HoldWish(ctx, target, sib, holding(wish1, "sib-key", noon))
	if !errors.Is(err, ErrWishHeld) || len(tab.sent) != 1 {
		t.Fatalf("the second hold: %v, sent %d transactions", err, len(tab.sent))
	}

	// A purchase that read the list before the hold landed is refused by the
	// list's item the same way, and then sees the hold.
	d, tab = newWishTable(t)
	tab.writes = []func() string{func() string {
		tab.items[kidList] = strings.TrimSuffix(listItem(2, "a", ""), "}") + `,"purchase_revision":{"N":"1"}}`
		tab.items[wishHoldsKey(kidList)] = holdsItem(map[string]map[string]int64{wish1: {"bea-key": nextDay.Unix()}})
		return canceled("None", "ConditionalCheckFailed")
	}}
	_, err = d.SetWishPurchase(ctx, target, "a", nil, WishPurchase{WishID: wish1, Buyers: []string{"guest"}, Units: 1, Now: noon})
	if !errors.Is(err, ErrWishHeld) || len(tab.sent) != 1 {
		t.Fatalf("the purchase: %v, sent %d transactions", err, len(tab.sent))
	}
}

// The holds' item is read after its list, for a list that is there, and a
// list with none reads as one with none. A hold that has ended but whose item
// the table has not yet removed is read like any other, and counts for nothing.
func TestTheTableReadsAListWithItsHolds(t *testing.T) {
	ctx := context.Background()
	d, tab := newWishTable(t)
	l, err := d.GetSharedWishList(ctx, "a")
	if err != nil || l.Holds != nil {
		t.Fatalf("a list with no holds: %+v, %v", l, err)
	}
	tab.items[wishHoldsKey(kidList)] = holdsItem(map[string]map[string]int64{wish1: {"bea-key": noon.Unix() - 1, "ada-key": nextDay.Unix()}})
	l, err = d.GetSharedWishList(ctx, "a")
	if err != nil || len(l.Holds[wish1]) != 2 || !slices.Equal(heldBy(l, wish1, noon), []string{"ada-key"}) {
		t.Fatalf("a list with holds: %+v, %v", l, err)
	}
	delete(tab.items, kidList)
	if _, err := d.GetSharedWishList(ctx, "a"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("holds without their list: %v", err)
	}

	// The family's scan finds each list's holds by its key and ignores those of a list that is not shown.
	managed := "wish#managed#" + listB
	holdsOf := func(listKey string) string {
		return `{"id":{"S":"` + wishHoldsKey(listKey) + `"},` + strings.TrimPrefix(holdsItem(map[string]map[string]int64{wish1: {"ada-key": nextDay.Unix()}}), "{")
	}
	page := `{"Items":[
		{"id":{"S":"` + managed + `"},"kind":{"S":"wish"},"list_id":{"S":"` + listB + `"},"list_kind":{"S":"managed"},"name":{"S":"Baby"},"revision":{"N":"5"},"wishes":{"L":[{"M":{"id":{"S":"` + wish1 + `"},"title":{"S":"Rattle"}}}]}},
		` + holdsOf(managed) + `,
		` + holdsOf("wish#managed#someone-else") + `]}`
	d, _ = fakeTable(t, func(string) (int, string) { return http.StatusOK, page })
	lists, err := d.ListWishLists(ctx)
	if err != nil || len(lists) != 1 || lists[0].Holds[wish1]["ada-key"] != nextDay.Unix() {
		t.Fatalf("the scan: %+v, %v", lists, err)
	}
}

// A save that takes a wish off the list takes its holds, and one that leaves
// them alone does not write them.
func TestTheTableDropsTheHoldsOfAWishThatLeaves(t *testing.T) {
	ctx := context.Background()
	d, tab := newWishTable(t)
	tab.items[wishHoldsKey(kidList)] = holdsItem(map[string]map[string]int64{wish1: {"ada-key": nextDay.Unix()}, wish2: {"bea-key": nextDay.Unix() + 60}})
	saved := target
	saved.Wishes = []Wish{{ID: wish2, Title: "Book"}}
	if _, err := d.SaveWishList(ctx, kid, saved); err != nil {
		t.Fatal(err)
	}
	if !sameJSON(tab.holds["holds"], `{"M":{"`+wish2+`":{"M":{"bea-key":{"N":"`+fmt.Sprint(nextDay.Unix()+60)+`"}}}}}`) || string(tab.holds["expires_at"]) != `{"N":"`+fmt.Sprint(nextDay.Unix()+60)+`"}` {
		t.Errorf("the holds put %s", tab.holds)
	}
	tab.sent, tab.holds = nil, nil
	if _, err := d.SaveWishList(ctx, kid, target); err != nil || tab.holds != nil {
		t.Fatalf("a save of both wishes: %v, holds %s", err, tab.holds)
	}
	if strings.Contains(strings.Join(tab.sent[0], "|"), "wishholds") {
		t.Errorf("a save that kept every wish wrote holds: %q", tab.sent)
	}
}
