package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"strings"
	"sync"
	"testing"
)

func claim(wishID string, units int, buyers ...string) WishPurchase {
	return WishPurchase{WishID: wishID, Buyers: buyers, Units: units}
}

func threeKites(t *testing.T) (*Memory, WishList) {
	t.Helper()
	ctx := context.Background()
	m := NewMemory()
	if err := m.PutMember(ctx, Member{Email: "kid@example.com", Tools: []string{"wish"}, Generation: "first"}); err != nil {
		t.Fatal(err)
	}
	l := target
	l.Wishes = []Wish{{ID: wish1, Title: "Kite", Quantity: 3}, {ID: wish2, Title: "Book"}}
	l.Share = WishShare{Token: "a"}
	if err := m.PutWishList(ctx, l); err != nil {
		t.Fatal(err)
	}
	return m, l
}

// Buyers each hold their own count of a wish's units. More than are left is
// refused, fewer always fit, a mark from before quantities never takes units
// away, and the editor's revision never moves.
func TestWishPurchasesCountUnitsByBuyer(t *testing.T) {
	ctx := context.Background()
	m, l := threeKites(t)
	step := func(what string, p WishPurchase, want error, units map[string]int) {
		t.Helper()
		got, err := m.SetWishPurchase(ctx, l, "a", nil, p)
		if !errors.Is(err, want) {
			t.Fatalf("%s: %v, want %v", what, err, want)
		}
		stored, _ := m.GetSharedWishList(ctx, "a")
		if !maps.Equal(stored.Purchases[wish1], units) || stored.Revision != l.Revision {
			t.Fatalf("%s: stored %v at revision %d", what, stored.Purchases, stored.Revision)
		}
		if err == nil && !maps.Equal(got.Purchases[wish1], units) {
			t.Fatalf("%s: answered %v", what, got.Purchases)
		}
	}
	step("two of three", claim(wish1, 2, "ada"), nil, map[string]int{"ada": 2})
	step("two more than are left", claim(wish1, 2, "bea"), ErrWishPurchased, map[string]int{"ada": 2})
	step("the last one", claim(wish1, 1, "bea"), nil, map[string]int{"ada": 2, "bea": 1})
	step("a mark when none are left", mark(wish1, "cal"), ErrWishPurchased, map[string]int{"ada": 2, "bea": 1})
	step("an undo of none", claim(wish1, 0, "cal"), ErrWishNotBuyer, map[string]int{"ada": 2, "bea": 1})
	step("the same count again", claim(wish1, 2, "ada"), nil, map[string]int{"ada": 2, "bea": 1})
	step("a mark keeps a larger count", mark(wish1, "ada"), nil, map[string]int{"ada": 2, "bea": 1})
	step("one fewer", claim(wish1, 1, "ada"), nil, map[string]int{"ada": 1, "bea": 1})
	step("an undo", undo(wish1, "bea"), nil, map[string]int{"ada": 1})
	step("more than asked for", claim(wish1, 3, "bea"), ErrWishPurchased, map[string]int{"ada": 1})
	step("no buyer", claim(wish1, 1), ErrWishNotBuyer, map[string]int{"ada": 1})
	if stored, _ := m.GetSharedWishList(ctx, "a"); stored.PurchaseRevision != 4 {
		t.Errorf("four changes made purchase revision %d", stored.PurchaseRevision)
	}

	// The editor asks for one kite while two are bought: the wish stays
	// bought, nobody can add to it, and each buyer can still take theirs
	// back.
	step("ada again", claim(wish1, 2, "ada"), nil, map[string]int{"ada": 2})
	lowered := l
	lowered.Wishes = []Wish{{ID: wish1, Title: "Kite", Quantity: 1}, {ID: wish2, Title: "Book"}}
	saved, err := m.SaveWishList(ctx, kid, lowered)
	if err != nil || !maps.Equal(saved.Purchases[wish1], map[string]int{"ada": 2}) {
		t.Fatalf("lowering the quantity: %+v, %v", saved, err)
	}
	l = saved
	step("one more after lowering", claim(wish1, 1, "bea"), ErrWishPurchased, map[string]int{"ada": 2})
	step("one fewer after lowering", claim(wish1, 1, "ada"), nil, map[string]int{"ada": 1})
	step("an undo after lowering", undo(wish1, "ada"), nil, nil)
}

