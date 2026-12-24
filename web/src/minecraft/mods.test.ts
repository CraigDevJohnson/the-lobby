import assert from "node:assert/strict";
import { test } from "node:test";
import {
  adminScene,
  afterMe,
  afterMods,
  START,
  type AdminState,
  changedSince,
  firstSeen,
  countLine,
  findMods,
  grantReply,
  launcherCue,
  ledgerSetting,
  lostAnswer,
  modGrid,
  modsNotice,
  modsOn,
  modsReply,
  needsGrantCheck,
  notOffered,
  enabledLists,
  type ModWorld,
  parseMods,
  stackUnder,
  switched,
  switchReply,
  unswitched,
  differingVersions,
  detailsLabel,
  waitFor,
} from "./mods.ts";

const fawe = {
  id: "fawe",
  name: "FastAsyncWorldEdit",
  version: "2.16.2",
  summary: "Bulk building tools: copy, paste, fill and brushes.",
  source: "https://modrinth.com/mod/fawe",
  default: true,
  enabled: false,
};

test("parseMods keeps each world's mods in the backend's order", () => {
  const worlds = parseMods({
    worlds: [
      { id: "survival", name: "Survival", mods: [{ ...fawe, id: "gsit", name: "GSit", enabled: true }] },
      { id: "creative", name: "Creative", mods: [fawe] },
    ],
  })!;
  assert.deepEqual(
    worlds.map((w) => [w.id, w.name, w.mods.map((m) => [m.id, m.enabled, m.default])]),
    [
      ["survival", "Survival", [["gsit", true, true]]],
      ["creative", "Creative", [["fawe", false, true]]],
    ],
  );
  assert.deepEqual(worlds[1].mods[0], fawe);
});

test("parseMods links a mod only to an https page on Modrinth or GitHub", () => {
  const read = (source: unknown) =>
    parseMods({ worlds: [{ id: "creative", name: "Creative", mods: [{ ...fawe, source }] }] })![0].mods[0].source;
  assert.equal(read("https://modrinth.com/mod/tFLdoQMh"), "https://modrinth.com/mod/tFLdoQMh");
  assert.equal(read("https://github.com/example/mod"), "https://github.com/example/mod");
  for (const bad of [undefined, 7, "", "http://modrinth.com/mod/x", "https://modrinth.com.example.net/x", "javascript:alert(1)", "modrinth.com/mod/x"]) {
    assert.equal(read(bad), "");
  }
});

test("parseMods leaves out what it can't read rather than guessing", () => {
  const worlds = parseMods({
    worlds: [
      { id: "Creative", name: "Bad id", mods: [fawe] },
      { name: "No id", mods: [fawe] },
      {
        id: "creative",
        name: "",
        mods: [
          { ...fawe, enabled: "false" },
          { ...fawe, default: undefined },
          { ...fawe, id: "../fawe" },
          fawe,
          { ...fawe, name: "Twice" },
        ],
      },
      { id: "creative", name: "Twice", mods: [] },
      { id: "adventure", name: "Adventure", mods: "none" },
    ],
  })!;
  assert.deepEqual(
    worlds.map((w) => [w.id, w.name, w.mods.map((m) => m.name)]),
    [
      ["creative", "creative", ["FastAsyncWorldEdit"]],
      ["adventure", "Adventure", []],
    ],
  );
  assert.equal(parseMods({}), null);
  assert.equal(parseMods(null), null);
  assert.deepEqual(parseMods({ worlds: [] }), []);
});

test("a switch says what changed and when it applies", () => {
  const creative = { id: "creative", name: "Creative", mods: [fawe] };
  assert.equal(switched(creative, fawe), "FastAsyncWorldEdit is off in Creative from its next start.");
  assert.equal(
    switched(creative, { ...fawe, enabled: true }),
    "FastAsyncWorldEdit is on in Creative from its next start.",
  );
  assert.match(unswitched("unknown_mod", "FastAsyncWorldEdit"), /doesn’t offer it any more/);
  assert.match(unswitched("unknown_world", "FastAsyncWorldEdit"), /doesn’t have that world any more/);
  assert.match(unswitched("unavailable", "FastAsyncWorldEdit"), /couldn’t tell whether FastAsyncWorldEdit was switched/);
});

test("modGrid lists each mod once by name, with a cell per world in the backend's order", () => {
  const gp = { ...fawe, id: "gp", name: "GriefPrevention", version: "16.18", default: true, enabled: true };
  const lines = modGrid([
    { id: "survival", name: "Survival", mods: [gp, { ...fawe, version: "2.15.0" }] },
    { id: "creative", name: "Creative", mods: [fawe, gp] },
    { id: "adventure", name: "Adventure", mods: [gp] },
  ]);
  assert.deepEqual(
    lines.map((l) => [l.id, l.version, l.cells.map((m) => (m ? m.enabled : null))]),
    [
      // The two worlds run different versions, so the row names neither.
      ["fawe", "", [false, false, null]],
      ["gp", "16.18", [true, true, true]],
    ],
  );
  assert.deepEqual(modGrid([]), []);
});

