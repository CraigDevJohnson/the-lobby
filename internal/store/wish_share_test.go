package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"testing"
)

const (
	wish2    = "22222222222222222222222222222222"
	wish3    = "33333333333333333333333333333333"
	kidList  = "wish#personal#first#kid@example.com"
	baby     = "wish#managed#" + listB
	kidFence = "Update member#kid@example.com if generation = first AND attribute_not_exists(removing)"
	sibFence = "Update member#sib@example.com if attribute_exists(id) AND attribute_not_exists(generation) AND attribute_not_exists(removing) AND contains(tools, wish)"
)

var (
	kid    = editor("kid@example.com", "first", "wish")
	sib    = editor("sib@example.com", "", "wish")
	target = WishList{ID: listA, Kind: WishPersonal, Name: "Kid", Revision: 2, Owner: "kid@example.com", OwnerGeneration: "first", Wishes: []Wish{{ID: wish1, Title: "Kite"}, {ID: wish2, Title: "Book"}}}
)

// wishTable answers a read with the item its key names, and each transaction
// with the next of writes, then with success. It keeps each transaction as
// its actions, with their conditions' names and values filled in, the
// last wish list put.
type wishTable struct {
	items  map[string]string
	writes []func() (failure string)
	sent   [][]string
	put    map[string]json.RawMessage
	puts   map[string]map[string]json.RawMessage
	// holds is the last holds item put, and editors the last co-editors item.
	holds, editors map[string]json.RawMessage
}

func newWishTable(t *testing.T) (*Dynamo, *wishTable) {
	tab := &wishTable{items: map[string]string{
		"member#kid@example.com": `{"email":{"S":"kid@example.com"},"generation":{"S":"first"},"tools":{"L":[{"S":"wish"}]}}`,
		"member#sib@example.com": `{"email":{"S":"sib@example.com"},"tools":{"L":[{"S":"wish"}]}}`,
		kidList:                  listItem(2, "a", ""),
		baby:                     strings.NewReplacer(listA, listB, "personal", "managed").Replace(listItem(2, "a", "")),
		wishLinkKey("a"):         `{"list_key":{"S":"` + kidList + `"},"list_id":{"S":"` + listA + `"}}`,
	}}
	var bodies *[]string
	d, bodies := fakeTable(t, func(operation string) (int, string) {
		body := []byte((*bodies)[len(*bodies)-1])
		switch operation {
		case "GetItem":
			var get struct {
				Key struct{ ID struct{ S string } }
			}
			_ = json.Unmarshal(body, &get)
			if item := tab.items[get.Key.ID.S]; item != "" {
				return http.StatusOK, `{"Item":` + item + `}`
			}
		case "TransactWriteItems":
			tab.record(t, body)
			if len(tab.writes) > 0 {
				write := tab.writes[0]
				tab.writes = tab.writes[1:]
				if failure := write(); failure != "" {
					return http.StatusBadRequest, failure
				}
			}
		default:
			t.Errorf("sent %s", operation)
		}
		return http.StatusOK, `{}`
	})
	return d, tab
}

// listItem is the kid's list, marked as bought by buyer when there is one.
func listItem(revision int, token, buyer string) string {
	item := fmt.Sprintf(`{"list_id":{"S":"%s"},"list_kind":{"S":"personal"},"name":{"S":"Kid"},"revision":{"N":"%d"},"owner":{"S":"kid@example.com"},"owner_generation":{"S":"first"},`+
		`"wishes":{"L":[{"M":{"id":{"S":"%s"},"title":{"S":"Kite"}}},{"M":{"id":{"S":"%s"},"title":{"S":"Book"}}}]}`, listA, revision, wish1, wish2)
	if token != "" {
		item += `,"share_token":{"S":"` + token + `"}`
	}
	if buyer != "" {
		item += `,"purchases":{"M":{"` + wish1 + `":{"S":"` + buyer + `"}}},"purchase_revision":{"N":"7"}`
	}
	return item + `}`
}

// mark and undo are a purchase as made before quantities: one unit, or
// none.
func mark(wishID, buyer string) WishPurchase {
	return WishPurchase{WishID: wishID, Buyers: []string{buyer}, Units: 1, AtLeast: true}
}

func undo(wishID, buyer string) WishPurchase {
	return WishPurchase{WishID: wishID, Buyers: []string{buyer}}
}

var placeholder = regexp.MustCompile(`[#:][a-z_0-9]+`)

