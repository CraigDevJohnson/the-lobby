import assert from "node:assert/strict";
import test from "node:test";
import type { Wish } from "./api.ts";
import { arrange, choices, inSavedOrder, savedOrder, type Tag } from "./browse.ts";

const wish = (title: string, tags: Partial<Wish> = {}): Wish => ({ id: title.padEnd(32, "0"), title, ...tags });
const titles = (wishes: Wish[]) => wishes.map((item) => item.title).join(" ");
const sortBy = (wishes: Wish[], sort: Tag) => titles(arrange(wishes, { sort, filters: {} }).shown);

test("the saved order is the default and an untagged wish stays in it", () => {
  const list = [wish("low", { priority: "low" }), wish("plain"), wish("high", { priority: "high" })];
  const { shown, applied } = arrange(list, savedOrder);
  assert.equal(titles(shown), "low plain high");
  assert.ok(inSavedOrder(applied));
});

test("priority and budget sort by meaning, occasion and category by name, and untagged wishes come last", () => {
  const priority = [wish("none"), wish("low", { priority: "low" }), wish("normal", { priority: "normal" }), wish("high", { priority: "high" })];
  assert.equal(sortBy(priority, "priority"), "high normal low none");
  const budget = [wish("none"), wish("most", { budget: "100-plus" }), wish("more", { budget: "50-99" }), wish("some", { budget: "25-49" }), wish("least", { budget: "under-25" })];
  assert.equal(sortBy(budget, "budget"), "least some more most none");
  const occasion = [wish("none"), wish("holiday", { occasion: "Holiday" }), wish("birthday", { occasion: "birthday" })];
  assert.equal(sortBy(occasion, "occasion"), "birthday holiday none");
  const category = [wish("none"), wish("games", { category: "games" }), wish("books", { category: "Books" })];
  assert.equal(sortBy(category, "category"), "books games none");
});

test("each tag sort uses the other tags in their set order", () => {
  // Each wish is best in one tag and worst in the rest, so the order shows
  // which tag decided each place.
  const worst = { priority: "low", budget: "100-plus", occasion: "Z", category: "Z" } as const;
  const list = [
    wish("c", { ...worst, category: "A" }),
    wish("o", { ...worst, occasion: "A" }),
    wish("b", { ...worst, budget: "under-25" }),
    wish("p", { ...worst, priority: "high" }),
  ];
  assert.equal(sortBy(list, "priority"), "p b o c");
  assert.equal(sortBy(list, "budget"), "b p o c");
  assert.equal(sortBy(list, "occasion"), "o p b c");
  assert.equal(sortBy(list, "category"), "c p b o");
});

test("wishes with the same tags keep the saved order, and sorting leaves the list alone", () => {
  const list = [wish("b", { priority: "low" }), wish("a", { priority: "low" }), wish("z"), wish("y")];
  assert.equal(sortBy(list, "priority"), "b a z y");
  list.unshift(wish("last", { priority: "low" }), wish("untagged"));
  list.push(wish("first", { priority: "high" }));
  assert.equal(sortBy(list, "priority"), "first last b a untagged z y");
  assert.equal(titles(list), "last untagged b a z y first");
});

test("filters combine, and spelling differences in case count as one tag", () => {
  const list = [
    wish("one", { occasion: "Birthday", priority: "high" }),
    wish("two", { occasion: "birthday", priority: "low" }),
    wish("three", { occasion: "Holiday", priority: "high" }),
    wish("four"),
  ];
  assert.deepEqual(choices(list, "occasion"), [{ value: "birthday", label: "Birthday" }, { value: "holiday", label: "Holiday" }]);
  assert.equal(titles(arrange(list, { sort: "saved", filters: { occasion: "birthday" } }).shown), "one two");
  assert.equal(titles(arrange(list, { sort: "saved", filters: { occasion: "birthday", priority: "high" } }).shown), "one");
  assert.equal(titles(arrange(list, { sort: "saved", filters: { occasion: "holiday", priority: "low" } }).shown), "");
});

test("a choice stops applying once no wish carries its tag", () => {
  const { shown, applied } = arrange([wish("b", { priority: "low" }), wish("a")], { sort: "budget", filters: { occasion: "birthday", priority: "high" } });
  assert.equal(titles(shown), "b a");
  assert.ok(inSavedOrder(applied));
});

test("a filter or a sort leaves the saved order", () => {
  assert.equal(inSavedOrder({ sort: "saved", filters: { priority: "high" } }), false);
  assert.equal(inSavedOrder({ sort: "priority", filters: {} }), false);
});
