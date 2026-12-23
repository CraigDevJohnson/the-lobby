import assert from "node:assert/strict";
import { test } from "node:test";
import { countsFit, findModShortcut, sectionAt, stickyNav, type Section } from "./adminNav.ts";

const titles: [Section, number][] = [["mods", 300], ["goals", 5000], ["players", 5600], ["operators", 5800], ["backups", 6000]];
function reading(y: number, target: string | null = null) {
  const headings = titles.map(([id, top]) => ({ id, top: top - y + 100 }));
  return sectionAt(headings, { edge: 100, height: 800, remaining: 5400 - y }, target);
}

test("section links stick as a picker or a row, and stay in the page where neither fits", () => {
  assert.equal(stickyNav({ narrow: true, rowFits: false, popover: true }), "picker");
  assert.equal(stickyNav({ narrow: true, rowFits: false, popover: false }), undefined);
  assert.equal(stickyNav({ narrow: false, rowFits: true, popover: true }), "row");
  assert.equal(stickyNav({ narrow: false, rowFits: true, popover: false }), "row");
  assert.equal(stickyNav({ narrow: false, rowFits: false, popover: true }), undefined);
});

test("world counts stay in view only while they leave the mod rows enough of the window", () => {
  const picker = 60;
  // The strip's height with the three worlds on one line, two or three.
  const [one, two, three] = [64, 110, 156];
  const fits = (counts: number, height: number, rem = 16) => countsFit({ covered: picker + counts, height, rem });

  assert.equal(fits(one, 844), true);
  assert.equal(fits(two, 844), true);
  assert.equal(fits(two, 640), true);
  assert.equal(fits(three, 640), true);

  // A phone on its side, and a short window.
  assert.equal(fits(one, 375), false);
  assert.equal(fits(two, 480), false);

  // The same phone with the browser's text at 200%, then with its text
  // enlarged while the rem stays put.
  assert.equal(countsFit({ covered: 104 + 304, height: 844, rem: 32 }), false);
  assert.equal(countsFit({ covered: picker + 288, height: 844, rem: 16 }), false);
});

test("the current section follows all five sections, including those too short to reach the top", () => {
  const seen: Section[] = [];
  for (let y = 0; y <= 5400; y += 10) {
    const section = reading(y);
    if (section !== seen.at(-1)) seen.push(section);
  }
  assert.deepEqual(seen, ["mods", "goals", "players", "operators", "backups"]);
  assert.equal(reading(4400), "mods");
});

test("a direct jump to a short section stays marked until the reader scrolls away", () => {
  for (const id of ["players", "operators", "backups"]) assert.equal(reading(5400, id), id);
  assert.equal(reading(5400, "mods"), "backups");
  assert.equal(reading(5000, "backups"), "goals");
  assert.equal(reading(3000, "operators"), "mods");
});

test("showing the keyboard return link keeps the nearby heading current", () => {
  const headings = [{ id: "mods", top: -4000 }, { id: "goals", top: 99 }] as const;
  assert.equal(sectionAt(headings, { edge: 92, height: 844, remaining: 1686 }, "goals"), "goals");
});

test("Find a mod accepts Alt+/ including Option on a Mac and layouts that need Shift for /", () => {
  const keys = {
    key: "/", code: "Slash", altKey: true, ctrlKey: false, shiftKey: false, metaKey: false,
    repeat: false, isComposing: false, defaultPrevented: false, getModifierState: () => false,
  };
  assert.equal(findModShortcut(keys), true);
  assert.equal(findModShortcut({ ...keys, key: "÷" }), true);
  const option = { ...keys, code: "Slash", key: "÷", getModifierState: (key: string) => key === "AltGraph" };
  assert.equal(findModShortcut(option, true), true);
  assert.equal(findModShortcut(option, false), false);
  assert.equal(findModShortcut({ ...keys, shiftKey: true, code: "Digit7" }), true);
  for (const other of [
    { altKey: false }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true, key: "?" },
    { getModifierState: () => true }, { isComposing: true }, { repeat: true }, { defaultPrevented: true },
    { key: "x", code: "KeyX" },
  ]) {
    assert.equal(findModShortcut({ ...keys, ...other }), false);
  }
});