func (tab *wishTable) record(t *testing.T, body []byte) {
	var tx struct {
		TransactItems []map[string]struct {
			Key, Item                 map[string]json.RawMessage
			ConditionExpression       string
			ExpressionAttributeNames  map[string]string
			ExpressionAttributeValues map[string]map[string]string
		}
	}
	if err := json.Unmarshal(body, &tx); err != nil {
		t.Error(err)
	}
	var sent []string
	tab.puts = map[string]map[string]json.RawMessage{}
	for _, actions := range tx.TransactItems {
		for kind, a := range actions {
			key := a.Key
			if kind == "Put" {
				key = a.Item
			}
			var id struct{ S string }
			_ = json.Unmarshal(key["id"], &id)
			if kind == "Put" && strings.HasPrefix(id.S, "wish#") {
				tab.put = a.Item
				tab.puts[id.S] = a.Item
			}
			if kind == "Put" && strings.HasPrefix(id.S, "wishholds#") {
				tab.holds = a.Item
			}
			if kind == "Put" && strings.HasPrefix(id.S, "wisheditors#") {
				tab.editors = a.Item
			}
			line := kind + " " + id.S
			if a.ConditionExpression != "" {
				line += " if " + placeholder.ReplaceAllStringFunc(a.ConditionExpression, func(p string) string {
					v := a.ExpressionAttributeValues[p]
					return a.ExpressionAttributeNames[p] + v["S"] + v["N"]
				})
			}
			sent = append(sent, line)
		}
	}
	tab.sent = append(tab.sent, sent)
}

// canceled is a transaction cancelled with these reasons, one an action.
func canceled(codes ...string) string {
	return `{"__type":"com.amazonaws.dynamodb.v20120810#TransactionCanceledException","Message":"Transaction cancelled","CancellationReasons":[{"Code":"` + strings.Join(codes, `"},{"Code":"`) + `"}]}`
}

// A link's lookup, kept under the token's digest, is put and deleted in the
// same transaction as the list it finds, and only when the token changes.
func TestWishLinkLookupChangesWithItsList(t *testing.T) {
	held := " if list_id = " + listA + " AND revision = 2"
	free := " if attribute_not_exists(id)"
	share := func(token string, notes bool) func(*Dynamo) error {
		return func(d *Dynamo) error {
			_, err := d.SetWishShare(context.Background(), kid, target, WishShare{Token: token, ShowNotes: notes})
			return err
		}
	}
	for name, c := range map[string]struct {
		was    string
		change func(*Dynamo) error
		want   []string
	}{
		"on":       {"", share("a", false), []string{"Put " + kidList + held + " AND attribute_not_exists(purchase_revision)", "Put " + wishLinkKey("a") + free}},
		"replaced": {"a", share("b", false), []string{"Put " + kidList + held + " AND share_token = a AND attribute_not_exists(purchase_revision)", "Delete " + wishLinkKey("a"), "Put " + wishLinkKey("b") + free}},
		"notes":    {"a", share("a", true), []string{"Put " + kidList + held + " AND share_token = a AND attribute_not_exists(purchase_revision)"}},
		"off":      {"a", share("", true), []string{"Put " + kidList + held + " AND share_token = a AND attribute_not_exists(purchase_revision)", "Delete " + wishLinkKey("a")}},
		"saved": {"a", func(d *Dynamo) error {
			_, err := d.SaveWishList(context.Background(), kid, target)
			return err
		}, []string{"Put " + kidList + held + " AND share_token = a AND attribute_not_exists(purchase_revision)"}},
		"deleted": {"a", func(d *Dynamo) error { return d.DeleteWishList(context.Background(), kid, target) },
			[]string{"Delete " + kidList + held + " AND share_token = a", "Delete " + wishHoldsKey(kidList), "Delete " + wishLinkKey("a")}},
		"the same again": {"a", share("a", false), nil},
	} {
		d, tab := newWishTable(t)
		tab.items[kidList] = listItem(2, c.was, "")
		if err := c.change(d); err != nil {
			t.Errorf("%s: %v", name, err)
		}
		if c.want == nil {
			if len(tab.sent) != 0 {
				t.Errorf("%s: sent %q", name, tab.sent)
			}
			continue
		}
		if want := append([]string{kidFence + " AND contains(tools, wish)"}, c.want...); len(tab.sent) != 1 || !slices.Equal(tab.sent[0], want) {
			t.Errorf("%s: sent %q, want %q", name, tab.sent, want)
		}
	}
	if strings.Contains(wishLinkKey("a-token"), "a-token") {
		t.Error("the lookup's key holds the token")
	}
}

