package store

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/aws/aws-sdk-go-v2/feature/dynamodb/attributevalue"
)

const momEmail = "mom@example.test"

var mom = NewWishCoEditor(momEmail, "mom-1")

// coEditor is what a co-editor's change to these managed lists asks of them.
func coEditor(email, generation string, lists ...string) WishEditor {
	return WishEditor{Email: email, Generation: generation, Need: []string{WishGrant}, CoEdits: lists}
}

// coEditedFamily is the Owner's two managed lists, with Mom a co-editor of
// Baby's, her own list, and Aunt, who has the same grant and no list to co-edit.
func coEditedFamily(t *testing.T) (m *Memory, baby, grandpa, moms WishList) {
	t.Helper()
	ctx := context.Background()
	m = NewMemory()
	for _, who := range []Member{{Email: ownerEmail, Tools: []string{WishGrant, "lobby-admin"}, Generation: "owner-1"}, {Email: momEmail, Tools: []string{WishGrant}, Generation: "mom-1"}, {Email: "aunt@example.test", Tools: []string{WishGrant}, Generation: "aunt-1"}} {
		if err := m.PutMember(ctx, who); err != nil {
			t.Fatal(err)
		}
	}
	baby = WishList{ID: listB, Kind: WishManaged, Name: "Baby", Revision: 3, Wishes: []Wish{{ID: wish1, Title: "Rattle"}, {ID: wish2, Title: "Blocks"}}}
	grandpa = WishList{ID: listA, Kind: WishManaged, Name: "Grandpa", Revision: 1, Wishes: []Wish{}}
	moms = WishList{ID: "77777777777777777777777777777777", Kind: WishPersonal, Name: "Mom", Revision: 5, Owner: momEmail, OwnerGeneration: "mom-1", Wishes: []Wish{{ID: wish3, Title: "Teether"}}}
	for _, l := range []WishList{baby, grandpa, moms} {
		if err := m.PutWishList(ctx, l); err != nil {
			t.Fatal(err)
		}
	}
	baby, err := m.SetWishCoEditors(ctx, owner, baby, []WishCoEditor{mom})
	if err != nil {
		t.Fatal(err)
	}
	return m, baby, grandpa, moms
}

