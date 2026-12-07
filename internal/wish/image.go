package wish

import (
	"errors"
	"net/http"
	"slices"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

// setImages gives each wish in l the picture the save leaves it with, and
// makes the one lookup that may need. sent is the wishes as the page sent
// them. A create has no stored list to compare with. When the stored list is
// gone or has moved on, the store will refuse the save, so l is left alone.
// It answers false, having answered the request, when the stored list
// couldn't be read.
func (t *Tool) setImages(w http.ResponseWriter, r *http.Request, l *store.WishList, sent []wishJSON) bool {
	if !slices.ContainsFunc(l.Wishes, func(x store.Wish) bool { return x.URL != "" }) {
		return true
	}
	var stored store.WishList
	if l.Revision > 0 {
		var err error
		stored, err = t.familyList(r.Context(), l.ID)
		switch {
		case errors.Is(err, store.ErrNotFound):
			return true
		case err != nil:
			t.unavailable(w, "save", err)
			return false
		case stored.Revision != l.Revision || stored.Kind != l.Kind:
			return true
		}
	}
	removed := map[string]bool{}
	for _, x := range sent {
		removed[x.ID] = x.RemoveImage
	}
	var lookup int
	l.Wishes, lookup = images(l.Wishes, removed, stored.Wishes)
	if lookup < 0 || t.FindImage == nil {
		return true
	}
	image, err := t.FindImage(r.Context(), l.Wishes[lookup].URL)
	if err != nil {
		t.Log.Info("wish lists: image lookup", "found", false, "why", err)
		return true
	}
	t.Log.Info("wish lists: image lookup", "found", image != "")
	l.Wishes[lookup].Image = image
	return true
}

// images is the wishes of a save, each with the picture the save leaves it,
// and the index of the one wish whose picture is to be looked up, or -1.
// removed is the IDs of the wishes whose picture the editor removes, and
// stored the wishes as they were saved before.
//
//   - A wish with no link, or whose picture is removed, has none.
//   - A wish with the same link as the stored wish with its ID keeps that
//     wish's picture.
//   - The first wish with a new or changed link is looked up, and any other
//     has none, so one save makes one lookup at most.
func images(saving []store.Wish, removed map[string]bool, stored []store.Wish) ([]store.Wish, int) {
	was := make(map[string]store.Wish, len(stored))
	for _, x := range stored {
		was[x.ID] = x
	}
	out, lookup := slices.Clone(saving), -1
	for i, x := range out {
		out[i].Image = ""
		switch {
		case x.URL == "" || removed[x.ID]:
		case x.URL == was[x.ID].URL:
			out[i].Image = was[x.ID].Image
		case lookup < 0:
			lookup = i
		}
	}
	return out, lookup
}
