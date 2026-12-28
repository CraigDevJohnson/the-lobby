package wish

import (
	"cmp"
	"context"
	"errors"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

const EditorsPath = "/api/wish/editors"

// editorsJSON is a managed list's co-editors as its editors see them, less
// the one asking. Each is named by their own personal list, which the family
// sees already, and never by an address. Unnamed counts those without a list.
type editorsJSON struct {
	Names   []string `json:"names"`
	Unnamed int      `json:"unnamed,omitempty"`
}

// showEditors is l's co-editors as m sees them. lists is every list there is.
// One who can no longer edit, though l still has them, is left out.
func (t *Tool) showEditors(ctx context.Context, l store.WishList, m store.Member, lists []store.WishList) (*editorsJSON, error) {
	out := &editorsJSON{Names: []string{}}
	for _, e := range l.Editors {
		if e == store.NewWishCoEditor(m.Email, m.Generation) {
			continue
		}
		live, ok, err := t.candidate(ctx, e.Email)
		if err != nil {
			return nil, err
		}
		if !ok || live != e {
			continue
		}
		if name := personalName(lists, e); name != "" {
			out.Names = append(out.Names, name)
		} else {
			out.Unnamed++
		}
	}
	slices.SortFunc(out.Names, func(a, b string) int { return cmp.Compare(strings.ToLower(a), strings.ToLower(b)) })
	return out, nil
}

// candidate is the membership this address has now, or false when it has
// none that could be a co-editor. A ManageGrant holder edits every managed
// list already, so is never one.
func (t *Tool) candidate(ctx context.Context, email string) (store.WishCoEditor, bool, error) {
	m, err := t.Store.GetMember(ctx, email)
	if errors.Is(err, store.ErrNotFound) {
		return store.WishCoEditor{}, false, nil
	}
	return store.NewWishCoEditor(m.Email, m.Generation), slices.Contains(m.Tools, Grant) && !slices.Contains(m.Tools, ManageGrant), err
}

// personalName is the name of e's personal list, or "" when they have none.
func personalName(lists []store.WishList, e store.WishCoEditor) string {
	for _, l := range lists {
		if l.Kind == store.WishPersonal && store.NewWishCoEditor(l.Owner, l.OwnerGeneration) == e {
			return l.Name
		}
	}
	return ""
}

// managedList is the managed list with this id, among every list there is.
func (t *Tool) managedList(ctx context.Context, id string) (store.WishList, []store.WishList, error) {
	lists, err := t.Store.ListWishLists(ctx)
	if err != nil {
		return store.WishList{}, nil, err
	}
	i := slices.IndexFunc(lists, func(l store.WishList) bool { return l.ID == id && l.Kind == store.WishManaged })
	if i < 0 {
		return store.WishList{}, nil, store.ErrNotFound
	}
	return lists[i], lists, nil
}

// candidateJSON is someone the Owner may name as a co-editor. The Owner reads
// every address in Lobby Admin, so this one may carry it.
type candidateJSON struct {
	Email    string `json:"email"`
	Name     string `json:"name,omitempty"`
	Assigned bool   `json:"assigned"`
}

// GET /api/wish/editors?id=: who the Owner may name as a co-editor of one
// managed list, who is one now, and the revision to name them at.
func (t *Tool) editors(w http.ResponseWriter, r *http.Request) {
	m, ok := t.allow(w, r)
	if !ok {
		return
	}
	id := r.URL.Query().Get("id")
	if !opaqueID(id) {
		writeError(w, http.StatusBadRequest, "bad_request", "send a saved list's id")
		return
	}
	if _, ok := t.editor(w, r, m, manageLists, listRef{ID: id, Kind: store.WishManaged}); !ok {
		return
	}
	l, lists, err := t.managedList(r.Context(), id)
	if err != nil {
		t.wishReadError(w, err)
		return
	}
	members, err := t.Store.ListMembers(r.Context())
	if err != nil {
		t.wishReadError(w, err)
		return
	}
	out := struct {
		Revision int64           `json:"revision"`
		Members  []candidateJSON `json:"members"`
	}{Revision: l.Revision, Members: []candidateJSON{}}
	for _, each := range members {
		// ListMembers has Members who are being removed as well.
		e, ok, err := t.candidate(r.Context(), each.Email)
		if err != nil {
			t.wishReadError(w, err)
			return
		}
		if ok {
			out.Members = append(out.Members, candidateJSON{Email: e.Email, Name: personalName(lists, e), Assigned: slices.Contains(l.Editors, e)})
		}
	}
	slices.SortFunc(out.Members, func(a, b candidateJSON) int {
		return cmp.Or(cmp.Compare(strings.ToLower(cmp.Or(a.Name, a.Email)), strings.ToLower(cmp.Or(b.Name, b.Email))), cmp.Compare(a.Email, b.Email))
	})
	writeJSON(w, http.StatusOK, out)
}

// POST /api/wish/editors: the Owner names all of one managed list's
// co-editors, by address, at the revision read.
func (t *Tool) setEditors(w http.ResponseWriter, r *http.Request) {
	m, ok := t.change(w, r)
	if !ok {
		return
	}
	var body struct {
		ID       string    `json:"id"`
		Revision int64     `json:"revision"`
		Emails   *[]string `json:"emails"`
	}
	valid := decode(w, r, &body)
	target := listRef{ID: body.ID, Kind: store.WishManaged, Revision: body.Revision}
	if !valid || !target.saved() || body.Emails == nil {
		writeError(w, http.StatusBadRequest, "bad_request", "send a saved list and its editors' addresses")
		return
	}
	if len(*body.Emails) > store.MaxWishCoEditors {
		writeError(w, http.StatusBadRequest, "bad_request", "a list has at most "+strconv.Itoa(store.MaxWishCoEditors)+" editors")
		return
	}
	by, ok := t.editor(w, r, m, manageLists, target)
	if !ok {
		return
	}
	_, lists, err := t.managedList(r.Context(), body.ID)
	if err != nil {
		t.wishReadError(w, err)
		return
	}
	var editors []store.WishCoEditor
	for _, email := range *body.Emails {
		e, ok, err := t.candidate(r.Context(), email)
		switch {
		case err != nil:
			t.wishReadError(w, err)
			return
		case !ok:
			writeError(w, http.StatusBadRequest, "bad_request", "choose editors from the Members with Wish Lists")
			return
		}
		editors = append(editors, e)
	}
	buyer, ok := t.memberShopper(w, r, m)
	if !ok {
		return
	}
	saved, err := t.Store.SetWishCoEditors(r.Context(), by, target.list(), editors)
	switch {
	case errors.Is(err, store.ErrNotFound):
		t.wishReadError(w, err)
		return
	case err != nil:
		t.refused(w, r, by, "set co-editors", err)
		return
	}
	t.Log.Info("wish lists: co-editors set", "count", len(saved.Editors))
	out := shown(saved, m, buyer, t.now())
	if out.Editors, err = t.showEditors(r.Context(), saved, m, lists); err != nil {
		t.unavailable(w, "read co-editors", err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}