test("modGrid gives a mod with a build per loader one row", () => {
  const flan = { ...fawe, id: "flan", name: "Flan", enabled: true };
  const lines = modGrid([
    { id: "survival", name: "Survival", mods: [flan] },
    { id: "adventure", name: "Adventure", mods: [{ ...flan, id: "flan-neoforge", enabled: false }] },
  ]);
  assert.deepEqual(
    lines.map((l) => [l.id, l.cells.map((m) => m?.id)]),
    [["flan", ["flan", "flan-neoforge"]]],
  );
});

function versionsAcross(...versions: (string | null)[]) {
  const worlds = versions.map((version, i) => ({
    id: `w${i}`,
    name: `World ${i}`,
    mods: version === null ? [] : [{ ...fawe, version }],
  }));
  const [line] = modGrid(worlds);
  return { shown: line.version, listed: differingVersions(worlds, line).map((v) => [v.id, v.name, v.version]) };
}

test("differingVersions lists each world's version when they differ, leaving out a world without the mod", () => {
  assert.deepEqual(versionsAcross("2.15.0", null, "2.16.2", "2.15.0"), {
    shown: "",
    listed: [
      ["w0", "World 0", "2.15.0"],
      ["w2", "World 2", "2.16.2"],
      ["w3", "World 3", "2.15.0"],
    ],
  });
});

test("differingVersions lists nothing when every world with the mod has the same version", () => {
  assert.deepEqual(versionsAcross("2.16.2", null, "2.16.2"), { shown: "2.16.2", listed: [] });
  assert.deepEqual(versionsAcross(null, "2.16.2"), { shown: "2.16.2", listed: [] });
});

test("differingVersions never takes a version the backend left out for a different one", () => {
  assert.deepEqual(versionsAcross("2.16.2", ""), { shown: "", listed: [] });
  assert.deepEqual(versionsAcross("", "2.16.2", "2.16.2"), { shown: "", listed: [] });
  assert.deepEqual(versionsAcross("", ""), { shown: "", listed: [] });
  assert.deepEqual(versionsAcross("2.15.0", "", "2.16.2").listed, [
    ["w0", "World 0", "2.15.0"],
    ["w1", "World 1", ""],
    ["w2", "World 2", "2.16.2"],
  ]);
});

test("differingVersions compares a mod's builds per loader, and still does after a search", () => {
  const flan = { ...fawe, id: "flan", name: "Flan", version: "1.12.4" };
  const worlds = [
    { id: "survival", name: "Survival", mods: [flan, fawe] },
    { id: "adventure", name: "Adventure", mods: [{ ...flan, id: "flan-neoforge", version: "1.12.1" }] },
  ];
  const [line, ...rest] = findMods(modGrid(worlds), "flan");
  assert.equal(rest.length, 0);
  assert.deepEqual(differingVersions(worlds, line), [
    { id: "survival", name: "Survival", version: "1.12.4" },
    { id: "adventure", name: "Adventure", version: "1.12.1" },
  ]);
});

test("detailsLabel names the versions whenever they differ, and is empty with nothing to open", () => {
  assert.equal(detailsLabel({ cut: false, differ: false }), "");
  assert.equal(detailsLabel({ cut: true, differ: false }), "More");
  assert.equal(detailsLabel({ cut: false, differ: true }), "Compare versions");
  assert.equal(detailsLabel({ cut: true, differ: true }), "Details and versions");
});

test("the wait message identifies the change to wait for and asks for another press", () => {
  const sit = { ...fawe, id: "sit", name: "Sit" };
  const survival = { id: "survival", name: "Survival", mods: [sit] };
  assert.equal(waitFor(survival, sit), "Try again when Sit in Survival finishes switching.");
});

test("modGrid keeps two mods of one name in a world apart, and from a mod named like an id", () => {
  const named = (id: string, name: string) => ({ ...fawe, id, name });
  const lines = modGrid([
    { id: "survival", name: "Survival", mods: [named("a", "Shared"), named("b", "Shared")] },
    { id: "creative", name: "Creative", mods: [named("c", "B"), named("b", "Shared")] },
  ]);
  assert.deepEqual(
    lines.map((l) => [l.name, l.cells.map((m) => m?.id)]),
    [
      ["B", [undefined, "c"]],
      ["Shared", ["a", undefined]],
      ["Shared", ["b", "b"]],
    ],
  );
});

test("modGrid sorts by name whatever the case, numbers in counting order", () => {
  const named = (id: string, name: string) => ({ ...fawe, id, name });
  const lines = modGrid([
    { id: "survival", name: "Survival", mods: [named("z", "voicechat"), named("m10", "Maps 10"), named("g", "GSit")] },
    { id: "creative", name: "Creative", mods: [named("m2", "Maps 2"), named("a", "antiXray")] },
  ]);
  assert.deepEqual(
    lines.map((l) => l.name),
    ["antiXray", "GSit", "Maps 2", "Maps 10", "voicechat"],
  );
});