// A shopper with a Member's key and a browser's holds what both hold. A
// change sets that total, under the key that holds some already, and never
// touches another buyer's.
func TestWishPurchasesCountEveryKeyTheShopperHolds(t *testing.T) {
	ctx := context.Background()
	m, l := threeKites(t)
	for _, p := range []WishPurchase{claim(wish1, 1, "browser"), claim(wish1, 1, "other")} {
		if _, err := m.SetWishPurchase(ctx, l, "a", nil, p); err != nil {
			t.Fatal(err)
		}
	}
	for what, c := range map[string]struct {
		p    WishPurchase
		want map[string]int
	}{
		"a mark it already holds": {WishPurchase{WishID: wish1, Buyers: []string{"member", "browser"}, Units: 1, AtLeast: true}, map[string]int{"browser": 1, "other": 1}},
		"one more":                {claim(wish1, 2, "member", "browser"), map[string]int{"browser": 2, "other": 1}},
		"an undo":                 {claim(wish1, 0, "member", "browser"), map[string]int{"other": 1}},
		"a new mark":              {claim(wish1, 1, "member", "browser"), map[string]int{"member": 1, "other": 1}},
	} {
		m, l := threeKites(t)
		for _, p := range []WishPurchase{claim(wish1, 1, "browser"), claim(wish1, 1, "other")} {
			if _, err := m.SetWishPurchase(ctx, l, "a", nil, p); err != nil {
				t.Fatal(err)
			}
		}
		if what == "a new mark" {
			if _, err := m.SetWishPurchase(ctx, l, "a", nil, undo(wish1, "browser")); err != nil {
				t.Fatal(err)
			}
		}
		got, err := m.SetWishPurchase(ctx, l, "a", nil, c.p)
		if err != nil || !maps.Equal(got.Purchases[wish1], c.want) {
			t.Errorf("%s: %v, %v, want %v", what, got.Purchases[wish1], err, c.want)
		}
	}

	// Both keys holding some: the shopper holds two, and a change moves
	// what they keep to the first key.
	if _, err := m.SetWishPurchase(ctx, l, "a", nil, claim(wish1, 1, "member")); err != nil {
		t.Fatal(err)
	}
	got, err := m.SetWishPurchase(ctx, l, "a", nil, claim(wish1, 1, "member", "browser"))
	if err != nil || !maps.Equal(got.Purchases[wish1], map[string]int{"member": 1, "other": 1}) {
		t.Errorf("two keys holding some: %v, %v", got.Purchases[wish1], err)
	}
}

