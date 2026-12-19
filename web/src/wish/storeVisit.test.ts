import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { Wish } from "./api.ts";
import { forgetVisit, markOne, refreshedVisit, rememberVisit, remaining, returnedFromStore, returningVisit } from "./storeVisit.ts";

const wish: Wish = {
  id: "a".repeat(32), title: "Kite", url: "https://shop.example.test/kite",
  purchase: { purchased: false, total: 0, yours: 0 },
};

function browser(t: TestContext) {
  const data = new Map<string, string>();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "sessionStorage", previous);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  });
  return data;
}

test("only the latest store visit in this list and tab can match a return", (t) => {
  const data = browser(t);
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const first = rememberVisit("list-a", wish)!;
  const check = returningVisit();
  assert.deepEqual(JSON.parse(check!), { scope: "list-a", wishID: wish.id, opened: 1000 });
  assert.equal(returnedFromStore(first, null), false);
  assert.equal(returnedFromStore(first, check), true);
  const other = rememberVisit("list-b", wish)!;
  assert.equal(returnedFromStore(other, check), false);
  const latest = rememberVisit("list-b", { ...wish, id: "b".repeat(32) })!;
  assert.equal(data.size, 1);
  assert.equal(returnedFromStore(other, returningVisit()), false);
  forgetVisit(other);
  assert.equal(returnedFromStore(latest, returningVisit()), true);
  forgetVisit(latest);
  assert.equal(returningVisit(), null);
});

test("visiting a fully purchased wish clears the previous question", (t) => {
  browser(t);
  const first = rememberVisit("list", wish)!;
  const next = { ...wish, id: "b".repeat(32), purchase: { purchased: true, total: 1, yours: 0 } };
  assert.equal(rememberVisit("list", next), null);
  assert.equal(returningVisit(), null);
  assert.equal(returnedFromStore(first, returningVisit()), false);
});

test("a refresh that finishes after leaving the tab cannot show a question on the next return", (t) => {
  browser(t);
  const visit = rememberVisit("list", wish)!;
  const first = returningVisit();
  assert.equal(refreshedVisit(first, "hidden"), null);
  assert.equal(returnedFromStore(visit, refreshedVisit(returningVisit(), "visible")), true);
  rememberVisit("list", { ...wish, id: "b".repeat(32) });
  assert.equal(refreshedVisit(first, "visible"), null);
});

test("opening a fresh list discards any visit left behind by a previous page", (t) => {
  const data = browser(t);
  const old = rememberVisit("old", wish)!;
  const previous = returningVisit();
  forgetVisit();
  assert.equal(data.size, 0);
  assert.equal(refreshedVisit(previous, "visible"), null);
  assert.equal(returnedFromStore(old, returningVisit()), false);
});

test("the two hours start when the link opens, including time spent on the list", (t) => {
  browser(t);
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const visit = rememberVisit("list", wish)!;
  const check = returningVisit();
  t.mock.timers.tick(7_199_999);
  assert.equal(remaining(visit), 1);
  assert.equal(returnedFromStore(visit, check), true);
  t.mock.timers.tick(1);
  assert.equal(remaining(visit), 0);
  assert.equal(returnedFromStore(visit, check), false);
  t.mock.timers.setTime(999);
  assert.equal(returnedFromStore(visit, check), false);
});

test("corrupt, changed and inaccessible storage never confirm a visit or block navigation", (t) => {
  const data = browser(t);
  const visit = rememberVisit("list", wish)!;
  for (const value of ["{", "null", "[]", "{}", JSON.stringify({ ...visit, opened: "0" })]) {
    data.set([...data.keys()][0], value);
    assert.equal(returnedFromStore(visit, returningVisit()), false);
  }
  Object.defineProperty(globalThis, "sessionStorage", { get() { throw new Error("denied"); } });
  assert.equal(rememberVisit("list", wish), null);
  assert.equal(returningVisit(), null);
  forgetVisit(visit);
});

test("only a linked wish with units left can start a visit or add a mark", (t) => {
  browser(t);
  for (const item of [
    { ...wish, url: undefined },
    { ...wish, purchase: undefined },
    { ...wish, purchase: { purchased: true, total: 1, yours: 1 } },
    { ...wish, quantity: 2, purchase: { purchased: true, total: 3, yours: 0 } },
    { ...wish, purchase: { purchased: false, total: 0, yours: 0, held: 1 } },
    { ...wish, quantity: 3, purchase: { purchased: false, total: 1, yours: 0, held: 2 } },
  ]) {
    assert.equal(rememberVisit("list", item), null);
    assert.equal(markOne(item), null);
  }
  assert.equal(returningVisit(), null);
  assert.deepEqual(markOne(wish), { purchased: true });
  assert.deepEqual(markOne({ ...wish, quantity: 3 }), { quantity: 1 });
  assert.deepEqual(markOne({ ...wish, quantity: 4, purchase: { purchased: false, total: 3, yours: 2 } }), { quantity: 3 });
  // A hold the shopper has is a unit that is theirs to mark, and one another has is not.
  const mine = { purchased: false, total: 0, yours: 0, held: 1, holdEnds: new Date("2026-12-11T09:00:00Z") };
  assert.deepEqual(markOne({ ...wish, purchase: mine }), { purchased: true });
  assert.deepEqual(markOne({ ...wish, quantity: 3, purchase: { ...mine, held: 3 } }), { quantity: 1 });
  assert.deepEqual(markOne({ ...wish, quantity: 3, purchase: { purchased: false, total: 1, yours: 0, held: 1 } }), { quantity: 1 });
});