// A purchase holds to its shopper and to the recipient, whose grant only a
// public link needs, beside both revisions and the link. It moves on only
// the marks' own revision. A condition refused names what has gone.
func TestWishPurchaseHoldsToEveryoneAndBothRevisions(t *testing.T) {
	ctx := context.Background()
	held := "Put " + kidList + " if list_id = " + listA + " AND revision = 2 AND share_token = a AND purchase_revision = 7"
	managed := target
	managed.ID, managed.Kind, managed.Owner, managed.OwnerGeneration = listB, WishManaged, "", ""
	for name, c := range map[string]struct {
		target  WishList
		token   string
		shopper *WishEditor
		want    []string
		refused []error
	}{
		"a guest":              {target, "a", nil, []string{kidFence + " AND contains(tools, wish)", held}, []error{ErrNotFound}},
		"a Member publicly":    {target, "a", &sib, []string{sibFence, kidFence + " AND contains(tools, wish)", held}, []error{ErrAccessChanged, ErrNotFound}},
		"a Member privately":   {target, "", &sib, []string{sibFence, kidFence, held}, []error{ErrAccessChanged, ErrNotFound}},
		"a guest, of nobody's": {managed, "a", nil, []string{"Put " + baby + " if list_id = " + listB + " AND revision = 2 AND share_token = a AND attribute_not_exists(purchase_revision)"}, nil},
	} {
		d, tab := newWishTable(t)
		tab.items[kidList] = listItem(2, "a", "other")
		got, err := d.SetWishPurchase(ctx, c.target, c.token, c.shopper, mark(wish2, "buyer"))
		if err != nil || got.Revision != 2 || got.Purchases[wish2]["buyer"] != 1 || string(tab.put["revision"]) != `{"N":"2"}` ||
			!strings.Contains(string(tab.put["purchases"]), `"`+wish2+`":{"S":"buyer"}`) || string(tab.put["share_token"]) != `{"S":"a"}` {
			t.Errorf("%s: %+v, %v, put %s", name, got, err, tab.put)
		}
		if len(tab.sent) != 1 || !slices.Equal(tab.sent[0], c.want) {
			t.Errorf("%s: sent %q, want %q", name, tab.sent, c.want)
		}
		for i, want := range c.refused {
			codes := slices.Repeat([]string{"None"}, len(c.want))
			codes[i] = "ConditionalCheckFailed"
			tab.writes = append(tab.writes, func() string { return canceled(codes...) })
			if _, err := d.SetWishPurchase(ctx, c.target, c.token, c.shopper, mark(wish2, "buyer")); !errors.Is(err, want) {
				t.Errorf("%s: without action %d, %v, want %v", name, i, err, want)
			}
		}
	}
	d, tab := newWishTable(t)
	own := editor("Kid@example.com", "another")
	for name, shopper := range map[string]*WishEditor{"nobody": nil, "the recipient": &own} {
		if _, err := d.SetWishPurchase(ctx, target, "", shopper, mark(wish1, "buyer")); !errors.Is(err, ErrAccessChanged) || len(tab.sent) != 0 {
			t.Errorf("%s: %v, sent %q", name, err, tab.sent)
		}
	}
}

