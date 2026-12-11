import assert from "node:assert/strict";
import { test } from "node:test";
import {
  adminScene,
  afterMods,
  START,
  changedSince,
  firstSeen,
  countLine,
  findMods,
  launcherCue,
  modGrid,
  modsReply,
  notOffered,
  parseMods,
  stackUnder,
  switched,
  unswitched,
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

test("launcherCue links to the Launcher without promising a restart or naming a running world", () => {
  const cue = launcherCue();
  assert.equal(cue.href, "/minecraft");
  const said = cue.before + cue.link + cue.after;
  assert.equal(said, "Worlds start and stop on the Launcher.");
  assert.doesNotMatch(said, /restart|running|ready|your/i);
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

test("modsReply says whether the site itself answered when the mods can't be read", () => {
  const listed = { worlds: [{ id: "creative", name: "Creative", mods: [fawe] }] };
  assert.deepEqual(modsReply(200, listed), { kind: "mods", worlds: parseMods(listed) });
  // The site's own answers, past its check of the grant.
  assert.deepEqual(modsReply(503, { code: "tool_unavailable" }), { kind: "unavailable", confirmed: true });
  assert.deepEqual(modsReply(200, { nothing: true }), { kind: "unavailable", confirmed: true });
  assert.deepEqual(modsReply(200, null), { kind: "unavailable", confirmed: true });
  assert.deepEqual(modsReply(400, { code: "bad_request" }), { kind: "unavailable", confirmed: true });
  // Not the site's answer: no JSON code, or nothing it wrote.
  assert.deepEqual(modsReply(502, null), { kind: "unavailable", confirmed: false });
  assert.deepEqual(modsReply(500, { message: "no code" }), { kind: "unavailable", confirmed: false });
  // The grant check's own answers.
  assert.deepEqual(modsReply(401, { code: "signed_out" }), { kind: "signed-out" });
  assert.deepEqual(modsReply(403, { code: "no_access" }), { kind: "denied" });
  assert.deepEqual(modsReply(503, { code: "access_unavailable" }), { kind: "access-failed" });
  assert.deepEqual(modsReply(503, { code: "not_configured" }), { kind: "not-configured" });
  assert.deepEqual(modsReply(404, { code: "no_server" }), { kind: "not-configured" });
  assert.deepEqual(modsReply(409, { code: "unknown_mod" }), { kind: "refused", code: "unknown_mod" });
});

test("a mods failure never takes away the grant once the site has shown it", () => {
  const worlds = [{ id: "creative", name: "Creative", mods: [fawe] }];
  const listed = afterMods(START, { kind: "mods", worlds });
  assert.deepEqual(listed, { access: "granted", mods: { kind: "listed", worlds }, known: worlds });
  assert.equal(adminScene(listed), "grid");
  // A later read that fails, whoever answered, keeps the grant and the worlds.
  for (const confirmed of [true, false]) {
    const failed = afterMods(listed, { kind: "unavailable", confirmed });
    assert.deepEqual(failed, { access: "granted", mods: { kind: "unavailable" }, known: worlds });
    assert.equal(adminScene(failed), "mods-unavailable");
  }
  assert.equal(adminScene(afterMods(listed, { kind: "access-failed" })), "mods-unavailable");
  // Only signing out or losing the grant ends it.
  assert.equal(adminScene(afterMods(listed, { kind: "signed-out" })), "signed-out");
  assert.equal(adminScene(afterMods(listed, { kind: "denied" })), "denied");
  assert.equal(adminScene(afterMods(listed, { kind: "not-configured" })), "not-configured");
});

test("before the grant is shown, only the site's own answer settles it", () => {
  assert.equal(adminScene(START), "checking");
  const confirmed = afterMods(START, { kind: "unavailable", confirmed: true });
  assert.deepEqual(confirmed, { access: "granted", mods: { kind: "unavailable" }, known: null });
  assert.equal(adminScene(confirmed), "mods-unavailable");
  assert.equal(adminScene(afterMods(START, { kind: "unavailable", confirmed: false })), "unreachable");
  assert.equal(adminScene(afterMods(START, { kind: "access-failed" })), "access-failed");
  // A Retry from there that the site answers brings the page with the grant.
  const unreachable = afterMods(START, { kind: "unavailable", confirmed: false });
  assert.equal(adminScene(afterMods(unreachable, { kind: "unavailable", confirmed: true })), "mods-unavailable");
});

test("a note about an unconfirmed switch stays until the mods are read", () => {
  const worlds = [{ id: "creative", name: "Creative", mods: [fawe] }];
  const noted = { access: "granted" as const, mods: { kind: "unavailable" as const, note: "Unsure." }, known: worlds };
  assert.deepEqual(afterMods(noted, { kind: "unavailable", confirmed: true }).mods, { kind: "unavailable", note: "Unsure." });
  assert.deepEqual(afterMods(noted, { kind: "mods", worlds }).mods, { kind: "listed", worlds });
});

test("adminScene tells a server with no worlds from worlds with no mods", () => {
  const granted = (worlds: { id: string; name: string; mods: (typeof fawe)[] }[]) =>
    adminScene({ access: "granted", mods: { kind: "listed", worlds }, known: worlds });
  assert.equal(granted([]), "no-worlds");
  assert.equal(granted([{ id: "creative", name: "Creative", mods: [] }]), "no-mods");
  assert.equal(granted([{ id: "creative", name: "Creative", mods: [fawe] }]), "grid");
});
