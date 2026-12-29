import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runnerImport } from "vite";
import { removeQuestion, type Member, type Roster } from "./members.ts";
import {
  differs,
  formOf,
  foundryAsk,
  getGroup,
  listedEdits,
  mayWrite,
  NO_EDITS,
  parseGroup,
  placeNote,
  refusedLine,
  removalEnds,
  savedLine,
  saveEnds,
  saveGroup,
  saveQuestion,
  standingLine,
  takesCardDown,
  unreadLine,
  writerLine,
  writerNote,
  type Edits,
  type Form,
  type Group,
} from "./recap.ts";

const OWNER = "owner@example.test";
const AMY = "amy@example.test";
const BEN = "ben@example.test";
const CAT = "cat@example.test";

const member = (email: string, ...tools: string[]): Member => ({ email, tools, addedAt: null, lastHere: null, devices: 0 });

// The list's order: the Owner, then A to Z. Cat can't open Foundry.
const ROSTER: Roster = {
  you: OWNER,
  members: [member(OWNER, "lobby-admin", "foundry"), member(AMY, "foundry"), member(BEN, "foundry"), member(CAT, "foundry-admin")],
};

const group = (over: Partial<Group> = {}): Group => ({
  name: "Tuesday table",
  members: [AMY, BEN],
  writer: AMY,
  campaign: null,
  campaigns: ["Lantern Road", "The Test Campaign"],
  published: true,
  draft: true,
  revision: 7,
  ...over,
});
const form = (over: Partial<Form> = {}): Form => ({ name: "Tuesday table", members: [AMY, BEN], writer: AMY, campaign: null, ...over });
const edits = (over: Partial<Edits> = {}): Edits => ({ ...NO_EDITS, ...over });

test("the site's answer is read whole or not at all, and nothing but who is in the group and where the card stands is kept", () => {
  assert.deepEqual(parseGroup({ ...group(), recap: { last_decision: "The lamp stays lit" }, session: 11, played_on: "2026-12-12" }), group());
  assert.deepEqual(
    parseGroup({ name: "", members: [], writer: "", campaign: null, campaigns: [], published: false, draft: false, revision: 0 }),
    { name: "", members: [], writer: "", campaign: null, campaigns: [], published: false, draft: false, revision: 0 },
  );
  assert.deepEqual(
    parseGroup({ ...group({ campaign: "The Test Campaign" }) }),
    group({ campaign: "The Test Campaign" }),
  );
  // The page warns by published and draft, so an answer without one is not read.
  for (const part of Object.keys(group())) assert.equal(parseGroup({ ...group(), [part]: undefined }), null, part);
  for (const bad of [
    null,
    [],
    "group",
    { ...group(), members: [AMY, 7] },
    { ...group(), campaign: "" },
    { ...group(), campaign: 7 },
    { ...group(), campaign: "Not Offered" },
    { ...group(), campaigns: [""] },
    { ...group(), campaigns: [7] },
    { ...group(), revision: "7" },
    { ...group(), published: "yes" },
  ]) {
    assert.equal(parseGroup(bad), null);
  }
});

test("the form is what the Owner changed over what the site has now, in the list's order", () => {
  assert.deepEqual(formOf(group({ members: [BEN, AMY] }), NO_EDITS, ROSTER), form());
  const changed = edits({ name: "Lantern crew", places: new Map([[OWNER, true], [BEN, false]]), writer: BEN, campaign: "The Test Campaign" });
  assert.deepEqual(formOf(group(), changed, ROSTER), { name: "Lantern crew", members: [OWNER, AMY], writer: BEN, campaign: "The Test Campaign" });
  // Selecting None overrides a saved campaign.
  assert.equal(formOf(group({ campaign: "The Test Campaign" }), edits({ campaign: null }), ROSTER).campaign, null);
  // An unsaved campaign that left the offered list falls back to the saved campaign.
  assert.equal(formOf(group({ campaigns: ["Lantern Road"] }), edits({ campaign: "The Test Campaign" }), ROSTER).campaign, null);
  assert.equal(
    formOf(group({ campaign: "Lantern Road", campaigns: ["Lantern Road"] }), edits({ campaign: "The Test Campaign" }), ROSTER).campaign,
    "Lantern Road",
  );
  // Another tab gave Cat a place meanwhile. It shows, and a save keeps it.
  assert.deepEqual(formOf(group({ members: [AMY, BEN, CAT], revision: 8 }), changed, ROSTER).members, [OWNER, AMY, CAT]);
});

