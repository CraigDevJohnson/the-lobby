import assert from "node:assert/strict";
import test from "node:test";
import { sameOrder, shift } from "./motion.ts";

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
