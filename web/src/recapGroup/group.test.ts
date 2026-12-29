import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runnerImport } from "vite";
import {
  ADMIN,
  differs,
  formOf,
  getGroup,
  listedEdits,
  NO_EDITS,
  OWNER,
  parseAdminGroup,
  parseGroup,
  placeNote,
  refusedLine,
  savedLine,
  saveGroup,
  saveQuestion,
  standingLine,
  unreadLine,
  writerNote,
  type Choice,
  type Edits,
  type Form,
  type Group,
} from "./group.ts";

const OLA = "ola@example.test";
const AMY = "amy@example.test";
const BEN = "ben@example.test";
const CAT = "cat@example.test";
const DOT = "dot@example.test";

// Lobby Admin's list: the Owner, then A to Z. Cat can't open Foundry, and Dot
// is a Foundry Admin.
const LISTED: Choice[] = [
  { email: OLA, foundry: true, admin: false },
  { email: AMY, foundry: true, admin: false },
  { email: BEN, foundry: true, admin: false },
  { email: CAT, foundry: false, admin: false },
  { email: DOT, foundry: true, admin: true },
];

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

test("the form is what was changed over what the site has now, in the list's order", () => {
  assert.deepEqual(formOf(group({ members: [BEN, AMY] }), NO_EDITS, LISTED), form());
  const changed = edits({ name: "Lantern crew", places: new Map([[OLA, true], [BEN, false]]), writer: BEN, campaign: "The Test Campaign" });
  assert.deepEqual(formOf(group(), changed, LISTED), { name: "Lantern crew", members: [OLA, AMY], writer: BEN, campaign: "The Test Campaign" });
  // Selecting None overrides a saved campaign.
  assert.equal(formOf(group({ campaign: "The Test Campaign" }), edits({ campaign: null }), LISTED).campaign, null);
  // An unsaved campaign that left the offered list falls back to the saved campaign.
  assert.equal(formOf(group({ campaigns: ["Lantern Road"] }), edits({ campaign: "The Test Campaign" }), LISTED).campaign, null);
  assert.equal(
    formOf(group({ campaign: "Lantern Road", campaigns: ["Lantern Road"] }), edits({ campaign: "The Test Campaign" }), LISTED).campaign,
    "Lantern Road",
  );
  // Another tab gave Cat a place meanwhile. It shows, and a save keeps it.
  assert.deepEqual(formOf(group({ members: [AMY, BEN, CAT], revision: 8 }), changed, LISTED).members, [OLA, AMY, CAT]);
});

test("an address the list no longer has is not offered, and one invited again starts with no place", () => {
  const without = LISTED.filter((c) => c.email !== BEN);
  const chosen = edits({ name: "Lantern crew", places: new Map([[BEN, true], [CAT, true]]), writer: BEN, campaign: "Lantern Road" });
  assert.deepEqual(formOf(group(), chosen, without), { name: "Lantern crew", members: [AMY, CAT], writer: "", campaign: "Lantern Road" });
  // The site's answer has neither after the removal, and Ben is invited again.
  const after = group({ members: [AMY] });
  assert.deepEqual(formOf(after, listedEdits(chosen, without), LISTED), { name: "Lantern crew", members: [AMY, CAT], writer: AMY, campaign: "Lantern Road" });
  assert.deepEqual(formOf(after, listedEdits(chosen, LISTED), LISTED), { name: "Lantern crew", members: [AMY, BEN, CAT], writer: BEN, campaign: "Lantern Road" });
});

test("there is something to save once the form differs from what the site would keep", () => {
  assert.equal(differs(group(), form(), LISTED), false);
  assert.equal(differs(group(), form({ name: "  Tuesday   table " }), LISTED), false);
  assert.equal(differs(group(), form({ name: "" }), LISTED), true);
  assert.equal(differs(group(), form({ members: [AMY] }), LISTED), true);
  assert.equal(differs(group(), form({ writer: "" }), LISTED), true);
  assert.equal(differs(group(), form({ campaign: "The Test Campaign" }), LISTED), true);
  assert.equal(differs(group({ campaign: "The Test Campaign" }), form({ campaign: null }), LISTED), true);
  assert.equal(differs(group({ campaign: "The Test Campaign" }), form({ campaign: "The Test Campaign" }), LISTED), false);
  // Ticked and unticked again is no change.
  assert.equal(differs(group(), formOf(group(), edits({ places: new Map([[BEN, true]]) }), LISTED), LISTED), false);
});

