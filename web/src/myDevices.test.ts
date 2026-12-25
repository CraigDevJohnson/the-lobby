import assert from "node:assert/strict";
import { test } from "node:test";
import { NO_OTHERS, offersAll, readAnswer, rowOf, signOutAsk, signOutName, signOutOthersOutcome, signOutOutcome, stillAsked, type Other } from "./myDevices.ts";
import { PAGES } from "./pages.ts";
import { TOOLS } from "./tools.ts";

const now = new Date(2026, 11, 18, 15, 0);
const at = (...d: [number, number, number, number?]) => new Date(d[0], d[1], d[2], d[3] ?? 23, 30);

const phone: Other = { key: "phone", system: "iPhone", browser: "Safari", signedIn: at(2026, 10, 30), lastUsed: at(2026, 11, 17) };
const unnamed: Other = { ...phone, key: "unnamed", system: "", browser: "" };

const HERE = { system: "Mac", browser: "Chrome", signed_in: "2026-12-10T09:00:00Z" };
const ROW = { key: "k1", system: "iPhone", browser: "Safari", signed_in: "2026-12-01T09:00:00Z", last_used: "2026-12-17T09:00:00Z" };

test("the site's list is read as sent: this device, then the others in its order", () => {
  const second = { ...ROW, key: "k2", system: "", browser: "", last_used: "2026-12-02T09:00:00Z" };
  assert.deepEqual(readAnswer(200, { here: HERE, others: [ROW, second] }), {
    kind: "devices",
    here: { system: "Mac", browser: "Chrome", signedIn: new Date("2026-12-10T09:00:00Z") },
    others: [
      { key: "k1", system: "iPhone", browser: "Safari", signedIn: new Date("2026-12-01T09:00:00Z"), lastUsed: new Date("2026-12-17T09:00:00Z") },
      { key: "k2", system: "", browser: "", signedIn: new Date("2026-12-01T09:00:00Z"), lastUsed: new Date("2026-12-02T09:00:00Z") },
    ],
  });
  for (const ended of [true, false]) {
    const answer = readAnswer(200, { here: HERE, others: [], ended });
    assert.equal(answer.kind === "devices" && answer.others.length === 0 && answer.ended, ended);
  }
});

