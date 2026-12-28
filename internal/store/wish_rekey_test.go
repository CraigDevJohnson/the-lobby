package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestAShopperKeepsWhatTheirOldKeyHas(t *testing.T) {
	ctx := context.Background()
	type (
		units = map[string]int
		ends  = map[string]int64
	)
	end := nextDay.Unix()
	buy := func(n int, atLeast bool, buyers ...string) func(*Memory, WishList) (WishList, error) {
		return func(m *Memory, l WishList) (WishList, error) {
			return m.SetWishPurchase(ctx, l, "a", &ada, WishPurchase{WishID: wish1, Buyers: buyers, Old: "old", Units: n, AtLeast: atLeast, Now: noon})
		}
	}
	hold := func(m *Memory, l WishList) (WishList, error) {
		return m.HoldWish(ctx, l, ada, WishHold{WishID: wish1, Buyer: "new", Old: "old", Now: noon.Add(time.Hour)})
	}
	release := func(m *Memory, l WishList) (WishList, error) {
		return m.ReleaseWishHold(ctx, l, ada, WishHold{WishID: wish1, Buyer: "new", Old: "old", Now: noon})
	}
	for name, c := range map[string]struct {
		marks     units
		holds     ends
		do        func(*Memory, WishList) (WishList, error)
		wantMarks units
		wantHolds ends
	}{
		"undo":                                  {units{"old": 1}, nil, buy(0, false, "new"), nil, nil},
		"one more":                              {units{"old": 1}, nil, buy(2, false, "new"), units{"new": 2}, nil},
		"the same again with at least":          {units{"old": 1}, nil, buy(1, true, "new"), units{"new": 1}, nil},
		"same-count mark moves off old key":     {units{"old": 1}, nil, buy(1, false, "new"), units{"new": 1}, nil},
		"with the browser's too":                {units{"old": 1, "guest": 1}, nil, buy(2, false, "new", "guest"), units{"new": 1, "guest": 1}, nil},
		"the browser's alone stays there":       {units{"guest": 1}, nil, buy(2, false, "new", "guest"), units{"guest": 2}, nil},
		"buying spends the hold":                {nil, ends{"old": end, "bea": end}, buy(1, false, "new"), units{"new": 1}, ends{"bea": end}},
		"holding again keeps the one hold":      {nil, ends{"old": end}, hold, nil, ends{"new": end}},
		"releasing ends it":                     {nil, ends{"old": end}, release, nil, nil},
		"a hold under both is one, so both fit": {nil, ends{"old": end, "new": end - 60}, buy(2, false, "new"), units{"new": 2}, nil},
		"duplicate holds keep later end":        {nil, ends{"old": end, "new": end - 60}, hold, nil, ends{"new": end}},
		"hold on old purchase moves both":       {units{"old": 1}, nil, hold, units{"new": 1}, ends{"new": noon.Add(time.Hour + WishHoldFor).Unix()}},
		"undo keeps hold moved off old key":     {units{"old": 1}, ends{"old": end}, buy(0, false, "new"), nil, ends{"new": end}},
	} {
		t.Run(name, func(t *testing.T) {
			m, l := holdsList(t)
			if c.marks != nil {
				l.Purchases = map[string]map[string]int{wish1: c.marks}
			}
			if c.holds != nil {
				l.Holds = map[string]map[string]int64{wish1: c.holds}
			}
			if err := m.PutWishList(ctx, l); err != nil {
				t.Fatal(err)
			}
			if _, err := c.do(m, l); err != nil {
				t.Fatal(err)
			}
			got := shared(t, m)
			if !reflect.DeepEqual(got.Purchases[wish1], c.wantMarks) || !reflect.DeepEqual(got.Holds[wish1], c.wantHolds) {
				t.Errorf("stored %v and %v; want %v and %v", got.Purchases[wish1], got.Holds[wish1], c.wantMarks, c.wantHolds)
			}
		})
	}
}

