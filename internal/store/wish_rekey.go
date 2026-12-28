package store

import (
	"maps"
	"slices"
)

// Moved counts what went from old buyer keys to new ones.
type Moved struct {
	Units int
	Holds int
}

// WishRekey counts what RekeyWishLists saw and moved, or would move when
// write is false. It carries counts only, never an address, a key, a list's
// name or an ID.
type WishRekey struct {
	ListsRead    int
	ListsChanged int
	UnitsMoved   int
	HoldsMoved   int
	UnknownUnits int
	UnknownHolds int
}

// Adopt is l with what old has of one wish under key instead: their units
// added together, and the later end of their holds. l's own maps stay as they
// were.
func (l WishList) Adopt(wishID, old, key string) (WishList, Moved) {
	var moved Moved
	if old == "" || key == "" || old == key {
		return l, moved
	}
	if n := l.Purchases[wishID][old]; n > 0 {
		l.Purchases = rekey(l.Purchases, wishID, old, key, l.Purchases[wishID][key]+n)
		moved.Units = n
	}
	if until, ok := l.Holds[wishID][old]; ok {
		l.Holds = rekey(l.Holds, wishID, old, key, max(l.Holds[wishID][key], until))
		moved.Holds = 1
	}
	if moved != (Moved{}) {
		l.PurchaseRevision++
	}
	return l, moved
}

func (l WishList) adoptAll(keys map[string]string) (WishList, Moved) {
	rev := l.PurchaseRevision
	var sum, moved Moved
	ids := slices.AppendSeq(slices.Collect(maps.Keys(l.Purchases)), maps.Keys(l.Holds))
	slices.Sort(ids)
	ids = slices.Compact(ids)
	for _, id := range ids {
		for _, old := range slices.Sorted(maps.Keys(keys)) {
			l, moved = l.Adopt(id, old, keys[old])
			sum.Units, sum.Holds = sum.Units+moved.Units, sum.Holds+moved.Holds
		}
	}
	if sum != (Moved{}) {
		l.PurchaseRevision = rev + 1
	}
	return l, sum
}

func (l WishList) unknownKeys(known map[string]bool) Moved {
	var out Moved
	for _, marks := range l.Purchases {
		for buyer, n := range marks {
			if !known[buyer] {
				out.Units += n
			}
		}
	}
	for _, holds := range l.Holds {
		for buyer := range holds {
			if !known[buyer] {
				out.Holds++
			}
		}
	}
	return out
}

func cleanRekeyKeys(keys map[string]string) (map[string]string, map[string]bool) {
	clean := make(map[string]string, len(keys))
	known := make(map[string]bool, len(keys))
	for old, key := range keys {
		if old == "" || key == "" {
			continue
		}
		known[key] = true
		if old != key {
			clean[old] = key
		}
	}
	return clean, known
}

func rekey[N int | int64](all map[string]map[string]N, wishID, old, key string, n N) map[string]map[string]N {
	all, marks := maps.Clone(all), maps.Clone(all[wishID])
	delete(marks, old)
	marks[key] = n
	all[wishID] = marks
	return all
}