test("modsOn lists only the mods that are on, in the order the grid shows them", () => {
  const named = (id: string, name: string, enabled = true) => ({ ...fawe, id, name, enabled });
  const survival = {
    id: "survival",
    name: "Survival",
    mods: [named("z", "voicechat"), named("m10", "Maps 10"), named("off", "Chunky", false), named("m2", "Maps 2"), named("a", "antiXray")],
  };
  assert.deepEqual(modsOn(survival), [
    { id: "a", label: "antiXray" },
    { id: "m2", label: "Maps 2" },
    { id: "m10", label: "Maps 10" },
    { id: "z", label: "voicechat" },
  ]);
  assert.deepEqual(
    survival.mods.map((m) => m.id),
    ["z", "m10", "off", "m2", "a"],
  );
  assert.deepEqual(modsOn({ ...survival, mods: [named("off", "Chunky", false)] }), []);
  assert.deepEqual(modsOn({ ...survival, mods: [] }), []);
});

test("an enabled link uses the current world's build even if another world supplies the row", () => {
  const flan = { ...fawe, id: "flan", name: "Flan", enabled: true };
  const survival = { id: "survival", name: "Survival", mods: [flan] };
  const adventure = { id: "adventure", name: "Adventure", mods: [{ ...flan, id: "flan-neoforge" }] };
  assert.equal(modGrid([survival, adventure]).length, 1);
  assert.deepEqual(modsOn(adventure), [{ id: "flan-neoforge", label: "Flan" }]);
  assert.deepEqual(modsOn({ ...adventure, mods: [{ ...adventure.mods[0], enabled: false }] }), []);
  assert.deepEqual(modsOn(survival), [{ id: "flan", label: "Flan" }]);
});

test("modsOn tells apart two mods of one name, even when only one is on", () => {
  const named = (id: string, name: string, enabled: boolean) => ({ ...fawe, id, name, enabled });
  const labels = (b: boolean) =>
    modsOn({ id: "survival", name: "Survival", mods: [named("b", "shared", b), named("a", "Shared", true), named("c", "Other", true)] }).map(
      (m) => m.label,
    );
  assert.deepEqual(labels(true), ["Other", "Shared (a)", "shared (b)"]);
  assert.deepEqual(labels(false), ["Other", "Shared (a)"]);
});

function world(id: string, name: string, mods: [id: string, name: string, enabled: boolean][]) {
  return { id, name, mods: mods.map(([id, name, enabled]) => ({ ...fawe, id, name, enabled })) };
}
function onLists(first: ModWorld, second?: ModWorld) {
  const worlds = second ? [first, second] : [first];
  return enabledLists({ worlds, lines: modGrid(worlds) }, first, second);
}

const read = (lists: ReturnType<typeof enabledLists>) =>
  lists.map(({ title, mods }) => [title, mods.map((m) => [m.world.id, m.id, m.label, m.note].filter(Boolean).join(" | "))]);

test("a count lists its own world until another is picked", () => {
  const survival = world("survival", "Survival", [["sit", "Sit", true], ["flan", "Flan", true], ["ledger", "Ledger", false]]);
  assert.deepEqual(read(onLists(survival)), [["On in Survival", ["survival | flan | Flan", "survival | sit | Sit"]]]);
});

test("comparing two worlds puts their differences first and tells a mod that is off from one not offered", () => {
  const survival = world("survival", "Survival", [["sit", "Sit", true], ["graves", "Graves", true], ["flan", "flan", true], ["chunky", "Chunky", false], ["ledger", "Ledger", true]]);
  const creative = world("creative", "Creative", [["ledger", "Ledger", true], ["worldedit", "WorldEdit", true], ["chunky", "Chunky", true], ["sit", "Sit", false], ["flan", "Flan", true]]);
  assert.deepEqual(read(onLists(survival, creative)), [
    ["On only in Survival: 2", ["survival | graves | Graves | Not offered in Creative", "survival | sit | Sit | Off in Creative"]],
    ["On only in Creative: 2", ["creative | chunky | Chunky | Off in Survival", "creative | worldedit | WorldEdit | Not offered in Survival"]],
    ["On in both: 2", ["survival | flan | flan", "survival | ledger | Ledger"]],
  ]);
  assert.deepEqual(read(onLists(creative, survival))[2], ["On in both: 2", ["creative | flan | Flan", "creative | ledger | Ledger"]]);
});

