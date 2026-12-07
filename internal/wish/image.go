package wish

import (
	"context"
	"errors"
	"slices"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

// DynamoDB holds a list in one item of at most 400 KB. A wish's link and its
// picture's address share the bytes a link alone may take, so the largest
// list still fits (the store's TestAFullListFitsInOneItem).
const maxLinkAndImage = maxLink

var errNoRoom = errors.New("no room for the picture's address")

func (t *Tool) setImages(ctx context.Context, l *store.WishList, sent []wishJSON) error {
	if !slices.ContainsFunc(l.Wishes, func(x store.Wish) bool { return x.URL != "" }) {
		return nil
	}
	var stored store.WishList
	if l.Revision > 0 {
		var err error
		stored, err = t.familyList(ctx, l.ID)
		storeWillRefuse := errors.Is(err, store.ErrNotFound) ||
			(err == nil && (stored.Revision != l.Revision || stored.Kind != l.Kind))
		if storeWillRefuse {
			return nil
		}
		if err != nil {
			return err
		}
	}
	removed := map[string]bool{}
	for _, x := range sent {
		removed[x.ID] = x.RemoveImage
	}
	var firstNewLink *store.Wish
	l.Wishes, firstNewLink = keepImages(l.Wishes, removed, stored.Wishes)
	if firstNewLink == nil || t.FindImage == nil {
		return nil
	}
	image, err := t.FindImage(ctx, firstNewLink.URL)
	if err == nil && len(firstNewLink.URL)+len(image) > maxLinkAndImage {
		err = errNoRoom
	}
	if err != nil {
		t.Log.Info("wish lists: image lookup", "found", false, "why", err)
		return nil
	}
	t.Log.Info("wish lists: image lookup", "found", image != "")
	firstNewLink.Image = image
	return nil
}

func keepImages(saving []store.Wish, removed map[string]bool, stored []store.Wish) (kept []store.Wish, firstNewLink *store.Wish) {
	was := make(map[string]store.Wish, len(stored))
	for _, x := range stored {
		was[x.ID] = x
	}
	kept = slices.Clone(saving)
	for i, x := range kept {
		kept[i].Image = ""
		switch {
		case x.URL == "" || removed[x.ID]:
		case x.URL == was[x.ID].URL:
			kept[i].Image = was[x.ID].Image
		case firstNewLink == nil:
			firstNewLink = &kept[i]
		}
	}
	return kept, firstNewLink
}