func TestRefusedPurchaseOrHoldLeavesOldKeysUntouched(t *testing.T) {
	ctx := context.Background()
	end := nextDay.Unix()
	t.Run("hold on full old purchase", func(t *testing.T) {
		m, l := holdsList(t)
		l.Purchases = map[string]map[string]int{wish2: {"old": 1}}
		if err := m.PutWishList(ctx, l); err != nil {
			t.Fatal(err)
		}
		if _, err := m.HoldWish(ctx, l, ada, WishHold{WishID: wish2, Buyer: "new", Old: "old", Now: noon}); !errors.Is(err, ErrWishPurchased) {
			t.Fatalf("got %v, want ErrWishPurchased", err)
		}
		got := shared(t, m)
		if !reflect.DeepEqual(got.Purchases[wish2], map[string]int{"old": 1}) || got.PurchaseRevision != 0 {
			t.Fatalf("refused hold changed stored list: %+v", got)
		}
	})
	t.Run("purchase exceeding capacity with duplicate holds and another holder", func(t *testing.T) {
		m, l := holdsList(t)
		l.Holds = map[string]map[string]int64{wish1: {"old": end, "new": end - 60, "bea": end}}
		if err := m.PutWishList(ctx, l); err != nil {
			t.Fatal(err)
		}
		if _, err := m.SetWishPurchase(ctx, l, "a", &ada, WishPurchase{WishID: wish1, Buyers: []string{"new"}, Old: "old", Units: 2, Now: noon}); !errors.Is(err, ErrWishHeld) {
			t.Fatalf("got %v, want ErrWishHeld", err)
		}
		got := shared(t, m)
		if !reflect.DeepEqual(got.Holds[wish1], map[string]int64{"old": end, "new": end - 60, "bea": end}) || got.PurchaseRevision != 0 {
			t.Fatalf("refused purchase changed stored list: %+v", got)
		}
	})
}

func TestTheTableMovesAnOldHoldWhenItIsHeldAgain(t *testing.T) {
	d, tab := newWishTable(t)
	tab.items[wishHoldsKey(kidList)] = holdsItem(map[string]map[string]int64{wish1: {"old": nextDay.Unix()}})
	h := WishHold{WishID: wish1, Buyer: "new", Old: "old", Now: noon.Add(time.Hour)}
	if _, err := d.HoldWish(context.Background(), target, sib, h); err != nil || len(tab.sent) != 1 {
		t.Fatalf("%v, sent %q", err, tab.sent)
	}
	if held := string(tab.holds["holds"]); !strings.Contains(held, `"new"`) || strings.Contains(held, `"old"`) {
		t.Fatalf("the holds put %s", held)
	}
}

func TestTheTableMovesAnOldPurchaseOnSameCountMark(t *testing.T) {
	d, tab := newWishTable(t)
	tab.items[kidList] = listItem(2, "a", "old")
	p := WishPurchase{WishID: wish1, Buyers: []string{"new"}, Old: "old", Units: 1, Now: noon}
	if _, err := d.SetWishPurchase(context.Background(), target, "a", &sib, p); err != nil || len(tab.sent) != 1 {
		t.Fatalf("%v, sent %q", err, tab.sent)
	}
	if got := string(tab.put["purchases"]); !strings.Contains(got, `"new"`) || strings.Contains(got, `"old"`) {
		t.Fatalf("the list put %s", got)
	}
	if got := string(tab.put["purchase_revision"]); got != `{"N":"8"}` {
		t.Fatalf("purchase_revision = %s, want 8", got)
	}
}

