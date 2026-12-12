package store

import (
	"context"
	"errors"
	"fmt"
	"reflect"
	"slices"
	"sync"
	"testing"
)

const (
	ownerEmail = "owner@example.com"
	ownList    = "wish#personal#owner-1#" + ownerEmail
	grandpa    = "wish#managed#" + listA
	ownerFence = "Update member#" + ownerEmail + " if generation = owner-1 AND attribute_not_exists(removing) AND contains(tools, wish) AND contains(tools, lobby-admin)"
)

var owner = editor(ownerEmail, "owner-1", WishGrant, "lobby-admin")

var kite = Wish{ID: wish1, Title: "Kite", URL: "https://shop.example/kite", Notes: "The red one", Occasion: "Birthday", Priority: "high",
	Category: "Toys", Budget: "25-49", Quantity: 3, AddedAt: 1765139898, Image: "https://images.shop.example/kite.jpg"}

func movingFamily(t *testing.T) (*Memory, map[string]WishList) {
	t.Helper()
	ctx := context.Background()
	m := NewMemory()
	for _, mem := range []Member{{Email: ownerEmail, Tools: []string{WishGrant, "lobby-admin"}, Generation: "owner-1"}, {Email: "kid@example.com", Tools: []string{WishGrant}, Generation: "first"}} {
		if err := m.PutMember(ctx, mem); err != nil {
			t.Fatal(err)
		}
	}
	lists := map[string]WishList{
		"grandpa": {ID: listA, Kind: WishManaged, Name: "Grandpa", Notes: new("Size L"), Links: new([]string{"https://lists.shop.example/grandpa"}), Revision: 4,
			Wishes: []Wish{{ID: wish2, Title: "Book"}, kite, {ID: wish3, Title: "Socks"}}, Received: []Wish{{ID: "44444444444444444444444444444444", Title: "Hat"}},
			Share: WishShare{Token: "grandpa-link"}, Purchases: map[string]map[string]int{wish1: {"a": 1, "b": 2}, wish3: {"a": 1}}, PurchaseRevision: 5},
		"baby": {ID: listB, Kind: WishManaged, Name: "Baby", Revision: 2, Wishes: []Wish{{ID: "55555555555555555555555555555555", Title: "Rattle"}},
			Received: []Wish{{ID: "66666666666666666666666666666666", Title: "Blocks"}}, Share: WishShare{Token: "baby-link", ShowNotes: true, ShowListNotes: true},
			Purchases: map[string]map[string]int{"55555555555555555555555555555555": {"c": 1}}, PurchaseRevision: 9},
		"own": {ID: "77777777777777777777777777777777", Kind: WishPersonal, Name: "Owner", Revision: 7, Owner: ownerEmail, OwnerGeneration: "owner-1",
			Wishes: []Wish{{ID: "88888888888888888888888888888888", Title: "Scarf"}}},
		"kid": {ID: "99999999999999999999999999999999", Kind: WishPersonal, Name: "Kid", Revision: 3, Owner: "kid@example.com", OwnerGeneration: "first",
			Wishes: []Wish{{ID: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", Title: "Ball"}}},
	}
	for _, l := range lists {
		if err := m.PutWishList(ctx, l); err != nil {
			t.Fatal(err)
		}
	}
	return m, lists
}

func stored(t *testing.T, m *Memory) []WishList {
	t.Helper()
	lists, err := m.ListWishLists(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	return lists
}

func TestAMoveTakesOneWishWholeAndLeavesTheRest(t *testing.T) {
	ctx := context.Background()
	m, lists := movingFamily(t)
	from, to, err := m.MoveWish(ctx, owner, lists["grandpa"], lists["baby"], wish1)
	if err != nil {
		t.Fatal(err)
	}
	wantFrom, wantTo := lists["grandpa"], lists["baby"]
	wantFrom.Revision, wantFrom.Wishes, wantFrom.Purchases = 5, []Wish{{ID: wish2, Title: "Book"}, {ID: wish3, Title: "Socks"}}, map[string]map[string]int{wish3: {"a": 1}}
	wantTo.Revision, wantTo.Wishes = 3, append(slices.Clone(wantTo.Wishes), kite)
	if !reflect.DeepEqual(from, wantFrom) || !reflect.DeepEqual(to, wantTo) {
		t.Fatalf("moved\n from %+v\n   to %+v\nwant\n from %+v\n   to %+v", from, to, wantFrom, wantTo)
	}
	if got := stored(t, m); !reflect.DeepEqual(got, []WishList{wantFrom, lists["own"], lists["kid"], wantTo}) {
		t.Fatalf("stored %+v", got)
	}

	to, own, err := m.MoveWish(ctx, owner, to, lists["own"], wish1)
	if err != nil || !slices.Equal(own.Wishes, []Wish{lists["own"].Wishes[0], kite}) || own.Revision != 8 || own.Owner != ownerEmail || len(to.Wishes) != 1 {
		t.Fatalf("to the Owner's list: %+v, %+v, %v", to, own, err)
	}
	own, back, err := m.MoveWish(ctx, owner, own, from, wish1)
	if err != nil || len(own.Wishes) != 1 || !slices.Equal(back.Wishes, append(slices.Clone(wantFrom.Wishes), kite)) || len(back.Purchases[wish1]) != 0 {
		t.Fatalf("from the Owner's list: %+v, %+v, %v", own, back, err)
	}

	back.Wishes[0].Title = "Changed"
	if got := stored(t, m)[0]; got.Wishes[0].Title != "Book" {
		t.Fatalf("the stored list followed the answer: %+v", got)
	}
}

func TestAMoveThatCannotBeMadeChangesNothing(t *testing.T) {
	ctx := context.Background()
	m, lists := movingFamily(t)
	at := func(l WishList, revision int64) WishList { l.Revision = revision; return l }
	full := lists["baby"]
	full.ID = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
	full.Wishes = make([]Wish, MaxWishes)
	for i := range full.Wishes {
		full.Wishes[i] = Wish{ID: fmt.Sprintf("%032x", i), Title: "Gift"}
	}
	full.Share, full.Purchases = WishShare{}, nil
	holding := lists["baby"]
	holding.ID, holding.Share, holding.Purchases = "cccccccccccccccccccccccccccccccc", WishShare{}, nil
	holding.Wishes, holding.Received = []Wish{{ID: wish3, Title: "Other socks"}}, []Wish{{ID: wish1, Title: "Old kite"}}
	for _, l := range []WishList{full, holding} {
		if err := m.PutWishList(ctx, l); err != nil {
			t.Fatal(err)
		}
	}
	before := stored(t, m)
	grandpa, baby, own, kid := lists["grandpa"], lists["baby"], lists["own"], lists["kid"]
	for name, c := range map[string]struct {
		by       WishEditor
		from, to WishList
		wish     string
		want     error
	}{
		"an older source":                  {owner, at(grandpa, 3), baby, wish1, ErrConflict},
		"an older destination":             {owner, grandpa, at(baby, 1), wish1, ErrConflict},
		"a source that is gone":            {owner, WishList{ID: "dddddddddddddddddddddddddddddddd", Kind: WishManaged, Revision: 1}, baby, wish1, ErrConflict},
		"an unsaved destination":           {owner, grandpa, WishList{Kind: WishManaged}, wish1, ErrConflict},
		"a destination that is gone":       {owner, grandpa, WishList{ID: "dddddddddddddddddddddddddddddddd", Kind: WishManaged, Revision: 1}, wish1, ErrConflict},
		"a wish on neither list":           {owner, grandpa, baby, "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee", ErrConflict},
		"a received wish":                  {owner, grandpa, baby, "44444444444444444444444444444444", ErrConflict},
		"one list twice":                   {owner, grandpa, grandpa, wish1, ErrConflict},
		"the Owner's list twice":           {owner, own, own, own.Wishes[0].ID, ErrConflict},
		"from another's personal list":     {owner, kid, baby, kid.Wishes[0].ID, ErrConflict},
		"to another's personal list":       {owner, grandpa, kid, wish1, ErrConflict},
		"between two personal lists":       {owner, own, kid, own.Wishes[0].ID, ErrConflict},
		"a wish the destination has":       {owner, grandpa, holding, wish3, ErrWishOnList},
		"a wish the destination received":  {owner, grandpa, holding, wish1, ErrWishOnList},
		"a full destination":               {owner, grandpa, full, wish1, ErrListFull},
		"an unknown kind":                  {owner, grandpa, WishList{ID: listB, Kind: "shared", Revision: 2}, wish1, ErrNotFound},
		"without Lobby Admin's grant held": {editor("kid@example.com", "first", WishGrant, "lobby-admin"), grandpa, baby, wish1, ErrAccessChanged},
		"an earlier invitation":            {editor(ownerEmail, "owner-0", WishGrant, "lobby-admin"), grandpa, baby, wish1, ErrAccessChanged},
		"an editor who is gone":            {editor("nobody@example.com", "", WishGrant, "lobby-admin"), grandpa, baby, wish1, ErrAccessChanged},
	} {
		from, to, err := m.MoveWish(ctx, c.by, c.from, c.to, c.wish)
		if !errors.Is(err, c.want) || from.ID != "" || to.ID != "" {
			t.Errorf("%s: %+v, %+v, %v, want %v", name, from, to, err, c.want)
		}
		if got := stored(t, m); !reflect.DeepEqual(got, before) {
			t.Fatalf("%s changed the lists:\n got %+v\nwant %+v", name, got, before)
		}
	}
}

func TestRacingMovesNeverCopyOrLoseTheWish(t *testing.T) {
	ctx := context.Background()
	m, lists := movingFamily(t)
	var wg sync.WaitGroup
	won := make(chan string, 2)
	for _, to := range []string{"baby", "own"} {
		wg.Go(func() {
			if _, _, err := m.MoveWish(ctx, owner, lists["grandpa"], lists[to], wish1); err == nil {
				won <- to
			} else if !errors.Is(err, ErrConflict) {
				t.Errorf("to %s: %v", to, err)
			}
		})
	}
	wg.Wait()
	close(won)
	var winners, holders []string
	for to := range won {
		winners = append(winners, to)
	}
	for _, l := range stored(t, m) {
		if wishAt(l.Wishes, wish1) >= 0 || wishAt(l.Received, wish1) >= 0 {
			holders = append(holders, l.Name)
		}
	}
	if len(winners) != 1 || len(holders) != 1 || holders[0] != lists[winners[0]].Name {
		t.Fatalf("%v won, and the wish is on %v", winners, holders)
	}
}

func managedItem(id, name string, revision int, token string, marks string, wishes ...string) string {
	item := fmt.Sprintf(`{"list_id":{"S":"%s"},"list_kind":{"S":"managed"},"name":{"S":"%s"},"revision":{"N":"%d"},"wishes":{"L":[`, id, name, revision)
	for i, w := range wishes {
		if i > 0 {
			item += ","
		}
		item += w
	}
	item += `]}`
	if token != "" {
		item += `,"share_token":{"S":"` + token + `"},"share_notes":{"BOOL":true}`
	}
	return item + marks + `}`
}

const (
	kiteItem  = `{"M":{"id":{"S":"` + wish1 + `"},"title":{"S":"Kite"},"url":{"S":"https://shop.example/kite"},"notes":{"S":"The red one"},"quantity":{"N":"3"},"added_at":{"N":"1765139898"},"image":{"S":"https://images.shop.example/kite.jpg"}}}`
	bookItem  = `{"M":{"id":{"S":"` + wish2 + `"},"title":{"S":"Book"}}}`
	socksItem = `{"M":{"id":{"S":"` + wish3 + `"},"title":{"S":"Socks"}}}`
	kiteMarks = `,"purchases":{"M":{"` + wish1 + `":{"S":"v2:{\"a\":1,\"b\":2}"},"` + wish2 + `":{"S":"a"}}},"purchase_revision":{"N":"5"}`
)

func newMoveTable(t *testing.T) (*Dynamo, *wishTable) {
	d, tab := newWishTable(t)
	tab.items["member#"+ownerEmail] = `{"email":{"S":"` + ownerEmail + `"},"generation":{"S":"owner-1"},"tools":{"L":[{"S":"wish"},{"S":"lobby-admin"}]}}`
	tab.items[grandpa] = managedItem(listA, "Grandpa", 4, "g", kiteMarks, bookItem, kiteItem)
	tab.items[baby] = managedItem(listB, "Baby", 2, "", "", socksItem)
	tab.items[ownList] = `{"list_id":{"S":"77777777777777777777777777777777"},"list_kind":{"S":"personal"},"name":{"S":"Owner"},"revision":{"N":"7"},"owner":{"S":"` + ownerEmail + `"},"owner_generation":{"S":"owner-1"},"wishes":{"L":[` + socksItem + `]}}`
	return d, tab
}

var (
	grandpaRead = WishList{ID: listA, Kind: WishManaged, Revision: 4}
	babyRead    = WishList{ID: listB, Kind: WishManaged, Revision: 2}
	ownRead     = WishList{ID: "77777777777777777777777777777777", Kind: WishPersonal, Revision: 7}
)

func TestAMoveIsOneTransactionHeldToBothLists(t *testing.T) {
	ctx := context.Background()
	d, tab := newMoveTable(t)
	from, to, err := d.MoveWish(ctx, owner, grandpaRead, babyRead, wish1)
	if err != nil || from.Revision != 5 || to.Revision != 3 || !slices.Equal(wishIDs(from.Wishes), []string{wish2}) || !slices.Equal(wishIDs(to.Wishes), []string{wish3, wish1}) {
		t.Fatalf("move: %+v, %+v, %v", from, to, err)
	}
	want := []string{ownerFence,
		"Put " + grandpa + " if list_id = " + listA + " AND revision = 4 AND share_token = g AND purchase_revision = 5",
		"Put " + baby + " if list_id = " + listB + " AND revision = 2 AND attribute_not_exists(purchase_revision)"}
	if len(tab.sent) != 1 || !slices.Equal(tab.sent[0], want) {
		t.Fatalf("sent %q, want %q", tab.sent, want)
	}
	source, destination := tab.puts[grandpa], tab.puts[baby]
	if string(source["revision"]) != `{"N":"5"}` || string(source["purchase_revision"]) != `{"N":"5"}` || string(source["share_token"]) != `{"S":"g"}` || string(source["share_notes"]) != `{"BOOL":true}` ||
		!sameJSON(source["wishes"], `{"L":[`+bookItem+`]}`) || !sameJSON(source["purchases"], `{"M":{"`+wish2+`":{"S":"a"}}}`) {
		t.Fatalf("put the source as %s", source)
	}
	if string(destination["revision"]) != `{"N":"3"}` || destination["purchase_revision"] != nil || destination["share_token"] != nil || destination["purchases"] != nil ||
		!sameJSON(destination["wishes"], `{"L":[`+socksItem+`,`+kiteItem+`]}`) {
		t.Fatalf("put the destination as %s", destination)
	}

	for name, c := range map[string]struct {
		from, to WishList
		wish     string
		want     []string
	}{
		"to the editor's list": {grandpaRead, ownRead, wish1, []string{ownerFence,
			"Put " + grandpa + " if list_id = " + listA + " AND revision = 4 AND share_token = g AND purchase_revision = 5",
			"Put " + ownList + " if list_id = " + ownRead.ID + " AND revision = 7 AND attribute_not_exists(purchase_revision)"}},
		"from the editor's list": {ownRead, grandpaRead, wish3, []string{ownerFence,
			"Put " + ownList + " if list_id = " + ownRead.ID + " AND revision = 7 AND attribute_not_exists(purchase_revision)",
			"Put " + grandpa + " if list_id = " + listA + " AND revision = 4 AND share_token = g AND purchase_revision = 5"}},
	} {
		d, tab := newMoveTable(t)
		if _, _, err := d.MoveWish(ctx, owner, c.from, c.to, c.wish); err != nil || len(tab.sent) != 1 || !slices.Equal(tab.sent[0], c.want) {
			t.Errorf("%s: %v, sent %q, want %q", name, err, tab.sent, c.want)
		}
		if own := tab.puts[ownList]; string(own["owner"]) != `{"S":"`+ownerEmail+`"}` || string(own["owner_generation"]) != `{"S":"owner-1"}` {
			t.Errorf("%s: put the editor's list as %s", name, own)
		}
	}
}

func TestAMoveSeesWhatLandsFirst(t *testing.T) {
	ctx := context.Background()
	for name, c := range map[string]struct {
		from, to WishList
		wish     string
		want     error
	}{
		"an older source":            {WishList{ID: listA, Kind: WishManaged, Revision: 3}, babyRead, wish1, ErrConflict},
		"an older destination":       {grandpaRead, WishList{ID: listB, Kind: WishManaged, Revision: 1}, wish1, ErrConflict},
		"a wish the source lacks":    {grandpaRead, babyRead, wish3, ErrConflict},
		"a wish the destination has": {babyRead, ownRead, wish3, ErrWishOnList},
		"one list twice":             {grandpaRead, grandpaRead, wish1, ErrConflict},
	} {
		d, tab := newMoveTable(t)
		if _, _, err := d.MoveWish(ctx, owner, c.from, c.to, c.wish); !errors.Is(err, c.want) || len(tab.sent) != 0 {
			t.Errorf("%s: %v, sent %q, want %v", name, err, tab.sent, c.want)
		}
	}

	d, tab := newMoveTable(t)
	tab.items["member#"+ownerEmail] = `{"email":{"S":"` + ownerEmail + `"},"generation":{"S":"owner-1"},"tools":{"L":[{"S":"wish"}]}}`
	if _, _, err := d.MoveWish(ctx, owner, WishList{ID: listA, Kind: WishManaged, Revision: 3}, babyRead, wish1); !errors.Is(err, ErrAccessChanged) || len(tab.sent) != 0 {
		t.Errorf("an older source without the grant: %v, sent %q", err, tab.sent)
	}

	moved := `{"L":[` + socksItem + `,` + kiteItem + `]}`
	for name, c := range map[string]struct {
		key, landed string
		codes       []string
		want        error
		sourceMarks string
	}{
		"the grant taken away":              {"", "", []string{"ConditionalCheckFailed", "None", "None"}, ErrAccessChanged, ""},
		"a mark on the wish":                {grandpa, managedItem(listA, "Grandpa", 4, "g", `,"purchases":{"M":{"`+wish1+`":{"S":"late"}}},"purchase_revision":{"N":"6"}`, bookItem, kiteItem), []string{"None", "ConditionalCheckFailed", "None"}, nil, `{"M":{}}`},
		"a mark on the source's other wish": {grandpa, managedItem(listA, "Grandpa", 4, "g", `,"purchases":{"M":{"`+wish2+`":{"S":"late"}}},"purchase_revision":{"N":"6"}`, bookItem, kiteItem), []string{"None", "ConditionalCheckFailed", "None"}, nil, `{"M":{"` + wish2 + `":{"S":"late"}}}`},
		"a mark on the destination":         {baby, managedItem(listB, "Baby", 2, "", `,"purchases":{"M":{"`+wish3+`":{"S":"late"}}},"purchase_revision":{"N":"1"}`, socksItem), []string{"None", "None", "ConditionalCheckFailed"}, nil, `{"M":{"` + wish2 + `":{"S":"a"}}}`},
		"an edit to the source":             {grandpa, managedItem(listA, "Grandpa", 5, "g", kiteMarks, bookItem, kiteItem), []string{"None", "ConditionalCheckFailed", "None"}, ErrConflict, ""},
		"an edit to the destination":        {baby, managedItem(listB, "Baby", 3, "", "", socksItem), []string{"None", "None", "ConditionalCheckFailed"}, ErrConflict, ""},
		"the source's link replaced":        {grandpa, managedItem(listA, "Grandpa", 5, "h", kiteMarks, bookItem, kiteItem), []string{"None", "ConditionalCheckFailed", "None"}, ErrConflict, ""},
		"the destination removed":           {baby, "", []string{"None", "None", "ConditionalCheckFailed"}, ErrConflict, ""},
		"another write under way":           {"", "", []string{"None", "TransactionConflict", "None"}, nil, `{"M":{"` + wish2 + `":{"S":"a"}}}`},
	} {
		d, tab := newMoveTable(t)
		tab.writes = []func() string{func() string {
			if c.key != "" {
				tab.items[c.key] = c.landed
			}
			clear(tab.puts)
			return canceled(c.codes...)
		}}
		from, to, err := d.MoveWish(ctx, owner, grandpaRead, babyRead, wish1)
		if !errors.Is(err, c.want) || (err != nil) != (from.ID == "" && to.ID == "") {
			t.Errorf("%s: %+v, %+v, %v, want %v", name, from, to, err, c.want)
		}
		if err != nil {
			if len(tab.sent) != 1 || len(tab.puts) != 0 {
				t.Errorf("%s: sent %q after the refusal", name, tab.sent[1:])
			}
			continue
		}
		if c.key == baby && !sameJSON(tab.puts[baby]["purchases"], `{"M":{"`+wish3+`":{"S":"late"}}}`) {
			t.Errorf("%s: lost the concurrent purchase on the destination", name)
		}
		if len(tab.sent) != 2 || !sameJSON(tab.puts[grandpa]["purchases"], c.sourceMarks) || !sameJSON(tab.puts[grandpa]["wishes"], `{"L":[`+bookItem+`]}`) || !sameJSON(tab.puts[baby]["wishes"], moved) {
			t.Errorf("%s: sent %q, put %s and %s", name, tab.sent, tab.puts[grandpa], tab.puts[baby])
		}
	}
}
