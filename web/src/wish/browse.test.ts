import assert from "node:assert/strict";
import test from "node:test";
import type { Wish } from "./api.ts";
import { arrange, choices, focusAfterEdit, hasPurchaseState, inSavedOrder, savedOrder, sorts, wishCount, type Browse, type Sort } from "./browse.ts";

const wish = (title: string, tags: Partial<Wish> = {}): Wish => ({ id: title.padEnd(32, "0"), title, ...tags });
const titles = (wishes: Wish[]) => wishes.map((item) => item.title).join(" ");
const browse = (changes: Partial<Browse>): Browse => ({ ...savedOrder, ...changes });
const sortBy = (wishes: Wish[], sort: Sort) => titles(arrange(wishes, browse({ sort })).shown);
const day = (date: number) => new Date(2026, 11, date, 9, 30);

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

test("newest first puts newer wishes first and undated ones last, and a tie keeps the saved order whatever its tags", () => {
  const list = [
    wish("old", { addedAt: day(1) }),
    wish("undated", { priority: "high" }),
    wish("tie-low", { addedAt: day(5), priority: "low" }),
    wish("new", { addedAt: day(9) }),
    wish("tie-high", { addedAt: day(5), priority: "high" }),
    wish("also-undated"),
  ];
  assert.equal(sortBy(list, "newest"), "new tie-low tie-high old undated also-undated");
  assert.equal(titles(arrange(list, savedOrder).shown), "old undated tie-low new tie-high also-undated");
  assert.equal(titles(list), "old undated tie-low new tie-high also-undated");
});

test("purchase status, search and tag filters combine with newest first", () => {
  const open = { purchased: false, total: 0, yours: 0 };
  const list = [
    wish("red a", { addedAt: day(1), occasion: "Birthday", purchase: open }),
    wish("red b", { addedAt: day(3), occasion: "Holiday", purchase: open }),
    wish("red c", { occasion: "Birthday", purchase: open }),
    wish("red d", { addedAt: day(2), occasion: "birthday", priority: "high", purchase: open }),
    wish("red e", { addedAt: day(4), occasion: "Birthday", purchase: { purchased: true, total: 1, yours: 0 } }),
    wish("blue f", { addedAt: day(5), occasion: "Birthday", purchase: open }),
  ];
  assert.equal(titles(arrange(list, browse({ sort: "newest", filters: { occasion: "birthday" } })).shown), "blue f red e red d red a red c");
  assert.equal(titles(arrange(list, browse({ sort: "newest", filters: { occasion: "birthday", priority: "high" } })).shown), "red d");
  assert.equal(titles(arrange(list, browse({ sort: "newest", purchase: "available", query: "red", filters: { occasion: "birthday" } })).shown), "red d red a red c");
});

test("a list offers newest first while one of several wishes is dated, then each tag a wish carries", () => {
  assert.deepEqual(sorts([wish("plain")]), ["saved"]);
  assert.deepEqual(sorts([wish("alone", { addedAt: day(1) })]), ["saved"]);
  assert.deepEqual(sorts([wish("alone", { addedAt: day(1), priority: "low" })]), ["saved", "priority"]);
  assert.deepEqual(sorts([wish("plain"), wish("tagged", { category: "Books", priority: "low" })]), ["saved", "priority", "category"]);
  assert.deepEqual(
    sorts([wish("dated", { addedAt: day(1), budget: "25-49", occasion: "Birthday" }), wish("plain", { priority: "low", category: "Books" })]),
    ["saved", "newest", "priority", "budget", "occasion", "category"],
  );
});

test("newest first stops applying once no wish is dated", () => {
  const { shown, applied } = arrange([wish("b", { priority: "low" }), wish("a")], browse({ sort: "newest", filters: { priority: "low" } }));
  assert.equal(titles(shown), "b");
  assert.deepEqual(applied, browse({ filters: { priority: "low" } }));
});

test("filters combine, and spelling differences in case count as one tag", () => {
  const list = [
    wish("one", { occasion: "Birthday", priority: "high" }),
    wish("two", { occasion: "birthday", priority: "low" }),
    wish("three", { occasion: "Holiday", priority: "high" }),
    wish("four"),
  ];
  assert.deepEqual(choices(list, "occasion"), [{ value: "birthday", label: "Birthday" }, { value: "holiday", label: "Holiday" }]);
  assert.equal(titles(arrange(list, browse({ filters: { occasion: "birthday" } })).shown), "one two");
  assert.equal(titles(arrange(list, browse({ filters: { occasion: "birthday", priority: "high" } })).shown), "one");
  assert.equal(titles(arrange(list, browse({ filters: { occasion: "holiday", priority: "low" } })).shown), "");
});

