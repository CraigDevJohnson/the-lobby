package store

import (
	"fmt"
	"slices"
	"strings"
)

// MaxWishCoEditors is the most co-editors a managed list has.
const MaxWishCoEditors = 10

// WishCoEditor is a membership that edits one managed list without Lobby
// Admin's grant (ADR 0019). Generation ties it to one invitation of the
// address, so a Member removed and invited again is not a co-editor.
type WishCoEditor struct {
	Email      string
	Generation string
}

func NewWishCoEditor(email, generation string) WishCoEditor {
	return WishCoEditor{Email: NormalizeEmail(email), Generation: generation}
}

// member is how the table keeps c: generation first, as in personalWishKey,
// since a generation never holds "#".
func (c WishCoEditor) member() string { return c.Generation + "#" + c.Email }

func coEditorFrom(member string) WishCoEditor {
	generation, email, _ := strings.Cut(member, "#")
	return WishCoEditor{Email: email, Generation: generation}
}

// coEditorSet is editors once each and in one order, since the table's set
// has none, so that two sets compare equal when they hold the same.
func coEditorSet(editors []WishCoEditor) []WishCoEditor {
	var set []WishCoEditor
	for _, e := range editors {
		set = append(set, NewWishCoEditor(e.Email, e.Generation))
	}
	slices.SortFunc(set, func(a, b WishCoEditor) int { return strings.Compare(a.member(), b.member()) })
	return slices.Compact(set)
}

func (by WishEditor) coEditor() WishCoEditor { return NewWishCoEditor(by.Email, by.Generation) }

func setCoEditors(by WishEditor, target WishList, editors []WishCoEditor) (wishChange, error) {
	next := coEditorSet(editors)
	switch {
	case target.Kind != WishManaged:
		return wishChange{}, fmt.Errorf("co-editors of a %q list: %w", target.Kind, ErrNotFound)
	case len(by.CoEdits) > 0:
		return wishChange{}, ErrAccessChanged
	case len(next) > MaxWishCoEditors:
		return wishChange{}, fmt.Errorf("%d co-editors, more than %d", len(next), MaxWishCoEditors)
	}
	return wishEdit(by, target, func(stored WishList) (WishList, error) {
		switch {
		case stored.ID == "" || stored.ID != target.ID:
			return WishList{}, ErrNotFound
		case slices.Equal(stored.Editors, next):
			return stored, nil
		case stored.Revision != target.Revision:
			return WishList{}, ErrConflict
		}
		stored.Editors = next
		stored.Revision++
		return stored, nil
	})
}