func TestACoEditorChangesOnlyTheListsTheyCoEdit(t *testing.T) {
	ctx := context.Background()
	m, baby, grandpa, moms := coEditedFamily(t)
	by := coEditor("Mom@example.test", "mom-1", listB)

	baby.Wishes = []Wish{{ID: wish2, Title: "Blocks"}, {ID: wish1, Title: "Rattle"}}
	baby, err := m.SaveWishList(ctx, by, baby)
	if err != nil || !slices.Equal(wishIDs(baby.Wishes), []string{wish2, wish1}) || !slices.Equal(baby.Editors, []WishCoEditor{mom}) {
		t.Fatalf("reorder: %+v, %v", baby, err)
	}
	if baby, err = m.ChangeReceivedWish(ctx, by, baby, wish1, WishReceive); err != nil || len(baby.Received) != 1 {
		t.Fatalf("receive: %+v, %v", baby, err)
	}
	if baby, err = m.SetWishShare(ctx, by, baby, WishShare{Token: "baby-link"}); err != nil || baby.Share.Token != "baby-link" {
		t.Fatalf("share: %+v, %v", baby, err)
	}
	moms, baby, err = m.MoveWish(ctx, by, moms, baby, wish3)
	if err != nil || len(moms.Wishes) != 0 || !slices.Equal(wishIDs(baby.Wishes), []string{wish2, wish3}) || !slices.Equal(baby.Editors, []WishCoEditor{mom}) || moms.Editors != nil {
		t.Fatalf("move in: %+v, %+v, %v", moms, baby, err)
	}
	if baby, moms, err = m.MoveWish(ctx, by, baby, moms, wish2); err != nil || !slices.Equal(wishIDs(moms.Wishes), []string{wish2}) {
		t.Fatalf("move out: %+v, %+v, %v", baby, moms, err)
	}

	before := stored(t, m)
	aunt := coEditor("aunt@example.test", "aunt-1", listB)
	for name, change := range map[string]func() error{
		"another Member's save":    func() error { _, err := m.SaveWishList(ctx, aunt, baby); return err },
		"another Member's receive": func() error { _, err := m.ChangeReceivedWish(ctx, aunt, baby, wish3, WishReceive); return err },
		"another Member's share":   func() error { _, err := m.SetWishShare(ctx, aunt, baby, WishShare{}); return err },
		"another Member's share, as it is already": func() error {
			_, err := m.SetWishShare(ctx, aunt, baby, baby.Share)
			return err
		},
		"a save of a list they don't co-edit": func() error {
			_, err := m.SaveWishList(ctx, coEditor(momEmail, "mom-1", listA), grandpa)
			return err
		},
		"a move to a list they don't co-edit": func() error {
			_, _, err := m.MoveWish(ctx, coEditor(momEmail, "mom-1", listB, listA), baby, grandpa, wish3)
			return err
		},
		"a create": func() error {
			_, err := m.SaveWishList(ctx, coEditor(momEmail, "mom-1", wish1), WishList{ID: wish1, Kind: WishManaged, Name: "New"})
			return err
		},
		"a delete":         func() error { return m.DeleteWishList(ctx, by, baby) },
		"naming an editor": func() error { _, err := m.SetWishCoEditors(ctx, by, baby, nil); return err },
	} {
		if err := change(); !errors.Is(err, ErrAccessChanged) {
			t.Errorf("%s: %v, want ErrAccessChanged", name, err)
		}
	}
	if got := stored(t, m); !reflect.DeepEqual(got, before) {
		t.Fatalf("a refused change changed the lists:\n got %+v\nwant %+v", got, before)
	}
}

// What ends a co-edit between the request's check and its write refuses the
// write, whatever revision it names.
func TestAChangeByAFormerCoEditorIsRefused(t *testing.T) {
	ctx := context.Background()
	for name, c := range map[string]func(m *Memory, baby WishList) error{
		"unassigned": func(m *Memory, baby WishList) error {
			_, err := m.SetWishCoEditors(ctx, owner, baby, nil)
			return err
		},
		"replaced": func(m *Memory, baby WishList) error {
			_, err := m.SetWishCoEditors(ctx, owner, baby, []WishCoEditor{NewWishCoEditor("aunt@example.test", "aunt-1")})
			return err
		},
		"without the grant": func(m *Memory, _ WishList) error {
			return m.PutMember(ctx, Member{Email: momEmail, Generation: "mom-1"})
		},
		"removed": func(m *Memory, _ WishList) error { return m.DeleteMember(ctx, momEmail) },
		"being removed": func(m *Memory, _ WishList) error {
			m.FailCleanup(errors.New("stopped"))
			_ = m.DeleteMember(ctx, momEmail)
			return nil
		},
		"the list deleted and made again": func(m *Memory, baby WishList) error {
			if err := m.DeleteWishList(ctx, owner, baby); err != nil {
				return err
			}
			made, err := m.SaveWishList(ctx, owner, WishList{ID: baby.ID, Kind: WishManaged, Name: "Baby"})
			if made.Editors != nil {
				t.Errorf("a list made again has co-editors %v", made.Editors)
			}
			return err
		},
	} {
		m, baby, _, moms := coEditedFamily(t)
		if err := c(m, baby); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		by := coEditor(momEmail, "mom-1", listB)
		now := baby
		for _, l := range stored(t, m) {
			if l.ID == baby.ID {
				now = l
			}
		}
		for _, asked := range []WishList{baby, now} {
			if _, err := m.SaveWishList(ctx, by, asked); !errors.Is(err, ErrAccessChanged) {
				t.Errorf("%s: a save at revision %d: %v", name, asked.Revision, err)
			}
		}
		if _, _, err := m.MoveWish(ctx, by, moms, now, wish3); !errors.Is(err, ErrAccessChanged) {
			t.Errorf("%s: a move: %v", name, err)
		}
	}

	// An address invited again is another membership, and its old place among
	// the co-editors gives it nothing.
	m, baby, _, _ := coEditedFamily(t)
	if err := m.DeleteMember(ctx, momEmail); err != nil {
		t.Fatal(err)
	}
	if err := m.CreateMember(ctx, Member{Email: momEmail, Tools: []string{WishGrant}, Generation: "mom-2"}); err != nil {
		t.Fatal(err)
	}
	for _, generation := range []string{"mom-1", "mom-2"} {
		if _, err := m.SaveWishList(ctx, coEditor(momEmail, generation, listB), baby); !errors.Is(err, ErrAccessChanged) {
			t.Errorf("invited again, as %s: %v", generation, err)
		}
	}
	if left, err := m.WishCoEditors(ctx, listB); err != nil || !slices.Equal(left, []WishCoEditor{mom}) {
		t.Errorf("after the removal the co-editors are %v, %v", left, err)
	}
}