test("comparing with a world that has nothing on, or the same mods on, says none", () => {
  const survival = world("survival", "Survival", [["sit", "Sit", true]]);
  assert.deepEqual(read(onLists(survival, world("empty", "Empty", []))), [
    ["On only in Survival: 1", ["survival | sit | Sit | Not offered in Empty"]],
    ["On only in Empty: none", []],
    ["On in both: none", []],
  ]);
  assert.deepEqual(read(onLists(survival, { ...survival, id: "copy", name: "Copy" })), [
    ["On only in Survival: none", []],
    ["On only in Copy: none", []],
    ["On in both: 1", ["survival | sit | Sit"]],
  ]);
});

test("comparing takes a build for another loader as the same mod, as the grid does", () => {
  const survival = world("survival", "Survival", [["flan", "Flan", true], ["spark", "spark", true]]);
  const adventure = world("adventure", "Adventure", [["flan-neoforge", "Flan", true], ["spark-neoforge", "spark", false]]);
  assert.deepEqual(read(onLists(survival, adventure)), [
    ["On only in Survival: 1", ["survival | spark | spark | Off in Adventure"]],
    ["On only in Adventure: none", []],
    ["On in both: 1", ["survival | flan | Flan"]],
  ]);
});

test("comparing pairs two builds of one name by id before name", () => {
  const survival = world("survival", "Survival", [["sit-old", "Sit", true], ["sit", "Sit", false]]);
  const creative = world("creative", "Creative", [["sit", "Sit", true]]);
  assert.deepEqual(read(onLists(survival, creative)), [
    ["On only in Survival: 1", ["survival | sit-old | Sit (sit-old) | Not offered in Creative"]],
    ["On only in Creative: 1", ["creative | sit | Sit | Off in Survival"]],
    ["On in both: none", []],
  ]);
  assert.deepEqual(read(onLists(creative, survival)).map(([, mods]) => mods.length), [1, 1, 0]);
});

test("one enabled build cannot account for two different mods with the same name", () => {
  const survival = world("survival", "Survival", [["a", "Sit", true], ["b", "Sit", true]]);
  const creative = world("creative", "Creative", [["c", "Sit", true]]);
  for (const [left, right] of [[survival, creative], [creative, survival]]) {
    const [onlyHere, onlyThere, shared] = onLists(left, right);
    assert.equal(onlyHere.mods.length + shared.mods.length, modsOn(left).length);
    assert.equal(onlyThere.mods.length + shared.mods.length, modsOn(right).length);
    assert.deepEqual(shared.mods, []);
  }
});

test("findMods matches every word typed against the name, id and summary", () => {
  const gp = { ...fawe, id: "gp", name: "GriefPrevention", summary: "Claim land others can't break.", enabled: true };
  const gsit = { ...fawe, id: "gsit", name: "GSit", summary: "Sit on stairs.", enabled: true };
  const lines = modGrid([
    { id: "survival", name: "Survival", mods: [gp, fawe, gsit] },
    { id: "creative", name: "Creative", mods: [{ ...gsit, enabled: false }] },
  ]);
  const ids = (q: string) => findMods(lines, q).map((l) => l.id);
  assert.deepEqual(ids(""), ["fawe", "gp", "gsit"]);
  assert.deepEqual(ids("  claim LAND "), ["gp"]);
  assert.deepEqual(ids("fawe"), ["fawe"]);
  assert.deepEqual(ids("claim brushes"), []);
});

test("changedSince marks a cell only while it differs from the settings first loaded", () => {
  const gsit = { ...fawe, id: "gsit", name: "GSit", enabled: true };
  const first = firstSeen(null, [
    { id: "survival", name: "Survival", mods: [fawe, gsit] },
    { id: "creative", name: "Creative", mods: [fawe] },
  ]);
  assert.equal(changedSince(first, "survival", fawe), false);
  assert.equal(changedSince(first, "survival", { ...fawe, enabled: true }), true);
  // The same mod in another world is its own cell.
  assert.equal(changedSince(first, "creative", fawe), false);
  assert.equal(changedSince(first, "survival", { ...gsit, enabled: false }), true);
  // Switched back to what it was, the mark goes.
  assert.equal(changedSince(first, "survival", gsit), false);
  // A cell the page hasn't shown is never marked, nor is anything before the first load.
  assert.equal(changedSince(first, "creative", gsit), false);
  assert.equal(changedSince(first, "adventure", fawe), false);
  assert.equal(changedSince(null, "survival", { ...fawe, enabled: true }), false);
});

test("firstSeen starts from a list with nothing in it and marks a later switch", () => {
  const none = firstSeen(null, []);
  assert.equal(none.size, 0);
  const first = firstSeen(none, [{ id: "survival", name: "Survival", mods: [fawe] }]);
  assert.equal(changedSince(first, "survival", fawe), false);
  assert.equal(changedSince(first, "survival", { ...fawe, enabled: !fawe.enabled }), true);
});

