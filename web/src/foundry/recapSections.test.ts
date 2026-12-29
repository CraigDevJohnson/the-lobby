import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runnerImport } from "vite";
import { draftOf, EMPTY_CARD, PUBLISHED, SESSION_11, SESSION_12 } from "./recap.fixtures.ts";
import type { AdminGroup } from "../recapGroup/group.ts";
import { START as NOT_ASKED, type Held } from "../recapGroup/groupRequests.ts";
import { formOf, START, type Draft, type Players, type Recap, type Save, type Step } from "./recap.ts";

const { module: view } = await runnerImport(import.meta.dirname + "/RecapSections.tsx");

const GROUP: AdminGroup = {
  name: "Tuesday table",
  members: ["amy@example.test"],
  writer: "amy@example.test",
  campaign: null,
  campaigns: ["Lantern Road"],
  published: false,
  draft: true,
  revision: 3,
  roster: ["amy@example.test", "ben@example.test"],
};
const settings = (over: Partial<Held<AdminGroup>> = {}) => ({
  ...NOT_ASKED,
  group: GROUP,
  by: "admin",
  refs: { card: { current: null }, title: { current: null }, line: { current: null } },
  ...over,
});

const draw = (recap: Recap, group = settings()) => renderToStaticMarkup(createElement(view.RecapSections, { recap, requests: {}, group }));
const text = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").replace(/&#x27;/g, "'");
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map(([tag, words]) => ({
  words,
  off: tag.includes('aria-disabled="true"'),
  quiet: /class="quiet-button( ink-button)?"/.test(tag),
}));

const NONE: Players = { kind: "none" };
function desk(draft: Draft, { save = { kind: "kept", saved: true }, step = { kind: "idle" }, players = NONE, objective }: {
  save?: Save; step?: Step; players?: Players; objective?: string;
} = {}): Recap {
  const kept = formOf(draft.card);
  return { ...START, players, writer: { kind: "open", draft, kept, form: objective === undefined ? kept : { ...kept, objective }, save, step } };
}

test("the prerendered Foundry page has no controls or recap", async () => {
  assert.equal(draw(START), "");
  // The stylesheets play no part in the markup, and the runner can't load them.
  const noStyles = {
    name: "no-styles",
    enforce: "pre" as const,
    resolveId: (id: string) => (id.endsWith(".css") ? "\0no-styles" : null),
    load: (id: string) => (id === "\0no-styles" ? "export {}" : null),
  };
  const { module: site } = await runnerImport(import.meta.dirname + "/../entry-server.tsx", { plugins: [noStyles] });
  const html = site.render("foundry");
  assert.match(html, /class="fd-workspace"/);
  assert.match(html, /Checking Foundry…/);
  assert.match(html, /Join in Foundry/);
  assert.doesNotMatch(html, /recap|previously|Your party|fd-party|portraits|Start Foundry|Stop Foundry|Foundry Admin|For players|Group settings|In the group/i);
});

test("a player's card has the title, the session line and the three parts", () => {
  mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 24, 12) });
  const html = draw({ ...START, players: { kind: "card", card: SESSION_11 } });
  mock.timers.reset();
  assert.equal(
    text(html).trim(),
    [
      "Previously on… Session 11 · played Sat, Dec 12 · 12 days ago",
      `Last decision ${SESSION_11.last_decision}`,
      `Current objective ${SESSION_11.objective}`,
      `Open question ${SESSION_11.open_question}`,
    ].join(" "),
  );
  assert.deepEqual(buttons(html), []);
});

test("a recap that couldn't be loaded is one note that names no group", () => {
  assert.equal(
    text(draw({ ...START, players: { kind: "failed" } })).trim(),
    "Previously on… We couldn’t load the recap just now. You can still check Foundry’s status.",
  );
});

const cards = (html: string) => html.match(/<div class="fd-card fd-recap-card">.*?<\/dl><\/div>/g) ?? [];

test("the preview is the players' card, drawn from the saved draft and never from the form", () => {
  const players: Players = { kind: "card", card: SESSION_12 };
  const [card, preview] = cards(draw(desk(draftOf(SESSION_12, 3, PUBLISHED), { players })));
  assert.ok(card);
  assert.equal(preview, card);

  const typing = draw(desk(draftOf(SESSION_12, 3), { save: { kind: "unsaved" }, objective: "Find the chapel." }));
  assert.equal(cards(typing)[0], card);
  assert.match(typing, /<textarea[^>]*>Find the chapel\.<\/textarea>/);
  assert.match(cards(draw(desk(draftOf(EMPTY_CARD, 1))))[0], /<dt>Open question<\/dt><dd>Not written yet<\/dd>/);
});