func TestMemoryRekeyWishListsCoversAllListsAndIsIdempotent(t *testing.T) {
	ctx := context.Background()
	m := NewMemory()
	_ = m.PutMember(ctx, Member{Email: "kid@example.com", Tools: []string{WishGrant}, Generation: "gen-2"})
	_ = m.PutMember(ctx, Member{Email: "removing@example.com", Tools: []string{WishGrant}, Generation: "rem-1"})

	_ = m.PutWishList(ctx, WishList{
		ID: listA, Kind: WishPersonal, Name: "Kid", Revision: 3, Owner: "kid@example.com", OwnerGeneration: "gen-2",
		Wishes:    []Wish{{ID: wish1, Title: "Kite", Quantity: 5}, {ID: wish2, Title: "Book"}},
		Purchases: map[string]map[string]int{wish1: {"old-a": 2, "new-a": 1, "guest-1": 2}, wish2: {"removed-1": 1}},
		Holds:     map[string]map[string]int64{wish1: {"old-a": nextDay.Unix() + 60, "new-a": nextDay.Unix(), "removed-2": nextDay.Unix()}},
	})
	_ = m.PutWishList(ctx, WishList{
		ID: listB, Kind: WishManaged, Name: "Baby", Revision: 1,
		Wishes:    []Wish{{ID: wish1, Title: "Blocks"}},
		Purchases: map[string]map[string]int{wish1: {"new-a": 1, "guest-2": 1}},
	})
	_ = m.PutWishList(ctx, WishList{
		ID: "cccccccccccccccccccccccccccccccc", Kind: WishPersonal, Name: "Earlier", Revision: 1, Owner: "kid@example.com", OwnerGeneration: "gen-1",
		Wishes:    []Wish{{ID: wish1, Title: "Old Kite"}},
		Purchases: map[string]map[string]int{wish1: {"old-b": 1}},
		Holds:     map[string]map[string]int64{wish1: {"old-b": noon.Unix() - 10}},
	})
	_ = m.PutWishList(ctx, WishList{
		ID: "dddddddddddddddddddddddddddddddd", Kind: WishPersonal, Name: "Removing", Revision: 1, Owner: "removing@example.com", OwnerGeneration: "rem-1",
		Wishes:    []Wish{{ID: wish1, Title: "Ball"}},
		Purchases: map[string]map[string]int{wish1: {"old-a": 1}},
	})
	m.FailCleanup(errors.New("stopped"))
	_ = m.DeleteMember(ctx, "removing@example.com")
	m.FailCleanup(nil)

	if visible, _ := m.ListWishLists(ctx); len(visible) != 2 {
		t.Fatalf("expected 2 visible lists, got %d", len(visible))
	}

	keys := map[string]string{"old-a": "new-a", "old-b": "new-b"}
	wantBefore := WishRekey{
		ListsRead:    4,
		ListsChanged: 3,
		UnitsMoved:   4,
		HoldsMoved:   2,
		UnknownUnits: 4,
		UnknownHolds: 1,
	}

	checked, err := m.RekeyWishLists(ctx, keys, false)
	if err != nil || checked != wantBefore {
		t.Fatalf("check: got %+v, %v; want %+v", checked, err, wantBefore)
	}
	visible, _ := m.ListWishLists(ctx)
	for _, l := range visible {
		if l.ID == listA && l.Purchases[wish1]["old-a"] != 2 {
			t.Fatalf("check mode modified stored purchases: %+v", l.Purchases)
		}
	}

	written, err := m.RekeyWishLists(ctx, keys, true)
	if err != nil || written != wantBefore {
		t.Fatalf("write: got %+v, %v; want %+v", written, err, wantBefore)
	}
	visible, _ = m.ListWishLists(ctx)
	for _, l := range visible {
		switch l.ID {
		case listA:
			wantP := map[string]int{"new-a": 3, "guest-1": 2}
			wantH := map[string]int64{"new-a": nextDay.Unix() + 60, "removed-2": nextDay.Unix()}
			if !reflect.DeepEqual(l.Purchases[wish1], wantP) || !reflect.DeepEqual(l.Holds[wish1], wantH) || l.Revision != 3 || l.PurchaseRevision != 1 {
				t.Fatalf("listA after rekey: purchases=%v holds=%v rev=%d prev=%d", l.Purchases, l.Holds, l.Revision, l.PurchaseRevision)
			}
		case listB:
			if l.PurchaseRevision != 0 {
				t.Fatalf("untouched listB bumped purchase revision: %d", l.PurchaseRevision)
			}
		}
	}

	wantAfter := WishRekey{ListsRead: 4, UnknownUnits: 4, UnknownHolds: 1}
	for _, write := range []bool{false, true} {
		got, err := m.RekeyWishLists(ctx, keys, write)
		if err != nil || got != wantAfter {
			t.Fatalf("second run (write=%t): got %+v, %v; want %+v", write, got, err, wantAfter)
		}
	}
}