test("a save that names another writer, or none, asks about exactly what the site takes away", () => {
  const start = "Save the group? amy@example.test won’t be the writer any more, so ";
  for (const by of ["owner", "admin"] as const) {
    const asks = (g: Group, f: Form) => saveQuestion(g, f, LISTED, by);
    assert.equal(asks(group(), form({ writer: BEN })), `${start}the published card comes down and the draft is deleted. It can’t be undone.`);
    assert.equal(asks(group({ draft: false }), form({ writer: "" })), `${start}the published card comes down. It can’t be undone.`);
    assert.equal(asks(group({ published: false }), form({ writer: "" })), `${start}the draft is deleted. It can’t be undone.`);
    assert.equal(asks(group({ published: false, draft: false }), form({ writer: BEN })), "");
    // A Foundry Admin can write for a group with no writer, and naming its
    // first one takes that away too.
    assert.equal(
      asks(group({ writer: "" }), form({ writer: BEN })),
      "Save the group? ben@example.test becomes the writer, so the published card comes down and the draft is deleted. It can’t be undone.",
    );
    assert.equal(asks(group({ writer: "", published: false, draft: false }), form({ writer: BEN })), "");
    // A name, a campaign, and anyone else's place.
    for (const same of [form({ name: "Lantern crew" }), form({ campaign: "The Test Campaign" }), form({ members: [AMY] }), form({ members: [OLA, AMY, BEN, CAT] })]) {
      assert.equal(asks(group(), same), "");
    }
  }
});

test("a writer who loses only their place is asked about by what could come down", () => {
  const out =
    "Save the group? amy@example.test is the writer and won’t have a place in the group. If they published the card and aren’t a Foundry Admin, it comes down. Giving the place back doesn’t bring it back.";
  const asks = (g: Group, f: Form) => saveQuestion(g, f, LISTED, "owner");
  assert.equal(asks(group(), form({ members: [BEN] })), `${out} The draft stays.`);
  assert.equal(asks(group({ draft: false }), form({ members: [BEN] })), out);
  assert.equal(asks(group({ published: false }), form({ members: [BEN] })), "");
  // A place that was gone before takes nothing now.
  assert.equal(asks(group({ members: [BEN] }), form({ members: [BEN], name: "Lantern crew" })), "");
  // Dot writes without a place. The Foundry page isn't told that of anyone.
  const dots = group({ members: [AMY, DOT], writer: DOT });
  assert.equal(asks(dots, form({ writer: DOT })), "");
  assert.match(saveQuestion(dots, form({ writer: DOT }), ADMIN.choices({ ...dots, roster: [AMY, BEN, DOT] }), "admin"), /^Save the group\? dot@example\.test is the writer/);
});

test("with no writer to show, only the Owner's save may clear one who was removed", () => {
  const left = group({ members: [BEN], writer: "" });
  const renamed = form({ members: [BEN], writer: "", name: "Lantern crew" });
  assert.equal(
    saveQuestion({ ...left, published: false }, renamed, LISTED, "owner"),
    "Save the group? If the last writer isn’t a Member any more, the draft is deleted. It can’t be undone.",
  );
  assert.equal(saveQuestion(left, renamed, LISTED, "admin"), "");
  assert.equal(saveQuestion({ ...left, published: false, draft: false }, renamed, LISTED, "owner"), "");
});