test("a choice stops applying once no wish carries its tag", () => {
  const { shown, applied } = arrange([wish("b", { priority: "low" }), wish("a")], browse({ sort: "budget", filters: { occasion: "birthday", priority: "high" } }));
  assert.equal(titles(shown), "b a");
  assert.ok(inSavedOrder(applied));
});

test("a filter or a sort leaves the saved order", () => {
  assert.equal(inSavedOrder(browse({ filters: { priority: "high" } })), false);
  assert.equal(inSavedOrder(browse({ sort: "priority" })), false);
});

const open = { purchased: false, total: 0, yours: 0 };
const mine = { purchased: true, total: 1, yours: 1 };
const theirs = { purchased: true, total: 1, yours: 0 };
const shopping = [wish("open", { purchase: open }), wish("mine", { purchase: mine }), wish("theirs", { purchase: theirs })];
const byPurchase = (wishes: Wish[], purchase: Browse["purchase"]) => arrange(wishes, browse({ purchase }));

test("shoppers filter by purchase status", () => {
  assert.equal(titles(byPurchase(shopping, "any").shown), "open mine theirs");
  assert.equal(titles(byPurchase(shopping, "available").shown), "open");
  assert.equal(titles(byPurchase(shopping, "purchased").shown), "mine theirs");
  assert.equal(titles(byPurchase(shopping, "yours").shown), "mine");
});

test("shoppers filter multi-quantity wishes by remaining units, fulfilled status, and their own marks", () => {
  const partial = [
    wish("part-mine", { quantity: 3, purchase: { purchased: false, total: 1, yours: 1 } }),
    wish("part-theirs", { quantity: 3, purchase: { purchased: false, total: 1, yours: 0 } }),
    wish("full-shared", { quantity: 3, purchase: { purchased: true, total: 3, yours: 2 } }),
    wish("full-theirs", { quantity: 2, purchase: { purchased: true, total: 2, yours: 0 } }),
  ];
  assert.equal(titles(byPurchase(partial, "available").shown), "part-mine part-theirs");
  assert.equal(titles(byPurchase(partial, "purchased").shown), "full-shared full-theirs");
  assert.equal(titles(byPurchase(partial, "yours").shown), "part-mine full-shared");
});

test("a purchase filter keeps applying when no wish matches it", () => {
  const allBought = byPurchase([wish("mine", { purchase: mine }), wish("theirs", { purchase: theirs })], "available");
  assert.equal(titles(allBought.shown), "");
  assert.equal(allBought.applied.purchase, "available");
  assert.equal(inSavedOrder(allBought.applied), false);
  const noneMine = byPurchase([wish("open", { purchase: open }), wish("theirs", { purchase: theirs })], "yours");
  assert.equal(titles(noneMine.shown), "");
  assert.equal(noneMine.applied.purchase, "yours");
  assert.equal(inSavedOrder(noneMine.applied), false);
});

test("the recipient's own list has no purchase status, so a purchase filter drops and the other choices stay", () => {
  const own = [wish("red lamp", { priority: "high" }), wish("red mug", { priority: "low" }), wish("blue lamp", { priority: "high" })];
  assert.equal(hasPurchaseState(own), false);
  assert.equal(hasPurchaseState(shopping), true);
  const { shown, applied } = arrange(own, { sort: "priority", purchase: "yours", query: "red", filters: { priority: "high" } });
  assert.equal(titles(shown), "red lamp");
  assert.deepEqual(applied, { sort: "priority", purchase: "any", query: "red", filters: { priority: "high" } });
});

test("search matches the title, the tags as shown, the link's host, and notes", () => {
  const list = [
    wish("Bike helmet", { priority: "high", url: "https://shop.example/gear/item?color=red#reviews" }),
    wish("Puzzle", { budget: "under-25", occasion: "Birthday", notes: "1000 pieces, no cats" }),
    wish("Drone", { budget: "100-plus", category: "Outdoors" }),
  ];
  const search = (query: string) => titles(arrange(list, browse({ query })).shown);
  assert.equal(search("BIKE"), "Bike helmet");
  assert.equal(search("high priority"), "Bike helmet");
  assert.equal(search("under $25"), "Puzzle");
  assert.equal(search("$100 or more"), "Drone");
  assert.equal(search("birthday"), "Puzzle");
  assert.equal(search("outdoors"), "Drone");
  assert.equal(search("shop.example"), "Bike helmet");
  for (const elsewhere of ["https", "gear", "color", "reviews"]) assert.equal(search(elsewhere), "", elsewhere);
  assert.equal(search("cats"), "Puzzle");
  assert.equal(search("puzzle birthday cats"), "Puzzle");
  assert.equal(search("bike birthday"), "");
  assert.equal(titles(arrange([wish("Tea", { notes: "pot" })], browse({ query: "teapot" })).shown), "");
});

