import type { Problem, PurchaseChange, Wish, WishList } from "./api";

export type Outcome = { ok: boolean; message: string };

const purchaseProblems: Record<string, string> = {
  already_purchased: "Someone already marked this wish purchased.",
  not_buyer: "Only the shopper who marked this wish can undo it.",
  not_shopper: "Purchase marks are hidden on your own list.",
  not_found: "This wish is no longer on the list.",
  conflict: "The list changed before we could save that. Try again.",
};

const countProblems: Record<string, string> = {
  already_purchased: "Other shoppers already marked some of these. Check how many are left, then try again.",
  not_buyer: "Only the shoppers who marked these can undo them.",
};

export function purchaseOutcome(wish: Wish, change: PurchaseChange, problem: Problem | null): Outcome {
  if (problem) {
    const message = ((wish.quantity ?? 1) > 1 && countProblems[problem.code]) || purchaseProblems[problem.code];
    return { ok: false, message: message ?? "We couldn’t save that. Check the wish, then try again." };
  }
  if ("purchased" in change) {
    return { ok: true, message: change.purchased ? `Marked ${wish.title} purchased.` : `${wish.title} is no longer marked purchased.` };
  }
  return {
    ok: true,
    message: change.quantity > 0 ? `You marked ${change.quantity} purchased for ${wish.title}.` : `You no longer have ${wish.title} marked purchased.`,
  };
}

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