// Another write landing between a change's read and its write is seen. A
// mark never refuses the editor, whose change keeps it. A mark is refused by
// what landed, or asks the caller to read again.
func TestWishChangesSeeWhatLandsFirst(t *testing.T) {
	ctx := context.Background()
	mark := func(d *Dynamo) (WishList, error) {
		return d.SetWishPurchase(ctx, target, "a", nil, mark(wish1, "buyer"))
	}
	save := func(wishes []Wish) func(d *Dynamo) (WishList, error) {
		l := target
		l.Wishes, l.Share, l.Purchases = wishes, WishShare{Token: "mine"}, map[string]map[string]int{wish2: {"mine": 1}}
		return func(d *Dynamo) (WishList, error) { return d.SaveWishList(ctx, kid, l) }
	}
	receive := func(wishID string) func(d *Dynamo) (WishList, error) {
		return func(d *Dynamo) (WishList, error) { return d.ChangeReceivedWish(ctx, kid, target, wishID, WishReceive) }
	}
	for name, c := range map[string]struct {
		landed string
		change func(*Dynamo) (WishList, error)
		want   error
		marks  string
	}{
		"a mark before a save":             {listItem(2, "a", "other"), save(target.Wishes), nil, `{"M":{"` + wish1 + `":{"S":"other"}}}`},
		"a mark before its wish's removal": {listItem(2, "a", "other"), save(target.Wishes[1:]), nil, `{"M":{}}`},
		"a mark before a new link": {listItem(2, "a", "other"), func(d *Dynamo) (WishList, error) {
			return d.SetWishShare(ctx, kid, target, WishShare{Token: "b"})
		}, nil, `{"M":{"` + wish1 + `":{"S":"other"}}}`},
		"a mark before its receive":       {listItem(2, "a", "other"), receive(wish1), nil, `{"M":{}}`},
		"a mark before another's receive": {listItem(2, "a", "other"), receive(wish2), nil, `{"M":{"` + wish1 + `":{"S":"other"}}}`},
		"a save before a receive":         {listItem(3, "a", ""), receive(wish1), ErrConflict, ""},
		"a receive before its mark":       {receivedItem(3), mark, ErrNotFound, ""},
		"a save before a save":            {listItem(3, "a", ""), save(target.Wishes), ErrConflict, ""},
		"another's mark before one":       {listItem(2, "a", "other"), mark, ErrWishPurchased, ""},
		"the same mark before one":        {listItem(2, "a", "buyer"), mark, nil, ""},
		"a save before a mark":            {listItem(3, "a", ""), mark, ErrConflict, ""},
		"a new link before a mark":        {listItem(3, "b", ""), mark, ErrNotFound, ""},
		"no link before a mark":           {listItem(3, "", ""), mark, ErrNotFound, ""},
		"the list gone before a mark":     {"", mark, ErrNotFound, ""},
	} {
		d, tab := newWishTable(t)
		tab.writes = []func() string{func() string {
			tab.items[kidList], tab.put = c.landed, nil
			return canceled("None", "ConditionalCheckFailed")
		}}
		got, err := c.change(d)
		if !errors.Is(err, c.want) || (err != nil) != (got.ID == "") || string(tab.put["purchases"]) != c.marks {
			t.Errorf("%s: %+v, %v, put marks %s", name, got, err, tab.put["purchases"])
		}
		if tab.put != nil && (string(tab.put["revision"]) != `{"N":"3"}` || string(tab.put["share_token"]) == `{"S":"mine"}`) {
			t.Errorf("%s: put %s", name, tab.put)
		}
	}
}

// A transaction cancelled for another under way is tried again, a fixed
// number of times, and what fails for good names no link, buyer or address.
func TestWishChangesRetryWhileAnotherIsUnderWay(t *testing.T) {
	d, tab := newWishTable(t)
	busy := func() string { return canceled("None", "TransactionConflict") }
	mark := func() error {
		_, err := d.SetWishPurchase(context.Background(), target, "a", nil, mark(wish1, "a-buyer"))
		return err
	}
	tab.writes = []func() string{busy}
	if err := mark(); err != nil || len(tab.sent) != 2 {
		t.Fatalf("after one under way: %v, sent %d", err, len(tab.sent))
	}
	tab.sent, tab.writes = nil, slices.Repeat([]func() string{busy}, 9)
	err := mark()
	if err == nil || errors.Is(err, ErrConflict) || len(tab.sent) != wishAttempts {
		t.Fatalf("always under way: %v, sent %d", err, len(tab.sent))
	}
	for _, secret := range []string{"a-buyer", "@example.com", listA, wish1, "wish#"} {
		if strings.Contains(err.Error(), secret) {
			t.Errorf("the failure names %q: %v", secret, err)
		}
	}
}

