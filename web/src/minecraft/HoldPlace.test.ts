import assert from "node:assert/strict";
import { test } from "node:test";
import { spotToHold } from "./HoldPlace.ts";

// The window from under the section links, which stay at its top, to its end.
const view = { top: 60, bottom: 900 };
const spot = (el: string, top: number, height = 30) => ({ el, top, bottom: top + height });
const held = (focused: ReturnType<typeof spot> | null, ...headings: ReturnType<typeof spot>[]) => spotToHold(focused, headings, view)?.el;

test("what keeps its place is the focused control while the Member can see it", () => {
  const headings = [spot("mods", -400), spot("goals", 100), spot("players", 500)];
  assert.equal(held(spot("name", 700), ...headings), "name");
  // One edge in view is enough.
  assert.equal(held(spot("name", 40), ...headings), "name");
  assert.equal(held(spot("name", 890), ...headings), "name");
  // Scrolled away, under the section links, or one of those links themselves.
  assert.equal(held(spot("name", 1200), ...headings), "goals");
  assert.equal(held(spot("name", -300), ...headings), "goals");
  assert.equal(held(spot("link", 10), ...headings), "goals");
});

test("with nothing focused it is the first section heading in view, or else the last one above", () => {
  assert.equal(held(null, spot("mods", -400), spot("goals", 100), spot("players", 500)), "goals");
  assert.equal(held(null, spot("mods", -4000), spot("goals", -500), spot("players", 1500)), "goals");
  // Before the sections are there, nothing is.
  assert.equal(held(null), undefined);
});