test("an address the list no longer has is not offered, and one invited again starts with no place", () => {
  const without = { ...ROSTER, members: ROSTER.members.filter((m) => m.email !== BEN) };
  const chosen = edits({ name: "Lantern crew", places: new Map([[BEN, true], [CAT, true]]), writer: BEN, campaign: "Lantern Road" });
  assert.deepEqual(formOf(group(), chosen, without), { name: "Lantern crew", members: [AMY, CAT], writer: "", campaign: "Lantern Road" });
  // The site's answer has neither after the removal, and Ben is invited again.
  const after = group({ members: [AMY] });
  assert.deepEqual(formOf(after, listedEdits(chosen, without), ROSTER), { name: "Lantern crew", members: [AMY, CAT], writer: AMY, campaign: "Lantern Road" });
  assert.deepEqual(formOf(after, listedEdits(chosen, ROSTER), ROSTER), { name: "Lantern crew", members: [AMY, BEN, CAT], writer: BEN, campaign: "Lantern Road" });
});

test("there is something to save once the form differs from what the site would keep", () => {
  assert.equal(differs(group(), form(), ROSTER), false);
  assert.equal(differs(group(), form({ name: "  Tuesday   table " }), ROSTER), false);
  assert.equal(differs(group(), form({ name: "" }), ROSTER), true);
  assert.equal(differs(group(), form({ members: [AMY] }), ROSTER), true);
  assert.equal(differs(group(), form({ writer: "" }), ROSTER), true);
  assert.equal(differs(group(), form({ campaign: "The Test Campaign" }), ROSTER), true);
  assert.equal(differs(group({ campaign: "The Test Campaign" }), form({ campaign: null }), ROSTER), true);
  assert.equal(differs(group({ campaign: "The Test Campaign" }), form({ campaign: "The Test Campaign" }), ROSTER), false);
  // Ticked and unticked again is no change.
  assert.equal(differs(group(), formOf(group(), edits({ places: new Map([[BEN, true]]) }), ROSTER), ROSTER), false);
});

test("a save takes away what the site takes away, and a save that takes nothing asks nothing", () => {
  const both = { card: true, draft: true };
  const none = { card: false, draft: false };
  // Another writer, or none.
  assert.deepEqual(saveEnds(group(), form({ writer: BEN })), both);
  assert.deepEqual(saveEnds(group(), form({ writer: "" })), both);
  assert.deepEqual(saveEnds(group({ published: false }), form({ writer: BEN })), { card: false, draft: true });
  assert.deepEqual(saveEnds(group({ draft: false }), form({ writer: BEN })), { card: true, draft: false });
  // The writer still named, without a place.
  assert.deepEqual(saveEnds(group(), form({ members: [BEN] })), { card: true, draft: false });
  assert.deepEqual(saveEnds(group({ published: false }), form({ members: [BEN] })), none);
  // A name, a campaign, and anyone else's place.
  for (const same of [form({ name: "Lantern crew" }), form({ campaign: "The Test Campaign" }), form({ members: [AMY] }), form({ members: [OWNER, AMY, BEN, CAT] })]) {
    assert.deepEqual(saveEnds(group(), same), none);
    assert.equal(saveQuestion(group(), same), "");
  }
  // The first writer, with nothing written yet.
  const fresh = group({ writer: "", published: false, draft: false });
  assert.equal(saveQuestion(fresh, form({ writer: BEN })), "");
  // A draft left by a writer who is no longer a Member goes with any save.
  const left = group({ members: [BEN], writer: "", published: false });
  assert.deepEqual(saveEnds(left, form({ members: [BEN], writer: "", name: "Lantern crew" })), { card: false, draft: true });
});

