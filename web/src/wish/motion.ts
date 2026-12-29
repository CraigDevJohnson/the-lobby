import type { Wish } from "./api";
import type { Outcome } from "./purchases";

// See route-wish.md, "Gift tags, 2026-12-27". Only the presents land on arrival.

// The house expo ease-out (--ease-out in styles.css): most of the way in the
// first fifth, so the change is felt at once and the rest is the landing.
export const EXPO_OUT = "cubic-bezier(0.16, 1, 0.3, 1)";

// A newly chosen list, or Your purchases, rises into place.
export const VIEW_MS = 320;

// Wishes kept on screen glide to their new places, and wishes the search or
// filters bring back rise in where they belong.
export const ROW_MS = 300;

export const STAMP_MS = 200;
export const SWING_MS = 300;
export const HOP_MS = 420;
export const LAND_MS = 400;
export const LAND_STEP_MS = 90;

export type Place = { left: number; top: number };

// sameOrder says whether two runs of wish ids are the same wishes in the same
// order, so a render that changed neither leaves the rows alone.
export function sameOrder(before: readonly string[], after: readonly string[]): boolean {
  return before.length === after.length && before.every((id, i) => id === after[i]);
}

// shift is how far a row has to travel back to where it was, or null when it
// moved less than the eye can see.
export function shift(before: Place, after: Place): Place | null {
  const left = before.left - after.left;
  const top = before.top - after.top;
  return Math.abs(left) > 0.5 || Math.abs(top) > 0.5 ? { left, top } : null;
}

// mayMove says whether a move would be seen and wanted: never under
// prefers-reduced-motion, in a hidden tab, or where the browser has no
// animations, where the page simply shows its new picture.
export function mayMove(el: Element): boolean {
  if (typeof el.animate !== "function") return false;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  return document.visibilityState === "visible";
}

// onScreen says whether any of a box is inside the window.
export function onScreen(box: { top: number; bottom: number }): boolean {
  return box.bottom > 0 && box.top < window.innerHeight;
}

export type RowMove = "stamp" | "swing";
export type RowOutcome = Outcome & { move?: RowMove };

function savedPurchase(saved: readonly Wish[], wishID: string) {
  return saved.find(({ id }) => id === wishID)?.purchase;
}

export function purchaseMove(wish: Wish, saved: readonly Wish[]): RowMove | undefined {
  const before = wish.purchase;
  const after = savedPurchase(saved, wish.id);
  if (!before || before.purchased || !after?.purchased) return;
  return after.yours > before.yours ? "stamp" : undefined;
}

export function holdMove(wish: Wish, saved: readonly Wish[]): RowMove | undefined {
  if (!wish.purchase || wish.purchase.holdEnds) return;
  return savedPurchase(saved, wish.id)?.holdEnds ? "swing" : undefined;
}

export type RowCue = { listKey: string; wishID: string; move: RowMove };

export function rowMove(cue: RowCue | null, listKey: string, wishID: string): RowMove | undefined {
  return cue?.listKey === listKey && cue.wishID === wishID ? cue.move : undefined;
}

export function addsWish(before: readonly { id: string }[], saved: readonly { id: string }[], wishID: string): boolean {
  const matches = (wish: { id: string }) => wish.id === wishID;
  return !before.some(matches) && saved.some(matches);
}

export function pileMove({ shown, shownBefore, added }: { shown: boolean; shownBefore: boolean; added: boolean }): "land" | "hop" | null {
  if (!shown) return null;
  if (!shownBefore) return "land";
  return added ? "hop" : null;
}