test("an answer that isn't a list of devices is not read as no other devices", () => {
  const without = (from: object, field: string) => ({ ...from, [field]: undefined });
  for (const body of [
    null,
    {},
    { others: [] },
    { here: HERE },
    { here: HERE, others: "none" },
    { here: HERE, others: [null] },
    ...Object.keys(HERE).map((field) => ({ here: without(HERE, field), others: [] })),
    ...Object.keys(ROW).map((field) => ({ here: HERE, others: [without(ROW, field)] })),
    { here: HERE, others: [{ ...ROW, last_used: "yesterday" }] },
    { here: HERE, others: [{ ...ROW, key: "" }] },
  ]) {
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

test("a device's days are whole days of the reader's own calendar", () => {
  const days = (lastUsed: Date) => rowOf({ ...phone, signedIn: at(2025, 11, 18), lastUsed }, now).days ?? "";
  assert.match(days(at(2026, 11, 18, 0)), / · Last used today$/);
  assert.match(days(at(2026, 11, 17)), / · Last used yesterday$/);
  assert.match(days(at(2026, 11, 14)), / · Last used 4 days ago$/);
  assert.match(days(at(2026, 10, 30)), / · Last used on .*30/);
  assert.match(days(now), /^Signed in on .*2025.* · /);
});

test("a row is titled with the system and browser, or the one that is known, over its days", () => {
  const days = rowOf(phone, now).days;
  assert.match(days ?? "", /^Signed in on .*30.* · Last used yesterday$/);
  assert.deepEqual(rowOf(phone, now), { title: "iPhone · Safari", days });
  assert.deepEqual(rowOf({ ...phone, browser: "" }, now), { title: "iPhone", days });
  assert.deepEqual(rowOf({ ...phone, system: "" }, now), { title: "Safari", days });
  assert.deepEqual(rowOf(unnamed, now), { title: days });
  assert.deepEqual(rowOf({ system: "Mac", browser: "Chrome", signedIn: at(2026, 11, 14) }, now), { title: "Mac · Chrome", days: "Signed in 4 days ago" });
});

test("a row's Sign out is named by all its row says, so rows that differ have names that differ", () => {
  assert.match(signOutName(phone, now), /^Sign out iPhone · Safari, signed in on .*30.*, last used yesterday$/);
  assert.match(signOutName(unnamed, now), /^Sign out the device signed in on .*30.*, last used yesterday$/);
  const rows = [phone, unnamed, { ...phone, signedIn: at(2026, 11, 1) }, { ...phone, lastUsed: now }, { ...phone, browser: "Home Screen app" }];
  assert.equal(new Set(rows.map((row) => signOutName(row, now))).size, rows.length);
});

test("the question names the device it would sign out", () => {
  assert.equal(signOutAsk(phone, now).question, "Sign out iPhone · Safari? The rest stay signed in.");
  assert.match(signOutAsk(unnamed, now).question, /^Sign out the device signed in on .*30.*\? The rest stay signed in\.$/);
});

const listed = (others: Other[], ended?: boolean) => ({ kind: "devices", here: phone, others, ended }) as const;

test("a device's sign-out names it with its sign-in day, and says when it was already signed out", () => {
  assert.match(signOutOutcome(phone, listed([], true), now), /^iPhone · Safari \(signed in on .*30.*\) is now signed out\.$/);
  assert.match(signOutOutcome(phone, listed([], false), now), /^iPhone · Safari \(signed in on .*30.*\) was already signed out\.$/);
  assert.match(signOutOutcome(unnamed, listed([], true), now), /^The device signed in on .*30.* is now signed out\.$/);
  for (const kind of ["unavailable", "access-failed"] as const) {
    assert.match(signOutOutcome(phone, { kind }, now), /^iPhone · Safari \(signed in on .*30.*\) may still be signed in\. We couldn’t finish/);
  }
  assert.match(signOutOutcome(phone, { kind: "signed-out" }, now), /nothing was changed/);
});

test("an answer that still lists the device, or doesn't say it ended it, is not called a sign-out", () => {
  assert.match(signOutOutcome(phone, listed([]), now), /may still be signed in/);
  assert.match(signOutOutcome(phone, listed([phone], true), now), /may still be signed in/);
});

test("all the others at once is offered from two, and a question lasts while what it asks about is listed", () => {
  assert.equal(offersAll([phone]), false);
  assert.equal(offersAll([phone, unnamed]), true);
  assert.deepEqual(stillAsked({ key: "phone" }, listed([phone])), { key: "phone" });
  assert.equal(stillAsked({ key: "phone" }, listed([unnamed])), null);
  assert.equal(stillAsked("others", listed([phone, unnamed])), "others");
  assert.equal(stillAsked("others", listed([phone])), null);
  assert.equal(stillAsked("others", { kind: "unavailable" }), null);
});

test("a sign-out of the others says what happened, and never claims one that wasn't finished", () => {
  assert.equal(signOutOthersOutcome(listed([])), "Your other devices are signed out.");
  assert.match(signOutOthersOutcome(listed([phone])), /another device has signed in since/);
  assert.match(signOutOthersOutcome(listed([phone, unnamed])), /2 other devices have signed in since/);
  assert.match(signOutOthersOutcome({ kind: "unavailable" }), /couldn’t finish/);
  assert.match(signOutOthersOutcome({ kind: "access-failed" }), /couldn’t finish/);
  assert.match(signOutOthersOutcome({ kind: "signed-out" }), /nothing was changed/);
  assert.equal(NO_OTHERS, "No other devices are signed in.");
});

// It is a page, not a Tool: no grant, no card in The VIP Lobby, no entry in
// Lobby Admin's boxes.
test("Your devices is a page at /account and not a Tool", () => {
  assert.equal(PAGES.account.path, "/account");
  assert.equal(PAGES.account.file, "account.html");
  assert.equal(TOOLS.some((tool) => tool.href === "/account" || tool.id === "account"), false);
});
