import assert from "node:assert/strict";
import test from "node:test";
import type { Purchase, Wish, WishList } from "./api.ts";
import { canChangePurchase, canHold, holdEnd, holdOutcome, purchaseOutcome, unitsLeft, yourPurchases } from "./purchases.ts";

const mark = (yours: number, total = yours, purchased = total >= 1): Purchase => ({ purchased, total, yours });
const wish = (title: string, extras: Partial<Wish> = {}): Wish => ({ id: title.padEnd(32, "0"), title, ...extras });
const list = (id: string, name: string, wishes: Wish[], extras: Partial<WishList> = {}): WishList => ({
  id: id.padEnd(32, "0"),
  kind: "personal",
  name,
  notes: "",
  links: [],
  revision: 1,
  editable: false,
  wishes,
  received: [],
  ...extras,
});
const summary = (lists: WishList[]) =>
  yourPurchases(lists).map((group) => `${group.list.name}: ${group.wishes.map((item) => item.title).join(" ")}`);

test("marks on several family lists are grouped by list name, then list ID, in saved wish order", () => {
  const lists = [
    list("c", "Sam", [wish("kite", { purchase: mark(1) }), wish("book", { purchase: mark(1) })]),
    list("b", "Alex", [wish("puzzle", { quantity: 3, purchase: mark(1, 2, false) })], { kind: "managed" }),
    list("a", "Sam", [wish("scarf", { purchase: mark(1) })]),
  ];
  assert.deepEqual(summary(lists), ["Alex: puzzle", "Sam: scarf", "Sam: kite book"]);
});

test("wishes with zero by the reader or no purchase state stay out, while partial and full multi-quantity marks stay in", () => {
  const lists = [
    list("a", "Alex", [
      wish("open", { purchase: mark(0, 0, false) }),
      wish("theirs", { purchase: mark(0, 1, true) }),
      wish("partial-theirs", { quantity: 3, purchase: mark(0, 2, false) }),
      wish("unmarked"),
      wish("partial-mine", { quantity: 3, purchase: mark(1, 2, false) }),
      wish("full-mine", { quantity: 3, purchase: mark(2, 3, true) }),
    ]),
    list("b", "Sam", [wish("open", { purchase: mark(0, 0, false) }), wish("theirs", { purchase: mark(0, 1, true) })]),
  ];
  assert.deepEqual(summary(lists), ["Alex: partial-mine full-mine"]);
});

test("the reader's own personal list stays out even when a wish on it says yours", () => {
  const lists = [
    list("a", "Me", [wish("gift", { purchase: mark(1) })], { kind: "personal", editable: true }),
    list("b", "Sam", [wish("kite", { purchase: mark(1) })]),
  ];
  assert.deepEqual(summary(lists), ["Sam: kite"]);
});

test("a managed list the reader edits still shows the reader's marks", () => {
  const lists = [list("a", "Grandpa", [wish("tie", { purchase: mark(1) })], { kind: "managed", editable: true })];
  assert.deepEqual(summary(lists), ["Grandpa: tie"]);
});

test("a purchased wish keeps its title, link, notes, quantity, purchase counts, and every tag", () => {
  const marked = wish("socks", {
    url: "https://example.com/socks",
    notes: "Wool blend",
    occasion: "Birthday",
    priority: "high",
    category: "Apparel",
    budget: "25-49",
    quantity: 3,
    purchase: mark(2, 3, true),
  });
  const [group] = yourPurchases([list("a", "Sam", [marked])]);
  assert.deepEqual(group?.wishes, [marked]);
});

test("no groups appear when the reader has marked nothing", () => {
  const lists = [
    list("a", "Me", [wish("gift")], { editable: true }),
    list("b", "Sam", [wish("kite", { purchase: mark(0, 0, false) }), wish("book", { purchase: mark(0, 1, true) })]),
    list("c", "Alex", []),
  ];
  assert.deepEqual(yourPurchases(lists), []);
  assert.deepEqual(yourPurchases([]), []);
});

test("a shopper can change a purchase while units are left to buy or some are theirs", () => {
  const can = (extras: Partial<Wish>) => canChangePurchase(wish("kite", extras));
  assert.equal(can({}), false, "no purchase state: the recipient or nothing to shop");
  assert.equal(can({ purchase: mark(0, 0, false) }), true, "nothing marked yet");
  assert.equal(can({ purchase: mark(0, 1) }), false, "someone else bought the only one");
  assert.equal(can({ purchase: mark(1) }), true, "yours to undo");
  assert.equal(can({ quantity: 3, purchase: mark(0, 3) }), false, "others bought all three");
  assert.equal(can({ quantity: 3, purchase: mark(0, 1, false) }), true, "two left");
  assert.equal(can({ quantity: 3, purchase: mark(1, 3) }), true, "full, and one of them yours");
  assert.equal(can({ quantity: 2, purchase: mark(0, 3) }), false, "quantity lowered below what others bought");
});

test("a count of a wish reads as how many the shopper marked, for that wish", () => {
  const kites = wish("A kite", { quantity: 3 });
  assert.deepEqual(purchaseOutcome(kites, { quantity: 2 }, null), { ok: true, message: "You marked 2 purchased for A kite." });
  assert.deepEqual(purchaseOutcome(kites, { quantity: 0 }, null), { ok: true, message: "You no longer have A kite marked purchased." });
  assert.deepEqual(purchaseOutcome(wish("A ball"), { purchased: true }, null), { ok: true, message: "Marked A ball purchased." });
  assert.deepEqual(purchaseOutcome(wish("A ball"), { purchased: false }, null), { ok: true, message: "A ball is no longer marked purchased." });
});