test("firstSeen never replaces a setting it already has", () => {
  const flipped = { ...fawe, enabled: !fawe.enabled };
  const first = firstSeen(null, [{ id: "survival", name: "Survival", mods: [fawe] }]);
  // The answer to a switch shows the cell again with its new setting.
  const later = firstSeen(first, [{ id: "survival", name: "Survival", mods: [flipped] }]);
  assert.equal(later, first);
  assert.equal(changedSince(later, "survival", flipped), true);
  assert.equal(changedSince(later, "survival", fawe), false);
});

test("firstSeen takes a world or mod that appears later as it first showed", () => {
  const gsit = { ...fawe, id: "gsit", name: "GSit", enabled: true };
  const first = firstSeen(null, [{ id: "survival", name: "Survival", mods: [fawe] }]);
  const later = firstSeen(first, [
    { id: "survival", name: "Survival", mods: [fawe, gsit] },
    { id: "creative", name: "Creative", mods: [gsit] },
  ]);
  assert.notEqual(later, first);
  assert.equal(first.size, 1);
  assert.equal(later.size, 3);
  assert.equal(changedSince(later, "survival", gsit), false);
  assert.equal(changedSince(later, "survival", { ...gsit, enabled: false }), true);
  assert.equal(changedSince(later, "creative", { ...gsit, enabled: false }), true);
});

test("firstSeen keeps a world and a mod apart whatever hyphens their ids hold", () => {
  const first = firstSeen(null, [
    { id: "a", name: "A", mods: [{ ...fawe, id: "b-c", enabled: true }] },
    { id: "a-b", name: "A B", mods: [{ ...fawe, id: "c", enabled: false }] },
  ]);
  assert.equal(first.size, 2);
  assert.equal(changedSince(first, "a", { ...fawe, id: "b-c", enabled: false }), true);
  assert.equal(changedSince(first, "a-b", { ...fawe, id: "c", enabled: false }), false);
});

test("countLine says how many mods there are, or how many the search leaves", () => {
  const line = (matching: number, query = "") => countLine({ total: 10, matching, query });
  assert.equal(line(10), "10 mods");
  assert.equal(countLine({ total: 1, matching: 1, query: " " }), "1 mod");
  assert.equal(line(3, "map"), "3 of 10 mods match your search");
  assert.equal(line(1, "map"), "1 of 10 mods matches your search");
  assert.equal(line(0, "map"), "0 of 10 mods match your search");
});

test("launcherCue names the Launcher as a link only with its grant, and never promises a restart or a running world", () => {
  const said = (launcher: boolean) => {
    const { before, link, after } = launcherCue(launcher);
    return before + link + after;
  };
  assert.equal(launcherCue(true).link, "the Launcher");
  assert.equal(said(true), "Worlds start and stop on the Launcher.");
  assert.equal(launcherCue(false).link, "");
  assert.equal(said(false), "Someone with Launcher access can start or stop the world.");
  for (const launcher of [true, false]) assert.doesNotMatch(said(launcher), /restart|running|ready|your/i);
});

test("notOffered folds the worlds without a mod into one line", () => {
  assert.equal(notOffered([]), "");
  assert.equal(notOffered(["Creative"]), "Not offered in Creative");
  assert.equal(notOffered(["Creative", "Skyblock Summer Camp"]), "Not offered in Creative or Skyblock Summer Camp");
  assert.equal(notOffered(["A", "B", "C"]), "Not offered in A, B or C");
});

test("stackUnder widens with the number of worlds and never drops under a phone's width", () => {
  assert.equal(stackUnder(1), 48);
  // From three worlds the columns' own width sets the mark, with room for a scrollbar.
  assert.equal(stackUnder(3), 49);
  assert.equal(stackUnder(4), 60);
  assert.equal(stackUnder(5), 70);
  // More columns than the page's widest can hold: always stacked.
  assert.equal(stackUnder(8), 9999);
});

test("modsReply confirms the grant only on a mods list or a status and code the site sends past its check", () => {
  const listed = { worlds: [{ id: "creative", name: "Creative", mods: [fawe] }] };
  assert.deepEqual(modsReply(200, listed), { kind: "mods", worlds: parseMods(listed) });
  // The site's own answer, past its check of the grant.
  assert.deepEqual(modsReply(503, { code: "tool_unavailable" }), { kind: "unavailable", confirmed: true });
  // The grant check's own answers, and what comes after it.
  assert.deepEqual(modsReply(401, { code: "signed_out" }), { kind: "signed-out" });
  assert.deepEqual(modsReply(403, { code: "no_access" }), { kind: "denied" });
  assert.deepEqual(modsReply(503, { code: "access_unavailable" }), { kind: "access-failed" });
  assert.deepEqual(modsReply(503, { code: "not_configured" }), { kind: "not-configured" });
  assert.deepEqual(modsReply(404, { code: "no_server" }), { kind: "not-configured" });
  // Answers that may not be the site's: no JSON, no list, a code it doesn't
  // send for this read, or a known code with a status it never sends it with.
  for (const [status, body] of [
    [200, null],
    [200, { nothing: true }],
    [502, null],
    [500, { message: "no code" }],
    [502, { code: "mods_unconfirmed" }],
    [403, { code: "cross_site" }],
    [409, { code: "busy" }],
    [400, { code: "bad_request" }],
    [409, { code: "unknown_mod" }],
    [502, { code: "tool_unavailable" }],
    [200, { code: "tool_unavailable" }],
    [503, { code: "no_access" }],
    [200, { code: "signed_out" }],
    [503, { code: "no_server" }],
  ] as const) {
    assert.deepEqual(modsReply(status, body), { kind: "unavailable", confirmed: false }, `${status} ${JSON.stringify(body)}`);
  }
});