func TestDynamoRekeyWishListsCheckRetryAndNoDoubleCount(t *testing.T) {
	ctx := context.Background()
	hiddenKey := "wish#personal#earlier#gone@example.com"
	managedKey := baby
	kidHoldsKey := wishHoldsKey(kidList)
	hiddenHoldsKey := wishHoldsKey(hiddenKey)

	items := map[string]string{
		kidList: fmt.Sprintf(`{"id":{"S":"%s"},"kind":{"S":"wish"},"list_id":{"S":"%s"},"list_kind":{"S":"personal"},"name":{"S":"Kid"},"revision":{"N":"2"},"owner":{"S":"kid@example.com"},"owner_generation":{"S":"first"},"wishes":{"L":[{"M":{"id":{"S":"%s"},"title":{"S":"Kite"},"quantity":{"N":"5"}}}]},"share_token":{"S":"a"},"purchases":{"M":{"%s":{"S":"v2:{\"old-a\":2,\"new-a\":1,\"guest-1\":1}"}}},"purchase_revision":{"N":"7"}}`, kidList, listA, wish1, wish1),
		kidHoldsKey: fmt.Sprintf(`{"id":{"S":"%s"},"kind":{"S":"wishholds"},"holds":{"M":{"%s":{"M":{"old-a":{"N":"%d"},"new-a":{"N":"%d"}}}}},"expires_at":{"N":"%d"}}`,
			kidHoldsKey, wish1, nextDay.Unix()+120, nextDay.Unix(), nextDay.Unix()+120),
		managedKey: fmt.Sprintf(`{"id":{"S":"%s"},"kind":{"S":"wish"},"list_id":{"S":"%s"},"list_kind":{"S":"managed"},"name":{"S":"Baby"},"revision":{"N":"1"},"wishes":{"L":[{"M":{"id":{"S":"%s"},"title":{"S":"Blocks"}}}]},"purchases":{"M":{"%s":{"S":"new-a"}}},"purchase_revision":{"N":"1"}}`,
			managedKey, listB, wish1, wish1),
		hiddenKey: fmt.Sprintf(`{"id":{"S":"%s"},"kind":{"S":"wish"},"list_id":{"S":"cccccccccccccccccccccccccccccccc"},"list_kind":{"S":"personal"},"name":{"S":"Hidden"},"revision":{"N":"1"},"owner":{"S":"gone@example.com"},"owner_generation":{"S":"earlier"},"wishes":{"L":[{"M":{"id":{"S":"%s"},"title":{"S":"Old"}}}]},"purchases":{"M":{"%s":{"S":"old-b"}}}}`,
			hiddenKey, wish1, wish1),
		hiddenHoldsKey: fmt.Sprintf(`{"id":{"S":"%s"},"kind":{"S":"wishholds"},"holds":{"M":{"%s":{"M":{"removed-1":{"N":"%d"}}}}},"expires_at":{"N":"%d"}}`,
			hiddenHoldsKey, wish1, nextDay.Unix(), nextDay.Unix()),
	}

	var (
		bodies    *[]string
		txCount   int
		conflict  bool
		txHistory [][]string
	)
	d, bodies := fakeTable(t, func(operation string) (int, string) {
		body := []byte((*bodies)[len(*bodies)-1])
		switch operation {
		case "Scan":
			var scan struct {
				ConsistentRead   bool
				FilterExpression string
			}
			_ = json.Unmarshal(body, &scan)
			if !scan.ConsistentRead || !strings.Contains(scan.FilterExpression, ":wish") || !strings.Contains(scan.FilterExpression, ":holds") {
				t.Errorf("unexpected scan: %s", body)
			}
			list := make([]string, 0, len(items))
			for _, raw := range items {
				list = append(list, raw)
			}
			return http.StatusOK, `{"Items":[` + strings.Join(list, ",") + `]}`
		case "GetItem":
			var get struct {
				Key struct{ ID struct{ S string } }
			}
			_ = json.Unmarshal(body, &get)
			if raw, ok := items[get.Key.ID.S]; ok {
				return http.StatusOK, `{"Item":` + raw + `}`
			}
			return http.StatusOK, `{}`
		case "TransactWriteItems":
			txCount++
			tab := &wishTable{}
			tab.record(t, body)
			txHistory = append(txHistory, tab.sent[0])
			if conflict && strings.Contains(strings.Join(tab.sent[0], " "), kidList) {
				conflict = false
				items[kidList] = fmt.Sprintf(`{"id":{"S":"%s"},"kind":{"S":"wish"},"list_id":{"S":"%s"},"list_kind":{"S":"personal"},"name":{"S":"Kid"},"revision":{"N":"2"},"owner":{"S":"kid@example.com"},"owner_generation":{"S":"first"},"wishes":{"L":[{"M":{"id":{"S":"%s"},"title":{"S":"Kite"},"quantity":{"N":"5"}}}]},"share_token":{"S":"a"},"purchases":{"M":{"%s":{"S":"v2:{\"old-a\":3,\"new-a\":1,\"guest-1\":1}"}}},"purchase_revision":{"N":"8"}}`, kidList, listA, wish1, wish1)
				return http.StatusBadRequest, canceled("ConditionalCheckFailed", "None")
			}
			var tx struct {
				TransactItems []struct {
					Put *struct {
						Item map[string]json.RawMessage
					}
				}
			}
			_ = json.Unmarshal(body, &tx)
			for _, act := range tx.TransactItems {
				if act.Put != nil {
					var id struct{ S string }
					_ = json.Unmarshal(act.Put.Item["id"], &id)
					raw, _ := json.Marshal(act.Put.Item)
					items[id.S] = string(raw)
				}
			}
			return http.StatusOK, `{}`
		default:
			t.Errorf("unexpected operation %s", operation)
			return http.StatusBadRequest, `{}`
		}
	})

	keys := map[string]string{"old-a": "new-a", "old-b": "new-b"}
	checked, err := d.RekeyWishLists(ctx, keys, false)
	wantCheck := WishRekey{ListsRead: 3, ListsChanged: 2, UnitsMoved: 3, HoldsMoved: 1, UnknownUnits: 1, UnknownHolds: 1}
	if err != nil || checked != wantCheck || txCount != 0 {
		t.Fatalf("check: got %+v, err=%v, tx=%d; want %+v", checked, err, txCount, wantCheck)
	}

	conflict = true
	written, err := d.RekeyWishLists(ctx, keys, true)
	wantWrite := WishRekey{ListsRead: 3, ListsChanged: 2, UnitsMoved: 4, HoldsMoved: 1, UnknownUnits: 1, UnknownHolds: 1}
	if err != nil || written != wantWrite {
		t.Fatalf("write: got %+v, err=%v; want %+v", written, err, wantWrite)
	}
	if txCount != 3 {
		t.Fatalf("expected 3 transactions (1 conflict + 2 writes), got %d: %q", txCount, txHistory)
	}
	for _, sent := range txHistory {
		if strings.Contains(strings.Join(sent, " "), managedKey) {
			t.Errorf("untouched list was written: %q", sent)
		}
	}
	if strings.Contains(items[kidList], "old-a") || strings.Contains(items[kidHoldsKey], "old-a") || strings.Contains(items[hiddenKey], "old-b") {
		t.Fatalf("old keys remained after rekey: kid=%s holds=%s hidden=%s", items[kidList], items[kidHoldsKey], items[hiddenKey])
	}

	txCount = 0
	wantDone := WishRekey{ListsRead: 3, UnknownUnits: 1, UnknownHolds: 1}
	for _, write := range []bool{false, true} {
		got, err := d.RekeyWishLists(ctx, keys, write)
		if err != nil || got != wantDone || txCount != 0 {
			t.Fatalf("second run (write=%t): got %+v, err=%v, tx=%d; want %+v", write, got, err, txCount, wantDone)
		}
	}
}

