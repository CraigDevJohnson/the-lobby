import assert from "node:assert/strict";
import test from "node:test";
import type { Purchase, Wish } from "./api.ts";
import { addsWish, holdMove, pileMove, purchaseMove, rowMove, sameOrder, shift, type RowCue } from "./motion.ts";

test("rows stay still when the same wishes show in the same order", () => {
  assert.equal(sameOrder(["kite", "ball"], ["kite", "ball"]), true);
  assert.equal(sameOrder([], []), true);
});

test("rows move when a search, filter, sort or saved move changes the wishes shown or their order", () => {
  // Sorted or moved.
  assert.equal(sameOrder(["kite", "ball"], ["ball", "kite"]), false);
  // Searched down, or cleared back.
  assert.equal(sameOrder(["kite", "ball", "yo-yo"], ["kite", "yo-yo"]), false);
  assert.equal(sameOrder(["kite"], ["kite", "ball"]), false);
  // The same count of different wishes.
  assert.equal(sameOrder(["kite", "ball"], ["kite", "yo-yo"]), false);
});

test("a row travels back to where it stood, measured from where it lands", () => {
  assert.deepEqual(shift({ left: 0, top: 240 }, { left: 0, top: 80 }), { left: 0, top: 160 });
  assert.deepEqual(shift({ left: 0, top: 0 }, { left: 0, top: 96 }), { left: 0, top: -96 });
  assert.deepEqual(shift({ left: 12, top: 0 }, { left: 0, top: 0 }), { left: 12, top: 0 });
});

test("a row that moved less than the eye can see stays put", () => {
  assert.equal(shift({ left: 0, top: 80.3 }, { left: 0, top: 80 }), null);
  assert.equal(shift({ left: 0.4, top: 0 }, { left: 0, top: 0 }), null);
});

const tomorrow = new Date("2026-12-30T10:00:00Z");
const kite = (purchase?: Purchase, quantity = 1): Wish => ({ id: "kite", title: "Kite", quantity, purchase });
const none: Purchase = { purchased: false, total: 0, yours: 0 };

test("the stamp comes down when the reader's own mark fills the quantity", () => {
  assert.equal(purchaseMove(kite(none), [kite({ purchased: true, total: 1, yours: 1 })]), "stamp");
  const twoOfThree: Purchase = { purchased: false, total: 2, yours: 0 };
  assert.equal(purchaseMove(kite(twoOfThree, 3), [kite({ purchased: true, total: 3, yours: 1 }, 3)]), "stamp", "last unit with two bought by others");
  const oneOfThree: Purchase = { purchased: false, total: 1, yours: 1 };
  assert.equal(purchaseMove(kite(oneOfThree, 3), [kite({ purchased: true, total: 3, yours: 3 }, 3)]), "stamp", "raising the shopper's own count");
});

test("the stamp stays still for anything but the reader's own mark filling the quantity", () => {
  const bought: Purchase = { purchased: true, total: 1, yours: 1 };
  assert.equal(purchaseMove(kite(bought), [kite(none)]), undefined, "undo");
  assert.equal(purchaseMove(kite(none, 3), [kite({ purchased: false, total: 2, yours: 2 }, 3)]), undefined, "partial count");
  assert.equal(purchaseMove(kite({ purchased: true, total: 3, yours: 1 }, 3), [kite({ purchased: true, total: 3, yours: 2 }, 3)]), undefined, "already stamped");
  assert.equal(purchaseMove(kite({ purchased: false, total: 2, yours: 2 }, 3), [kite({ purchased: true, total: 3, yours: 1 }, 3)]), undefined, "another shopper filled the quantity");
});

test("a mark never moves for another wish, a wish that has gone, or a list that hides marks", () => {
  const ball: Wish = { id: "ball", title: "Ball", purchase: { purchased: true, total: 1, yours: 1 } };
  assert.equal(purchaseMove(kite(none), [kite(none), ball]), undefined);
  assert.equal(purchaseMove(kite(none), []), undefined);
  assert.equal(purchaseMove(kite(none), [kite()]), undefined);
  assert.equal(holdMove(kite(none), [kite()]), undefined);
  assert.equal(purchaseMove(kite(), [kite({ purchased: true, yours: 1, total: 1 })]), undefined);
  assert.equal(holdMove(kite(), [kite({ ...none, held: 1, holdEnds: tomorrow })]), undefined);
});

test("the held tag swings in for a hold the reader did not have", () => {
  const held: Purchase = { purchased: false, total: 0, yours: 0, held: 1, holdEnds: tomorrow };
  assert.equal(holdMove(kite(none), [kite(held)]), "swing");
  assert.equal(holdMove(kite({ ...none, held: 1 }, 3), [kite({ ...none, held: 2, holdEnds: tomorrow }, 3)]), "swing", "one unit already held by another shopper");
});

test("the held tag stays still for a release, a hold already there, or another shopper's hold", () => {
  const held: Purchase = { purchased: false, total: 0, yours: 0, held: 1, holdEnds: tomorrow };
  assert.equal(holdMove(kite(held), [kite(none)]), undefined);
  assert.equal(holdMove(kite(held), [kite(held)]), undefined);
  assert.equal(holdMove(kite(none), [kite({ ...none, held: 1 })]), undefined);
});

test("a cue plays only on the matching row of the matching list", () => {
  const cue: RowCue = { listKey: "list-a", wishID: "kite", move: "stamp" };
  assert.equal(rowMove(cue, "list-a", "kite"), "stamp");
  assert.equal(rowMove(cue, "list-b", "kite"), undefined);
  assert.equal(rowMove(cue, "list-a", "ball"), undefined);
  assert.equal(rowMove(null, "list-a", "kite"), undefined);
});

test("only a save that puts a wish on its list counts as a new wish", () => {
  assert.equal(addsWish([{ id: "ball" }], [{ id: "ball" }, { id: "kite" }], "kite"), true);
  assert.equal(addsWish([{ id: "kite" }], [{ id: "kite" }], "kite"), false, "editing an existing wish");
  assert.equal(addsWish([], [{ id: "ball" }], "kite"), false);
});

test("the presents land the first time a list shows, then hop only for a new wish", () => {
  assert.equal(pileMove({ shown: false, shownBefore: false, added: false }), null, "checking access");
  assert.equal(pileMove({ shown: true, shownBefore: false, added: false }), "land");
  assert.equal(pileMove({ shown: true, shownBefore: true, added: false }), null, "showing another list or refreshing");
  assert.equal(pileMove({ shown: true, shownBefore: true, added: true }), "hop");
  assert.equal(pileMove({ shown: false, shownBefore: true, added: true }), null);
});
