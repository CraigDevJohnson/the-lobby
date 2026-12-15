import assert from "node:assert/strict";
import test from "node:test";
import type { WishList } from "./api.ts";
import { drawRounds, roundView } from "./game.ts";

function list(name: string, count: number): WishList {
  return {
    id: name, name, kind: "personal", editable: true, revision: 1, notes: "", links: [], received: [],
    wishes: Array.from({ length: count }, (_, index) => ({ id: String(index), title: name + index })),
  };
}

test("only a title and optional picture reach the room until Reveal adds the list name", () => {
  const managed: WishList = {
    ...list("Jo", 0), kind: "managed", notes: "sizes", links: ["store"],
    share: { token: "private", showNotes: true, showListNotes: true },
    received: [{ id: "old", title: "A past gift" }],
    wishes: [
      { id: "blank", title: " \t ", image: "unused" },
      {
        id: "0", title: "Kite", image: "kite.png", url: "store/kite", notes: "red", addedAt: new Date(0),
        quantity: 2, purchase: { purchased: true, total: 2, yours: 1 },
        priority: "high", occasion: "Birthday", category: "Toys", budget: "50-99",
      },
    ],
  };
  const family = [managed, list("Lee", 1)];
  const before = structuredClone(family);
  const rounds = drawRounds(family, () => 0);
  const byTitle = (a: { title: string }, b: { title: string }) => a.title.localeCompare(b.title);
  assert.deepEqual(rounds.map((round) => roundView(round, false)).sort(byTitle), [{ title: "Kite", image: "kite.png" }, { title: "Lee0" }]);
  assert.deepEqual(rounds.map((round) => roundView(round, true)).sort(byTitle), [
    { title: "Kite", image: "kite.png", name: "Jo" }, { title: "Lee0", name: "Lee" },
  ]);
  assert.deepEqual(family, before);
  assert.deepEqual(drawRounds([list("A", 0), { ...managed, wishes: [managed.wishes[0]] }], () => 0), []);
});

test("matching list names and wish IDs still give each list its own turns", () => {
  const rounds = drawRounds([list("A", 4), { ...list("B", 1), name: "A" }], () => 0);
  assert.equal(rounds.length, 5);
  assert.equal(roundView(rounds[2], false).title, "B0");
});

test("the longest game uses distinct wishes and never three in a row from one list", () => {
  for (const [counts, expected] of [
    [[], 0], [[0], 0], [[1], 1], [[50], 2], [[9, 1], 5], [[2, 12], 8], [[7, 3], 10],
    [[1, 7, 1, 1], 10], [[3, 3, 3], 9], [[50, 50, 50], 10], [[0, 4, 1, 6], 10],
  ] as const) {
    const lists = counts.map((count, index) => list(String.fromCharCode(65 + index), count));
    for (const value of [0, 0.5, 0.9999]) {
      const views = drawRounds(lists, () => value).map((round) => roundView(round, true));
      assert.equal(views.length, expected, String(counts));
      assert.equal(new Set(views.map((view) => view.title)).size, expected);
      for (const [index, { name, title }] of views.entries()) {
        assert.equal(name, title[0]);
        assert.ok(index < 2 || name !== views[index - 1].name || name !== views[index - 2].name);
      }
    }
  }
});
