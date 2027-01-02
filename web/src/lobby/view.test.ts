import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runnerImport } from "vite";
import type { Asking, Said } from "./MemberList.tsx";
import { doubtNote, type Member, type Roster } from "./members.ts";
import { NO_EDITS, type Group } from "../recapGroup/group.ts";
import {
  addedOver,
  failed,
  isCurrent,
  isStale,
  READ_AGAIN,
  shownOver,
  STALE,
  stillWords,
  troubled,
  troubleOf,
  troubleWords,
  type View,
} from "./view.ts";

const KID = "kid@example.com";
const OWNER = "owner@example.com";
// Signed in on a device, so no row draws an invite, which needs a window.
const member = (email: string): Member => ({ email, tools: ["wish"], addedAt: null, lastHere: null, devices: 1, removing: false });
const ROSTER: Roster = { you: OWNER, members: [member(OWNER), member(KID)], sendsEmail: false };
const LIST: View = { kind: "roster", roster: ROSTER };
// What a change said, which opens the row it is about.
const SAID: Said = { email: KID, text: "Said.", focus: false, seen: null };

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
        said: SAID,
        invited: undefined,
        selected: null,
        listLine: { current: null },
        rowLines: new Map(),
        inviters: new Map(),
        question: { current: null },
        onGrant() {},
        onAsk: () => true,
        onRecap: async () => null,
        onRemove() {},
        onSignOut() {},
        onAllowlist() {},
        onEmail() {},
        onCopy() {},
        onClose() {},
      }),
    );
  const remove = /<button class="quiet-button" type="button"( aria-disabled="true")?>Remove</;
  const box = /<input type="checkbox"( aria-disabled="true")? checked=""\/>Wish Lists/g;
  // The control: nothing is held while the list is the site's newest.
  assert.equal(remove.exec(list(null))?.[1], undefined);
  assert.deepEqual([...list(null).matchAll(box)].map((m) => m[1]), [undefined]);
  assert.equal(remove.exec(list(STALE))?.[1], ' aria-disabled="true"');
  assert.deepEqual([...list(STALE).matchAll(box)].map((m) => m[1]), [' aria-disabled="true"']);
  // Change access changes nothing on the site, so it opens and closes a row
  // all the same.
  const change = /<button class="mcx-toggle" type="button" aria-expanded="(true|false)"( aria-disabled="true")?>/g;
  assert.deepEqual([...list(STALE).matchAll(change)].map((m) => [m[1], m[2]]), [["false", undefined], ["true", undefined]]);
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
      result: { current: null },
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

test("only a list a read failed over may be out of date", () => {
  assert.equal(isStale(LIST), false);
  for (const kind of ["unavailable", "access-failed"] as const) {
    assert.equal(isStale(failed(LIST, kind)), true);
    // Through a Retry and what it says.
    assert.equal(isStale(troubled(failed(LIST, kind), { kind, retrying: true })), true);
    // With no list, the problem has the page, and there is nothing to hold.
    assert.equal(isStale(failed({ kind: "checking" }, kind)), false);
  }
  assert.equal(isStale({ kind: "signed-out" }), false);
  assert.equal(isStale({ kind: "denied" }), false);
});

test("changes go only over a list as the site last gave it", () => {
  assert.equal(isCurrent(LIST), true);
  for (const kind of ["unavailable", "access-failed"] as const) {
    assert.equal(isCurrent(failed(LIST, kind)), false);
    assert.equal(isCurrent(failed({ kind: "checking" }, kind)), false);
  }
  // A press may be answered after the page learned it was signed out.
  for (const kind of ["checking", "signed-out", "denied"] as const) assert.equal(isCurrent({ kind }), false);
});

test("what the last add said after a read that failed waits for a list", () => {
  const stale = failed(LIST, "unavailable");
  const refused = { text: "One of those Cabinets isn’t offered any more. The list has been read again.", waits: true };
  // The result stays, with nothing in it, so typing a new address ends it.
  assert.deepEqual(addedOver(stale, refused), { text: "", listed: undefined, waits: true });
  // An address the site said is a Member already: the way to its row waits too.
  const member = { text: "kid@example.com is already a Member.", listed: KID, waits: true };
  assert.deepEqual(addedOver(stale, member), { text: "", listed: undefined, waits: true });
  // An Email invite the site refused for a Member it no longer has: the invite stays to copy.
  const emailed = { text: "No email was sent.", invite: "the line to send", invitee: "new@example.com", waits: true };
  assert.deepEqual(addedOver(stale, emailed), { ...emailed, text: "", listed: undefined });
  // The control: a list shows it whole, and an add said over a list stays with its invite.
  assert.equal(addedOver(LIST, member), member);
  const added = { text: "new@example.com is a Member. Send them this:", invite: "the line to send", invitee: "new@example.com", waits: false };
  assert.equal(addedOver(stale, added), added);
  assert.equal(addedOver(stale, null), null);
});

