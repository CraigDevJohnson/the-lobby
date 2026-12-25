package wish

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/CraigDevJohnson/the-lobby/internal/members"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

const (
	momEmail  = "mom@example.test"
	auntEmail = "aunt@example.test"
	granEmail = "gran@example.test"
)

func (r *racing) ChangeReceivedWish(ctx context.Context, by store.WishEditor, l store.WishList, wishID string, action store.ReceivedAction) (store.WishList, error) {
	r.first()
	return r.Store.ChangeReceivedWish(ctx, by, l, wishID, action)
}

func (r *racing) SetWishCoEditors(ctx context.Context, by store.WishEditor, l store.WishList, editors []store.WishCoEditor) (store.WishList, error) {
	r.first()
	return r.Store.SetWishCoEditors(ctx, by, l, editors)
}

func (s *site) setEditors(owner *http.Cookie, l listJSON, emails ...string) answer {
	s.t.Helper()
	return s.post(EditorsPath, owner, map[string]any{"id": l.ID, "revision": l.Revision, "emails": append([]string{}, emails...)})
}

// again is l as its editor would send it back, with these wishes.
func again(l listJSON, wishes ...wishJSON) input {
	return input{ID: l.ID, Kind: l.Kind, Name: l.Name, Revision: l.Revision, Wishes: append([]wishJSON{}, wishes...)}
}

type household struct {
	*site
	pictures               *finder
	owner, mom, aunt       *http.Cookie
	baby, grandpa, momsOwn listJSON
}

// newHousehold is an Owner with two managed lists, Mom, who co-edits Baby
// and has a list of their own, and their aunt, who holds the same grant and
// co-edits nothing.
func newHousehold(t *testing.T) household {
	t.Helper()
	s, f := newFindingSite(t)
	s.member(momEmail, "mom-1", Grant)
	s.member(auntEmail, "aunt-1", Grant)
	h := household{site: s, pictures: f, owner: s.signIn(ownerEmail), mom: s.signIn(momEmail), aunt: s.signIn(auntEmail)}
	h.baby = requireList(t, s.save(h.owner, input{ID: listA, Kind: store.WishManaged, Name: "Baby", Wishes: []wishJSON{{ID: wish1, Title: "Rattle"}, {ID: wish2, Title: "Blocks"}}}))
	h.grandpa = requireList(t, s.save(h.owner, input{ID: listB, Kind: store.WishManaged, Name: "Grandpa", Wishes: []wishJSON{{ID: listC, Title: "Socks"}}}))
	h.momsOwn = requireList(t, s.save(h.mom, input{ID: listC, Kind: store.WishPersonal, Name: "Mom", Wishes: []wishJSON{{ID: listA, Title: "Scarf"}}}))
	h.baby = requireList(t, s.setEditors(h.owner, h.baby, momEmail))
	return h
}