// Buyers racing for a wish's last units never get more than it asks for,
// and every claim the store accepts is kept.
func TestConcurrentBuyersNeverOversellAWish(t *testing.T) {
	ctx := context.Background()
	m, l := threeKites(t)
	var wg sync.WaitGroup
	accepted := make(chan int, 12)
	for i := range 12 {
		wg.Go(func() {
			units := 1 + i%2
			if _, err := m.SetWishPurchase(ctx, l, "a", nil, claim(wish1, units, fmt.Sprint("buyer-", i))); err == nil {
				accepted <- units
			} else if !errors.Is(err, ErrWishPurchased) {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	close(accepted)
	sum := 0
	for units := range accepted {
		sum += units
	}
	stored, _ := m.GetSharedWishList(ctx, "a")
	total := 0
	for _, n := range stored.Purchases[wish1] {
		total += n
	}
	if total != sum || total > 3 || total < 2 {
		t.Fatalf("accepted %d units, kept %v", sum, stored.Purchases[wish1])
	}
}

// kites is the kid's list in the table, asking for three kites and, as a
// wish saved before quantities, one book, with purchases as the table keeps
// them: kites in the counted form, and the book as a mark from before
// quantities.
func kites(purchases string) string {
	return fmt.Sprintf(`{"list_id":{"S":"%s"},"list_kind":{"S":"personal"},"name":{"S":"Kid"},"revision":{"N":"2"},"owner":{"S":"kid@example.com"},"owner_generation":{"S":"first"},`+
		`"wishes":{"L":[{"M":{"id":{"S":"%s"},"title":{"S":"Kite"},"quantity":{"N":"3"}}},{"M":{"id":{"S":"%s"},"title":{"S":"Book"}}}]},"share_token":{"S":"a"},`+
		`"purchases":{"M":%s},"purchase_revision":{"N":"7"}}`, listA, wish1, wish2, purchases)
}

// The table keeps each wish's purchases as a string, which the site from
// before quantities can read: one unit by one buyer as the buyer's key, and
// anything else counted after a prefix no key has.
func TestTheTableKeepsPurchasesAsStrings(t *testing.T) {
	ctx := context.Background()
	d, tab := newWishTable(t)
	tab.items[kidList] = kites(`{"` + wish1 + `":{"S":"v2:{\"ada\":2}"},"` + wish2 + `":{"S":"bea"}}`)
	l, err := d.GetSharedWishList(ctx, "a")
	if err != nil || l.Wishes[0].Wanted() != 3 || l.Wishes[1].Quantity != 0 || l.Wishes[1].Wanted() != 1 ||
		!maps.Equal(l.Purchases[wish1], map[string]int{"ada": 2}) || !maps.Equal(l.Purchases[wish2], map[string]int{"bea": 1}) {
		t.Fatalf("read %+v, %v", l, err)
	}
	for what, c := range map[string]struct {
		p    WishPurchase
		want map[string]string
	}{
		"one more":            {claim(wish1, 1, "cal"), map[string]string{wish1: `v2:{"ada":2,"cal":1}`, wish2: "bea"}},
		"down to one by one":  {claim(wish1, 1, "ada"), map[string]string{wish1: "ada", wish2: "bea"}},
		"a key like a prefix": {claim(wish1, 1, "v2:cal"), map[string]string{wish1: `v2:{"ada":2,"v2:cal":1}`, wish2: "bea"}},
		"the book undone":     {undo(wish2, "bea"), map[string]string{wish1: `v2:{"ada":2}`}},
	} {
		tab.put = nil
		var put struct{ M map[string]struct{ S string } }
		_, err := d.SetWishPurchase(ctx, l, "a", nil, c.p)
		_ = json.Unmarshal(tab.put["purchases"], &put)
		got := map[string]string{}
		for id, v := range put.M {
			got[id] = v.S
		}
		if err != nil || !maps.Equal(got, c.want) || string(tab.put["purchase_revision"]) != `{"N":"8"}` ||
			!strings.Contains(string(tab.put["wishes"]), `"quantity":{"N":"3"}`) {
			t.Errorf("%s: %v, put %s", what, err, tab.put)
		}
	}

	// A key written like the prefix reads back as itself.
	tab.items[kidList] = kites(`{"` + wish1 + `":{"S":"v2:{\"v2:cal\":1}"}}`)
	if l, err := d.GetSharedWishList(ctx, "a"); err != nil || !maps.Equal(l.Purchases[wish1], map[string]int{"v2:cal": 1}) {
		t.Errorf("a key like the prefix: %v, %v", l.Purchases, err)
	}
	for _, bad := range []string{`v2:{`, `v2:{\"a-buyer\":0}`, `v2:[1]`} {
		tab.items[kidList] = kites(`{"` + wish1 + `":{"S":"` + bad + `"}}`)
		if _, err := d.GetSharedWishList(ctx, "a"); err == nil || strings.Contains(err.Error(), "a-buyer") || strings.Contains(err.Error(), wish1) {
			t.Errorf("%s: %v", bad, err)
		}
	}
}

// A claim landing between another's read and its write is counted before
// that write: the units left then decide, not those the first read saw.
func TestTheTableCountsAClaimThatLandsFirst(t *testing.T) {
	ctx := context.Background()
	landed := kites(`{"` + wish1 + `":{"S":"v2:{\"ada\":1,\"bea\":1}"}}`)
	for what, c := range map[string]struct {
		units int
		want  error
		sent  int
		put   string
	}{
		"more than are left": {2, ErrWishPurchased, 1, ""},
		"what is left":       {1, nil, 2, `{"M":{"` + wish1 + `":{"S":"v2:{\"ada\":1,\"bea\":1,\"cal\":1}"}}}`},
	} {
		d, tab := newWishTable(t)
		tab.items[kidList] = kites(`{"` + wish1 + `":{"S":"ada"}}`)
		l, err := d.GetSharedWishList(ctx, "a")
		if err != nil {
			t.Fatal(err)
		}
		tab.writes = []func() string{func() string {
			tab.items[kidList], tab.put = landed, nil
			return canceled("None", "ConditionalCheckFailed")
		}}
		_, err = d.SetWishPurchase(ctx, l, "a", nil, claim(wish1, c.units, "cal"))
		if !errors.Is(err, c.want) || string(tab.put["purchases"]) != c.put || len(tab.sent) != c.sent {
			t.Errorf("%s: %v, sent %d, put %s", what, err, len(tab.sent), tab.put["purchases"])
		}
	}
}