test("switchReply adds a switch's own answers to the mods'", () => {
  const listed = { worlds: [{ id: "creative", name: "Creative", mods: [fawe] }] };
  assert.deepEqual(switchReply(200, listed), { kind: "mods", worlds: parseMods(listed) });
  assert.deepEqual(switchReply(409, { code: "unknown_mod" }), { kind: "refused", code: "unknown_mod" });
  assert.deepEqual(switchReply(409, { code: "unknown_world" }), { kind: "refused", code: "unknown_world" });
  // The site reads a switch's body only past its check of the grant.
  assert.deepEqual(switchReply(400, { code: "bad_request" }), { kind: "unavailable", confirmed: true });
  assert.deepEqual(switchReply(403, { code: "no_access" }), { kind: "denied" });
  assert.deepEqual(switchReply(503, { code: "tool_unavailable" }), { kind: "unavailable", confirmed: true });
  // Its refusals come only with their own status; cross_site comes before the check.
  for (const [status, body] of [
    [503, { code: "unknown_mod" }],
    [409, { code: "busy" }],
    [503, { code: "bad_request" }],
    [403, { code: "cross_site" }],
    [502, null],
  ] as const) {
    assert.deepEqual(switchReply(status, body), { kind: "unavailable", confirmed: false }, `${status} ${JSON.stringify(body)}`);
  }
});

test("grantReply settles the grant only on the players list or a status and code the site sends", () => {
  assert.deepEqual(grantReply(200, { players: [] }), { kind: "unavailable", confirmed: true });
  assert.deepEqual(grantReply(200, { players: [{ edition: "java", name: "Steve" }] }), { kind: "unavailable", confirmed: true });
  // The site sends this only past its check, so the grant holds.
  assert.deepEqual(grantReply(503, { code: "tool_unavailable" }), { kind: "unavailable", confirmed: true });
  assert.deepEqual(grantReply(401, { code: "signed_out" }), { kind: "signed-out" });
  assert.deepEqual(grantReply(403, { code: "no_access" }), { kind: "denied" });
  assert.deepEqual(grantReply(503, { code: "access_unavailable" }), { kind: "access-failed" });
  assert.deepEqual(grantReply(503, { code: "not_configured" }), { kind: "not-configured" });
  assert.deepEqual(grantReply(404, { code: "no_server" }), { kind: "not-configured" });
  for (const [status, body] of [
    [200, null],
    // JSON at 200 that isn't the players list, such as a page in front of the site.
    [200, {}],
    [200, { ok: true }],
    [200, { players: "none" }],
    [200, { code: "tool_unavailable" }],
    [502, null],
    [500, { message: "no code" }],
    [403, { code: "cross_site" }],
    // Neither read that checks the grant sends bad_request.
    [400, { code: "bad_request" }],
    [502, { code: "tool_unavailable" }],
    [503, { code: "signed_out" }],
    [401, { code: "no_access" }],
  ] as const) {
    assert.deepEqual(grantReply(status, body), { kind: "unavailable", confirmed: false }, `${status} ${JSON.stringify(body)}`);
  }
});

test("the page asks the grant-checked read only while the grant is unknown and the mods settled nothing", () => {
  const unsure = { kind: "unavailable" as const, confirmed: false };
  assert.equal(needsGrantCheck("checking", unsure), true);
  assert.equal(needsGrantCheck("granted", unsure), false);
  assert.equal(needsGrantCheck("checking", { kind: "unavailable", confirmed: true }), false);
  assert.equal(needsGrantCheck("checking", { kind: "mods", worlds: [] }), false);
  assert.equal(needsGrantCheck("checking", { kind: "signed-out" }), false);
  // From a panel that replaced the page, a Retry checks again.
  assert.equal(needsGrantCheck("access-failed", unsure), true);
});

// What the page shows for a state: the scene, and the worlds Operators and
// Backups get from the mods.
const page = (state: AdminState) => ({ scene: adminScene(state), worlds: state.known?.map((w) => w.id) ?? null });

