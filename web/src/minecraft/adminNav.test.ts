import assert from "node:assert/strict";
import { test } from "node:test";
import { recovery } from "../denied.ts";
import {
  arrivalSection,
  BACK_TO_ADMIN,
  countsFit,
  findModShortcut,
  sectionForHash,
  stickyNav,
  tabDestination,
} from "./adminNav.ts";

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

test("deep links choose a panel and shared controls leave it open", () => {
  assert.equal(sectionForHash("#%67oals"), "goals");
  assert.equal(sectionForHash("#sections", "players"), "players");
  assert.equal(sectionForHash("#retry-failed", "operators"), "operators");
  for (const hash of ["", "#mod-survival.ledger", "#constructor", "#%"]) {
    assert.equal(sectionForHash(hash, "backups"), "mods");
  }
});

test("links into another panel reveal the control before focus moves", () => {
  assert.equal(sectionForHash("#add-player", "operators"), "players");
  assert.equal(arrivalSection("#add-player"), "add-player");
  assert.equal(sectionForHash("#retry-mods", "goals"), "mods");
  assert.equal(arrivalSection("#retry-mods"), "retry-mods");
});

test("horizontal tab navigation wraps and leaves vertical scrolling alone", () => {
  assert.equal(tabDestination("mods", "ArrowLeft"), "backups");
  assert.equal(tabDestination("backups", "ArrowRight"), "mods");
  assert.equal(tabDestination("players", "ArrowLeft"), "goals");
  assert.equal(tabDestination("players", "Home"), "mods");
  assert.equal(tabDestination("players", "End"), "backups");
  assert.equal(tabDestination("players", "ArrowDown"), undefined);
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