// A link serves its list only while the list still has its token and, for a
// personal one, its recipient is live and could turn it off.
func TestSharedWishListNeedsTheTokenAndTheRecipient(t *testing.T) {
	const member = `{"email":{"S":"kid@example.com"},"generation":{"S":"%s"},"tools":{"L":[{"S":"%s"}]}%s}`
	for name, c := range map[string]struct {
		key, item string
		want      error
	}{
		"as shared":          {"", "", nil},
		"no lookup":          {wishLinkKey("a"), "", ErrNotFound},
		"the list gone":      {kidList, "", ErrNotFound},
		"another token":      {kidList, listItem(2, "b", ""), ErrNotFound},
		"another list":       {kidList, strings.Replace(listItem(2, "a", ""), listA, listB, 1), ErrNotFound},
		"the recipient gone": {"member#kid@example.com", "", ErrNotFound},
		"without the grant":  {"member#kid@example.com", fmt.Sprintf(member, "first", "soccer", ""), ErrNotFound},
		"invited again":      {"member#kid@example.com", fmt.Sprintf(member, "second", "wish", ""), ErrNotFound},
		"being removed":      {"member#kid@example.com", fmt.Sprintf(member, "first", "wish", `,"removing":{"BOOL":true}`), ErrNotFound},
		"a managed list's":   {wishLinkKey("a"), `{"list_key":{"S":"` + baby + `"},"list_id":{"S":"` + listB + `"}}`, nil},
	} {
		d, tab := newWishTable(t)
		if c.key != "" {
			tab.items[c.key] = c.item
		}
		if l, err := d.GetSharedWishList(context.Background(), "a"); !errors.Is(err, c.want) || (err != nil) != (l.ID == "") {
			t.Errorf("%s: %+v, %v, want %v", name, l, err, c.want)
		}
	}
}

func datedItem(buyer string) string {
	return strings.Replace(listItem(2, "a", buyer), `"title":{"S":"Kite"}`, `"title":{"S":"Kite"},"quantity":{"N":"3"},"added_at":{"N":"1765139898"}`, 1)
}

func TestWishTimesAreKeptInTheListsItem(t *testing.T) {
	ctx := context.Background()
	var read map[string]json.RawMessage
	if err := json.Unmarshal([]byte(datedItem("")), &read); err != nil {
		t.Fatal(err)
	}

	d, tab := newWishTable(t)
	tab.items[kidList] = datedItem("")
	l := target
	l.Wishes = []Wish{{ID: wish2, Title: "Book", Quantity: 2, AddedAt: 5}, {ID: wish3, Title: "Paint", AddedAt: 1765200000}, {ID: wish1, Title: "Kite", AddedAt: 5}}
	if _, err := d.SaveWishList(ctx, kid, l); err != nil {
		t.Fatal(err)
	}
	want := `{"L":[{"M":{"id":{"S":"` + wish2 + `"},"title":{"S":"Book"},"quantity":{"N":"2"}}},{"M":{"id":{"S":"` + wish3 + `"},"title":{"S":"Paint"},"added_at":{"N":"1765200000"}}},` +
		`{"M":{"id":{"S":"` + wish1 + `"},"title":{"S":"Kite"},"quantity":{"N":"3"},"added_at":{"N":"1765139898"}}}]}`
	if !sameJSON(tab.put["wishes"], want) {
		t.Errorf("the save put %s, want %s", tab.put["wishes"], want)
	}

	purchase := func(p WishPurchase) func(d *Dynamo) (WishList, error) {
		return func(d *Dynamo) (WishList, error) { return d.SetWishPurchase(ctx, target, "a", nil, p) }
	}
	for name, c := range map[string]struct {
		buyer  string
		change func(d *Dynamo) (WishList, error)
	}{
		"a mark":     {"", purchase(mark(wish1, "buyer"))},
		"a count":    {"", purchase(claim(wish1, 2, "buyer"))},
		"an undo":    {"buyer", purchase(undo(wish1, "buyer"))},
		"a new link": {"", func(d *Dynamo) (WishList, error) { return d.SetWishShare(ctx, kid, target, WishShare{Token: "b"}) }},
	} {
		d, tab := newWishTable(t)
		tab.items[kidList] = datedItem(c.buyer)
		if _, err := c.change(d); err != nil || !sameJSON(tab.put["wishes"], string(read["wishes"])) {
			t.Errorf("%s: %v, put %s, want %s", name, err, tab.put["wishes"], read["wishes"])
		}
	}
}

