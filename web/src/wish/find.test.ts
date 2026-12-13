import assert from "node:assert/strict";
import test from "node:test";
import type { Purchase, Wish, WishList } from "./api.ts";
import { defaultGiftSearch, findChoices, findGifts, type GiftSearch } from "./find.ts";

const open: Purchase = { purchased: false, total: 0, yours: 0 };
const bought: Purchase = { purchased: true, total: 1, yours: 0 };
const wish = (title: string, extras: Partial<Wish> = {}): Wish => ({ id: title.padEnd(32, "0"), title, purchase: open, ...extras });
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
const find = (changes: Partial<GiftSearch>): GiftSearch => ({ ...defaultGiftSearch, ...changes });
const found = (lists: WishList[], wanted: GiftSearch = defaultGiftSearch) =>
  findGifts(lists, wanted).groups.map(({ list, wishes }) => `${list.name}: ${wishes.map((item) => item.title).join(" ")}`);

test("Under $25 shows only wishes tagged Under $25, on every list, even a list where none is", () => {
  const lists = [
    list("a", "Sam", [wish("kite", { budget: "under-25" }), wish("untagged"), wish("drone", { budget: "100-plus" })]),
    list("b", "Alex", [wish("plain"), wish("bike", { budget: "50-99" })]),
    list("c", "Jo", [wish("yo-yo", { budget: "under-25" })]),
  ];
  assert.deepEqual(found(lists, find({ filters: { budget: "under-25" } })), ["Jo: yo-yo", "Sam: kite"]);
  assert.deepEqual(found([lists[1]], find({ filters: { budget: "under-25" } })), []);
});

test("Available is the default, and a wish for two with one bought is still available", () => {
  const lists = [list("a", "Sam", [
    wish("socks", { quantity: 2, purchase: { purchased: false, total: 1, yours: 0 } }),
    wish("mine-too", { quantity: 3, purchase: { purchased: false, total: 1, yours: 1 } }),
    wish("ball", { purchase: bought }),
    wish("mittens", { quantity: 2, purchase: { purchased: true, total: 2, yours: 1 } }),
  ])];
  assert.deepEqual(found(lists), ["Sam: socks mine-too"]);
  assert.deepEqual(found(lists, find({ purchase: "any" })), ["Sam: socks mine-too ball mittens"]);
  assert.deepEqual(found(lists, find({ purchase: "purchased" })), ["Sam: ball mittens"]);
});

test("two lists holding the same wish ID each show it, under their own list", () => {
  const shared = "f".repeat(32);
  const lists = [
    list("b", "Sam", [wish("kite", { id: shared, budget: "under-25" })]),
    list("a", "Alex", [wish("kite", { id: shared, budget: "under-25" }), wish("ball")]),
  ];
  const { groups, shoppable } = findGifts(lists, find({ filters: { budget: "under-25" } }));
  assert.deepEqual(groups.map(({ list, wishes }) => [list.id, wishes.map((item) => item.id)]), [
    ["a".padEnd(32, "0"), [shared]],
    ["b".padEnd(32, "0"), [shared]],
  ]);
  assert.equal(shoppable.length, 3);
});

test("the shopper's own list, received wishes and wishes without purchase state never show", () => {
  const lists = [
    list("a", "Me", [wish("my kite")], { editable: true }),
    list("b", "Sam", [wish("ball"), wish("unmarked", { purchase: undefined })], { received: [{ id: "c".repeat(32), title: "opened" }] }),
    list("c", "Grandpa", [wish("tie")], { kind: "managed", editable: true }),
  ];
  assert.deepEqual(found(lists, find({ purchase: "any" })), ["Grandpa: tie", "Sam: ball"]);
  assert.deepEqual(findGifts(lists, find({ purchase: "any" })).shoppable.map((item) => item.title), ["tie", "ball"]);
});

test("a list gone from the family data, as after an access change, shows nothing", () => {
  const sam = list("a", "Sam", [wish("kite")]);
  const alex = list("b", "Alex", [wish("ball")]);
  assert.deepEqual(found([sam, alex]), ["Alex: ball", "Sam: kite"]);
  assert.deepEqual(found([sam]), ["Sam: kite"]);
  assert.deepEqual(findGifts([], defaultGiftSearch), { shoppable: [], groups: [] });
});

test("search and Occasion narrow the whole family, and groups keep the picker's order and each list's saved order", () => {
  const lists = [
    list("z", "Sam", [wish("red ball", { occasion: "Birthday" }), wish("blue kite", { occasion: "birthday" }), wish("red scarf", { occasion: "Holiday" })]),
    list("y", "Alex", [wish("red book", { occasion: "Birthday" }), wish("red pen", { notes: "for birthday cards" })]),
    list("x", "Sam", [wish("red cap", { occasion: "Birthday" })]),
  ];
  assert.deepEqual(found(lists, find({ query: "red", filters: { occasion: "birthday" } })), ["Alex: red book", "Sam: red cap", "Sam: red ball"]);
  assert.deepEqual(found(lists, find({ query: "birthday" })), ["Alex: red book red pen", "Sam: red cap", "Sam: red ball blue kite"]);
});

test("a purchase saved on a list leaves the found wishes of the family data read after it", () => {
  const before = [list("a", "Sam", [wish("kite"), wish("ball")])];
  const after = [list("a", "Sam", [wish("kite", { purchase: { purchased: true, total: 1, yours: 1 } }), wish("ball")], { revision: 2 })];
  assert.deepEqual(found(before), ["Sam: kite ball"]);
  assert.deepEqual(found(after), ["Sam: ball"]);
  assert.deepEqual(found(after, find({ purchase: "yours" })), ["Sam: kite"]);
});

test("a filter that no wish matches any more stays, and shows nothing", () => {
  const lists = [list("a", "Sam", [wish("kite", { budget: "under-25", purchase: bought }), wish("ball", { budget: "50-99" })])];
  assert.deepEqual(found(lists, find({ filters: { budget: "under-25" } })), []);
  assert.deepEqual(found(lists, find({ filters: { occasion: "graduation" } })), []);
});

test("menus offer the tags the shoppable wishes carry, in order, and keep a chosen one no wish carries", () => {
  const wishes = [wish("a", { budget: "50-99", occasion: "Holiday" }), wish("b", { budget: "under-25", occasion: "birthday" }), wish("c", { occasion: "Birthday" })];
  assert.deepEqual(findChoices(wishes, "budget"), [{ value: "under-25", label: "Under $25" }, { value: "50-99", label: "$50 to $99" }]);
  assert.deepEqual(findChoices(wishes, "occasion"), [{ value: "birthday", label: "birthday" }, { value: "holiday", label: "Holiday" }]);
  assert.deepEqual(findChoices(wishes, "budget", "under-25"), findChoices(wishes, "budget"));
  assert.deepEqual(findChoices(wishes, "budget", "100-plus").at(-1), { value: "100-plus", label: "$100 or more" });
  assert.deepEqual(findChoices([], "occasion", "graduation"), [{ value: "graduation", label: "graduation" }]);
});