test("the question names exactly which of the two a save takes away", () => {
  const start = "Save the group? amy@example.test won’t write the recap any more, so ";
  assert.equal(saveQuestion(group(), form({ writer: BEN })), `${start}the published card comes down and their draft is deleted. It can’t be undone.`);
  assert.equal(saveQuestion(group({ draft: false }), form({ writer: "" })), `${start}the published card comes down. It can’t be undone.`);
  assert.equal(saveQuestion(group({ published: false }), form({ writer: "" })), `${start}their draft is deleted. It can’t be undone.`);
  const out = "Save the group? amy@example.test writes the recap and won’t have a place in the group, so the published card comes down. Giving the place back doesn’t bring it back.";
  assert.equal(saveQuestion(group(), form({ members: [BEN] })), `${out} Their draft stays.`);
  assert.equal(saveQuestion(group({ draft: false }), form({ members: [BEN] })), out);
  assert.equal(
    saveQuestion(group({ writer: "", published: false }), form({ writer: BEN })),
    "Save the group? The last writer isn’t a Member any more, so the draft they left is deleted. It can’t be undone.",
  );
});

test("what a save did is said by what the site had and has", () => {
  assert.equal(savedLine(group(), group({ name: "Lantern crew", revision: 8 })), "Group saved.");
  assert.equal(savedLine(group(), group({ writer: BEN, published: false, draft: false })), "Group saved. The published card came down. The draft was deleted.");
  assert.equal(savedLine(group(), group({ members: [BEN], published: false })), "Group saved. The published card came down.");
  assert.equal(savedLine(group({ published: false }), group({ writer: "", published: false, draft: false })), "Group saved. The draft was deleted.");
});

test("a save the site refused or may have made says so beside what the site has now", () => {
  for (const why of ["conflict", "not_member"] as const) assert.match(refusedLine(why), /nothing was saved.*This is what the site has now\.$/i);
  for (const why of ["unsure", "lost"] as const) assert.match(refusedLine(why), /^We couldn’t tell whether.*This is what the site has now\.$/);
  // While the group can't be read, nothing is claimed about the save.
  assert.equal(unreadLine(false), "We couldn’t read the group just now.");
  assert.equal(unreadLine(true), "We couldn’t read the group just now. Check again to see whether your change was saved.");
});

test("the card says whether one is published, and who can't read or write yet and why", () => {
  assert.equal(standingLine(group()), "A card is published.");
  assert.equal(standingLine(group({ published: false })), "No card is published.");
  assert.equal(placeNote(ROSTER.members[1]), "");
  // Foundry Admin doesn't open Foundry's page.
  assert.equal(placeNote(ROSTER.members[3]), "Can’t open Foundry yet");
  assert.equal(writerNote(form(), ROSTER), "");
  assert.equal(writerNote(form({ writer: "" }), ROSTER), "");
  assert.equal(writerNote(form({ members: [BEN] }), ROSTER), "amy@example.test can’t write yet. They need a place in the group.");
  assert.equal(writerNote(form({ members: [CAT], writer: CAT }), ROSTER), "cat@example.test can’t write yet. They need Foundry.");
  assert.equal(writerNote(form({ writer: CAT }), ROSTER), "cat@example.test can’t write yet. They need a place in the group and Foundry.");
  assert.equal(writerLine(false), "Writes the Foundry recap.");
  assert.equal(writerLine(true), "You write the Foundry recap.");
});