test("a mods failure never takes away the grant once the site has shown it", () => {
  const worlds = [{ id: "creative", name: "Creative", mods: [fawe] }];
  const listed = afterMods(START, { kind: "mods", worlds });
  assert.deepEqual(page(listed), { scene: "grid", worlds: ["creative"] });
  // A later read that fails, whoever answered, keeps the grant and the worlds.
  for (const confirmed of [true, false]) {
    assert.deepEqual(page(afterMods(listed, { kind: "unavailable", confirmed })), { scene: "mods-unavailable", worlds: ["creative"] });
  }
  assert.deepEqual(page(afterMods(listed, { kind: "access-failed" })), { scene: "mods-unavailable", worlds: ["creative"] });
  // Only signing out, losing the grant or the server going ends it.
  assert.equal(adminScene(afterMods(listed, { kind: "signed-out" })), "signed-out");
  assert.equal(adminScene(afterMods(listed, { kind: "denied" })), "denied");
  assert.equal(adminScene(afterMods(listed, { kind: "not-configured" })), "not-configured");
});

test("a section answered signed out or no access takes the page at once, whatever the mods last said", () => {
  const worlds = [{ id: "creative", name: "Creative", mods: [fawe] }];
  const listed = afterMods(START, { kind: "mods", worlds });
  assert.equal(adminScene(afterMods(listed, lostAnswer("no_access"))), "denied");
  assert.equal(adminScene(afterMods(listed, lostAnswer("signed_out"))), "signed-out");
  // The grant was shown, then the mods went behind an error page, which
  // settles nothing: the section's own answer still takes the page.
  const behindPage = afterMods(listed, modsReply(502, null));
  assert.equal(adminScene(behindPage), "mods-unavailable");
  assert.equal(adminScene(afterMods(behindPage, lostAnswer("no_access"))), "denied");
  assert.equal(adminScene(afterMods(behindPage, lostAnswer("signed_out"))), "signed-out");
});

test("before the grant is known, only an answer the site gave settles it", () => {
  assert.deepEqual(page(START), { scene: "checking", worlds: null });
  // A mods answer the site gave past its check: the page, with no worlds from the mods.
  assert.deepEqual(page(afterMods(START, modsReply(503, { code: "tool_unavailable" }))), { scene: "mods-unavailable", worlds: null });
  // An error page in front of the site settles nothing on its own...
  const unsure = afterMods(START, modsReply(502, null));
  assert.deepEqual(page(unsure), { scene: "unreachable", worlds: null });
  // ...until the grant-checked read answers: the page, a panel, or still nothing.
  assert.deepEqual(page(afterMods(START, grantReply(200, { players: [] }))), { scene: "mods-unavailable", worlds: null });
  assert.equal(adminScene(afterMods(START, grantReply(401, { code: "signed_out" }))), "signed-out");
  assert.equal(adminScene(afterMods(START, grantReply(403, { code: "no_access" }))), "denied");
  assert.equal(adminScene(afterMods(START, grantReply(502, null))), "unreachable");
  // A 200 the page can't read no longer shows the page to someone signed out.
  assert.equal(adminScene(afterMods(START, modsReply(200, "<html>"))), "unreachable");
  assert.equal(adminScene(afterMods(START, { kind: "access-failed" })), "access-failed");
  // A Retry from there that the site answers brings the page with the grant.
  assert.equal(adminScene(afterMods(unsure, { kind: "unavailable", confirmed: true })), "mods-unavailable");
});

test("the grant from /api/me shows the page while the mods load, and their answer still decides what follows", () => {
  const loading = afterMe(START, "granted");
  assert.deepEqual(page(loading), { scene: "mods-loading", worlds: null });
  const worlds = [{ id: "creative", name: "Creative", mods: [fawe] }];
  assert.deepEqual(page(afterMods(loading, { kind: "mods", worlds })), { scene: "grid", worlds: ["creative"] });
  // A failure stays in the Mods section, even one the site didn't answer.
  for (const failed of [modsReply(503, { code: "tool_unavailable" }), modsReply(502, null), modsReply(503, { code: "access_unavailable" })]) {
    assert.deepEqual(page(afterMods(loading, failed)), { scene: "mods-unavailable", worlds: null });
  }
  // The site's word that the Member can't use the page takes the whole page.
  assert.equal(adminScene(afterMods(loading, modsReply(401, { code: "signed_out" }))), "signed-out");
  assert.equal(adminScene(afterMods(loading, modsReply(403, { code: "no_access" }))), "denied");
  assert.equal(adminScene(afterMods(loading, modsReply(503, { code: "not_configured" }))), "not-configured");
});