test("what a save did is said by what the site had and has", () => {
  assert.equal(savedLine(group(), group({ name: "Lantern crew", revision: 8 })), "Group saved.");
  assert.equal(savedLine(group(), group({ writer: BEN, published: false, draft: false })), "Group saved. The published card came down. The draft was deleted.");
  assert.equal(savedLine(group(), group({ members: [BEN], published: false })), "Group saved. The published card came down.");
  assert.equal(savedLine(group({ published: false }), group({ writer: "", published: false, draft: false })), "Group saved. The draft was deleted.");
});

test("a save the site refused or may have made says so beside what the site has now", () => {
  for (const by of ["owner", "admin"] as const) {
    for (const why of ["conflict", "not_member"] as const) assert.match(refusedLine(why, by), /nothing was saved.*This is what the site has now\.$/i);
    for (const why of ["unsure", "lost"] as const) assert.match(refusedLine(why, by), /^We couldn’t tell whether.*This is what the site has now\.$/);
  }
  // The site doesn't tell a Foundry Admin whether that was a Member.
  assert.doesNotMatch(refusedLine("not_member", "admin"), /Member|removed/);
  // While the group can't be read, nothing is claimed about the save.
  assert.equal(unreadLine(false), "We couldn’t read the group just now.");
  assert.equal(unreadLine(true), "We couldn’t read the group just now. Check again to see whether your change was saved.");
});

test("the form says whether a card is published, and who can't read or write yet and why", () => {
  assert.equal(standingLine(group()), "A card is published.");
  assert.equal(standingLine(group({ published: false })), "No card is published.");
  assert.equal(placeNote(LISTED[1]), "");
  assert.equal(placeNote(LISTED[3]), "Can’t open Foundry yet");
  assert.equal(writerNote(form(), LISTED), "");
  assert.equal(writerNote(form({ writer: "" }), LISTED), "");
  assert.equal(writerNote(form({ members: [BEN] }), LISTED), "amy@example.test can’t write yet. They need a place in the group.");
  assert.equal(writerNote(form({ members: [CAT], writer: CAT }), LISTED), "cat@example.test can’t write yet. They need Foundry.");
  assert.equal(writerNote(form({ writer: CAT }), LISTED), "cat@example.test can’t write yet. They need a place in the group and Foundry.");
  assert.equal(writerNote(form({ writer: DOT }), LISTED), "");
});

test("a Foundry Admin chooses from the answer's own list, which says who opens Foundry and no more", () => {
  const got = parseAdminGroup({ ...group(), roster: [AMY, BEN], devices: 3 });
  assert.deepEqual(got, { ...group(), roster: [AMY, BEN] });
  assert.deepEqual(ADMIN.choices(got!), [{ email: AMY, foundry: true }, { email: BEN, foundry: true }]);
  assert.deepEqual(parseAdminGroup({ ...group(), roster: [] })?.roster, []);
  for (const roster of [undefined, null, AMY, [7]]) assert.equal(parseAdminGroup({ ...group(), roster }), null);
  assert.equal(parseAdminGroup({ ...group(), revision: undefined, roster: [AMY] }), null);
  assert.equal(
    writerNote(form({ members: [BEN] }), ADMIN.choices(got!)),
    "amy@example.test needs a place in the group to write, unless they’re a Foundry Admin.",
  );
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

const ROUTES = [
  [OWNER, "/api/lobby/recap", {}],
  [ADMIN, "/api/foundry/recap/group", { roster: [AMY, BEN] }],
] as const;
const signal = () => new AbortController().signal;

for (const [route, path, more] of ROUTES) {
  test(`the group is read from ${path}, which tells a refusal from an answer the page can't use`, async () => {
    const whole = { ...group(), ...more };
    const calls = site([200, whole], [403, { code: "no_access" }], [401, { code: "signed_out" }], [503, { code: "unavailable" }], [403, null], [200, { name: "Tuesday table" }], "lost");
    assert.deepEqual(await getGroup(route, signal()), whole);
    for (const want of ["lost", "lost", null, null, null, null]) assert.equal(await getGroup(route, signal()), want);
    assert.deepEqual(calls[0], { path, method: "GET", body: undefined });
  });
}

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
  assert.deepEqual(await saveGroup(OWNER, 7, sent), { kind: "group", group: saved });
  assert.deepEqual(calls[0], { path: "/api/lobby/recap", method: "POST", body: { revision: 7, name: "Lantern crew", members: [AMY, BEN], writer: "", campaign: "The Test Campaign" } });
  const whys = [];
  for (let i = 0; i < 8; i++) {
    const answer = await saveGroup(OWNER, 7, sent);
    whys.push(answer.kind === "refused" && answer.why);
  }
  assert.deepEqual(whys, ["conflict", "not_member", "lost", "lost", "unsure", "unsure", "unsure", "unsure"]);
});

