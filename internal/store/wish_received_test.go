package store

import (
	"context"
	"encoding/json"
	"fmt"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/aws/aws-sdk-go-v2/feature/dynamodb/attributevalue"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb/types"
)

// sameJSON reports whether raw is the JSON value want, whatever the order of
// its objects' members.
func sameJSON(raw json.RawMessage, want string) bool {
	var a, b any
	return json.Unmarshal(raw, &a) == nil && json.Unmarshal([]byte(want), &b) == nil && reflect.DeepEqual(a, b)
}

func wishIDs(wishes []Wish) []string {
	out := []string{}
	for _, w := range wishes {
		out = append(out, w.ID)
	}
	return out
}

func TestMemoryKeepsItsOwnReceivedWishes(t *testing.T) {
	ctx := context.Background()
	m := NewMemory()
	if err := m.PutMember(ctx, Member{Email: target.Owner, Tools: []string{WishGrant}, Generation: target.OwnerGeneration}); err != nil {
		t.Fatal(err)
	}
	if err := m.PutWishList(ctx, target); err != nil {
		t.Fatal(err)
	}
	got, err := m.ChangeReceivedWish(ctx, kid, target, wish1, WishReceive)
	if err != nil || len(got.Received) != 1 {
		t.Fatalf("receive: %+v, %v", got, err)
	}
	got.Received[0].Title = "Changed write result"
	lists, err := m.ListWishLists(ctx)
	if err != nil || len(lists) != 1 || len(lists[0].Received) != 1 || lists[0].Received[0].Title != "Kite" {
		t.Fatalf("read after changing write result: %+v, %v", lists, err)
	}
	lists[0].Received[0].Title = "Changed read result"
	lists, err = m.ListWishLists(ctx)
	if err != nil || len(lists) != 1 || len(lists[0].Received) != 1 || lists[0].Received[0].Title != "Kite" {
		t.Fatalf("read after changing read result: %+v, %v", lists, err)
	}
}

// receivedItem is the kid's list with the kite received.
func receivedItem(revision int) string {
	return fmt.Sprintf(`{"list_id":{"S":"%s"},"list_kind":{"S":"personal"},"name":{"S":"Kid"},"revision":{"N":"%d"},"owner":{"S":"kid@example.com"},"owner_generation":{"S":"first"},`+
		`"wishes":{"L":[{"M":{"id":{"S":"%s"},"title":{"S":"Book"}}}]},"received":{"L":[{"M":{"id":{"S":"%s"},"title":{"S":"Kite"},"notes":{"S":"The red one"}}}]},"share_token":{"S":"a"}}`,
		listA, revision, wish2, wish1)
}

// A receive is one transaction held to the editor and to the list's revision,
// link and marks. Received is its own attribute, read back as written, and a
// list with none written has none.
func TestReceivedWishesRoundTripThroughTheTable(t *testing.T) {
	ctx := context.Background()
	d, tab := newWishTable(t)
	tab.items[kidList] = listItem(2, "a", "other")
	got, err := d.ChangeReceivedWish(ctx, kid, WishList{ID: listA, Kind: WishPersonal, Revision: 2}, wish1, WishReceive)
	if err != nil || got.Revision != 3 || len(got.Purchases) != 0 {
		t.Fatalf("receive: %+v, %v", got, err)
	}
	want := []string{kidFence + " AND contains(tools, wish)", "Put " + kidList + " if list_id = " + listA + " AND revision = 2 AND share_token = a AND purchase_revision = 7"}
	if len(tab.sent) != 1 || !slices.Equal(tab.sent[0], want) {
		t.Fatalf("sent %q, want %q", tab.sent, want)
	}
	if string(tab.put["revision"]) != `{"N":"3"}` || string(tab.put["purchase_revision"]) != `{"N":"7"}` || string(tab.put["purchases"]) != `{"M":{}}` ||
		!sameJSON(tab.put["wishes"], `{"L":[{"M":{"id":{"S":"`+wish2+`"},"title":{"S":"Book"}}}]}`) ||
		!sameJSON(tab.put["received"], `{"L":[{"M":{"id":{"S":"`+wish1+`"},"title":{"S":"Kite"}}}]}`) {
		t.Fatalf("put %s", tab.put)
	}

	// What was put reads back with its Received wishes.
	written, _ := json.Marshal(tab.put)
	tab.items[kidList] = string(written)
	read, err := d.GetSharedWishList(ctx, "a")
	if err != nil || !slices.Equal(wishIDs(read.Wishes), []string{wish2}) || !slices.Equal(read.Received, []Wish{{ID: wish1, Title: "Kite"}}) {
		t.Fatalf("read back: %+v, %v", read, err)
	}

	// A save keeps them, and a list never received into has no attribute.
	tab.items[kidList] = receivedItem(3)
	if _, err := d.SaveWishList(ctx, kid, WishList{ID: listA, Kind: WishPersonal, Name: "Kid", Revision: 3, Wishes: []Wish{{ID: wish2, Title: "Book"}}}); err != nil {
		t.Fatal(err)
	}
	if !sameJSON(tab.put["received"], `{"L":[{"M":{"id":{"S":"`+wish1+`"},"title":{"S":"Kite"},"notes":{"S":"The red one"}}}]}`) {
		t.Fatalf("a save put received %s", tab.put["received"])
	}
	tab.items[kidList] = listItem(2, "a", "")
	if _, err := d.SaveWishList(ctx, kid, target); err != nil || tab.put["received"] != nil {
		t.Fatalf("a save of a list with none put received %s, %v", tab.put["received"], err)
	}
}