test("a refused purchase says why, in words for a count when the wish asks for several", () => {
  const taken = { kind: "problem", code: "already_purchased", message: "" } as const;
  assert.equal(purchaseOutcome(wish("A ball"), { purchased: true }, taken).message, "Someone already marked this wish purchased.");
  assert.equal(purchaseOutcome(wish("A kite", { quantity: 3 }), { quantity: 2 }, taken).message, "Other shoppers already marked some of these. Check how many are left, then try again.");
  const odd = { kind: "problem", code: "teapot", message: "" } as const;
  assert.deepEqual(purchaseOutcome(wish("A ball"), { purchased: true }, odd), { ok: false, message: "We couldn’t save that. Check the wish, then try again." });
});

const ends = new Date("2026-12-11T09:00:00Z");
const held = (n: number, total = 0, yours = 0, holdEnds?: Date): Purchase => ({ purchased: false, total, yours, held: n, ...(holdEnds && { holdEnds }) });

test("units on hold are not left to buy, except the one that is the reader's own", () => {
  const left = (extras: Partial<Wish>) => unitsLeft(wish("kite", extras));
  assert.equal(left({}), 0, "no purchase state");
  assert.equal(left({ purchase: mark(0, 0, false) }), 1);
  assert.equal(left({ purchase: held(1) }), 0, "the only one is held by someone");
  assert.equal(left({ purchase: held(1, 0, 0, ends) }), 1, "the only one is held for the reader");
  assert.equal(left({ quantity: 3, purchase: held(2, 1) }), 0);
  assert.equal(left({ quantity: 3, purchase: held(1, 1) }), 1);
  assert.equal(left({ quantity: 3, purchase: held(2, 0, 0, ends) }), 2, "one held by someone else, one for the reader");
  assert.equal(left({ quantity: 2, purchase: held(2, 3) }), 0, "never below none");
});

test("a shopper holds a unit only while one is neither bought nor held, and they hold none", () => {
  const can = (extras: Partial<Wish>) => canHold(wish("kite", extras));
  assert.equal(can({}), false, "no purchase state: the recipient or nothing to shop");
  assert.equal(can({ purchase: mark(0, 0, false) }), true);
  assert.equal(can({ purchase: held(1) }), false, "someone holds the only one");
  assert.equal(can({ purchase: held(1, 0, 0, ends) }), false, "the reader already holds");
  assert.equal(can({ purchase: mark(0, 1) }), false, "someone bought the only one");
  assert.equal(can({ quantity: 3, purchase: held(1, 1) }), true, "one is left");
  assert.equal(can({ quantity: 3, purchase: held(2, 1) }), false, "all are bought or held");
  assert.equal(can({ quantity: 3, purchase: held(1, 1, 1) }), true, "the reader bought one, and may hold another");
});

test("a shopper changes a purchase or a hold while one is theirs or a unit is free to buy", () => {
  const can = (extras: Partial<Wish>) => canChangePurchase(wish("kite", extras));
  assert.equal(can({ purchase: held(1) }), false, "someone else holds the only one");
  assert.equal(can({ purchase: held(1, 0, 0, ends) }), true, "held for the reader, to buy or release");
  assert.equal(can({ quantity: 3, purchase: held(2, 1) }), false, "the rest are held");
  assert.equal(can({ quantity: 3, purchase: held(1, 1) }), true, "one is free");
  assert.equal(can({ quantity: 3, purchase: held(2, 1, 1) }), true, "the reader's purchase can be undone");
});

test("a hold on a family list appears among the reader's purchases until it ends", () => {
  const lists = [
    list("a", "Alex", [wish("theirs", { purchase: held(1) }), wish("mine", { purchase: held(1, 0, 0, ends) }), wish("both", { quantity: 3, purchase: held(1, 1, 1, ends) })]),
    list("b", "Sam", [wish("open", { purchase: mark(0, 0, false) })]),
  ];
  assert.deepEqual(yourPurchases(lists).map((group) => `${group.list.name}: ${group.wishes.map((item) => item.title).join(" ")}`), ["Alex: mine both"]);
});

test("a hold reads as held for 24 hours or released, and a refused one says why", () => {
  const kite = wish("A kite");
  assert.deepEqual(holdOutcome(kite, "reserve", null), { ok: true, message: "Holding one of A kite for you for 24 hours." });
  assert.deepEqual(holdOutcome(kite, "release", null), { ok: true, message: "Released your hold on A kite." });
  const refused = (code: string) => holdOutcome(kite, "reserve", { kind: "problem", code, message: "" }).message;
  assert.equal(refused("held"), "Other shoppers are holding the remaining units for now. Try again after their holds end.");
  assert.equal(refused("already_purchased"), "Every unit of this wish is already marked purchased.");
  assert.equal(refused("not_shopper"), "Holds are hidden on your own list.");
  assert.equal(refused("teapot"), "We couldn’t save that. Check the wish, then try again.");
  const taken = { kind: "problem", code: "held", message: "" } as const;
  assert.equal(purchaseOutcome(kite, { purchased: true }, taken).message, refused("held"));
  assert.equal(purchaseOutcome(wish("A kite", { quantity: 3 }), { quantity: 2 }, taken).message, refused("held"));
});

test("a hold's end names the day and the time, whichever the reader's language", () => {
  const text = holdEnd(ends, "UTC");
  assert.match(text, /11/, "the day of the month");
  assert.match(text, /9/, "the hour");
  assert.notEqual(text, holdEnd(new Date(ends.getTime() + 60 * 60 * 1000), "UTC"), "an hour later");
  assert.notEqual(text, holdEnd(new Date(ends.getTime() + 24 * 60 * 60 * 1000), "UTC"), "a day later");
});
