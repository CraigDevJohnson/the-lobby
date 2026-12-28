package wish

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

const MovePath = "/api/wish/move"

type listRef struct {
	ID       string `json:"id"`
	Kind     string `json:"kind"`
	Revision int64  `json:"revision"`
}

func (l listRef) saved() bool {
	return opaqueID(l.ID) && kind(l.Kind) && l.Revision >= 1 && l.Revision < maxRevision
}

func (l listRef) sameList(other listRef) bool {
	return l.ID == other.ID || l.Kind == store.WishPersonal && other.Kind == store.WishPersonal
}

func (l listRef) list() store.WishList {
	return store.WishList{ID: l.ID, Kind: l.Kind, Revision: l.Revision}
}

type movedJSON struct {
	Source      listJSON `json:"source"`
	Destination listJSON `json:"destination"`
}

func (t *Tool) move(w http.ResponseWriter, r *http.Request) {
	m, ok := t.change(w, r)
	if !ok {
		return
	}
	var body struct {
		Source      listRef `json:"source"`
		Destination listRef `json:"destination"`
		WishID      string  `json:"wish_id"`
	}
	if !decode(w, r, &body) || !body.Source.saved() || !body.Destination.saved() || !opaqueID(body.WishID) {
		writeError(w, http.StatusBadRequest, "bad_request", "send two saved lists and a wish")
		return
	}
	from, to := body.Source, body.Destination
	if from.sameList(to) {
		writeError(w, http.StatusBadRequest, "bad_request", "choose two different lists")
		return
	}
	by, ok := t.editor(w, r, m, editLists, from, to)
	if !ok {
		return
	}
	buyer, ok := t.memberShopper(w, r, m)
	if !ok {
		return
	}
	source, destination, err := t.Store.MoveWish(r.Context(), by, from.list(), to.list(), body.WishID)
	switch {
	case errors.Is(err, store.ErrListFull):
		writeError(w, http.StatusConflict, "list_full", "That list holds at most "+strconv.Itoa(maxWishes)+" wishes. Make room before moving a wish there.")
		return
	case errors.Is(err, store.ErrWishOnList):
		writeError(w, http.StatusConflict, "wish_on_list", "That list already holds this wish.")
		return
	case err != nil:
		t.refused(w, r, by, "move wish", err)
		return
	}
	t.Log.Info("wish lists: wish moved", "from", source.Kind, "to", destination.Kind)
	now := t.now()
	writeJSON(w, http.StatusOK, movedJSON{shown(source, m, buyer, now), shown(destination, m, buyer, now)})
}