func TestTheOwnerAndACoEditorSavingAtOnceHaveOneWinner(t *testing.T) {
	ctx := context.Background()
	m, baby, _, _ := coEditedFamily(t)
	var wg sync.WaitGroup
	errs := make(chan error, 2)
	for _, by := range []WishEditor{owner, coEditor(momEmail, "mom-1", listB)} {
		wg.Go(func() {
			_, err := m.SaveWishList(ctx, by, baby)
			errs <- err
		})
	}
	wg.Wait()
	first, second := <-errs, <-errs
	if first != nil {
		first, second = second, first
	}
	if first != nil || !errors.Is(second, ErrConflict) {
		t.Fatalf("the saves answered %v and %v, want one ErrConflict", first, second)
	}
}

func TestSettingCoEditorsReplacesTheSetAtTheRevisionRead(t *testing.T) {
	ctx := context.Background()
	m, baby, _, moms := coEditedFamily(t)
	aunt := NewWishCoEditor("aunt@example.test", "aunt-1")
	many := make([]WishCoEditor, MaxWishCoEditors+1)
	for i := range many {
		many[i] = NewWishCoEditor(fmt.Sprintf("editor-%d@example.test", i), "first")
	}
	at := func(l WishList, revision int64) WishList { l.Revision = revision; return l }

	both, err := m.SetWishCoEditors(ctx, owner, baby, []WishCoEditor{{Email: " Mom@example.test", Generation: "mom-1"}, aunt, mom})
	if err != nil || both.Revision != baby.Revision+1 || !slices.Equal(both.Editors, []WishCoEditor{aunt, mom}) || !reflect.DeepEqual(both.Wishes, baby.Wishes) {
		t.Fatalf("two co-editors, one named twice: %+v, %v", both, err)
	}
	if same, err := m.SetWishCoEditors(ctx, owner, baby, []WishCoEditor{mom, aunt}); err != nil || same.Revision != both.Revision {
		t.Fatalf("the same set from an older read: %+v, %v", same, err)
	}
	if full, err := m.SetWishCoEditors(ctx, owner, both, many[:MaxWishCoEditors]); err != nil || len(full.Editors) != MaxWishCoEditors {
		t.Fatalf("as many as a list has: %+v, %v", full, err)
	}
	before := stored(t, m)
	for name, c := range map[string]struct {
		by      WishEditor
		target  WishList
		editors []WishCoEditor
		want    error
	}{
		"an older revision":    {owner, baby, []WishCoEditor{mom}, ErrConflict},
		"a newer revision":     {owner, at(baby, 99), nil, ErrConflict},
		"a personal list":      {editor(momEmail, "mom-1", WishGrant), moms, []WishCoEditor{aunt}, ErrNotFound},
		"a list that is gone":  {owner, WishList{ID: wish1, Kind: WishManaged, Revision: 1}, []WishCoEditor{mom}, ErrNotFound},
		"without Lobby Admin":  {editor(momEmail, "mom-1", WishGrant, "lobby-admin"), at(baby, both.Revision+1), nil, ErrAccessChanged},
		"more than a list has": {owner, at(baby, both.Revision+1), many, nil},
	} {
		if got, err := m.SetWishCoEditors(ctx, c.by, c.target, c.editors); err == nil || c.want != nil && !errors.Is(err, c.want) {
			t.Errorf("%s: %+v, %v, want %v", name, got, err, c.want)
		}
	}
	if got := stored(t, m); !reflect.DeepEqual(got, before) {
		t.Fatalf("a refused change changed the lists:\n got %+v\nwant %+v", got, before)
	}
	if err := m.DeleteWishList(ctx, owner, at(baby, both.Revision+1)); err != nil {
		t.Fatal(err)
	}
	if left, err := m.WishCoEditors(ctx, listB); err != nil || left != nil {
		t.Fatalf("a deleted list left the co-editors %v, %v", left, err)
	}
}

