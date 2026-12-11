import assert from "node:assert/strict";
import test from "node:test";
import type { Purchase, Wish, WishList } from "./api.ts";
import { canChangePurchase, yourPurchases } from "./purchases.ts";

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