test("taking Foundry asks about the writer's published card alone, and about anyone when the group can't be read", () => {
  assert.equal(takesCardDown(group(), AMY), true);
  assert.equal(takesCardDown(group({ published: false }), AMY), false);
  assert.equal(takesCardDown(group(), BEN), false);
  assert.equal(takesCardDown(null, BEN), true);
  // Only a question about the one who may write needs a fresh answer first.
  assert.equal(mayWrite(group({ published: false }), AMY), true);
  assert.equal(mayWrite(group(), BEN), false);
  assert.equal(mayWrite(null, BEN), true);

  assert.deepEqual(foundryAsk(group(), AMY, false), {
    question:
      "Take Foundry from amy@example.test? They write the Foundry recap, so its published card comes down. Giving Foundry back doesn’t bring it back. The draft stays.",
    keep: "Keep Foundry",
    confirm: "Yes, take Foundry",
  });
  assert.match(foundryAsk(group({ writer: OWNER }), OWNER, true).question, /^Take Foundry from yourself\? You write the Foundry recap, so its published card comes down\./);
  assert.match(foundryAsk(null, BEN, false).question, /We couldn’t read the Foundry recap\. If they write it, its published card comes down\./);
  // The writer withdrew the card while the question was open.
  assert.equal(foundryAsk(group({ published: false }), AMY, false).question, "Take Foundry from amy@example.test? No recap card comes down.");
});

test("Remove's question says what goes with the recap's writer, and reads as it did for anyone else", () => {
  const asks = (g: Group | null, email: string) => removeQuestion(email, removalEnds(g, email));
  assert.equal(
    asks(group(), AMY),
    "Remove amy@example.test? This ends their access to their Cabinets and deletes their personal wish list, connected calendars, remembered teams and any Member link. They write the Foundry recap, so its published card comes down, its draft is deleted and its group has no writer. It can’t be undone.",
  );
  assert.equal(removalEnds(group({ published: false }), AMY), "They write the Foundry recap, so its draft is deleted and its group has no writer.");
  assert.equal(removalEnds(group({ draft: false }), AMY), "They write the Foundry recap, so its published card comes down and its group has no writer.");
  assert.equal(removalEnds(group({ published: false, draft: false }), AMY), "They write the Foundry recap, so its group has no writer.");
  assert.match(asks(null, BEN), /any Member link\. If they write the Foundry recap, its published card comes down, its draft is deleted and its group has no writer\. It can’t be undone\.$/);
  // Ben has a place in the group and Cat has none.
  for (const email of [BEN, CAT]) assert.equal(asks(group(), email), removeQuestion(email));
});