const (
	babyRevision = " if list_id = " + listB + " AND revision = 2"
	babyWrite    = "Put " + baby + babyRevision + " AND attribute_not_exists(purchase_revision)"
	kidCoEdits   = " if contains(members, first#kid@example.com)"
)

// coEditTable is newWishTable's lists with the kid a co-editor of Baby's, the
// managed one.
func coEditTable(t *testing.T) (*Dynamo, *wishTable, string) {
	d, tab := newWishTable(t)
	tab.items["member#"+ownerEmail] = `{"email":{"S":"` + ownerEmail + `"},"generation":{"S":"owner-1"},"tools":{"L":[{"S":"wish"},{"S":"lobby-admin"}]}}`
	tab.items[baby] = managedItem(listB, "Baby", 2, "", "", socksItem)
	key := wishEditorsKey(baby)
	tab.items[key] = `{"kind":{"S":"wisheditors"},"members":{"SS":["first#kid@example.com"]}}`
	return d, tab, key
}

func TestACoEditorsChangeIsHeldToTheirPlaceInTheTable(t *testing.T) {
	ctx := context.Background()
	by := coEditor("Kid@example.com", "first", listB)
	fences := []string{kidFence + " AND contains(tools, wish)", "Update " + wishEditorsKey(baby) + kidCoEdits}

	d, tab, _ := coEditTable(t)
	saved, err := d.SaveWishList(ctx, by, WishList{ID: listB, Kind: WishManaged, Name: "Baby", Revision: 2})
	if want := append(slices.Clone(fences), babyWrite); err != nil || len(tab.sent) != 1 || !slices.Equal(tab.sent[0], want) {
		t.Fatalf("save: %v, sent %q, want %q", err, tab.sent, want)
	}
	if !slices.Equal(saved.Editors, []WishCoEditor{{Email: "kid@example.com", Generation: "first"}}) || tab.put["editors"] != nil || tab.put["members"] != nil {
		t.Fatalf("saved %+v, put %s", saved, tab.put)
	}

	d, tab, _ = coEditTable(t)
	_, _, err = d.MoveWish(ctx, by, target, babyRead, wish1)
	want := append(slices.Clone(fences), "Put "+kidList+" if list_id = "+listA+" AND revision = 2 AND share_token = a AND attribute_not_exists(purchase_revision)", babyWrite)
	if err != nil || len(tab.sent) != 1 || !slices.Equal(tab.sent[0], want) {
		t.Fatalf("move: %v, sent %q, want %q", err, tab.sent, want)
	}

	for name, codes := range map[string][]string{
		"no longer a co-editor":                 {"None", "ConditionalCheckFailed", "None"},
		"no longer one, and the list moved on":  {"None", "ConditionalCheckFailed", "ConditionalCheckFailed"},
		"no longer a Member, or without access": {"ConditionalCheckFailed", "None", "None"},
	} {
		d, tab, _ = coEditTable(t)
		tab.writes = []func() string{func() string { return canceled(codes...) }}
		if _, err := d.SaveWishList(ctx, by, WishList{ID: listB, Kind: WishManaged, Name: "Baby", Revision: 2}); !errors.Is(err, ErrAccessChanged) || len(tab.sent) != 1 {
			t.Errorf("%s: %v, sent %q", name, err, tab.sent)
		}
	}

	// A change that writes nothing is held to the same place, by a read.
	stale := WishList{ID: listB, Kind: WishManaged, Name: "Baby", Revision: 1}
	d, tab, key := coEditTable(t)
	if _, err := d.SaveWishList(ctx, by, stale); !errors.Is(err, ErrConflict) || len(tab.sent) != 0 {
		t.Errorf("an older revision: %v, sent %q", err, tab.sent)
	}
	for _, editors := range []string{"", `{"kind":{"S":"wisheditors"},"members":{"SS":["second#kid@example.com","first#sib@example.com"]}}`} {
		tab.items[key] = editors
		if _, err := d.SaveWishList(ctx, by, stale); !errors.Is(err, ErrAccessChanged) || len(tab.sent) != 0 {
			t.Errorf("an older revision with the co-editors %q: %v, sent %q", editors, err, tab.sent)
		}
	}
}