test("search skips notes that a share link leaves out", () => {
  const withNotes = wish("Puzzle", { notes: "no cats" });
  const withoutNotes = wish("Puzzle");
  assert.equal(titles(arrange([withNotes], browse({ query: "cats" })).shown), "Puzzle");
  assert.equal(titles(arrange([withoutNotes], browse({ query: "cats" })).shown), "");
});

test("search works on a list with no tags", () => {
  const { shown, applied } = arrange([wish("Socks"), wish("Scarf"), wish("Mittens")], browse({ query: "sc" }));
  assert.equal(titles(shown), "Scarf");
  assert.equal(inSavedOrder(applied), false);
});

test("the search keeps the spaces typed so far, and spaces alone search nothing", () => {
  const list = [wish("Red mug"), wish("Blue mug")];
  const typing = arrange(list, browse({ query: "red " }));
  assert.equal(typing.applied.query, "red ");
  assert.equal(titles(typing.shown), "Red mug");
  const blank = arrange(list, browse({ query: "   " }));
  assert.equal(titles(blank.shown), "Red mug Blue mug");
  assert.ok(inSavedOrder(blank.applied));
});

test("purchase status, search, tag filters and a tag sort combine, and the saved order clears them", () => {
  const list = [
    wish("red low", { priority: "low", occasion: "Birthday", purchase: open }),
    wish("red fails-occasion", { priority: "high", occasion: "Holiday", purchase: open }),
    wish("red fails-purchase", { priority: "high", occasion: "Birthday", purchase: theirs }),
    wish("fails-search", { priority: "high", occasion: "Birthday", purchase: open }),
    wish("red high", { priority: "high", occasion: "Birthday", purchase: open }),
  ];
  const wanted: Browse = { sort: "priority", purchase: "available", query: "red", filters: { occasion: "birthday" } };
  assert.equal(titles(arrange(list, wanted).shown), "red high red low");
  const cleared = arrange(list, savedOrder);
  assert.equal(titles(cleared.shown), "red low red fails-occasion red fails-purchase fails-search red high");
  assert.ok(inSavedOrder(cleared.applied));
});

test("any search, filter or tag sort leaves the saved order even when every wish still shows", () => {
  const list = [wish("Red lamp", { priority: "high", purchase: open }), wish("Red mug", { priority: "high", purchase: open })];
  const narrowed = [browse({ query: "red" }), browse({ purchase: "available" }), browse({ filters: { priority: "high" } }), browse({ sort: "priority" })];
  for (const wanted of narrowed) {
    const { shown, applied } = arrange(list, wanted);
    assert.equal(titles(shown), "Red lamp Red mug");
    assert.equal(inSavedOrder(applied), false);
  }
});

test("an empty list drops every choice", () => {
  const { shown, applied } = arrange([], { sort: "priority", purchase: "yours", query: "red", filters: { priority: "high" } });
  assert.equal(shown.length, 0);
  assert.deepEqual(applied, savedOrder);
});

test("the count says how many wishes show, and how many of them are left to buy where marks show", () => {
  const plain = [wish("a"), wish("b"), wish("c")];
  assert.equal(wishCount(plain, plain), "3 wishes.");
  assert.equal(wishCount([wish("a")], [wish("a")]), "1 wish.");
  assert.equal(wishCount(shopping.slice(0, 1), []), "Showing 0 of 1 wish, 0 still available.");
  assert.equal(wishCount(plain, plain.slice(0, 1)), "Showing 1 of 3 wishes.");
  assert.equal(wishCount(shopping, shopping), "3 wishes, 1 still available.");
  assert.equal(wishCount(shopping, shopping.slice(1)), "Showing 2 of 3 wishes, 0 still available.");
  const some = [wish("kites", { quantity: 3, purchase: { purchased: false, total: 2, yours: 1 } }), ...shopping];
  assert.equal(wishCount(some, some), "4 wishes, 2 still available.");
});

const board = [wish("Field guide"), wish("Paint brushes"), wish("Garden gloves"), wish("Gift wrap")];
const searched = (wishes: Wish[]) => arrange(wishes, browse({ query: "g" })).shown;
const ordered = (wishes: Wish[], wanted = browse({ query: "g" })) => arrange(wishes, wanted).ordered;
const focused = (wishes: Wish[], id: string | null) => wishes.find((item) => item.id === id)?.title ?? null;