// The largest list fits in one DynamoDB item, at most 400 KB: MaxWishes
// wishes and MaxReceived received, each with every field at the longest the
// page allows (internal/wish: a 120-character title, a link and a picture's
// address of 2048 bytes together, 500-character notes and 40-character
// tags), every character four bytes, every wish dated, and every active wish
// purchased by ten different buyers.
func TestAFullListFitsInOneItem(t *testing.T) {
	long := func(n int) string { return strings.Repeat("\U0001F381", n) }
	wishes := func(from, n int) []Wish {
		var out []Wish
		for i := from; i < from+n; i++ {
			out = append(out, Wish{ID: fmt.Sprintf("%032x", i), Title: long(120),
				URL: "https://" + strings.Repeat("a", 1024-len("https://")), Image: "https://" + strings.Repeat("b", 1024-len("https://")),
				Notes: long(500), Occasion: long(40), Priority: "normal", Category: long(40), Budget: "100-plus", Quantity: MaxWishQuantity, AddedAt: 1765139898})
		}
		return out
	}
	owner := strings.Repeat("a", 64) + "@" + strings.Repeat("b", 187) + ".c"
	marks := make(map[string]map[string]int, MaxWishes)
	links := make([]string, MaxWishLinks)
	for i := range links {
		prefix := fmt.Sprintf("https://%d.example/", i)
		links[i] = prefix + strings.Repeat("l", MaxWishLinksBytes/MaxWishLinks-len(prefix))
	}
	if n := len(strings.Join(links, "")); n != MaxWishLinksBytes {
		t.Fatalf("the links hold %d bytes, want %d", n, MaxWishLinksBytes)
	}
	it := wishItem{ID: personalWishKey(owner, strings.Repeat("g", 43)), Kind: "wish", ListID: listA, ListKind: WishPersonal, Name: long(80), Notes: new(long(500)), Links: links, Revision: 1<<53 - 1,
		Wishes: wishes(0, MaxWishes), Received: wishes(MaxWishes, MaxReceived), Owner: owner, OwnerGeneration: strings.Repeat("g", 43),
		ShareToken: strings.Repeat("f", 64), ShareNotes: true, ShareListNotes: true, PurchaseRevision: 1<<53 - 1}
	for _, w := range it.Wishes {
		buyers := make(map[string]int, MaxWishQuantity)
		for i := range MaxWishQuantity {
			buyers[fmt.Sprintf("%064x", i)] = 1
		}
		marks[w.ID] = buyers
	}
	it.Purchases = purchasesItem(marks)
	item, err := attributevalue.MarshalMap(it)
	if err != nil {
		t.Fatal(err)
	}
	size := 100 // Include DynamoDB’s per-item storage overhead.
	for name, v := range item {
		size += len(name) + attributeSize(v)
	}
	t.Logf("the largest list is %d bytes", size)
	if size > 400*1024 {
		t.Fatalf("the largest list is %d bytes, over DynamoDB's 400 KB item", size)
	}
}

// attributeSize is a value's size as DynamoDB counts it: a string's UTF-8
// bytes, a number's 1 byte per two significant digits and 1 more, 1 for a
// boolean or null, a set's strings together, and for a list or map 3 bytes,
// plus 1 byte and its name for each member.
func attributeSize(v types.AttributeValue) int {
	switch v := v.(type) {
	case *types.AttributeValueMemberS:
		return len(v.Value)
	case *types.AttributeValueMemberN:
		digits := strings.Trim(strings.NewReplacer("-", "", ".", "").Replace(v.Value), "0")
		return (len(digits)+1)/2 + 1
	case *types.AttributeValueMemberBOOL, *types.AttributeValueMemberNULL:
		return 1
	case *types.AttributeValueMemberSS:
		return len(strings.Join(v.Value, ""))
	case *types.AttributeValueMemberL:
		n := 3
		for _, e := range v.Value {
			n += 1 + attributeSize(e)
		}
		return n
	case *types.AttributeValueMemberM:
		n := 3
		for k, e := range v.Value {
			n += 1 + len(k) + attributeSize(e)
		}
		return n
	}
	panic(fmt.Sprintf("an attribute of type %T", v))
}
