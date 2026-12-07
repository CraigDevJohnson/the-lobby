import type { Wish, WishList } from "./api";

export type PurchasedGroup = { list: WishList; wishes: Wish[] };

export function isOwnPersonalList(list: WishList): boolean {
  return list.kind === "personal" && list.editable;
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
