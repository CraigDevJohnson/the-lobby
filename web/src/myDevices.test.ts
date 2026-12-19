import assert from "node:assert/strict";
import { test } from "node:test";
import { othersLine, readAnswer, signOutOutcome, usedLine } from "./myDevices.ts";
import { PAGES } from "./pages.ts";
import { TOOLS } from "./tools.ts";

const now = new Date(2026, 11, 18, 15, 0);

test("the site's list of other devices is read newest first, as sent", () => {
  const answer = readAnswer(200, { others: [{ last_used: "2026-12-17T09:00:00Z" }, { last_used: "2026-12-01T09:00:00Z" }] });
  assert.equal(answer.kind, "devices");
  assert.deepEqual(answer.kind === "devices" && answer.others.map((o) => o.lastUsed.toISOString()), [
    "2026-12-17T09:00:00.000Z",
    "2026-12-01T09:00:00.000Z",
  ]);
  assert.deepEqual(readAnswer(200, { others: [] }), { kind: "devices", others: [] });
});

test("an answer that isn't a list of days is not read as no other devices", () => {
  for (const body of [null, {}, { others: "none" }, { others: [{}] }, { others: [{ last_used: "yesterday" }] }, { others: [null] }]) {
    assert.deepEqual(readAnswer(200, body), { kind: "unavailable" }, JSON.stringify(body));
  }
});

test("a Visitor is told to sign in, a failed access check is not a Visitor, and anything else is unavailable", () => {
  assert.deepEqual(readAnswer(401, { code: "signed_out" }), { kind: "signed-out" });
  assert.deepEqual(readAnswer(503, { code: "access_unavailable" }), { kind: "access-failed" });
  assert.deepEqual(readAnswer(503, { code: "unavailable" }), { kind: "unavailable" });
  assert.deepEqual(readAnswer(401, null), { kind: "unavailable" });
  assert.deepEqual(readAnswer(403, { code: "cross_site" }), { kind: "unavailable" });
  assert.deepEqual(readAnswer(415, { code: "bad_request" }), { kind: "unavailable" });
});

test("a device is said last used in whole days of the reader's own calendar", () => {
  const at = (...d: [number, number, number, number?]) => new Date(d[0], d[1], d[2], d[3] ?? 23, 30);
  assert.equal(usedLine(at(2026, 11, 18, 0), now), "Last used today");
  assert.equal(usedLine(at(2026, 11, 17), now), "Last used yesterday");
  assert.equal(usedLine(at(2026, 11, 14), now), "Last used 4 days ago");
  assert.match(usedLine(at(2026, 10, 30), now), /^Last used on .*30/);
  assert.match(usedLine(at(2025, 11, 18), now), /2025/);
});

test("how many other devices are signed in", () => {
  assert.equal(othersLine(0), "No other devices are signed in.");
  assert.equal(othersLine(1), "1 other device is signed in.");
  assert.equal(othersLine(3), "3 other devices are signed in.");
});

test("a sign-out says what happened, and never claims one that wasn't finished", () => {
  assert.equal(signOutOutcome({ kind: "devices", others: [] }), "Your other devices are signed out.");
  assert.match(signOutOutcome({ kind: "devices", others: [{ lastUsed: now }] }), /another device has signed in since/);
  assert.match(signOutOutcome({ kind: "devices", others: [{ lastUsed: now }, { lastUsed: now }] }), /2 other devices have signed in since/);
  assert.match(signOutOutcome({ kind: "unavailable" }), /couldn’t finish/);
  assert.match(signOutOutcome({ kind: "access-failed" }), /couldn’t finish/);
  assert.match(signOutOutcome({ kind: "signed-out" }), /nothing was changed/);
});

// It is a page, not a Tool: no grant, no card in The VIP Lobby, no entry in
// Lobby Admin's boxes.
test("Your devices is a page at /account and not a Tool", () => {
  assert.equal(PAGES.account.path, "/account");
  assert.equal(PAGES.account.file, "account.html");
  assert.equal(TOOLS.some((tool) => tool.href === "/account" || tool.id === "account"), false);
});