func TestACoEditorChangesTheListTheyAreAssigned(t *testing.T) {
	h := newHousehold(t)
	if f := h.family(h.mom); f.CanManage || !h.listNamed(h.mom, "Baby").Editable || h.listNamed(h.mom, "Grandpa").Editable {
		t.Fatalf("Mom's family view: %+v", f)
	}

	kite := wishJSON{ID: listB, Title: "Kite", URL: kiteLink}
	l := requireList(t, h.save(h.mom, again(h.baby, h.baby.Wishes[1], kite, h.baby.Wishes[0])))
	if !slices.Equal(titles(l.Wishes), []string{"Blocks", "Kite", "Rattle"}) || !l.Editable || l.Revision != h.baby.Revision+1 || l.Wishes[1].Image != kiteImage {
		t.Fatalf("the list after Mom's save: %+v", l)
	}
	l = requireList(t, h.receive(h.mom, l, wish1, "receive"))
	if !slices.Equal(titles(l.Received), []string{"Rattle"}) {
		t.Fatalf("the list after Mom receives a wish: %+v", l)
	}
	l = requireList(t, h.receive(h.mom, l, wish1, "restore"))
	l = requireList(t, h.share(h.mom, l, "enable", false))
	if public := h.shared(requireShare(t, l), nil); !strings.Contains(public.body, "Rattle") {
		t.Fatalf("the link Mom made: %d %s", public.status, public.body)
	}

	own, l := requireMoved(t, h.move(h.mom, h.momsOwn, l, listA))
	if len(own.Wishes) != 0 || !slices.Equal(titles(l.Wishes), []string{"Blocks", "Kite", "Rattle", "Scarf"}) || !own.Editable || !l.Editable {
		t.Fatalf("moved from Mom's own list: %+v, %+v", own, l)
	}
	l, own = requireMoved(t, h.move(h.mom, l, own, wish1))
	if !slices.Equal(titles(own.Wishes), []string{"Rattle"}) || !slices.Equal(titles(l.Wishes), []string{"Blocks", "Kite", "Scarf"}) {
		t.Fatalf("moved to Mom's own list: %+v, %+v", own, l)
	}

	l = requireList(t, h.save(h.owner, again(h.listNamed(h.owner, "Baby"), l.Wishes[0])))
	requireList(t, h.save(h.owner, again(h.grandpa)))
	if l := requireList(t, h.save(h.mom, again(l, l.Wishes...))); !l.Editable {
		t.Fatalf("after the Owner's save Mom has %+v", l)
	}
}

func TestOnlyTheOwnerAndTheAssignedCoEditorChangeAManagedList(t *testing.T) {
	h := newHousehold(t)
	auntsOwn := requireList(t, h.save(h.aunt, input{ID: listC, Kind: store.WishPersonal, Name: "Aunt", Wishes: []wishJSON{{ID: listA, Title: "Hat"}}}))
	h.baby = h.listNamed(h.owner, "Baby")
	before, asked := h.do(http.MethodGet, FamilyPath, h.owner, "").body, h.pictures.links()
	kite := wishJSON{ID: listB, Title: "Kite", URL: kiteLink}
	for name, a := range map[string]answer{
		"a save by a third Member":             h.save(h.aunt, again(h.baby, kite)),
		"received by a third Member":           h.receive(h.aunt, h.baby, wish1, "receive"),
		"shared by a third Member":             h.share(h.aunt, h.baby, "enable", false),
		"a third Member's move in":             h.move(h.aunt, auntsOwn, h.baby, listA),
		"a third Member's move out":            h.move(h.aunt, h.baby, auntsOwn, wish1),
		"the co-editor's save of another":      h.save(h.mom, again(h.grandpa, kite)),
		"the co-editor's move to another":      h.move(h.mom, h.baby, h.grandpa, wish1),
		"the co-editor's move from another":    h.move(h.mom, h.grandpa, h.baby, listC),
		"a managed list made by a co-editor":   h.save(h.mom, input{ID: wish1, Kind: store.WishManaged, Name: "New", Wishes: []wishJSON{}}),
		"their list made again by one":         h.save(h.mom, input{ID: listA, Kind: store.WishManaged, Name: "New", Wishes: []wishJSON{}}),
		"their list deleted by a co-editor":    h.del(h.mom, h.baby.ID, store.WishManaged, h.baby.Revision),
		"co-editors set by a co-editor":        h.setEditors(h.mom, h.baby, momEmail, auntEmail),
		"co-editors read by a co-editor":       h.do(http.MethodGet, EditorsPath+"?id="+h.baby.ID, h.mom, ""),
		"co-editors set by a third Member":     h.setEditors(h.aunt, h.baby, auntEmail),
		"co-editors read by a third Member":    h.do(http.MethodGet, EditorsPath+"?id="+h.baby.ID, h.aunt, ""),
		"a list that isn't there, co-edited":   h.save(h.mom, again(listJSON{ID: wish2, Kind: store.WishManaged, Name: "Gone", Revision: 1})),
		"a list by its id with the kind wrong": h.share(h.aunt, listJSON{ID: h.baby.ID, Kind: store.WishPersonal, Revision: h.baby.Revision}, "enable", false),
	} {
		if a.status != http.StatusForbidden || a.code() != "not_editable" || strings.Contains(a.body, "@") {
			t.Errorf("%s: %d %s, want 403 not_editable", name, a.status, a.body)
		}
	}
	if after := h.do(http.MethodGet, FamilyPath, h.owner, "").body; after != before {
		t.Errorf("a refused change changed a list:\n got %s\nwant %s", after, before)
	}
	if !slices.Equal(h.pictures.links(), asked) {
		t.Errorf("a refused save looked for a picture: %v", h.pictures.links())
	}
}