func TestDynamoRekeyWishListsScanFailure(t *testing.T) {
	d, _ := fakeTable(t, func(string) (int, string) { return http.StatusInternalServerError, serverError })
	_, err := d.RekeyWishLists(context.Background(), map[string]string{"old": "new"}, true)
	if err == nil || !strings.Contains(err.Error(), "rekey wish:") {
		t.Fatalf("got %v, want rekey wish error", err)
	}
}

func TestDynamoRekeyWishListsRetrySeesConcurrentCompletion(t *testing.T) {
	ctx := context.Background()
	item := fmt.Sprintf(`{"id":{"S":"%s"},"kind":{"S":"wish"},"list_id":{"S":"%s"},"list_kind":{"S":"personal"},"name":{"S":"Kid"},"revision":{"N":"2"},"owner":{"S":"kid@example.com"},"owner_generation":{"S":"first"},"wishes":{"L":[{"M":{"id":{"S":"%s"},"title":{"S":"Kite"}}}]},"purchases":{"M":{"%s":{"S":"old-a"}}},"purchase_revision":{"N":"1"}}`, kidList, listA, wish1, wish1)
	txCalls := 0
	d, _ := fakeTable(t, func(operation string) (int, string) {
		switch operation {
		case "Scan":
			return http.StatusOK, `{"Items":[` + item + `]}`
		case "GetItem":
			return http.StatusOK, `{"Item":` + item + `}`
		case "TransactWriteItems":
			txCalls++
			item = strings.ReplaceAll(item, "old-a", "new-a")
			item = strings.ReplaceAll(item, `"purchase_revision":{"N":"1"}`, `"purchase_revision":{"N":"2"}`)
			return http.StatusBadRequest, canceled("ConditionalCheckFailed")
		default:
			t.Errorf("unexpected operation %s", operation)
			return http.StatusBadRequest, `{}`
		}
	})
	got, err := d.RekeyWishLists(ctx, map[string]string{"old-a": "new-a"}, true)
	want := WishRekey{ListsRead: 1}
	if err != nil || got != want || txCalls != 1 {
		t.Fatalf("got %+v, err=%v, tx=%d; want %+v with 1 tx", got, err, txCalls, want)
	}
}