test("every recap control is quiet or ink, whatever the writer is doing", () => {
  const live = draftOf(SESSION_12, 3, PUBLISHED, true);
  const at = (step: Step, save?: Save) => buttons(draw(desk(live, { step, save })));
  const sent = formOf(SESSION_12);
  const states = [
    at({ kind: "idle" }),
    at({ kind: "asking" }),
    at({ kind: "sending", of: "publish" }),
    at({ kind: "sending", of: "withdraw" }),
    at({ kind: "lost", checking: false }),
    at({ kind: "idle" }, { kind: "failed" }),
    at({ kind: "idle" }, { kind: "saving", sent, again: true }),
    at({ kind: "idle" }, { kind: "conflict" }),
    buttons(draw({ ...START, writer: { kind: "unread", checking: false } })),
  ];
  for (const state of states) {
    assert.ok(state.length > 0);
    assert.ok(state.every((b) => b.quiet), JSON.stringify(state));
  }
  assert.deepEqual(states[0].map((b) => [b.words, b.off]), [["Publish these changes", false], ["Withdraw", false]]);
  assert.deepEqual(states[1].map((b) => b.words), ["Keep it published", "Yes, withdraw"]);
  assert.deepEqual(states[3].map((b) => [b.words, b.off]), [["Keep it published", true], ["Withdrawing…", true]]);
  assert.deepEqual(states[4].map((b) => b.words), ["Check the recap"]);
  assert.deepEqual(states[7].slice(0, 2).map((b) => b.words), ["Use the saved draft", "Save my words over it"]);
});

test("Publish is there and unavailable until the words are saved", () => {
  const live = draftOf(SESSION_12, 3, PUBLISHED);
  const publish = (save: Save) => buttons(draw(desk(live, { save }))).find((b) => b.words.startsWith("Publish"));
  assert.equal(publish({ kind: "kept", saved: true }), undefined);
  for (const save of [{ kind: "unsaved" }, { kind: "saving", sent: formOf(SESSION_12), again: false }, { kind: "failed" }, { kind: "conflict" }] as const) {
    assert.equal(publish(save)?.off, true, save.kind);
  }
});

test("the recap speaks through a status region of its own", () => {
  const html = draw({ ...START, writer: { kind: "ended", unsaved: false }, said: "This page can no longer write the recap." });
  assert.match(html, /<p class="visually-hidden" role="status">This page can no longer write the recap\.<\/p>/);
  assert.doesNotMatch(html, /Write the recap|<button|<textarea/);
});

test("the group's settings are drawn for a Foundry Admin alone, after the writer's part", () => {
  const writer = desk(draftOf(SESSION_12, 3));
  for (const kind of ["none", "ended"] as const) assert.doesNotMatch(draw({ ...writer, settings: kind }), /Group settings|@example\.test|Tuesday table|<select/);
  assert.match(text(draw({ ...writer, settings: "ended" })), /This page can no longer change the group\./);

  const html = draw({ ...writer, settings: "open" });
  assert.deepEqual([...html.matchAll(/<h2[^>]*>([^<]*)</g)].map(([, words]) => words), ["Write the recap", "Group settings"]);
  assert.match(html, /<input[^>]*value="Tuesday table"/);
  assert.match(html, /<option value="ben@example\.test">ben@example\.test<\/option>/);
  assert.deepEqual(buttons(html).at(-1), { words: "Save group", off: true, quiet: true });
});

test("a group that couldn't be read is one line and Check again, and leaves the recap as it was", () => {
  const writer = desk(draftOf(SESSION_12, 3));
  const html = draw({ ...writer, settings: "open" }, settings({ group: null }));
  assert.match(text(html), /We couldn’t read the group just now\./);
  assert.deepEqual(buttons(html).map((b) => [b.words, b.off]), [["Publish session 12", false], ["Check again", false]]);
});

test("the settings and the card wait for each other's save", () => {
  const edits = { ...NOT_ASKED.edits, name: "Lantern crew" };
  const live = desk(draftOf(SESSION_12, 3, PUBLISHED, true));
  const at = (recap: Recap) => buttons(draw(recap, settings({ edits }))).map((b) => [b.words, b.off]);
  assert.deepEqual(at({ ...live, settings: "open" }), [["Publish these changes", false], ["Withdraw", false], ["Save group", false]]);
  assert.deepEqual(at({ ...live, settings: "saving" }), [["Publish these changes", true], ["Withdraw", true], ["Saving…", true]]);
  const typing = desk(draftOf(SESSION_12, 3, PUBLISHED, true), { save: { kind: "unsaved" } });
  assert.deepEqual(at({ ...typing, settings: "open" }).at(-1), ["Save group", true]);
});
