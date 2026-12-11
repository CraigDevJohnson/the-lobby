import assert from "node:assert/strict";
import { test } from "node:test";
import {
  listOf,
  nameProblem,
  operatorOutcome,
  operatorWorlds,
  parseArchives,
  parseOperators,
  parsePlayers,
  playerOutcome,
  removeQuestion,
  restoreOutcome,
  restoreQuestion,
  sectionWorlds,
  showMore,
  sizeOf,
} from "./adminTools.ts";

test("parsePlayers lists readable players once, A to Z", () => {
  const got = parsePlayers({
    players: [
      { edition: "java", name: "zed" },
      { edition: "bedrock", name: "Blocky Kid" },
      { edition: "java", name: "Zed" },
      { edition: "xbox", name: "Nope" },
      { edition: "java" },
      null,
    ],
  });
  assert.deepEqual(got, [
    { edition: "bedrock", name: "Blocky Kid" },
    { edition: "java", name: "zed" },
  ]);
  assert.equal(parsePlayers({}), null);
  assert.equal(parsePlayers(null), null);
  assert.deepEqual(parsePlayers({ players: [] }), []);
});

test("parseOperators keeps each world with a usable id", () => {
  const got = parseOperators({
    worlds: [
      { id: "survival", operators: [{ edition: "java", name: "Steve" }] },
      { id: "creative" },
      { id: "Bad Id", operators: [] },
    ],
  });
  assert.deepEqual(got, [
    { id: "survival", operators: [{ edition: "java", name: "Steve" }] },
    { id: "creative", operators: [] },
  ]);
  assert.equal(parseOperators({ players: [] }), null);
});

test("parseArchives reads the time from the name, newest first", () => {
  const got = parseArchives({
    world: "survival",
    archives: [
      { name: "20261016T031500Z.tar.gz", size: 1500000 },
      { name: "20261101T120000Z.tar.gz", size: "big" },
      { name: "20261016T031500Z.tar.gz.sha256", size: 64 },
      { name: "../20261016T031500Z.tar.gz" },
    ],
  })!;
  assert.deepEqual(
    got.map((a) => [a.name, a.size, a.made.toISOString()]),
    [
      ["20261101T120000Z.tar.gz", 0, "2026-11-01T12:00:00.000Z"],
      ["20261016T031500Z.tar.gz", 1500000, "2026-10-16T03:15:00.000Z"],
    ],
  );
  assert.equal(parseArchives({}), null);
});

test("sizeOf keeps the number short", () => {
  assert.equal(sizeOf(0), "");
  assert.equal(sizeOf(400), "1 KB");
  assert.equal(sizeOf(1_500_000), "2 MB");
  assert.equal(sizeOf(2_340_000_000), "2.3 GB");
});

test("nameProblem applies the server's rules for each edition", () => {
  assert.equal(nameProblem("java", "Steve_1"), "");
  assert.notEqual(nameProblem("java", "ab"), "");
  assert.notEqual(nameProblem("java", "has space"), "");
  assert.equal(nameProblem("bedrock", "Blocky Kid 7"), "");
  assert.notEqual(nameProblem("bedrock", "semi;colon"), "");
  assert.notEqual(nameProblem("bedrock", "x".repeat(17)), "");
  assert.notEqual(nameProblem("bedrock", ""), "");
});

test("outcomes say what happened, or that the page can't tell", () => {
  const steve = { edition: "java" as const, name: "Steve" };
  assert.equal(
    playerOutcome("add", steve, ""),
    "Steve is on the allowlist and can join running and stopped worlds now. A world that is starting takes the change at its next start.",
  );
  // Lobby Admin says the same when the add went through.
  assert.equal(playerOutcome("add", steve, "", false), playerOutcome("add", steve, ""));
  assert.equal(playerOutcome("remove", steve, ""), "Steve is off the allowlist.");
  assert.equal(playerOutcome("add", steve, "player_not_found"), "No Java account is named Steve.");
  assert.match(playerOutcome("add", { edition: "bedrock", name: "Kid" }, "linked_account"), /Java account/);
  assert.match(playerOutcome("remove", steve, "unavailable"), /couldn’t confirm that Steve was removed/);
  assert.match(playerOutcome("add", steve, "unavailable"), /read again/);
  // A page without the allowlist on it points to the one that has it.
  assert.match(playerOutcome("add", steve, "unavailable", false), /couldn’t confirm that Steve was added\. Players on Minecraft Admin shows/);
  assert.doesNotMatch(playerOutcome("add", steve, "unavailable", false), /read again/);
  assert.equal(playerOutcome("add", steve, "player_not_found", false), "No Java account is named Steve.");
  assert.equal(operatorOutcome("add", steve, "Survival", ""), "Steve is an operator in Survival.");
  assert.match(operatorOutcome("add", steve, "Survival", "not_allowlisted"), /isn’t on the allowlist/);
  assert.equal(
    restoreOutcome("Creative", ""),
    "The restore of Creative was accepted. Creative starts by itself once the backup is in place, which can take up to an hour, and the Launcher shows how it is going. Restore for Creative stays off on this page until it is reloaded.",
  );
  // An accepted restore claims nothing about how it is going now.
  assert.doesNotMatch(restoreOutcome("Creative", ""), /under way|in progress|restoring/i);
  assert.match(restoreOutcome("Creative", "not_stopped"), /has to be stopped first/);
  assert.match(restoreOutcome("Creative", "unavailable"), /couldn’t tell/);
});