func TestAReceivedWishKeepsItsTimeInTheListsItem(t *testing.T) {
	ctx := context.Background()
	kite := `{"M":{"id":{"S":"` + wish1 + `"},"title":{"S":"Kite"},"quantity":{"N":"3"},"added_at":{"N":"1765139898"}}}`
	book := `{"M":{"id":{"S":"` + wish2 + `"},"title":{"S":"Book"}}}`
	d, tab := newWishTable(t)
	tab.items[kidList] = datedItem("")
	received, err := d.ChangeReceivedWish(ctx, kid, WishList{ID: listA, Kind: WishPersonal, Revision: 2}, wish1, WishReceive)
	if err != nil || !sameJSON(tab.put["received"], `{"L":[`+kite+`]}`) || !sameJSON(tab.put["wishes"], `{"L":[`+book+`]}`) {
		t.Fatalf("the receive put wishes %s and received %s, %v", tab.put["wishes"], tab.put["received"], err)
	}
	written, _ := json.Marshal(tab.put)
	tab.items[kidList] = string(written)
	if _, err := d.ChangeReceivedWish(ctx, kid, received, wish1, WishRestore); err != nil || !sameJSON(tab.put["wishes"], `{"L":[`+book+`,`+kite+`]}`) {
		t.Fatalf("the restore put wishes %s, %v", tab.put["wishes"], err)
	}
}

// The memory store gives out copies of its marks, and leaves a mark or undo
// that is already so alone, whatever the list's revision.
func TestMemoryWishPurchasesAreCopiedAndIdempotent(t *testing.T) {
	ctx := context.Background()
	m := NewMemory()
	_ = m.PutMember(ctx, Member{Email: "kid@example.com", Tools: []string{"wish"}, Generation: "first"})
	seed := target
	seed.Share, seed.Purchases = WishShare{Token: "a"}, map[string]map[string]int{wish1: {"buyer": 1}}
	_ = m.PutWishList(ctx, seed)
	stale := target
	stale.Revision = 1
	for what, change := range map[string]func() (WishList, error){
		"the seed":    func() (WishList, error) { return seed, nil },
		"the link":    func() (WishList, error) { return m.GetSharedWishList(ctx, "a") },
		"a mark":      func() (WishList, error) { return m.SetWishPurchase(ctx, stale, "a", nil, mark(wish1, "buyer")) },
		"a share":     func() (WishList, error) { return m.SetWishShare(ctx, kid, stale, WishShare{Token: "a"}) },
		"the listing": func() (WishList, error) { l, err := m.ListWishLists(ctx); return l[0], err },
	} {
		l, err := change()
		if err != nil {
			t.Fatalf("%s: %v", what, err)
		}
		l.Purchases[wish1]["buyer"] = 9
	}
	if l, err := m.SetWishPurchase(ctx, stale, "a", nil, undo(wish2, "buyer")); err != nil || l.Purchases[wish1]["buyer"] != 1 || l.PurchaseRevision != 0 || l.Revision != 2 {
		t.Fatalf("the list is %+v, %v", l, err)
	}
	// A new mark still needs the revision read, a buyer, and leaves the
	// seed's map alone.
	if _, err := m.SetWishPurchase(ctx, stale, "a", nil, mark(wish2, "buyer")); !errors.Is(err, ErrConflict) {
		t.Errorf("a new mark from an old revision: %v", err)
	}
	if _, err := m.SetWishPurchase(ctx, target, "a", nil, mark(wish2, "")); !errors.Is(err, ErrWishNotBuyer) {
		t.Errorf("nobody's mark: %v", err)
	}
	if l, _ := m.GetSharedWishList(ctx, "a"); len(l.Purchases) != 1 {
		t.Errorf("a refused mark was kept: %v", l.Purchases)
	}
}

