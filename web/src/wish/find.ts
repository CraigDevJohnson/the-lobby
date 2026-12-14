import { isBudget, type Wish, type WishList } from "./api.ts";
import { budgetNames, choices, hasPurchaseInfo, matchesWish, type Choice, type WishFilters } from "./browse.ts";
import { isOwnPersonalList, sortLists } from "./purchases.ts";

export type FindTag = "budget" | "occasion";
export const findTags: readonly FindTag[] = ["budget", "occasion"];
export type GiftSearch = WishFilters<FindTag>;
export const defaultGiftSearch: GiftSearch = { purchase: "available", query: "", filters: {} };

export type FoundGroup = { list: WishList; wishes: Wish[] };

export function findGifts(lists: readonly WishList[], wanted: GiftSearch): { shoppable: Wish[]; groups: FoundGroup[] } {
  const matches = matchesWish(wanted);
  const shopping = sortLists(lists)
    .filter((list) => !isOwnPersonalList(list))
    .map((list) => ({ list, wishes: list.wishes.filter(hasPurchaseInfo) }));
  return {
    shoppable: shopping.flatMap(({ wishes }) => wishes),
    groups: shopping.map(({ list, wishes }) => ({ list, wishes: wishes.filter(matches) })).filter(({ wishes }) => wishes.length > 0),
  };
}

export function findChoices(wishes: Wish[], tag: FindTag, chosen?: string): Choice[] {
  const offered = choices(wishes, tag);
  if (chosen === undefined || offered.some(({ value }) => value === chosen)) return offered;
  return [...offered, { value: chosen, label: tag === "budget" && isBudget(chosen) ? budgetNames[chosen] : chosen }];
}