const survival = { id: "survival", name: "Survival" };
const creative = { id: "creative", name: "Creative" };

test("sectionWorlds keeps the mods' worlds and adds any only the operators list", () => {
  const operators = [
    { id: "creative", operators: [] },
    { id: "adventure", operators: [] },
    { id: "survival", operators: [] },
  ];
  assert.deepEqual(sectionWorlds([survival, creative], operators), [survival, creative, { id: "adventure", name: "adventure" }]);
  // Without the mods' worlds, the operators answer's own order, named by id.
  const byId = [
    { id: "creative", name: "creative" },
    { id: "adventure", name: "adventure" },
    { id: "survival", name: "survival" },
  ];
  assert.deepEqual(sectionWorlds(null, operators), byId);
  assert.deepEqual(sectionWorlds([], operators), byId);
  // Operators not read, or not read yet: the mods' worlds alone.
  assert.deepEqual(sectionWorlds([survival, creative], null), [survival, creative]);
  assert.deepEqual(sectionWorlds([survival, creative], undefined), [survival, creative]);
  assert.deepEqual(sectionWorlds(null, null), []);
  assert.deepEqual(sectionWorlds(null, []), []);
});

test("operatorWorlds names the worlds where a player is an operator, or null when unread", () => {
  const steve = { edition: "java" as const, name: "Steve" };
  const operators = [
    { id: "survival", operators: [{ edition: "java" as const, name: "steve" }] },
    { id: "creative", operators: [{ edition: "bedrock" as const, name: "Steve" }] },
    { id: "adventure", operators: [steve] },
  ];
  const worlds = [survival, creative, { id: "adventure", name: "adventure" }];
  assert.deepEqual(operatorWorlds(steve, worlds, operators), ["Survival", "adventure"]);
  assert.deepEqual(operatorWorlds({ edition: "java", name: "Alex" }, worlds, operators), []);
  assert.equal(operatorWorlds(steve, worlds, null), null);
  assert.equal(operatorWorlds(steve, worlds, undefined), null);
});

test("listOf joins names the way the page writes them", () => {
  assert.equal(listOf([]), "");
  assert.equal(listOf(["Survival"]), "Survival");
  assert.equal(listOf(["Survival", "Creative"]), "Survival and Creative");
  assert.equal(listOf(["A", "B", "C"]), "A, B and C");
});

test("removing a player says first, and after, that they stop being an operator", () => {
  const steve = { edition: "java" as const, name: "Steve" };
  assert.equal(removeQuestion(steve, []), "Remove Steve?");
  assert.equal(
    removeQuestion(steve, ["Survival", "Creative"]),
    "Remove Steve? Steve is also an operator in Survival and Creative, and stops being one.",
  );
  assert.equal(removeQuestion(steve, null), "Remove Steve? If Steve is an operator in any world, they stop being one.");
  assert.equal(
    playerOutcome("remove", steve, "", true, ["Survival", "Creative"]),
    "Steve is off the allowlist and is no longer an operator in Survival and Creative.",
  );
  assert.equal(playerOutcome("remove", steve, "", true, ["Survival"]), "Steve is off the allowlist and is no longer an operator in Survival.");
  assert.equal(playerOutcome("remove", steve, "", true, []), "Steve is off the allowlist.");
  // A removal that didn't go through says nothing about operators.
  assert.doesNotMatch(playerOutcome("remove", steve, "unavailable", true, ["Survival"]), /operator/);
});

test("a restore says up front that the world must be stopped and starts by itself", () => {
  assert.equal(
    restoreQuestion("Survival"),
    "Replace Survival with this backup? This only works while Survival is stopped. The world as it is now is replaced, and Survival then starts by itself, which can take up to an hour.",
  );
});

test("showMore offers five more backups, or the exact rest", () => {
  assert.equal(showMore(12), "Show 5 more");
  assert.equal(showMore(5), "Show 5 more");
  assert.equal(showMore(3), "Show 3 more");
  assert.equal(showMore(1), "Show 1 more");
});
