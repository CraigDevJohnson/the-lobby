import type { Wish, WishList } from "./api";

export type PurchasedGroup = { list: WishList; wishes: Wish[] };

export function isOwnPersonalList(list: WishList): boolean {
  return list.kind === "personal" && list.editable;
}

// Whether a shopper has a purchase to mark, change or undo on this wish: units
// left to buy, or some of their own. Otherwise the wish offers no control.
export function canChangePurchase({ purchase, quantity = 1 }: Wish): boolean {
  if (!purchase) return false;
  return purchase.yours > 0 || purchase.total < quantity;
}

export function sortLists(lists: readonly WishList[]): WishList[] {
  return [...lists].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export function yourPurchases(lists: readonly WishList[]): PurchasedGroup[] {
  return sortLists(lists)
    .filter((list) => !isOwnPersonalList(list))
    .map((list) => ({ list, wishes: list.wishes.filter((wish) => (wish.purchase?.yours ?? 0) > 0) }))
    .filter((group) => group.wishes.length > 0);
}