// The site's side of a call, and what each call sent it.
const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});
function site(...answers: ([number, unknown] | "lost")[]) {
  const calls: { path: string; method: string; body: unknown }[] = [];
  globalThis.fetch = async (path, init) => {
    calls.push({ path: String(path), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const answer = answers.shift();
    if (!answer || answer === "lost") throw new TypeError("the connection was lost");
    return Response.json(answer[1], { status: answer[0] });
  };
  return calls;
}

test("the group is read from Lobby Admin's own route, and an answer the page can't use is no group", async () => {
  const calls = site([200, group()], [503, { code: "unavailable" }], [403, { code: "no_access" }], [200, { name: "Tuesday table" }], "lost");
  assert.deepEqual(await getGroup(), group());
  for (let i = 0; i < 4; i++) assert.equal(await getGroup(), null);
  assert.deepEqual(calls[0], { path: "/api/lobby/recap", method: "GET", body: undefined });
});

test("a save sends the whole form against the revision it was made from, and tells a refusal from a lost answer", async () => {
  const saved = group({ name: "Lantern crew", revision: 8 });
  const calls = site(
    [200, saved],
    [409, { code: "conflict" }],
    [404, { code: "not_member" }],
    [401, { code: "signed_out" }],
    [403, { code: "no_access" }],
    [403, { code: "cross_site" }],
    [503, { code: "unavailable" }],
    [200, {}],
    "lost",
  );
  const sent = form({ name: "Lantern crew", writer: "", campaign: "The Test Campaign" });
  assert.deepEqual(await saveGroup(7, sent), { kind: "group", group: saved });
  assert.deepEqual(calls[0], { path: "/api/lobby/recap", method: "POST", body: { revision: 7, name: "Lantern crew", members: [AMY, BEN], writer: "", campaign: "The Test Campaign" } });
  const whys = [];
  for (let i = 0; i < 8; i++) {
    const answer = await saveGroup(7, sent);
    whys.push(answer.kind === "refused" && answer.why);
  }
  assert.deepEqual(whys, ["conflict", "not_member", "lost", "lost", "unsure", "unsure", "unsure", "unsure"]);
});

test("a save sends campaign as null when None is chosen", async () => {
  const saved = group({ campaign: null, revision: 8 });
  const calls = site([200, saved]);
  assert.deepEqual(await saveGroup(7, form({ campaign: null })), { kind: "group", group: saved });
  assert.equal((calls[0].body as { campaign: unknown }).campaign, null);
});

test("saving a name after a refreshed list drops an unsaved campaign keeps the saved campaign, while explicit None clears it", async () => {
  const refreshed = parseGroup(group({ campaign: "Lantern Road", campaigns: ["Lantern Road"] }));
  assert.ok(refreshed);
  assert.equal(differs(refreshed, formOf(refreshed, edits({ campaign: "The Test Campaign" }), ROSTER), ROSTER), false);
  const unsaved = edits({ name: "Wednesday table", campaign: "The Test Campaign" });
  const keptForm = formOf(refreshed, unsaved, ROSTER);
  assert.equal(differs(refreshed, keptForm, ROSTER), true);

  const clearedForm = formOf(refreshed, edits({ name: "Wednesday table", campaign: null }), ROSTER);
  assert.equal(differs(refreshed, clearedForm, ROSTER), true);

  const calls = site(
    [200, group({ name: "Wednesday table", campaign: "Lantern Road", campaigns: ["Lantern Road"], revision: 8 })],
    [200, group({ name: "Wednesday table", campaign: null, campaigns: ["Lantern Road"], revision: 9 })],
  );
  assert.equal((await saveGroup(refreshed.revision, keptForm)).kind, "group");
  assert.deepEqual(calls[0], {
    path: "/api/lobby/recap",
    method: "POST",
    body: { revision: 7, name: "Wednesday table", members: [AMY, BEN], writer: AMY, campaign: "Lantern Road" },
  });

  assert.equal((await saveGroup(8, clearedForm)).kind, "group");
  assert.deepEqual(calls[1], {
    path: "/api/lobby/recap",
    method: "POST",
    body: { revision: 8, name: "Wednesday table", members: [AMY, BEN], writer: AMY, campaign: null },
  });
});

test("the Campaign select puts None first and lists the offered campaigns", async () => {
  const { module: card } = await runnerImport(import.meta.dirname + "/RecapCard.tsx");
  const g = group({ campaign: "The Test Campaign" });
  const html = renderToStaticMarkup(
    createElement(card.RecapCard, {
      recap: {
        group: g,
        reading: false,
        edits: NO_EDITS,
        asking: false,
        said: null,
        owed: false,
        stillUnread: false,
        refs: { card: { current: null }, title: { current: null }, line: { current: null } },
        edit() {},
        setAsking() {},
        again() {},
      },
      roster: ROSTER,
      held: false,
      saving: false,
      onSave() {},
    }),
  );
  assert.match(
    html,
    /<label[^>]*>Campaign<\/label><select[^>]*><option value="">None<\/option><option value="Lantern Road">Lantern Road<\/option><option value="The Test Campaign" selected="">The Test Campaign<\/option><\/select>/,
  );
});

test("nothing on Lobby Admin names a route that answers a card's text", () => {
  const here = new URL("./", import.meta.url);
  const page = readdirSync(here).filter((name) => /\.tsx?$/.test(name) && !name.endsWith(".test.ts"));
  assert.ok(page.includes("recap.ts") && page.includes("Admin.tsx"));
  for (const name of page) assert.doesNotMatch(readFileSync(new URL(name, here), "utf8"), /\/api\/foundry\//, name);
});
