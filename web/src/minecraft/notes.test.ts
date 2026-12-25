import assert from "node:assert/strict";
import { test } from "node:test";
import { ageLine, firstProblem, landed, line, parseEntry, parseNotes, roomLine, started, type Note } from "./notes.ts";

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
  assert.equal(firstProblem(draft(`${"a".repeat(280)}   \n`)), null);
  assert.equal(firstProblem(draft(" \n "))?.at, "changed");
  assert.equal(firstProblem(draft("🧱".repeat(281)))?.at, "changed");
  assert.equal(firstProblem(draft("Walls.", "a".repeat(141)))?.at, "next");
  assert.equal(firstProblem(draft("", "a".repeat(141)))?.at, "changed");
  assert.equal(roomLine("changed", ""), "280 characters left");
  assert.equal(roomLine("next", "a".repeat(139)), "1 character left");
  assert.equal(roomLine("next", "a".repeat(142)), "2 characters too many");
  assert.equal(started(draft(" \n", " ")), false);
  assert.equal(started(draft("", "Roof")), true);
});

test("only the reader's own note with the draft's words is the draft, landed", () => {
  const draft = { changed: " The bridge has\ntwo pillars.", next: "Build the third. ", revision: 0 };
  assert.equal(landed({ ...note, mine: true }, draft), true);
  assert.equal(landed(note, draft), false);
  assert.equal(landed({ ...note, mine: true, next: "" }, draft), false);
  assert.equal(landed(null, draft), false);
});