func TestTheOwnerAndACoEditorCannotOverwriteEachOther(t *testing.T) {
	h := newHousehold(t)
	saved := requireList(t, h.save(h.owner, again(h.baby, h.baby.Wishes[0])))
	if a := h.save(h.mom, again(h.baby, h.baby.Wishes...)); a.status != http.StatusConflict || a.code() != "conflict" {
		t.Errorf("Mom's save of a list the Owner has saved: %d %s", a.status, a.body)
	}
	requireList(t, h.save(h.mom, again(saved, saved.Wishes...)))
	if a := h.save(h.owner, again(saved)); a.status != http.StatusConflict || a.code() != "conflict" {
		t.Errorf("the Owner's save of a list Mom has saved: %d %s", a.status, a.body)
	}
	if a := h.setEditors(h.owner, saved); a.status != http.StatusConflict || a.code() != "conflict" {
		t.Errorf("co-editors set on a list Mom has saved: %d %s", a.status, a.body)
	}
	if got := h.listNamed(h.mom, "Baby"); !got.Editable || !slices.Equal(titles(got.Wishes), []string{"Rattle"}) {
		t.Errorf("the list after the refused saves: %+v", got)
	}
}

// What ends an assignment ends the next request, and one already past its
// access check.
func TestAChangeStopsWhenTheAssignmentEnds(t *testing.T) {
	ctx := context.Background()
	for _, end := range []struct {
		name   string
		do     func(t *testing.T, h household)
		status int
		code   string
	}{
		{"unassigned", func(t *testing.T, h household) { requireList(t, h.setEditors(h.owner, h.baby)) }, http.StatusForbidden, "not_editable"},
		{"replaced", func(t *testing.T, h household) { requireList(t, h.setEditors(h.owner, h.baby, auntEmail)) }, http.StatusForbidden, "not_editable"},
		{"the list deleted", func(t *testing.T, h household) {
			if a := h.del(h.owner, h.baby.ID, h.baby.Kind, h.baby.Revision); a.status != http.StatusNoContent {
				t.Errorf("delete: %d %s", a.status, a.body)
			}
		}, http.StatusForbidden, "not_editable"},
		{"Wish Lists taken away", func(_ *testing.T, h household) { h.grants(momEmail, "soccer") }, http.StatusForbidden, "no_access"},
		{"the Member removed", func(t *testing.T, h household) {
			if err := h.store.DeleteMember(ctx, momEmail); err != nil {
				t.Error(err)
			}
		}, http.StatusUnauthorized, "signed_out"},
	} {
		for name, change := range map[string]func(h household) answer{
			"save":    func(h household) answer { return h.save(h.mom, again(h.baby)) },
			"receive": func(h household) answer { return h.receive(h.mom, h.baby, wish1, "receive") },
			"share":   func(h household) answer { return h.share(h.mom, h.baby, "enable", false) },
			"move":    func(h household) answer { return h.move(h.mom, h.momsOwn, h.baby, listA) },
		} {
			h := newHousehold(t)
			end.do(t, h)
			if a := change(h); a.status != end.status || a.code() != end.code {
				t.Errorf("%s, then a %s: %d %s, want %d %s", end.name, name, a.status, a.body, end.status, end.code)
			}

			h = newHousehold(t)
			ended := false
			h.wrap.before = func() { ended = true; end.do(t, h) }
			if a := change(h); !ended || a.status != end.status || a.code() != end.code {
				t.Errorf("%s during a %s (%t): %d %s, want %d %s", end.name, name, ended, a.status, a.body, end.status, end.code)
			}
			for _, l := range h.family(h.owner).Lists {
				if l.ID == h.baby.ID && (len(l.Wishes) != 2 || l.Share != nil) || l.Name == "Mom" && len(l.Wishes) != 1 {
					t.Errorf("%s during a %s changed %+v", end.name, name, l)
				}
			}
		}
	}

	h := newHousehold(t)
	if err := h.store.DeleteMember(ctx, momEmail); err != nil {
		t.Fatal(err)
	}
	h.member(momEmail, "mom-2", Grant)
	mom := h.signIn(momEmail)
	if a := h.save(mom, again(h.baby)); a.status != http.StatusForbidden || a.code() != "not_editable" || h.listNamed(mom, "Baby").Editable {
		t.Errorf("invited again: %d %s", a.status, a.body)
	}
}

