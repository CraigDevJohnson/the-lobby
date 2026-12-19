import type { HoldAction, Problem, PurchaseChange, Wish, WishList } from "./api";

export type Outcome = { ok: boolean; message: string };

const heldProblem = "Other shoppers are holding the remaining units for now. Try again after their holds end.";

const purchaseProblems: Record<string, string> = {
  already_purchased: "Someone already marked this wish purchased.",
  held: heldProblem,
  not_buyer: "Only the shopper who marked this wish can undo it.",
  not_shopper: "Purchase marks are hidden on your own list.",
  not_found: "This wish is no longer on the list.",
  conflict: "The list changed before we could save that. Try again.",
};

const countProblems: Record<string, string> = {
  already_purchased: "Other shoppers already marked some of these. Check how many are left, then try again.",
  held: heldProblem,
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

const holdProblems: Record<string, string> = {
  already_purchased: "Every unit of this wish is already marked purchased.",
  held: heldProblem,
  not_shopper: "Holds are hidden on your own list.",
  not_found: "This wish is no longer on the list.",
  conflict: "The list changed before we could save that. Try again.",
};

export function holdOutcome(wish: Wish, action: HoldAction, problem: Problem | null): Outcome {
  if (problem) return { ok: false, message: holdProblems[problem.code] ?? "We couldn’t save that. Check the wish, then try again." };
  return {
    ok: true,
    message: action === "reserve" ? `Holding one of ${wish.title} for you for 24 hours.` : `Released your hold on ${wish.title}.`,
  };
}

// When a hold ends, as the reader's own clock reads it.
export function holdEnd(ends: Date, timeZone?: string): string {
  return ends.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone });
}

export type PurchasedGroup = { list: WishList; wishes: Wish[] };

export function isOwnPersonalList(list: WishList): boolean {
  return list.kind === "personal" && list.editable;
}

// How many units the shopper could still mark purchased: those neither bought
// nor held by another shopper, the one their own hold keeps among them.
export function unitsLeft({ purchase, quantity = 1 }: Wish): number {
  if (!purchase) return 0;
  const others = (purchase.held ?? 0) - (purchase.holdEnds ? 1 : 0);
  return Math.max(0, quantity - purchase.total - others);
}

// Whether a shopper can hold a unit of a wish: one is neither bought nor held,
// and they hold none.
export function canHold(wish: Wish): boolean {
  const { purchase, quantity = 1 } = wish;
  return purchase !== undefined && !purchase.holdEnds && purchase.total + (purchase.held ?? 0) < quantity;
}

// Whether a shopper has a purchase or a hold to mark, change, undo or release
// on this wish: units left to buy, or some of their own, or one held for
// them. Otherwise the wish offers no control.
export function canChangePurchase(wish: Wish): boolean {
  const { purchase } = wish;
  if (!purchase) return false;
  return purchase.yours > 0 || purchase.holdEnds !== undefined || unitsLeft(wish) > 0;
}

export function sortLists(lists: readonly WishList[]): WishList[] {
  return [...lists].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export function yourPurchases(lists: readonly WishList[]): PurchasedGroup[] {
  return sortLists(lists)
    .filter((list) => !isOwnPersonalList(list))
    .map((list) => ({ list, wishes: list.wishes.filter(({ purchase }) => (purchase?.yours ?? 0) > 0 || purchase?.holdEnds !== undefined) }))
    .filter((group) => group.wishes.length > 0);
}