test("what a change said after a read that failed waits for a list", () => {
  const late = { text: "The list shows them as they are now.", waits: true };
  const early = { text: "kid@example.com can open Wish Lists now.", waits: false };
  const stale = failed(LIST, "unavailable");
  assert.equal(shownOver(stale, late), null);
  assert.equal(shownOver(troubled(stale, { kind: "unavailable", retrying: true }), late), null);
  // The control: the next list shows it, and what was said before stays.
  assert.equal(shownOver(LIST, late), late);
  assert.equal(shownOver(stale, early), early);
  assert.equal(shownOver(stale, { text: "no flag" }).text, "no flag");
  assert.equal(shownOver(stale, null), null);
});

test("a list that may be out of date holds sign-out, an open question and the recap card", async () => {
  const { Members } = await load<typeof import("./MemberList.tsx")>("/MemberList.tsx");
  const { RecapCard } = await load<typeof import("./RecapCard.tsx")>("/RecapCard.tsx");
  const list = (pending: typeof STALE | null, asking: Asking | null) =>
    renderToStaticMarkup(
      createElement(Members, {
        roster: ROSTER,
        now: new Date(2026, 10, 15),
        pending,
        asking,
        recap: null,
        said: SAID,
        invited: undefined,
        selected: null,
        listLine: { current: null },
        rowLines: new Map(),
        inviters: new Map(),
        question: { current: null },
        onGrant() {},
        onAsk: () => true,
        onRecap: async () => null,
        onRemove() {},
        onSignOut() {},
        onAllowlist() {},
        onEmail() {},
        onCopy() {},
        onClose() {},
      }),
    );
  const held = (html: string, label: string) => {
    const tag = new RegExp(`<button[^>]*>${label}<`).exec(html)?.[0];
    assert.ok(tag, `${label} is drawn`);
    return tag.includes('aria-disabled="true"');
  };
  assert.equal(held(list(null, null), "Sign out everywhere"), false);
  assert.equal(held(list(STALE, null), "Sign out everywhere"), true);
  const question = { kind: "remove", email: KID } as const;
  for (const answer of ["Keep", "Yes, remove"]) {
    assert.equal(held(list(null, question), answer), false);
    assert.equal(held(list(STALE, question), answer), true);
  }

  // The player's question keeps what was typed to type in, as the invite's
  // draft does, and its answers wait.
  const player: Asking = { kind: "allowlist", email: KID, edition: "java", name: "Kid", problem: "" };
  for (const answer of ["Add to allowlist", "Not now"]) {
    assert.equal(held(list(null, player), answer), false);
    assert.equal(held(list(STALE, player), answer), true);
  }
  const fields = /<form class="la-ask"[\s\S]*?<\/form>/.exec(list(STALE, player))?.[0] ?? "";
  assert.match(fields, /<input[^>]*value="Kid"/);
  assert.equal([...fields.matchAll(/<input[^>]*>/g)].some((m) => /readonly|aria-disabled/i.test(m[0])), false);

  const group: Group = {
    name: "Tuesday table",
    members: [KID],
    writer: KID,
    campaign: null,
    campaigns: [],
    published: false,
    draft: false,
    revision: 1,
  };
  const card = (stale: boolean) =>
    renderToStaticMarkup(
      createElement(RecapCard, {
        recap: {
          group,
          reading: false,
          edits: NO_EDITS,
          asking: false,
          said: null,
          owed: false,
          stillUnread: false,
          by: "owner",
          refs: { card: { current: null }, title: { current: null }, line: { current: null } },
          edit() {},
          setAsking() {},
          again() {},
        } as never,
        choices: [{ email: KID, foundry: true, admin: false }],
        held: false,
        stale,
        saving: false,
        onSave() {},
      }),
    );
  const name = /<input[^>]*id="[^"]*"[^>]*>/g;
  const readOnly = (html: string) => [...html.matchAll(name)].some((m) => /readOnly|readonly/.test(m[0]));
  assert.equal(readOnly(card(false)), false);
  assert.equal(readOnly(card(true)), true);
  // Save group waits either way here, with nothing edited to save.
  const selects = (html: string) => [...html.matchAll(/<select[^>]*>/g)].map((m) => m[0].includes('aria-disabled="true"'));
  assert.deepEqual(selects(card(false)), [false, false]);
  assert.deepEqual(selects(card(true)), [true, true]);
  const box = (html: string) => /<input type="checkbox"[^>]*>/.exec(html)?.[0].includes('aria-disabled="true"');
  assert.equal(box(card(false)), false);
  assert.equal(box(card(true)), true);
});
