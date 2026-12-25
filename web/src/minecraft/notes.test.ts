import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ageLine, firstProblem, HIDDEN, landed, line, parseEntry, parseNotes, roomLine, started, type Note } from "./notes.ts";

// Every note is invented.
const sent = { changed: "The bridge has two pillars.", next: "Build the third.", written_at: "2026-12-20T20:00:00Z", mine: false };
const writtenAt = Date.parse(sent.written_at);
const note: Note = { changed: sent.changed, next: sent.next, writtenAt, mine: false };

test("an entry is read whole or not at all", () => {
  assert.deepEqual(parseEntry({ world: "survival", revision: 3, note: sent }), { world: "survival", revision: 3, note });
  assert.deepEqual(parseEntry({ world: "survival", revision: 0, note: null }), { world: "survival", revision: 0, note: null });
  for (const wrong of [
    null,
    {},
    { world: "survival", revision: 3 },
    { world: "survival", revision: -1, note: null },
    { world: "survival", revision: 1.5, note: null },
    { world: "survival", revision: "3", note: null },
    { world: 7, revision: 3, note: null },
    ...[{ changed: "" }, { changed: 7 }, { next: undefined }, { written_at: "yesterday" }, { written_at: "2026-02-30T00:00:00Z" }, { mine: "yes" }].map((bad) => ({ world: "survival", revision: 3, note: { ...sent, ...bad } })),
  ])
    assert.equal(parseEntry(wrong), null, JSON.stringify(wrong));
});

test("an answer has to hold each World asked for, once", () => {
  const survival = { world: "survival", revision: 3, note: sent };
  const creative = { world: "creative", revision: 0, note: null };
  const reader = "ann@example.test";
  const read = parseNotes({ reader, notes: [creative, survival] }, ["survival", "creative"]);
  assert.equal(read?.reader, reader);
  assert.deepEqual(read?.entries.map((e) => e.world), ["creative", "survival"]);
  for (const notes of [undefined, [], [survival], [survival, survival], [survival, creative, creative], [survival, { ...creative, revision: null }]])
    assert.equal(parseNotes({ reader, notes }, ["survival", "creative"]), null, JSON.stringify(notes));
  // An answer that doesn't say whose it is can't be shown to anyone.
  for (const whose of [undefined, "", 7]) assert.equal(parseNotes({ reader: whose, notes: [creative, survival] }, ["survival", "creative"]), null);
});

test("a note's age is in the largest whole unit", () => {
  const minute = 60_000;
  for (const [ms, said] of [
    [-5 * minute, "just now"], // This computer's clock is behind the site's.
    [59_999, "just now"],
    [minute, "1 minute ago"],
    [59 * minute, "59 minutes ago"],
    [60 * minute, "1 hour ago"],
    [3.9 * 60 * minute, "3 hours ago"],
    [24 * 60 * minute, "1 day ago"],
    [45 * 24 * 60 * minute, "45 days ago"],
  ] as const) {
    assert.equal(ageLine(note, writtenAt + ms), `Left ${said}`);
    assert.equal(ageLine({ ...note, mine: true }, writtenAt + ms), `You left this ${said}`);
  }
});

test("a draft is held to the site's limits, in characters", () => {
  const draft = (changed: string, next = "") => ({ changed, next, revision: 0 });
  assert.equal(line("  The bridge\n has\t two  pillars. "), "The bridge has two pillars.");
  assert.equal(firstProblem(draft("🧱".repeat(280), "é".repeat(140))), null);
  // A letter and its combining mark are two characters, as the site counts them.
  assert.equal(firstProblem(draft("e\u0301".repeat(140), "e\u0301".repeat(70))), null);
  assert.equal(firstProblem(draft("e\u0301".repeat(140) + "e"))?.at, "changed");
  assert.equal(firstProblem(draft("Walls.", "e\u0301".repeat(70) + "e"))?.at, "next");
  // Half of a character, which the site would save as another one.
  assert.equal(firstProblem(draft("Walls \ud83d"))?.at, "changed");
  assert.equal(firstProblem(draft("Walls.", "\udc00 Roof"))?.at, "next");
  assert.equal(firstProblem(draft(`${"a".repeat(280)}   \n`)), null);
  assert.equal(firstProblem(draft(" \n "))?.at, "changed");
  assert.equal(firstProblem(draft("🧱".repeat(281)))?.at, "changed");
  assert.equal(firstProblem(draft("Walls.", "a".repeat(141)))?.at, "next");
  assert.equal(firstProblem(draft("", "a".repeat(141)))?.at, "changed");
  // Space around a line, U+0085 included, doesn't count.
  assert.equal(firstProblem(draft(`${"a".repeat(280)} \u0085`, `\u0085${"a".repeat(140)}`)), null);
  assert.equal(roomLine("next", "\u0085Roof\u0085"), "136 characters left");
  assert.equal(roomLine("changed", ""), "280 characters left");
  assert.equal(roomLine("next", "a".repeat(139)), "1 character left");
  assert.equal(roomLine("next", "a".repeat(142)), "2 characters too many");
  assert.equal(started(draft(" \n", " ")), false);
  assert.equal(started(draft("", "Roof")), true);
});

// internal/minecraft/notes_test.go holds the site to the same cases.
test("the form takes what the site keeps, and refuses what the site refuses", () => {
  type Text = { changed: string; next: string };
  const cases = JSON.parse(readFileSync(new URL("../../../internal/minecraft/testdata/note_text.json", import.meta.url), "utf8")) as (Text & {
    about: string;
    refused?: "changed" | "next";
    kept?: Text;
  })[];
  assert.ok(cases.length);
  for (const { about, changed, next, refused, kept } of cases) {
    const draft = { changed, next, revision: 0 };
    assert.equal(firstProblem(draft)?.at, refused, about);
    if (kept) assert.equal(landed({ ...note, ...kept, mine: true }, draft), true, about);
  }
});

test("a refusal names its cause", () => {
  const why = (changed: string, next = "") => firstProblem({ changed, next, revision: 0 })?.message;
  assert.equal(why("\u200d \u200d"), "Say what changed.");
  assert.equal(why("Walls\u200b"), HIDDEN);
  assert.equal(why("Walls.", "\ufeffRoof."), HIDDEN);
  assert.equal(why("a".repeat(281)), "Keep this to 280 characters.");
});

test("only the reader's own note with the draft's words is the draft, landed", () => {
  const draft = { changed: " The bridge has\ntwo pillars.", next: "Build the third. ", revision: 0 };
  assert.equal(landed({ ...note, mine: true }, draft), true);
  assert.equal(landed(note, draft), false);
  assert.equal(landed({ ...note, mine: true, next: "" }, draft), false);
  assert.equal(landed(null, draft), false);
});