test("/api/me and the mods end on the same page whichever answers first", () => {
  const worlds = [{ id: "creative", name: "Creative", mods: [fawe] }];
  for (const [answer, scene] of [
    [{ kind: "mods", worlds }, "grid"],
    [modsReply(503, { code: "tool_unavailable" }), "mods-unavailable"],
    // An error page in front of the site, or a check of the grant that
    // failed, leaves the grant to /api/me.
    [modsReply(502, null), "mods-unavailable"],
    [modsReply(503, { code: "access_unavailable" }), "mods-unavailable"],
    [modsReply(401, { code: "signed_out" }), "signed-out"],
    [modsReply(403, { code: "no_access" }), "denied"],
    [modsReply(503, { code: "not_configured" }), "not-configured"],
  ] as const) {
    assert.equal(adminScene(afterMods(afterMe(START, "granted"), answer)), scene, `${scene}, /api/me first`);
    assert.equal(adminScene(afterMe(afterMods(START, answer), "granted")), scene, `${scene}, mods first`);
  }
});

test("an /api/me answer that a Member is signed out or has no access takes the page, and none changes nothing", () => {
  const worlds = [{ id: "creative", name: "Creative", mods: [fawe] }];
  const listed = afterMods(START, { kind: "mods", worlds });
  const failed = afterMods(START, { kind: "access-failed" });
  for (const state of [START, afterMe(START, "granted"), listed, failed]) {
    assert.equal(adminScene(afterMe(state, "signed-out")), "signed-out");
    assert.equal(adminScene(afterMe(state, "denied")), "denied");
    assert.equal(afterMe(state, null), state);
  }
  assert.equal(afterMe(listed, "granted"), listed);
});

test("a note about an unconfirmed switch stays in the Mods section until the mods are read", () => {
  const worlds = [{ id: "creative", name: "Creative", mods: [fawe] }];
  const noted: AdminState = { access: "granted", mods: { kind: "unavailable", note: "Unsure." }, known: worlds };
  const failed = afterMods(noted, { kind: "unavailable", confirmed: true });
  assert.deepEqual(page(failed), { scene: "mods-unavailable", worlds: ["creative"] });
  assert.equal(modsNotice(failed.mods), "Unsure. Retry to see what the server has. Goals, Players, Operators and Backups can still load separately.");
  assert.deepEqual(page(afterMods(noted, { kind: "mods", worlds })), { scene: "grid", worlds: ["creative"] });
  assert.equal(modsNotice({ kind: "unavailable" }), "Nothing has been switched. Goals, Players, Operators and Backups can still load separately.");
});

const ledger = (enabled: boolean) => ({ ...fawe, id: "ledger", name: "Ledger", enabled });
const listing = (...worlds: [id: string, ...mods: (typeof fawe)[]][]): AdminState =>
  afterMods(START, { kind: "mods", worlds: worlds.map(([id, ...mods]) => ({ id, name: id, mods })) });

test("ledgerSetting is Creative's own Ledger, whatever another world has", () => {
  assert.equal(ledgerSetting(listing(["survival", ledger(false)], ["creative", ledger(true)]).mods, null), "on");
  assert.equal(ledgerSetting(listing(["survival", ledger(true)], ["creative", ledger(false)]).mods, null), "off");
});

test("ledgerSetting is unknown, not off, when Creative or its Ledger isn't listed", () => {
  assert.equal(ledgerSetting(START.mods, null), "unknown");
  assert.equal(ledgerSetting(listing().mods, null), "unknown");
  assert.equal(ledgerSetting(listing(["survival", ledger(true)]).mods, null), "unknown");
  assert.equal(ledgerSetting(listing(["survival", ledger(true)], ["creative", fawe]).mods, null), "unknown");
});

test("ledgerSetting forgets an older answer once the mods can't be read, and has the new one after", () => {
  const failed = afterMods(listing(["creative", ledger(true)]), { kind: "unavailable", confirmed: true });
  assert.deepEqual(page(failed), { scene: "mods-unavailable", worlds: ["creative"] });
  assert.equal(ledgerSetting(failed.mods, null), "unknown");
  const read = afterMods(failed, { kind: "mods", worlds: [{ id: "creative", name: "Creative", mods: [ledger(false)] }] });
  assert.equal(ledgerSetting(read.mods, null), "off");
});

test("ledgerSetting is switching only while Creative's Ledger is on its way", () => {
  const { mods } = listing(["survival", ledger(true)], ["creative", ledger(false), fawe]);
  assert.equal(ledgerSetting(mods, { world: "creative", mod: "ledger" }), "switching");
  assert.equal(ledgerSetting(mods, { world: "survival", mod: "ledger" }), "off");
  assert.equal(ledgerSetting(mods, { world: "creative", mod: "fawe" }), "off");
});

test("adminScene tells a server with no worlds from worlds with no mods", () => {
  const granted = (worlds: { id: string; name: string; mods: (typeof fawe)[] }[]) => adminScene(afterMods(START, { kind: "mods", worlds }));
  assert.equal(granted([]), "no-worlds");
  assert.equal(granted([{ id: "creative", name: "Creative", mods: [] }]), "no-mods");
  assert.equal(granted([{ id: "creative", name: "Creative", mods: [fawe] }]), "grid");
});