func TestACoEditorsMoveBetweenManagedListsIsHeldToBoth(t *testing.T) {
	d, tab, key := coEditTable(t)
	grandpa := managedWishKey(wish2)
	tab.items[grandpa] = managedItem(wish2, "Grandpa", 1, "", "")
	tab.items[wishEditorsKey(grandpa)] = tab.items[key]
	by := coEditor("kid@example.com", "first", listB, wish2)
	_, _, err := d.MoveWish(context.Background(), by, babyRead, WishList{ID: wish2, Kind: WishManaged, Revision: 1}, wish3)
	want := []string{kidFence + " AND contains(tools, wish)", "Update " + key + kidCoEdits, "Update " + wishEditorsKey(grandpa) + kidCoEdits}
	if err != nil || len(tab.sent) != 1 || len(tab.sent[0]) != 5 || !slices.Equal(tab.sent[0][:3], want) {
		t.Fatalf("move: %v, sent %q, want it to begin %q", err, tab.sent, want)
	}
}

func TestTheCoEditorsAreWrittenWithTheirList(t *testing.T) {
	ctx := context.Background()
	d, tab, key := coEditTable(t)
	sibling := WishCoEditor{Email: "sib@example.com"}
	kids := WishCoEditor{Email: "kid@example.com", Generation: "first"}
	set, err := d.SetWishCoEditors(ctx, owner, babyRead, []WishCoEditor{kids, sibling})
	if err != nil || set.Revision != 3 || !slices.Equal(set.Editors, []WishCoEditor{sibling, kids}) {
		t.Fatalf("set: %+v, %v", set, err)
	}
	if want := []string{ownerFence, babyWrite, "Put " + key}; len(tab.sent) != 1 || !slices.Equal(tab.sent[0], want) {
		t.Fatalf("sent %q, want %q", tab.sent, want)
	}
	if !sameJSON(tab.editors["members"], `{"SS":["#sib@example.com","first#kid@example.com"]}`) || string(tab.editors["kind"]) != `{"S":"wisheditors"}` || len(tab.editors) != 3 {
		t.Errorf("the co-editors put %s", tab.editors)
	}
	if strings.Contains(key, "@") || strings.Contains(key, listB) {
		t.Errorf("the item's key says whose it is: %s", key)
	}

	d, tab, _ = coEditTable(t)
	if _, err := d.SetWishCoEditors(ctx, owner, WishList{ID: listB, Kind: WishManaged, Revision: 1}, []WishCoEditor{kids}); err != nil || len(tab.sent) != 0 {
		t.Errorf("the set it has: %v, sent %q", err, tab.sent)
	}
	if _, err := d.SetWishCoEditors(ctx, owner, babyRead, nil); err != nil || len(tab.sent) != 1 || !slices.Equal(tab.sent[0], []string{ownerFence, babyWrite, "Delete " + key}) {
		t.Errorf("no co-editors: %v, sent %q", err, tab.sent)
	}

	d, tab, _ = coEditTable(t)
	if err := d.DeleteWishList(ctx, owner, babyRead); err != nil || len(tab.sent) != 1 || !slices.Equal(tab.sent[0], []string{ownerFence, "Delete " + baby + babyRevision, "Delete " + wishHoldsKey(baby), "Delete " + key}) {
		t.Errorf("the list deleted: %v, sent %q", err, tab.sent)
	}

	// A new list takes no co-editors from one that had its ID before.
	d, tab, _ = coEditTable(t)
	again := managedWishKey(wish2)
	want := []string{ownerFence, "Put " + again + " if attribute_not_exists(id)", "Delete " + wishEditorsKey(again)}
	if _, err := d.SaveWishList(ctx, owner, WishList{ID: wish2, Kind: WishManaged, Name: "Again"}); err != nil || len(tab.sent) != 1 || !slices.Equal(tab.sent[0], want) {
		t.Errorf("a new list: %v, sent %q, want %q", err, tab.sent, want)
	}
}

