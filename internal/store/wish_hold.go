package store

import (
	"cmp"
	"maps"
	"slices"
	"strings"
	"time"
)

// clock is when a request was made, in Unix seconds: t, or the clock when a
// caller left it zero.
func clock(t time.Time) int64 {
	if t.IsZero() {
		t = time.Now()
	}
	return t.Unix()
}

// ActiveHolds is the holds that keep a unit of the wish at now, the earliest
// first. A hold ends at its time, so one that ends at now keeps nothing. A
// hold counts only while the wish has units to keep: when its purchases and
// the earlier holds already fill the quantity the wish asks for now, which an
// editor may have lowered, the later holds keep nothing, and they count again
// if the quantity rises before they end.
func (l WishList) ActiveHolds(wishID string, now time.Time) []Hold {
	i := wishAt(l.Wishes, wishID)
	if i < 0 {
		return nil
	}
	return l.activeHolds(i, clock(now))
}

func (l WishList) activeHolds(i int, now int64) []Hold {
	w := l.Wishes[i]
	var live []Hold
	for buyer, until := range l.Holds[w.ID] {
		if until > now {
			live = append(live, Hold{Buyer: buyer, Until: until})
		}
	}
	slices.SortFunc(live, func(a, b Hold) int {
		return cmp.Or(cmp.Compare(a.Until, b.Until), strings.Compare(a.Buyer, b.Buyer))
	})
	room := w.Wanted()
	for _, n := range l.Purchases[w.ID] {
		room -= n
	}
	return live[:max(0, min(len(live), room))]
}

// endHold takes one buyer's hold off a wish, and the wish's entry with its
// last hold.
func (l WishList) endHold(wishID, buyer string) {
	delete(l.Holds[wishID], buyer)
	if len(l.Holds[wishID]) == 0 {
		delete(l.Holds, wishID)
	}
}

// dropEndedHolds takes the holds that have ended by now off every wish, so a
// write that changes holds also cleans up after the ones that ran out.
func (l WishList) dropEndedHolds(now int64) {
	for id, holds := range l.Holds {
		maps.DeleteFunc(holds, func(_ string, until int64) bool { return until <= now })
		if len(holds) == 0 {
			delete(l.Holds, id)
		}
	}
}

func (l WishList) held(h WishHold) (WishList, error) {
	i := wishAt(l.Wishes, h.WishID)
	switch {
	case i < 0:
		return WishList{}, ErrNotFound
	case h.Buyer == "":
		return WishList{}, ErrWishNotBuyer
	}
	rev := l.PurchaseRevision
	l, _ = l.Adopt(h.WishID, h.Old, h.Buyer)
	now := clock(h.Now)
	active := l.activeHolds(i, now)
	if slices.ContainsFunc(active, func(a Hold) bool { return a.Buyer == h.Buyer }) {
		return l, nil
	}
	room := l.Wishes[i].Wanted()
	for _, n := range l.Purchases[h.WishID] {
		room -= n
	}
	switch {
	case room < 1:
		return WishList{}, ErrWishPurchased
	case room-len(active) < 1:
		return WishList{}, ErrWishHeld
	}
	l.dropEndedHolds(now)
	if l.Holds == nil {
		l.Holds = map[string]map[string]int64{}
	}
	if l.Holds[h.WishID] == nil {
		l.Holds[h.WishID] = map[string]int64{}
	}
	l.Holds[h.WishID][h.Buyer] = now + int64(WishHoldFor/time.Second)
	l.PurchaseRevision = rev + 1
	return l, nil
}

func (l WishList) released(h WishHold) (WishList, error) {
	switch {
	case wishAt(l.Wishes, h.WishID) < 0:
		return WishList{}, ErrNotFound
	case h.Buyer == "":
		return WishList{}, ErrWishNotBuyer
	}
	rev := l.PurchaseRevision
	l, _ = l.Adopt(h.WishID, h.Old, h.Buyer)
	if _, ok := l.Holds[h.WishID][h.Buyer]; !ok {
		return l, nil
	}
	l.endHold(h.WishID, h.Buyer)
	l.dropEndedHolds(clock(h.Now))
	l.PurchaseRevision = rev + 1
	return l, nil
}

// holdChange is a shopper's change to their holds on target's wishes. A
// hold is a shopper's own, so a personal list's recipient makes none.
func holdChange(target WishList, shopper WishEditor, h WishHold, apply func(WishList, WishHold) (WishList, error)) (wishChange, error) {
	key, err := wishKey(target.Kind, target.ID, target.Owner, target.OwnerGeneration)
	if err != nil {
		return wishChange{}, err
	}
	if target.Kind == WishPersonal && NormalizeEmail(shopper.Email) == NormalizeEmail(target.Owner) {
		return wishChange{}, ErrAccessChanged
	}
	fences := append([]wishFence{{shopper, ErrAccessChanged}}, target.recipient(false)...)
	return wishChange{[]string{key}, fences, changeOneList(func(stored WishList) (WishList, error) {
		if stored.ID != target.ID {
			return WishList{}, ErrNotFound
		}
		next, err := apply(stored, h)
		switch {
		case err != nil:
			return WishList{}, err
		case stored.changed(next) && stored.Revision != target.Revision:
			return WishList{}, ErrConflict
		}
		return next, nil
	})}, nil
}