func TestEditorsAreNamedToEachOtherByListAndNeverByAddress(t *testing.T) {
	h := newHousehold(t)
	h.member(granEmail, "gran-1", Grant)
	h.member(kidEmail, "kid-1", Grant)
	gran := h.signIn(granEmail)
	requireList(t, h.save(gran, input{ID: wish1, Kind: store.WishPersonal, Name: "grandma", Wishes: []wishJSON{}}))
	a := h.setEditors(h.owner, h.baby, momEmail, granEmail, auntEmail, kidEmail)
	baby := requireList(t, a)

	check := func(who string, cookie *http.Cookie, want *editorsJSON) {
		t.Helper()
		a := h.do(http.MethodGet, FamilyPath, cookie, "")
		if strings.Contains(a.body, "@") || strings.Contains(a.body, "mom-1") {
			t.Errorf("%s is sent an address or a generation: %s", who, a.body)
		}
		if got := h.listNamed(cookie, "Baby").Editors; (got == nil) != (want == nil) || got != nil && (!slices.Equal(got.Names, want.Names) || got.Unnamed != want.Unnamed) {
			t.Errorf("%s sees the editors as %+v, want %+v", who, got, want)
		}
	}
	all := &editorsJSON{Names: []string{"grandma", "Mom"}, Unnamed: 2}
	if strings.Contains(a.body, "@") || baby.Editors == nil || !slices.Equal(baby.Editors.Names, all.Names) || baby.Editors.Unnamed != all.Unnamed {
		t.Errorf("the answer to the Owner's change: %s", a.body)
	}
	check("the Owner", h.owner, all)
	check("Mom", h.mom, &editorsJSON{Names: []string{"grandma"}, Unnamed: 2})
	check("Aunt", h.aunt, &editorsJSON{Names: []string{"grandma", "Mom"}, Unnamed: 1})
	check("a Member who edits other lists", h.signIn(sibEmail), nil)
	if l := h.listNamed(h.mom, "Grandpa"); l.Editors != nil {
		t.Errorf("Mom sees who edits a list they don't: %+v", l.Editors)
	}
	if l := h.listNamed(h.mom, "Mom"); l.Editors != nil {
		t.Errorf("a personal list names editors: %+v", l.Editors)
	}

	saved := h.save(h.mom, again(baby))
	if requireList(t, saved); strings.Contains(saved.body, "@") || strings.Contains(saved.body, `"editors"`) {
		t.Errorf("the answer to a save: %s", saved.body)
	}

	// Two who can no longer edit, though the list still has them: one without
	// the grant, one removed and invited again.
	h.grants(granEmail, "soccer")
	if err := h.store.DeleteMember(context.Background(), kidEmail); err != nil {
		t.Fatal(err)
	}
	h.member(kidEmail, "kid-2", Grant)
	check("the Owner", h.owner, &editorsJSON{Names: []string{"Mom"}, Unnamed: 1})

	requireList(t, h.setEditors(h.owner, h.listNamed(h.owner, "Baby")))
	check("the Owner", h.owner, &editorsJSON{Names: []string{}})
	check("Mom", h.mom, nil)
}