func TestTheFamilysScanReadsEachManagedListsCoEditors(t *testing.T) {
	editorsOf := func(listKey, members string) string {
		return `{"id":{"S":"` + wishEditorsKey(listKey) + `"},"kind":{"S":"wisheditors"},"members":{"SS":[` + members + `]}}`
	}
	listed := func(key, id string) string {
		return `{"id":{"S":"` + key + `"},"kind":{"S":"wish"},"list_id":{"S":"` + id + `"},"list_kind":{"S":"managed"},"name":{"S":"A list"},"revision":{"N":"5"},"wishes":{"L":[]}}`
	}
	d, _ := fakeTable(t, func(string) (int, string) {
		return http.StatusOK, `{"Items":[` + strings.Join([]string{
			editorsOf(baby, `"mom-1#mom@example.test","aunt-1#aunt@example.test"`), listed(baby, listB), listed(grandpa, listA), editorsOf("wish#managed#gone", `"x#gone@example.test"`),
		}, ",") + `]}`
	})
	lists, err := d.ListWishLists(context.Background())
	if err != nil || len(lists) != 2 {
		t.Fatalf("the scan: %+v, %v", lists, err)
	}
	if !slices.Equal(lists[0].Editors, []WishCoEditor{NewWishCoEditor("aunt@example.test", "aunt-1"), mom}) || lists[1].Editors != nil {
		t.Fatalf("the co-editors read as %v and %v", lists[0].Editors, lists[1].Editors)
	}
}

func TestTheLargestCoEditorsItemIsSmall(t *testing.T) {
	var editors []WishCoEditor
	for i := range MaxWishCoEditors {
		editors = append(editors, NewWishCoEditor(fmt.Sprintf("%064d@%s.c", i, strings.Repeat("b", 187)), strings.Repeat("g", 43)))
	}
	item, err := attributevalue.MarshalMap(newWishEditorsItem(baby, editors))
	if err != nil {
		t.Fatal(err)
	}
	size := 100 // DynamoDB's per-item overhead, as in TestAFullListFitsInOneItem.
	for name, v := range item {
		size += len(name) + attributeSize(v)
	}
	t.Logf("the largest co-editors item is %d bytes", size)
	if size > 4*1024 {
		t.Fatalf("the largest co-editors item is %d bytes, over 4 KB", size)
	}
}