test("a Foundry Admin's save sends the same form to their own route, and no list", async () => {
  const saved = { ...group({ revision: 8 }), roster: [AMY, BEN] };
  const calls = site([200, saved]);
  assert.deepEqual(await saveGroup(ADMIN, 7, form()), { kind: "group", group: saved });
  assert.deepEqual(calls, [
    { path: "/api/foundry/recap/group", method: "POST", body: { revision: 7, name: "Tuesday table", members: [AMY, BEN], writer: AMY, campaign: null } },
  ]);
});

test("a save sends campaign as null when None is chosen", async () => {
  const saved = group({ campaign: null, revision: 8 });
  const calls = site([200, saved]);
  assert.deepEqual(await saveGroup(OWNER, 7, form({ campaign: null })), { kind: "group", group: saved });
  assert.equal((calls[0].body as { campaign: unknown }).campaign, null);
});

test("saving a name after a refreshed list drops an unsaved campaign keeps the saved campaign, while explicit None clears it", async () => {
  const refreshed = parseGroup(group({ campaign: "Lantern Road", campaigns: ["Lantern Road"] }));
  assert.ok(refreshed);
  assert.equal(differs(refreshed, formOf(refreshed, edits({ campaign: "The Test Campaign" }), LISTED), LISTED), false);
  const unsaved = edits({ name: "Wednesday table", campaign: "The Test Campaign" });
  const keptForm = formOf(refreshed, unsaved, LISTED);
  assert.equal(differs(refreshed, keptForm, LISTED), true);

  const clearedForm = formOf(refreshed, edits({ name: "Wednesday table", campaign: null }), LISTED);
  assert.equal(differs(refreshed, clearedForm, LISTED), true);

  const calls = site(
    [200, group({ name: "Wednesday table", campaign: "Lantern Road", campaigns: ["Lantern Road"], revision: 8 })],
    [200, group({ name: "Wednesday table", campaign: null, campaigns: ["Lantern Road"], revision: 9 })],
  );
  assert.equal((await saveGroup(OWNER, refreshed.revision, keptForm)).kind, "group");
  assert.deepEqual(calls[0], {
    path: "/api/lobby/recap",
    method: "POST",
    body: { revision: 7, name: "Wednesday table", members: [AMY, BEN], writer: AMY, campaign: "Lantern Road" },
  });

  assert.equal((await saveGroup(OWNER, 8, clearedForm)).kind, "group");
  assert.deepEqual(calls[1], {
    path: "/api/lobby/recap",
    method: "POST",
    body: { revision: 8, name: "Wednesday table", members: [AMY, BEN], writer: AMY, campaign: null },
  });
});

test("the Campaign select puts None first and lists the offered campaigns", async () => {
  const { module: card } = await runnerImport(import.meta.dirname + "/GroupSettings.tsx");
  const g = group({ campaign: "The Test Campaign" });
  const html = renderToStaticMarkup(
    createElement(card.GroupSettings, {
      recap: {
        group: g,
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
      },
      choices: LISTED,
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

test("the shared settings name the two group routes and no other", () => {
  const here = new URL("./", import.meta.url);
  const named = readdirSync(here)
    .filter((name) => /\.tsx?$/.test(name) && !name.endsWith(".test.ts"))
    .flatMap((name) => readFileSync(new URL(name, here), "utf8").match(/\/api\/[a-z/]+/g) ?? []);
  assert.deepEqual(named.sort(), ["/api/foundry/recap/group", "/api/lobby/recap"]);
});
