import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runnerImport } from "vite";
import { doubtNote, type Member, type Roster } from "./members.ts";
import { failed, READ_AGAIN, STALE, stillWords, troubled, troubleOf, troubleWords, type View } from "./view.ts";

const KID = "kid@example.com";
const OWNER = "owner@example.com";
// Signed in on a device, so no row draws an invite, which needs a window.
const member = (email: string): Member => ({ email, tools: ["wish"], addedAt: null, lastHere: null, devices: 1 });
const ROSTER: Roster = { you: OWNER, members: [member(OWNER), member(KID)], sendsEmail: false };
const LIST: View = { kind: "roster", roster: ROSTER };

const load = async <T>(file: string) => (await runnerImport<T>(import.meta.dirname + file)).module;

test("a read that fails before any list takes the whole page", () => {
  for (const kind of ["unavailable", "access-failed"] as const) {
    assert.deepEqual(failed({ kind: "checking" }, kind), { kind, retrying: false, retried: false });
  }
});

test("a read that fails over a list keeps the list on screen", () => {
  for (const kind of ["unavailable", "access-failed"] as const) {
    const after = failed(LIST, kind);
    assert.equal(after.kind, "roster");
    assert.equal(after.kind === "roster" && after.roster, ROSTER);
    assert.deepEqual(troubleOf(after), { kind, retrying: false, retried: false });
  }
  assert.equal(troubleOf(LIST), undefined);
  assert.equal(troubleOf({ kind: "signed-out" }), undefined);
});

test("the same problem again keeps what a Retry said, and another problem ends it", () => {
  for (const start of [LIST, { kind: "checking" } as View]) {
    const retried = troubled(failed(start, "unavailable"), { kind: "unavailable", retrying: false, retried: true });
    assert.equal(troubleOf(failed(retried, "unavailable"))?.retried, true);
    assert.equal(troubleOf(failed(retried, "access-failed"))?.retried, false);
    // The list, when there is one, stays through a Retry and what it says.
    assert.equal(retried.kind, start.kind === "roster" ? "roster" : "unavailable");
    assert.equal(troubled(retried, { kind: "unavailable", retrying: true }).kind, retried.kind);
  }
});

test("before any list the page says what it said before", () => {
  assert.deepEqual(troubleWords("unavailable", false, ""), {
    title: "We can’t load the Members right now.",
    detail: "Anything already saved is kept.",
  });
  assert.deepEqual(troubleWords("access-failed", false, ""), {
    title: "We couldn’t check your access.",
    detail: "This doesn’t mean your access has changed.",
  });
  const unsure = doubtNote({ kind: "remove", email: KID });
  assert.equal(troubleWords("unavailable", false, unsure).detail, unsure);
  assert.equal(troubleWords("access-failed", false, unsure).detail, `This doesn’t mean your access has changed. ${unsure}`);
});

test("over a list the notice says it may be out of date, that changes wait, and names a change in doubt", () => {
  const unsure = doubtNote({ kind: "remove", email: KID });
  for (const kind of ["unavailable", "access-failed"] as const) {
    const plain = troubleWords(kind, true, "");
    assert.equal(plain.title, "This list may be out of date.");
    assert.match(plain.detail, /so changes wait until Retry works\./);
    assert.doesNotMatch(plain.detail, /nothing (has been|was) changed/i);
    const doubted = troubleWords(kind, true, unsure);
    assert.ok(doubted.detail.endsWith(` ${unsure}`));
    assert.match(doubted.detail, /We couldn’t tell whether kid@example\.com was removed\. Retry to see what the site has\.$/);
  }
  assert.equal(
    troubleWords("unavailable", true, "").detail,
    "We couldn’t read the Members again, so changes wait until Retry works. Anything already saved is kept.",
  );
  assert.equal(
    troubleWords("access-failed", true, "").detail,
    "We couldn’t check your access, so changes wait until Retry works. This doesn’t mean your access has changed.",
  );
});

test("a Retry says what it found", () => {
  assert.equal(stillWords("unavailable"), "Checked just now. We still can’t load the Members.");
  assert.equal(stillWords("access-failed"), "Checked just now. We still couldn’t check your access.");
  assert.equal(READ_AGAIN, "Checked just now. The list shows what the site has.");
});

test("a list that may be out of date holds every control that changes something", async () => {
  const { Members } = await load<typeof import("./MemberList.tsx")>("/MemberList.tsx");
  const { Invite } = await load<typeof import("./Invite.tsx")>("/Invite.tsx");
  const list = (pending: typeof STALE | null) =>
    renderToStaticMarkup(
      createElement(Members, {
        roster: ROSTER,
        now: new Date(2026, 10, 15),
        pending,
        asking: null,
        recap: null,
        said: null,
        invited: undefined,
        selected: null,
        listLine: { current: null },
        rowLines: new Map(),
        inviters: new Map(),
        question: { current: null },
        onGrant() {},
        onAsk() {},
        onRecap: async () => null,
        onRemove() {},
        onSignOut() {},
        onAllowlist() {},
        onEmail() {},
        onCopy() {},
      }),
    );
  const remove = /<button class="quiet-button" type="button"( aria-disabled="true")?>Remove</;
  const box = /<input type="checkbox"( aria-disabled="true")? checked=""\/>Wish Lists/g;
  // The control: nothing is held while the list is the site's newest.
  assert.equal(remove.exec(list(null))?.[1], undefined);
  assert.deepEqual([...list(null).matchAll(box)].map((m) => m[1]), [undefined, undefined]);
  assert.equal(remove.exec(list(STALE))?.[1], ' aria-disabled="true"');
  assert.deepEqual([...list(STALE).matchAll(box)].map((m) => m[1]), [' aria-disabled="true"', ' aria-disabled="true"']);
  // Every row stays, and nothing reads as on its way.
  assert.match(list(STALE), /owner@example\.com[\s\S]*kid@example\.com/);
  assert.doesNotMatch(list(STALE), /data-busy/);

  // Add Member waits, and the draft stays to type in.
  const invite = renderToStaticMarkup(
    createElement(Invite, {
      roster: ROSTER,
      pending: STALE,
      draft: { email: "new@example.com", ticked: ["wish"], edition: "java", name: "" },
      added: null,
      allowlist: false,
      selected: false,
      onDraft() {},
      onAdd: async () => false,
      onTyped() {},
      onEmail() {},
      onCopy() {},
    }),
  );
  assert.match(invite, /<button class="tactile tactile-small" type="submit" aria-disabled="true">Add Member</);
  assert.match(invite, /type="email"[^>]*value="new@example\.com"/);
  assert.doesNotMatch(invite, /readOnly|readonly/);
});