func (s *site) candidates(owner *http.Cookie, id string) (int64, []candidateJSON) {
	s.t.Helper()
	a := s.do(http.MethodGet, EditorsPath+"?id="+id, owner, "")
	var got struct {
		Revision int64
		Members  []candidateJSON
	}
	if a.status != http.StatusOK || json.Unmarshal([]byte(a.body), &got) != nil {
		s.t.Fatalf("want the candidates: %d %s", a.status, a.body)
	}
	return got.Revision, got.Members
}

func TestTheOwnerChoosesAListsCoEditors(t *testing.T) {
	h := newHousehold(t)
	everyone := []candidateJSON{{Email: auntEmail}, {Email: kidEmail}, {Email: momEmail, Name: "Mom", Assigned: true}, {Email: sibEmail}}
	revision, got := h.candidates(h.owner, h.baby.ID)
	if revision != h.baby.Revision || !slices.Equal(got, everyone) {
		t.Fatalf("the candidates for Baby: %d %+v", revision, got)
	}
	if _, got := h.candidates(h.owner, h.grandpa.ID); slices.ContainsFunc(got, func(c candidateJSON) bool { return c.Assigned }) {
		t.Errorf("Grandpa has co-editors: %+v", got)
	}

	// The table still has the record of a Member whose removal stopped
	// part-way.
	h.store.FailCleanup(errors.New("stopped"))
	_ = h.store.DeleteMember(context.Background(), auntEmail)
	h.store.FailCleanup(nil)
	if _, got := h.candidates(h.owner, h.baby.ID); !slices.Equal(got, everyone[1:]) {
		t.Errorf("the candidates while one is being removed: %+v", got)
	}

	many := make([]string, store.MaxWishCoEditors+1)
	for i := range many {
		many[i] = momEmail
	}
	body := `{"id":"` + h.baby.ID + `","revision":2,"emails":[]}`
	for name, c := range map[string]struct {
		a      answer
		status int
		code   string
	}{
		"an unknown address":          {h.setEditors(h.owner, h.baby, momEmail, "nobody@example.test"), http.StatusBadRequest, "bad_request"},
		"a Member without the grant":  {h.setEditors(h.owner, h.baby, plainEmail), http.StatusBadRequest, "bad_request"},
		"a Member being removed":      {h.setEditors(h.owner, h.baby, auntEmail), http.StatusBadRequest, "bad_request"},
		"the Owner":                   {h.setEditors(h.owner, h.baby, ownerEmail), http.StatusBadRequest, "bad_request"},
		"more than a list may have":   {h.setEditors(h.owner, h.baby, many...), http.StatusBadRequest, "bad_request"},
		"no addresses":                {h.post(EditorsPath, h.owner, map[string]any{"id": h.baby.ID, "revision": h.baby.Revision}), http.StatusBadRequest, "bad_request"},
		"an unsaved list":             {h.setEditors(h.owner, listJSON{ID: h.baby.ID}), http.StatusBadRequest, "bad_request"},
		"an older revision":           {h.setEditors(h.owner, listJSON{ID: h.baby.ID, Revision: h.baby.Revision - 1}), http.StatusConflict, "conflict"},
		"a personal list":             {h.setEditors(h.owner, h.momsOwn, sibEmail), http.StatusNotFound, "not_found"},
		"a list that isn't there":     {h.setEditors(h.owner, listJSON{ID: wish1, Revision: 1}), http.StatusNotFound, "not_found"},
		"reading a personal list's":   {h.do(http.MethodGet, EditorsPath+"?id="+h.momsOwn.ID, h.owner, ""), http.StatusNotFound, "not_found"},
		"reading without a list":      {h.do(http.MethodGet, EditorsPath, h.owner, ""), http.StatusBadRequest, "bad_request"},
		"a Visitor":                   {h.setEditors(nil, h.baby), http.StatusUnauthorized, "signed_out"},
		"a Visitor reading":           {h.do(http.MethodGet, EditorsPath+"?id="+h.baby.ID, nil, ""), http.StatusUnauthorized, "signed_out"},
		"a Member without Wish Lists": {h.setEditors(h.signIn(plainEmail), h.baby), http.StatusForbidden, "no_access"},
		"another site":                {h.do(http.MethodPost, EditorsPath, h.owner, body, "Sec-Fetch-Site", "cross-site"), http.StatusForbidden, "cross_site"},
		"not JSON":                    {h.do(http.MethodPost, EditorsPath, h.owner, body, "Content-Type", "text/plain"), http.StatusUnsupportedMediaType, "bad_request"},
	} {
		if c.a.status != c.status || c.a.code() != c.code || strings.Contains(c.a.body, "@") {
			t.Errorf("%s: %d %s, want %d %s", name, c.a.status, c.a.body, c.status, c.code)
		}
	}
	if got := h.listNamed(h.owner, "Baby"); got.Revision != h.baby.Revision || !h.listNamed(h.mom, "Baby").Editable {
		t.Errorf("a refused change changed the list: %+v", got)
	}

	h.grants(ownerEmail, members.Grant)
	if a := h.setEditors(h.owner, h.baby); a.status != http.StatusForbidden || a.code() != "no_access" {
		t.Errorf("Lobby Admin without Wish Lists: %d %s", a.status, a.body)
	}
	h.grants(ownerEmail, Grant, members.Grant)
	h.wrap.before = func() { h.grants(ownerEmail, Grant) }
	if a := h.setEditors(h.owner, h.baby); a.status != http.StatusForbidden || a.code() != "not_editable" {
		t.Errorf("Lobby Admin taken away during the change: %d %s", a.status, a.body)
	}
	h.grants(ownerEmail, Grant, members.Grant)

	next := requireList(t, h.setEditors(h.owner, h.baby, "  "+strings.ToUpper(sibEmail)+" ", momEmail, momEmail))
	if next.Revision != h.baby.Revision+1 || len(next.Wishes) != 2 {
		t.Errorf("the list after the change: %+v", next)
	}
	if _, got := h.candidates(h.owner, h.baby.ID); len(got) != 3 || !got[1].Assigned || !got[2].Assigned || got[0].Assigned {
		t.Errorf("the candidates after the change: %+v", got)
	}
	if logged := h.log.String(); !strings.Contains(logged, "co-editors set") || strings.Contains(logged, "@") || strings.Contains(logged, h.baby.ID) {
		t.Errorf("the log: %s", logged)
	}
}

type noCoEditors struct{ store.Store }

func (noCoEditors) WishCoEditors(context.Context, string) ([]store.WishCoEditor, error) {
	return nil, errors.New("the table stopped answering")
}

func TestACoEditorIsRefusedWhileTheirAssignmentCannotBeRead(t *testing.T) {
	h := newHousehold(t)
	h.tool.Store = noCoEditors{h.wrap}
	if a := h.save(h.mom, again(h.baby)); a.status != http.StatusServiceUnavailable || a.code() != "unavailable" {
		t.Errorf("a save by Mom: %d %s", a.status, a.body)
	}
	if got := h.listNamed(h.owner, "Baby"); got.Revision != h.baby.Revision {
		t.Errorf("the save was made: %+v", got)
	}
	requireList(t, h.save(h.owner, again(h.baby)))
}
