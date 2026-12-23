import assert from "node:assert/strict";
import { test } from "node:test";
import { recovery } from "../denied.ts";
import {
  arrivalSection,
  BACK_TO_ADMIN,
  countsFit,
  findModShortcut,
  keepHold,
  sectionAt,
  stickyNav,
  type Section,
} from "./adminNav.ts";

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
  const [oneLine, twoLines, threeLines] = [64, 110, 156];
  const fits = (counts: number, height: number, rem = 16) => countsFit({ covered: picker + counts, height, rem });

  assert.equal(fits(oneLine, 844), true);
  assert.equal(fits(twoLines, 844), true);
  assert.equal(fits(twoLines, 640), true);
  assert.equal(fits(threeLines, 640), true);

  assert.equal(fits(oneLine, 375), false, "landscape");
  assert.equal(fits(twoLines, 480), false, "short window");

  assert.equal(countsFit({ covered: 104 + 304, height: 844, rem: 32 }), false, "double text");
  assert.equal(countsFit({ covered: picker + 288, height: 844, rem: 16 }), false, "wrapped counts");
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

test("a focused control keeps its section marked until the reader scrolls", () => {
  for (const id of ["goals", "players"] as const) {
    const focused = { id, y: 400, height: 3000, settled: false };
    const settled = keepHold(focused, { y: 640, height: 3000 });
    assert.deepEqual(settled, { id, y: 640, height: 3000, settled: true }, "the browser moved the page after focus");
    assert.equal(keepHold(settled!, { y: 640, height: 3000 }), settled);
    assert.equal(keepHold(settled!, { y: 641, height: 3000 }), null);
  }
});

test("a layout change that moves the page doesn't count as a scroll", () => {
  const focused = { id: "goals", y: 900, height: 3800, settled: true } as const;
  const changed = keepHold(focused, { y: 900, height: 3100 });
  const moved = keepHold(changed!, { y: 210, height: 3100 });
  assert.deepEqual(moved, { id: "goals", y: 210, height: 3100, settled: true });
  assert.equal(keepHold(moved!, { y: 150, height: 3100 }), null);
});

test("the Launcher offers the way back to Backups only with the Minecraft Admin grant", () => {
  const member = { role: "member", email: "sam@family.test" } as const;
  assert.equal(recovery({ ...member, tools: ["minecraft-admin"] }, BACK_TO_ADMIN).instead, BACK_TO_ADMIN);
  assert.equal(recovery({ ...member, tools: ["wish", "foundry-admin"] }, BACK_TO_ADMIN).instead, null);
  const { pathname, hash } = new URL(BACK_TO_ADMIN.href, "http://lobby.test");
  assert.equal(pathname, "/minecraft/admin");
  assert.equal(arrivalSection(hash), "backups");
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
