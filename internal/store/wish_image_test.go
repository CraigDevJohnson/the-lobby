package store

import (
	"context"
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"testing"
)

// A wish's picture is saved with it and read back by both stores. A wish
// with none has no image attribute in the table.
func TestWishImagesSurviveASaveAndARead(t *testing.T) {
	ctx := context.Background()
	wishes := []Wish{
		{ID: wish1, Title: "Kite", URL: "https://shop.example/kite", Image: "https://images.shop.example/kite.jpg"},
		{ID: "22222222222222222222222222222222", Title: "Book", URL: "https://shop.example/book"},
	}
	kid := editor("kid@example.com", "first", "wish")
	list := WishList{ID: listA, Kind: WishPersonal, Name: "Kid", Wishes: wishes}

	m := NewMemory()
	_ = m.PutMember(ctx, Member{Email: "kid@example.com", Tools: []string{"wish"}, Generation: "first"})
	if _, err := m.SaveWishList(ctx, kid, list); err != nil {
		t.Fatal(err)
	}
	if lists, err := m.ListWishLists(ctx); err != nil || len(lists) != 1 || !slices.Equal(lists[0].Wishes, wishes) {
		t.Fatalf("the memory store read %+v, %v", lists, err)
	}

	// The DynamoDB store's scan answers with the item its save sent.
	var put json.RawMessage
	d, bodies := fakeTable(t, func(operation string) (int, string) {
		if operation != "Scan" {
			return http.StatusOK, `{}`
		}
		return http.StatusOK, `{"Count":2,"ScannedCount":2,"Items":[
			{"id":{"S":"member#kid@example.com"},"kind":{"S":"member"},"email":{"S":"kid@example.com"},"tools":{"L":[{"S":"wish"}]},"added_at":{"S":"2026-10-05T12:00:00Z"},"generation":{"S":"first"}},
			` + string(put) + `]}`
	})
	if _, err := d.SaveWishList(ctx, kid, list); err != nil {
		t.Fatal(err)
	}
	var tx struct {
		TransactItems []struct {
			Put struct{ Item json.RawMessage }
		}
	}
	if err := json.Unmarshal([]byte((*bodies)[len(*bodies)-1]), &tx); err != nil || len(tx.TransactItems) != 2 {
		t.Fatalf("sent %s, %v", (*bodies)[len(*bodies)-1], err)
	}
	put = tx.TransactItems[1].Put.Item
	if n := strings.Count(string(put), `"image":`); n != 1 || !strings.Contains(string(put), `"image":{"S":"https://images.shop.example/kite.jpg"}`) {
		t.Fatalf("the save sent %d images: %s", n, put)
	}
	if lists, err := d.ListWishLists(ctx); err != nil || len(lists) != 1 || !slices.Equal(lists[0].Wishes, wishes) {
		t.Fatalf("the DynamoDB store read %+v, %v", lists, err)
	}
}