test("every wish keeps its place in the order shown, those a search or filter hides included", () => {
  const list = [wish("low", { priority: "low" }), wish("plain"), wish("high", { priority: "high" }), wish("also low", { priority: "low" })];
  const { shown, ordered } = arrange(list, browse({ sort: "priority", filters: { priority: "low" } }));
  assert.equal(titles(ordered), "high low also low plain");
  assert.equal(titles(shown), "low also low");
  assert.equal(titles(arrange(board, browse({ query: "g" })).ordered), titles(board));
});

test("focus goes back to a wish whose editor closes while it is still shown", () => {
  assert.equal(focused(board, focusAfterEdit(board[2].id, ordered(board), searched(board))), "Garden gloves");
});

test("after a removal under a search, focus goes to the next wish shown, or the one before when it was last", () => {
  assert.equal(titles(searched(board)), "Field guide Garden gloves Gift wrap");
  assert.equal(focused(board, focusAfterEdit(board[0].id, ordered(board), searched(board.slice(1)))), "Garden gloves");
  assert.equal(focused(board, focusAfterEdit(board[3].id, ordered(board), searched(board.slice(0, 3)))), "Garden gloves");
});

test("a rename that stops a wish matching the search sends focus to the next wish shown", () => {
  const renamed = board.map((item) => item.title === "Garden gloves" ? { ...item, title: "Pruners" } : item);
  assert.equal(focused(board, focusAfterEdit(board[2].id, ordered(board), searched(renamed))), "Gift wrap");
});

test("a neighbour that has gone too is passed over", () => {
  assert.equal(focused(board, focusAfterEdit(board[2].id, ordered(board), searched([board[0], board[1]]))), "Field guide");
});

test("a wish a search hid while its editor was open gives focus to the next wish shown after its place", () => {
  assert.equal(focused(board, focusAfterEdit(board[1].id, ordered(board), searched(board.slice(1)))), "Garden gloves");
});

test("removing the only wish with the tag a filter chose brings the others back, and focus goes to the next of them", () => {
  const tagged = [wish("Kite"), wish("Puzzle"), wish("Sole", { category: "Rare" }), wish("Scarf"), wish("Yo-yo")];
  const filtered = browse({ filters: { category: "rare" } });
  assert.equal(titles(arrange(tagged, filtered).shown), "Sole");
  const without = (title: string) => tagged.filter((item) => item.title !== title);
  assert.equal(titles(arrange(without("Sole"), filtered).shown), "Kite Puzzle Scarf Yo-yo");
  assert.equal(focused(tagged, focusAfterEdit(tagged[2].id, ordered(tagged, filtered), arrange(without("Sole"), filtered).shown)), "Scarf");
  const last = [...without("Sole"), tagged[2]];
  assert.equal(focused(tagged, focusAfterEdit(tagged[2].id, ordered(last, filtered), arrange(without("Sole"), filtered).shown)), "Yo-yo");
});

test("under a sort, the next wish is the next in the order shown", () => {
  const sorted = browse({ sort: "priority", query: "a" });
  const list = [wish("Atlas", { priority: "low" }), wish("Bat", { priority: "high" }), wish("Cap"), wish("Dart", { priority: "normal" })];
  assert.equal(titles(arrange(list, sorted).shown), "Bat Dart Atlas Cap");
  const removed = list.filter((item) => item.title !== "Dart");
  assert.equal(focused(list, focusAfterEdit(list[3].id, ordered(list, sorted), arrange(removed, sorted).shown)), "Atlas");
});

test("when none of the wishes the list had is shown, focus goes to the first wish shown", () => {
  const replaced = [wish("Glider"), wish("Gong")];
  assert.equal(focused(replaced, focusAfterEdit(board[0].id, ordered(board), searched(replaced))), "Glider");
});

test("no wish takes focus when none is shown", () => {
  assert.equal(focusAfterEdit(board[0].id, ordered(board), []), null);
});

test("a unit on hold is not available, but it is not purchased either", () => {
  const ends = new Date("2026-12-11T09:00:00Z");
  const holds = [
    wish("held", { purchase: { purchased: false, total: 0, yours: 0, held: 1 } }),
    wish("held-for-me", { purchase: { purchased: false, total: 0, yours: 0, held: 1, holdEnds: ends } }),
    wish("one-left", { quantity: 3, purchase: { purchased: false, total: 1, yours: 0, held: 1 } }),
    wish("all-held", { quantity: 3, purchase: { purchased: false, total: 1, yours: 0, held: 2 } }),
    wish("open", { purchase: open }),
  ];
  assert.equal(titles(byPurchase(holds, "available").shown), "one-left open");
  assert.equal(titles(byPurchase(holds, "purchased").shown), "");
  assert.equal(titles(byPurchase(holds, "yours").shown), "");
  assert.equal(wishCount(holds, holds), "5 wishes, 2 still available.");
});