// List notes live on the list's item. A save writes the notes the editor
// sent, and a share change or a purchase mark writes the stored notes back.
// An item saved before list notes reads as having none, and its link keeps
// list notes hidden even where it shows the wishes' notes.
func TestListNotesStayWithTheirItem(t *testing.T) {
	ctx := context.Background()
	d, tab := newWishTable(t)
	tab.items[kidList] = strings.TrimSuffix(listItem(2, "a", ""), "}") + `,"share_notes":{"BOOL":true}}`
	old, err := d.GetSharedWishList(ctx, "a")
	if err != nil || old.Notes != nil || old.Share != (WishShare{Token: "a", ShowNotes: true}) {
		t.Fatalf("a list from before list notes: %+v, %v", old, err)
	}

	noted := strings.TrimSuffix(listItem(2, "a", ""), "}") + `,"notes":{"S":"Shoes 7"},"share_list_notes":{"BOOL":true}}`
	save := func(notes *string) func(*Dynamo) (WishList, error) {
		return func(d *Dynamo) (WishList, error) {
			l := target
			l.Notes = notes
			return d.SaveWishList(ctx, kid, l)
		}
	}
	for name, c := range map[string]struct {
		change           func(*Dynamo) (WishList, error)
		notes, listNotes string
	}{
		"omitted": {save(nil), `{"S":"Shoes 7"}`, `{"BOOL":true}`},
		"saved":   {save(new("Shoes 8")), `{"S":"Shoes 8"}`, `{"BOOL":true}`},
		"cleared": {save(new("")), "", `{"BOOL":true}`},
		"the link's settings": {func(d *Dynamo) (WishList, error) {
			return d.SetWishShare(ctx, kid, target, WishShare{Token: "a", ShowNotes: true})
		}, `{"S":"Shoes 7"}`, ""},
		"a purchase mark": {func(d *Dynamo) (WishList, error) {
			return d.SetWishPurchase(ctx, target, "", &sib, mark(wish1, "buyer"))
		}, `{"S":"Shoes 7"}`, `{"BOOL":true}`},
	} {
		d, tab := newWishTable(t)
		tab.items[kidList] = noted
		got, err := c.change(d)
		if err != nil {
			t.Errorf("%s: %v", name, err)
			continue
		}
		if string(tab.put["notes"]) != c.notes || string(tab.put["share_list_notes"]) != c.listNotes {
			t.Errorf("%s: put notes %s and share_list_notes %s, want %s and %s", name, tab.put["notes"], tab.put["share_list_notes"], c.notes, c.listNotes)
		}
		if (got.Notes == nil) != (c.notes == "") || got.Share.ShowListNotes != (c.listNotes != "") {
			t.Errorf("%s: answered %+v", name, got)
		}
	}
}

func TestExternalWishListLinksStayWithTheirItem(t *testing.T) {
	ctx := context.Background()
	d, _ := newWishTable(t)
	if old, err := d.GetSharedWishList(ctx, "a"); err != nil || old.Links != nil {
		t.Fatalf("a list from before external wish lists: %+v, %v", old, err)
	}

	const stored = `{"L":[{"S":"https://www.amazon.com/hz/wishlist/ls/one"},{"S":"https://lists.shop.example/two"}]}`
	linked := strings.TrimSuffix(listItem(2, "a", ""), "}") + `,"links":` + stored + `}`
	save := func(links *[]string) func(*Dynamo) (WishList, error) {
		return func(d *Dynamo) (WishList, error) {
			l := target
			l.Links = links
			return d.SaveWishList(ctx, kid, l)
		}
	}
	for name, c := range map[string]struct {
		change func(*Dynamo) (WishList, error)
		links  string
		want   []string
	}{
		"omitted": {save(nil), stored, []string{"https://www.amazon.com/hz/wishlist/ls/one", "https://lists.shop.example/two"}},
		"saved":   {save(&[]string{"https://lists.shop.example/three"}), `{"L":[{"S":"https://lists.shop.example/three"}]}`, []string{"https://lists.shop.example/three"}},
		"cleared": {save(&[]string{}), "", nil},
		"the link's settings": {func(d *Dynamo) (WishList, error) {
			return d.SetWishShare(ctx, kid, target, WishShare{Token: "a", ShowNotes: true})
		}, stored, []string{"https://www.amazon.com/hz/wishlist/ls/one", "https://lists.shop.example/two"}},
		"a purchase mark": {func(d *Dynamo) (WishList, error) {
			return d.SetWishPurchase(ctx, target, "", &sib, mark(wish1, "buyer"))
		}, stored, []string{"https://www.amazon.com/hz/wishlist/ls/one", "https://lists.shop.example/two"}},
		"a received wish": {func(d *Dynamo) (WishList, error) {
			return d.ChangeReceivedWish(ctx, kid, target, wish1, WishReceive)
		}, stored, []string{"https://www.amazon.com/hz/wishlist/ls/one", "https://lists.shop.example/two"}},
	} {
		d, tab := newWishTable(t)
		tab.items[kidList] = linked
		got, err := c.change(d)
		if err != nil {
			t.Errorf("%s: %v", name, err)
			continue
		}
		if put := tab.put["links"]; c.links == "" && put != nil || c.links != "" && !sameJSON(put, c.links) {
			t.Errorf("%s: put links %s, want %s", name, tab.put["links"], c.links)
		}
		if (got.Links == nil) != (c.want == nil) || got.Links != nil && !slices.Equal(*got.Links, c.want) {
			t.Errorf("%s: answered links %v, want %q", name, got.Links, c.want)
		}
	}
}
