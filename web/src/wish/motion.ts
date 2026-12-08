// How the family board moves (route-wish.md, "Browse and edit"). Every move
// answers something the Member did: a name chosen, a search typed, a filter
// or sort picked, a wish moved. Nothing plays on arrival or at rest, and with
// every move switched off the board is still right.

// The house expo ease-out (--ease-out in styles.css): most of the way in the
// first fifth, so the change is felt at once and the rest is the landing.
export const EXPO_OUT = "cubic-bezier(0.16, 1, 0.3, 1)";

// A newly chosen list, or Your purchases, rises into place.
export const VIEW_MS = 320;

// Wishes kept on screen glide to their new places, and wishes the search or
// filters bring back rise in where they belong.
export const ROW_MS = 300;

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
