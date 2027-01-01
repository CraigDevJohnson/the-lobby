import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runnerImport } from "vite";
import { arrivalSection, SECTIONS } from "./adminNav.ts";
import {
  afterRead,
  current,
  emptyPlayerAndOperatorLists,
  hasNameFormatError,
  listOf,
  lostAccess,
  madeAt,
  madeParts,
  nameHelp,
  nameProblem,
  operatorLine,
  operatorOffer,
  operatorOutcome,
  operatorWorlds,
  parseArchives,
  parseOperators,
  parsePlayers,
  playerLine,
  playerOutcome,
  releaseCopy,
  releaseOutcome,
  releaseQuestion,
  removeQuestion,
  retireOperator,
  sectionWorlds,
  showMore,
  sizeOf,
  UNREAD,
  worldsRead,
  type Archive,
  type OperatorChange,
  type Player,
  type Release,
  type World,
  type WorldOperators,
} from "./adminTools.ts";
import { createRestoreRequests } from "./restores.ts";

// The last change in a world, as Operators keeps it: by the world's id.
const lastIn = (world: { id: string }, change: OperatorChange) => new Map([[world.id, change]]);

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

const NEWEST = "20261101T120000Z.tar.gz";
const COPY = "keep/20261016T040000Z.tar.gz";

test("parseArchives reads the time from the name and keeps backups apart from kept copies, each newest first", () => {
  const got = parseArchives({
    world: "survival",
    archives: [
      { name: "20261016T031500Z.tar.gz", size: 1500000 },
      { name: NEWEST, size: "big" },
      { name: "20261016T031500Z.tar.gz.sha256", size: 64 },
      { name: "../20261016T031500Z.tar.gz" },
      { name: "keep/20260901T120000Z.tar.gz", size: 900000, kept: true },
      { name: COPY, size: 1500000, kept: true },
      { name: COPY, size: 2, kept: true },
      { name: "keep/20261201T120000Z.tar.gz", size: 1500000, kept: true },
    ],
  })!;
  const read = (list: Archive[]) => list.map((a) => [a.name, a.size, a.made.toISOString()]);
  assert.deepEqual(read(got.backups), [
    [NEWEST, 0, "2026-11-01T12:00:00.000Z"],
    ["20261016T031500Z.tar.gz", 1500000, "2026-10-16T03:15:00.000Z"],
  ]);
  assert.deepEqual(read(got.kept), [
    ["keep/20261201T120000Z.tar.gz", 1500000, "2026-12-01T12:00:00.000Z"],
    [COPY, 1500000, "2026-10-16T04:00:00.000Z"],
    ["keep/20260901T120000Z.tar.gz", 900000, "2026-09-01T12:00:00.000Z"],
  ]);
  assert.equal(parseArchives({}), null);
});

test("an entry with only the kept name or only the kept mark is in neither list", () => {
  const entries = [
    { name: COPY },
    { name: COPY, kept: false },
    { name: COPY, kept: "true" },
    { name: NEWEST, kept: true },
    { name: `keep/${COPY}`, kept: true },
    { name: "keep/20260230T040000Z.tar.gz", kept: true },
    { kept: true },
  ];
  assert.deepEqual(parseArchives({ archives: entries }), { backups: [], kept: [] });
});

test("a kept copy has a newer backup only when an ordinary one was made after it", () => {
  const hasNewer = (...names: string[]) => {
    const archives = [...names.map((name) => ({ name, kept: name.startsWith("keep/") })), { name: COPY, kept: true }];
    return parseArchives({ archives })!.kept.find((copy) => copy.name === COPY)!.hasNewer;
  };
  assert.equal(hasNewer(NEWEST), true);
  assert.equal(hasNewer("20261016T040000Z.tar.gz"), false);
  assert.equal(hasNewer("20261016T031500Z.tar.gz"), false);
  assert.equal(hasNewer("keep/20261201T120000Z.tar.gz"), false);
  assert.equal(hasNewer(), false);
});

const [copy] = parseArchives({ archives: [{ name: COPY, kept: true }] })!.kept;

test("a release asks once, and only an answer that names the world and the copy says it went through", async (t) => {
  const released = { world: "survival", released: COPY };
  for (const [status, body, want] of [
    [200, released, "released"],
    [200, { ...released, released: "keep/20260901T120000Z.tar.gz" }, "unconfirmed"],
    [200, { ...released, world: "creative" }, "unconfirmed"],
    [200, null, "unconfirmed"],
    [202, released, "unconfirmed"],
    [404, { code: "archive_not_found" }, "archive_not_found"],
    [409, { code: "no_newer_archive" }, "no_newer_archive"],
    [409, { code: "restore_in_progress" }, "restore_in_progress"],
    [409, { code: "unknown_world" }, "unknown_world"],
    [409, { code: "not_stopped" }, "unconfirmed"],
    [503, { code: "tool_unavailable" }, "unconfirmed"],
    [401, { code: "signed_out" }, "signed_out"],
    [403, { code: "no_access" }, "no_access"],
  ] as const) {
    const sent = t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(body), { status }));
    assert.equal(await releaseCopy("survival", COPY), want, `${status} ${JSON.stringify(body)}`);
    const [[path, init]] = sent.mock.calls.map((call) => call.arguments as unknown as [string, RequestInit]);
    assert.equal(sent.mock.callCount(), 1);
    assert.deepEqual([init.method, path, JSON.parse(String(init.body))], ["POST", "/api/minecraft/admin/archives/release", { world: "survival", archive: COPY }]);
    sent.mock.restore();
  }
  const sent = t.mock.method(globalThis, "fetch", async () => Promise.reject(new TypeError("network")));
  assert.equal(await releaseCopy("survival", COPY), "unconfirmed");
  assert.equal(sent.mock.callCount(), 1);
});

test("the release question and its result name the world and the copy's date", () => {
  const when = madeAt(copy.made);
  const { ask, consequence } = releaseQuestion("Survival", copy);
  assert.equal(ask, `Release Survival’s copy from ${when}?`);
  assert.match(consequence, /The Owner can bring it back for 14 days\. After that it’s gone\./);
  assert.equal(releaseOutcome("Survival", copy, "released"), `Released Survival’s copy from ${when}.`);
  assert.equal(releaseOutcome("Survival", copy, "archive_not_found"), `Someone else already released Survival’s copy from ${when}.`);
  assert.match(releaseOutcome("Survival", copy, "unconfirmed"), /^We couldn’t confirm .* was released\. The list has been read again/);
  assert.match(releaseOutcome("Survival", copy, "unconfirmed", false), /The list couldn’t be read again just now/);
  for (const why of ["no_newer_archive", "restore_in_progress"] as const) {
    assert.match(releaseOutcome("Survival", copy, why), /^Nothing was released\. Survival /);
  }
  assert.equal(releaseOutcome("Survival", copy, "unknown_world"), "The server doesn’t have Survival any more.");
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

test("only a name in the wrong format is one its field's help says how to fix", () => {
  assert.equal(hasNameFormatError("java", "has space"), true);
  assert.equal(hasNameFormatError("bedrock", "has space"), false);
  assert.equal(hasNameFormatError("bedrock", "semi;colon"), true);
  assert.equal(hasNameFormatError("java", ""), false);
  assert.equal(hasNameFormatError("java", "Steve"), false);
});

const NO_JAVA_STEVE = "No Java account is named Steve. Check the spelling, or choose Bedrock if they play that edition.";

test("outcomes say what happened, or that the page can't tell", () => {
  const steve = { edition: "java" as const, name: "Steve" };
  assert.equal(
    playerOutcome("add", steve, ""),
    "Steve is on the player list and can join running and stopped worlds now. A world that is starting takes the change at its next start.",
  );
  assert.equal(
    playerOutcome("add", steve, "", "elsewhere"),
    "Steve is on the allowlist and can join running and stopped worlds now. A world that is starting takes the change at its next start.",
  );
  assert.equal(playerOutcome("remove", steve, ""), "Steve is off the player list.");
  assert.equal(playerOutcome("add", steve, "player_not_found"), NO_JAVA_STEVE);
  assert.equal(
    playerOutcome("add", { edition: "bedrock", name: "Kid" }, "player_not_found"),
    "No Bedrock player has the gamertag Kid. Check the spelling, or choose Java if they play that edition.",
  );
  assert.match(playerOutcome("add", { edition: "bedrock", name: "Kid" }, "linked_account"), /Java account/);
  assert.match(playerOutcome("remove", steve, "unavailable"), /couldn’t confirm that Steve was removed/);
  assert.match(playerOutcome("add", steve, "unavailable"), /read again/);
  // A page without the allowlist on it points to the one that has it.
  assert.match(playerOutcome("add", steve, "unavailable", "elsewhere"), /couldn’t confirm that Steve was added\. Players on Minecraft Admin shows/);
  assert.doesNotMatch(playerOutcome("add", steve, "unavailable", "elsewhere"), /read again/);
  assert.equal(playerOutcome("add", steve, "player_not_found", "elsewhere"), NO_JAVA_STEVE);
  assert.equal(operatorOutcome("add", steve, "Survival", ""), "Steve is an operator in Survival.");
  assert.match(operatorOutcome("add", steve, "Survival", "not_allowlisted"), /isn’t on the player list/);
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

test("only a list its newest read gave says there are no worlds", () => {
  const worlds = [{ id: "survival", name: "Survival" }];
  const mods = { unread: { list: null, failed: true }, none: { list: [], failed: false }, stale: { list: [], failed: true } };
  const none = afterRead<WorldOperators[]>(UNREAD, { ok: true, list: [] }, 1);
  const down = { ok: false, code: "unavailable" } as const;
  const failed = afterRead<WorldOperators[]>(UNREAD, down, 1);
  assert.equal(worldsRead(mods.unread, UNREAD), "loading");
  assert.equal(worldsRead(mods.unread, failed), "unavailable");
  assert.equal(worldsRead(mods.unread, none), "empty");
  assert.equal(worldsRead(mods.none, failed), "empty");
  assert.equal(worldsRead(mods.stale, failed), "was-empty");
  assert.equal(worldsRead(mods.unread, afterRead(none, down, 2)), "was-empty");
  assert.equal(worldsRead({ list: worlds, failed: true }, failed), "stale");
  assert.equal(worldsRead({ list: worlds, failed: false }, failed), "listed");
});

test("the worlds wait for the mods to answer or fail, whatever the operators say first", () => {
  const loading = { list: null, failed: false };
  const operators = [{ id: "survival", operators: [] }];
  const down = { ok: false, code: "unavailable" } as const;
  const named = afterRead<WorldOperators[]>(UNREAD, { ok: true, list: operators }, 1);
  for (const read of [UNREAD, named, afterRead<WorldOperators[]>(UNREAD, { ok: true, list: [] }, 1), afterRead<WorldOperators[]>(UNREAD, down, 1)]) {
    assert.equal(worldsRead(loading, read), "loading");
  }
  assert.equal(worldsRead({ list: null, failed: true }, named), "listed");
  assert.equal(worldsRead({ list: [survival], failed: false }, named), "listed");
});

test("Operators needs only the add-player link when both current lists are empty for every world", () => {
  const player = { edition: "java" as const, name: "BuilderTest" };
  const worlds = [survival, creative];
  const read = <T>(list: T) => ({ list, failed: false, at: 1 });
  const empty = read([]);
  const none = read(worlds.map(({ id }) => ({ id, operators: [] })));
  assert.equal(emptyPlayerAndOperatorLists(empty, worlds, none), true);
  assert.equal(emptyPlayerAndOperatorLists(read([player]), worlds, none), false);
  const assigned = read([none.list[0], { id: "creative", operators: [player] }]);
  assert.equal(emptyPlayerAndOperatorLists(empty, worlds, assigned), false);
  assert.equal(emptyPlayerAndOperatorLists(empty, worlds, read([none.list[0]])), false);
  assert.equal(emptyPlayerAndOperatorLists(empty, [], empty), false);
  for (const missing of [UNREAD, { ...empty, failed: true }]) {
    assert.equal(emptyPlayerAndOperatorLists(missing, worlds, none), false);
    assert.equal(emptyPlayerAndOperatorLists(empty, worlds, missing), false);
  }
  assert.equal(emptyPlayerAndOperatorLists(empty, worlds, { ...none, failed: true }), false);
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
  assert.deepEqual(removeQuestion(steve, []), { ask: "Remove Steve?" });
  assert.deepEqual(removeQuestion(steve, ["Survival", "Creative"]), {
    ask: "Remove Steve?",
    consequence: "Steve will also lose operator status in Survival and Creative.",
  });
  assert.deepEqual(removeQuestion(steve, null), {
    ask: "Remove Steve?",
    consequence: "This also removes any operator roles Steve has.",
  });
  assert.equal(
    playerOutcome("remove", steve, "", true, ["Survival", "Creative"]),
    "Steve is off the player list and is no longer an operator in Survival and Creative.",
  );
  assert.equal(playerOutcome("remove", steve, "", true, ["Survival"]), "Steve is off the player list and is no longer an operator in Survival.");
  assert.equal(playerOutcome("remove", steve, "", true, []), "Steve is off the player list.");
  // A removal that didn't go through says nothing about operators.
  assert.doesNotMatch(playerOutcome("remove", steve, "unavailable", true, ["Survival"]), /operator/);
});

test("a backup's time reads as the reader's locale writes it, and never breaks before AM or PM", () => {
  const made = new Date(2026, 10, 29, 18, 0);
  assert.deepEqual(madeParts(made, "en-US"), ["Nov 29, 2026,", "6:00\u00a0PM"]);
  // Vietnamese puts the time first, and Korean puts the day period before the hour.
  assert.match(madeParts(made, "vi")[0], /^18:00/);
  assert.match(madeParts(made, "ko")[1], /^\S+\u00a06:00$/);
  const spaces = (text: string) => text.replace(/\s/g, " ");
  for (const locale of [undefined, "en-US", "en-GB", "de", "fr-CA", "vi", "ko", "ja"]) {
    const whole = made.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
    assert.equal(spaces(madeAt(made, locale)), spaces(whole));
  }
});

async function sections(worlds: World[], launcher: boolean) {
  const { module: { AdminTools } } = await runnerImport(import.meta.dirname + "/AdminToolsPanel.tsx");
  return renderToStaticMarkup(
    createElement(AdminTools, {
      worlds,
      launcher,
      ledger: { nextStart: "unknown", revealSwitch() {} },
      onLost() {},
      restores: new Map(),
      requests: createRestoreRequests(() => {}, () => {}),
      say() {},
    }),
  );
}

test("Backups explains local times once and links each world's check to the Worlds tab with Minecraft access", async () => {
  const html = await sections([survival, creative], true);
  const checks = [...html.matchAll(/<a([^>]*)>Check (\w+) on the Worlds tab<\/a>/g)];
  assert.deepEqual(checks.map(([, , name]) => name), ["Survival", "Creative"]);
  for (const [, link] of checks) {
    assert.match(link, /href="\/minecraft"/);
    assert.doesNotMatch(link, /target=/);
  }
  assert.doesNotMatch(html, /someone with Minecraft access/);
  assert.equal(html.match(/Dates and times are local to this device\./g)?.length, 1);
});

async function keptCopies(names: string[] | null, release: Release = { step: "idle" }, held = false) {
  const { module: { KeptCopies } } = await runnerImport<typeof import("./KeptCopies.tsx")>(import.meta.dirname + "/KeptCopies.tsx");
  const lists = names && parseArchives({ archives: names.map((name) => ({ name, size: 2_000_000, kept: name.startsWith("keep/") })) });
  const ref = { current: null };
  const nothing = () => {};
  const releases = {
    release, releasing: release.step === "releasing", clear: nothing, ask: nothing, keep: nothing, confirm: async () => {},
    question: ref, refusal: ref, result: ref, buttons: { current: new Map() },
  };
  return renderToStaticMarkup(createElement(KeptCopies, { world: survival, lists, held, releases }));
}
const buttons = (html: string) =>
  [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map(([, attributes, words]) => ({ off: attributes.includes("aria-disabled"), name: words.replace(/<[^>]*>/g, " ").replace(/ +/g, " ").trim() }));

test("a kept copy offers a release named for its world and date, or says what it waits for", async () => {
  const release = `Release Survival’s copy from ${madeAt(copy.made)}`;
  const older = await keptCopies([NEWEST, COPY]);
  assert.match(older, />Kept before an upgrade</);
  assert.match(older, /> 2 MB</);
  assert.deepEqual(buttons(older), [{ off: false, name: release }]);
  assert.doesNotMatch(older, /once Survival has a newer backup/);

  for (const names of [[COPY], ["20261016T031500Z.tar.gz", COPY]]) {
    const waiting = await keptCopies(names);
    assert.match(waiting, /This copy can be released once Survival has a newer backup\./);
    assert.deepEqual(buttons(waiting), []);
  }
  assert.doesNotMatch(await keptCopies([NEWEST]), /Kept before an upgrade|<ul|<button/);
});

test("a release on its way holds its answers and the other copies, and a refusal gives the button back", async () => {
  const other = "keep/20260901T120000Z.tar.gz";
  const names = [NEWEST, COPY, other];
  const offs = (html: string) => buttons(html).map((b) => b.off);
  assert.deepEqual(offs(await keptCopies(names, { step: "asking", copy })), [false, false, false]);
  const sent = await keptCopies(names, { step: "releasing", copy });
  assert.deepEqual(offs(sent), [true, true, true]);
  assert.match(sent, /Releasing…/);
  assert.deepEqual(offs(await keptCopies(names, { step: "idle" }, true)), [true, true]);

  const refused = await keptCopies(names, { step: "refused", copy, why: "restore_in_progress" });
  assert.deepEqual(offs(refused), [false, false]);
  assert.match(refused, /role="status"[^>]*>Nothing was released\. Survival is being restored from this copy\.</);
});

test("a release's result stays when its row has gone, or the backups couldn't be read again", async () => {
  const done = await keptCopies([NEWEST], { step: "done", copy, result: "released" });
  assert.ok(done.includes(`Released Survival’s copy from ${madeAt(copy.made)}.`));
  assert.deepEqual(buttons(done), []);

  const unsure: Release = { step: "done", copy, result: "unconfirmed" };
  const couldnt = `We couldn’t confirm that Survival’s copy from ${madeAt(copy.made)} was released.`;
  assert.ok((await keptCopies([NEWEST, COPY], unsure)).includes(`${couldnt} The list has been read again`));
  const unread = await keptCopies(null, unsure);
  assert.ok(unread.includes(`${couldnt} The list couldn’t be read again just now`));
  assert.deepEqual(buttons(unread), []);
});

test("Goals says progress shows on the Worlds tab", async () => {
  const html = await sections([survival, creative], true);
  assert.match(html, />Set one family goal per world\. Progress updates on the Worlds tab when that world stops\.</);
});

test("without Minecraft access, Backups names each world to ask about and offers no link to the Worlds tab", async () => {
  const html = await sections([survival, creative], false);
  const asks = [...html.matchAll(/If (\w+) needs to stop, ask someone with Minecraft access\./g)];
  assert.deepEqual(asks.map(([, name]) => name), ["Survival", "Creative"]);
  assert.doesNotMatch(html, /href="\/minecraft"/);
});

test("the example for each edition passes its name check", () => {
  for (const edition of ["java", "bedrock"] as const) {
    const example = /like (.+)\.$/.exec(nameHelp(edition))![1];
    assert.equal(nameProblem(edition, example), "");
    if (edition === "bedrock") assert.match(example, / /);
  }
});

test("admin tabs select only Mods initially and keep labelled panels mounted", async () => {
  const { module: { AdminSection, AdminTabs } } = await runnerImport(import.meta.dirname + "/AdminSection.tsx");
  const nav = renderToStaticMarkup(createElement(AdminTabs, null,
    ...Object.keys(SECTIONS).map((id) => createElement(AdminSection, { key: id, id, lead: "Help" })),
  ));
  assert.match(nav, /role="tablist"/);
  assert.equal(nav.match(/role="tabpanel"/g)?.length, 5);
  assert.equal(nav.match(/aria-selected="true"/g)?.length, 1);
  assert.match(nav, /<nav[^>]*aria-label="Sections"/);
  for (const [id, title] of Object.entries(SECTIONS)) {
    assert.match(nav, new RegExp(`<a href="#${id}"[^>]*role="tab" aria-controls="panel-${id}" aria-selected="${id === "mods"}"[^>]*>${title}</a>`));
    assert.equal(arrivalSection(`#${id}`), id);
    const html = nav.match(new RegExp(`<section id="panel-${id}".*?</section>`))![0];
    assert.equal(html.split(">")[0].includes("hidden="), id !== "mods");
    assert.match(html, new RegExp(`<section[^>]*aria-labelledby="${id}"`));
    assert.match(html, new RegExp(`<h2[^>]*id="${id}"[^>]*tabindex="-1"><svg[^>]*aria-hidden="true".*?</svg>${title}</h2>`));
    assert.match(html, /href="#sections".*Back to sections<\/a>/);
  }
  assert.equal(arrivalSection("#%70layers"), "players");
  assert.equal(arrivalSection("#sections"), "sections");
  for (const hash of ["", "#", "#unknown", "#constructor", "#%E0%A4%A"]) assert.equal(arrivalSection(hash), null);
});

test("each world's headings name the task for heading navigation", async () => {
  const { module: { WorldHeading } } = await runnerImport(import.meta.dirname + "/AdminSection.tsx");
  for (const scope of ["goal", "operators", "backups"]) {
    const html = renderToStaticMarkup(createElement(WorldHeading, { name: "Creative", scope }));
    assert.match(html, new RegExp(`^<h3[^>]*>Creative<span class="visually-hidden"> ${scope}</span></h3>$`));
  }
});

test("showMore offers five more backups, or the exact rest", () => {
  assert.equal(showMore(12), "Show 5 more");
  assert.equal(showMore(5), "Show 5 more");
  assert.equal(showMore(3), "Show 3 more");
  assert.equal(showMore(1), "Show 1 more");
});

test("a failed read keeps the list already shown and says it may be out of date", () => {
  const steve = { edition: "java" as const, name: "Steve" };
  const unavailable = { ok: false as const, code: "unavailable" };
  // Never read: nothing to show, then a failure with nothing to keep.
  assert.deepEqual(UNREAD, { list: undefined, failed: false, at: 0 });
  assert.deepEqual(afterRead(UNREAD, unavailable, 1), { list: undefined, failed: true, at: 0 });
  // A good read, then one that fails: the list stays, marked.
  const read = afterRead(UNREAD, { ok: true, list: [steve] }, 1);
  assert.deepEqual(read, { list: [steve], failed: false, at: 1 });
  const failed = afterRead(read, unavailable, 2);
  assert.deepEqual(failed, { list: [steve], failed: true, at: 1 });
  // The next good read replaces it, empty or not, and clears the mark.
  assert.deepEqual(afterRead(failed, { ok: true, list: [] }, 3), { list: [], failed: false, at: 3 });
});

test("current trusts a list only while its newest read gave it", () => {
  const steve = { edition: "java" as const, name: "Steve" };
  assert.equal(current(UNREAD), null);
  assert.equal(current({ list: undefined, failed: true, at: 0 }), null);
  assert.deepEqual(current({ list: [steve], failed: false, at: 1 }), [steve]);
  assert.equal(current({ list: [steve], failed: true, at: 1 }), null);
  assert.deepEqual(current({ list: [], failed: false, at: 1 }), []);
});

test("an unconfirmed change says whether the list was read again", () => {
  const steve = { edition: "java" as const, name: "Steve" };
  const read = playerOutcome("add", steve, "unavailable", "read");
  assert.match(read, /The list has been read again and shows what the server has\./);
  const unread = playerOutcome("remove", steve, "unavailable", "unread");
  assert.match(unread, /^We couldn’t confirm that Steve was removed\. The list couldn’t be read again just now, so it may not show what the server has\./);
  assert.doesNotMatch(unread, /has been read again/);
  assert.match(operatorOutcome("add", steve, "Survival", "unavailable"), /has been read again/);
  const op = operatorOutcome("add", steve, "Survival", "unavailable", false);
  assert.match(op, /^We couldn’t confirm the change to Steve in Survival\. The list couldn’t be read again just now/);
  assert.doesNotMatch(op, /has been read again/);
  // An answer that went through or was refused says the same either way.
  assert.equal(operatorOutcome("add", steve, "Survival", "", false), "Steve is an operator in Survival.");
  assert.equal(playerOutcome("add", steve, "player_not_found", "unread"), NO_JAVA_STEVE);
});

test("a world's operator line holds only while the operators as last read agree with it", () => {
  const steve = { edition: "java" as const, name: "Steve" };
  const world = { id: "survival", name: "Survival" };
  const listing = (at: number, ops: (typeof steve)[], failed = false) => ({
    list: [{ id: "survival", operators: ops }],
    failed,
    at,
  });
  const made = { player: steve, operation: "add" as const, code: "", after: 2 };
  assert.equal(operatorLine(world, new Map(), listing(1, [])), "");
  // The read after the answer lists Steve: the line says so.
  assert.equal(operatorLine(world, lastIn(world, made), listing(2, [steve])), "Steve is an operator in Survival.");
  // That read failed, so the list shown is from before the change: nothing
  // read since can say otherwise, and the line stays.
  assert.equal(operatorLine(world, lastIn(world, made), listing(1, [], true)), "Steve is an operator in Survival.");
  // Steve was taken off the allowlist in another tab, and a later read here
  // no longer lists him: the line goes with him.
  assert.equal(operatorLine(world, lastIn(world, made), listing(5, [])), "");
  // A late answer: the removal's read (1) came first, then the add answered
  // and its own read (2) doesn't list Steve either, so no line comes back.
  assert.equal(operatorLine(world, lastIn(world, made), listing(2, [])), "");
  // A removal holds while the list doesn't name him.
  const taken = { player: steve, operation: "remove" as const, code: "", after: 3 };
  assert.equal(operatorLine(world, lastIn(world, taken), listing(3, [])), "Steve is no longer an operator in Survival.");
  assert.equal(operatorLine(world, lastIn(world, taken), listing(4, [steve])), "");
  // A world the newest list no longer has: an add can't hold there.
  assert.equal(operatorLine(world, lastIn(world, made), { list: [], failed: false, at: 2 }), "");
});

test("a world's operator line says a refusal as answered, and whether the list was read again", () => {
  const steve = { edition: "java" as const, name: "Steve" };
  const world = { id: "survival", name: "Survival" };
  const refused = { player: steve, operation: "add" as const, code: "not_allowlisted", after: 2 };
  assert.match(operatorLine(world, lastIn(world, refused), { list: [], failed: false, at: 2 }), /isn’t on the player list/);
  const unsure = { player: steve, operation: "add" as const, code: "unavailable", after: 2 };
  const read = operatorLine(world, lastIn(world, unsure), { list: [{ id: "survival", operators: [] }], failed: false, at: 2 });
  assert.match(read, /The list has been read again/);
  const unread = operatorLine(world, lastIn(world, unsure), { list: [{ id: "survival", operators: [] }], failed: true, at: 1 });
  assert.match(unread, /The list couldn’t be read again just now/);
});

const read = <T>(list: T, at = 2) => ({ list, failed: false, at });
const steve: Player = { edition: "java", name: "Steve" };
const alex: Player = { edition: "java", name: "Alex" };
const three: World[] = [survival, creative, { id: "sky", name: "Sky" }];
const ops = (by: Record<string, Player[]>) => Object.entries(by).map(([id, operators]) => ({ id, operators }));
const add = (player: Player, code = ""): OperatorChange => ({ player, operation: "add", code, after: 2 });

test("the player just made an operator is offered to each world where they aren't one", () => {
  const offer = operatorOffer(
    three,
    lastIn(survival, add({ edition: "java", name: "STEVE" })),
    read([alex, steve]),
    read(ops({ survival: [steve], creative: [alex], sky: [{ edition: "java", name: "steve" }] })),
  );
  assert.deepEqual(offer, { from: "survival", player: steve, worlds: [creative] });
});

test("the other edition's player of the same name is another player", () => {
  const twin: Player = { edition: "bedrock", name: "Steve" };
  const operators = read(ops({ survival: [steve], creative: [twin] }));
  const changes = lastIn(survival, add(steve));
  assert.deepEqual(operatorOffer([survival, creative], changes, read([steve, twin]), operators)?.worlds, [creative]);
  assert.equal(operatorOffer([survival, creative], changes, read([twin]), operators), null);
});

test("only the newest change makes an offer, and only when it went through", () => {
  const everyone = read([alex, steve]);
  const operators = read(ops({ survival: [steve], creative: [alex], sky: [] }));
  const offer = (...changes: [string, OperatorChange][]) => operatorOffer(three, new Map(changes), everyone, operators);
  const earlier: OperatorChange = { ...add(steve), after: 1 };
  assert.equal(offer(), null);
  assert.deepEqual(offer(["creative", add(alex)], ["survival", earlier]), {
    from: "creative",
    player: alex,
    worlds: [survival, three[2]],
  });
  for (const code of ["unavailable", "not_allowlisted", "unknown_world"]) {
    assert.equal(offer(["survival", earlier], ["sky", add(steve, code)]), null, code);
    assert.equal(offer(["survival", add(steve, code)]), null, code);
  }
  assert.equal(offer(["sky", { ...add(alex), operation: "remove" }], ["survival", earlier]), null);
});

test("no offer rests on a list that may be out of date, or a player or world that has gone", () => {
  const changes = lastIn(survival, add(steve));
  const listed = ops({ survival: [steve], creative: [] });
  const worlds = [survival, creative];
  assert.notEqual(operatorOffer(worlds, changes, read([steve]), read(listed)), null);
  assert.equal(operatorOffer(worlds, changes, { ...read([steve]), failed: true }, read(listed)), null);
  assert.equal(operatorOffer(worlds, changes, UNREAD, read(listed)), null);
  assert.equal(operatorOffer(worlds, changes, read([steve]), { ...read(listed), failed: true }), null);
  assert.equal(operatorOffer(worlds, changes, read([steve]), read(listed, 1)), null);
  assert.equal(operatorOffer(worlds, changes, read([alex]), read(listed)), null);
  assert.equal(operatorOffer(worlds, changes, read([steve]), read(ops({ survival: [], creative: [] }))), null);
  assert.equal(operatorOffer(worlds, changes, read([steve]), read(ops({ survival: [steve] }))), null);
  assert.equal(operatorOffer(worlds, changes, read([steve]), read(ops({ survival: [steve], creative: [steve] }))), null);
});

test("only signed out and no access are the page's to settle", () => {
  assert.equal(lostAccess("signed_out"), true);
  assert.equal(lostAccess("no_access"), true);
  for (const code of ["unavailable", "access_unavailable", "player_not_found", "not_stopped", ""]) assert.equal(lostAccess(code), false);
});

test("a removal with the operators unread says the player stops being an operator in any world", () => {
  const steve = { edition: "java" as const, name: "Steve" };
  assert.equal(playerOutcome("remove", steve, "", "read", null), "Steve is off the player list and is no longer an operator in any world.");
  // Not when the removal didn't go through.
  assert.doesNotMatch(playerOutcome("remove", steve, "unavailable", "read", null), /operator/);
});

test("an unconfirmed allowlist change says what a starting world does only if the change was saved, on every page", () => {
  const steve = { edition: "java" as const, name: "Steve" };
  for (const reread of ["read", "unread", "elsewhere"] as const) {
    for (const operation of ["add", "remove"] as const) {
      const said = playerOutcome(operation, steve, "unavailable", reread);
      assert.match(said, / If the change was saved, a running world can take a minute or two to catch up, and a world that is starting takes it at its next start\.$/, reread);
      // Nothing promises a starting world takes a change that may never have arrived.
      assert.doesNotMatch(said, /(^|\. )A world that is starting takes|(^|\. )A running world/, reread);
    }
  }
  // Lobby Admin, which has no allowlist on it.
  assert.equal(
    playerOutcome("add", steve, "unavailable", "elsewhere"),
    "We couldn’t confirm that Steve was added. Players on Minecraft Admin shows what the server has. If the change was saved, a running world can take a minute or two to catch up, and a world that is starting takes it at its next start.",
  );
  // An add that went through still says it plainly.
  assert.match(playerOutcome("add", steve, "", "elsewhere"), /A world that is starting takes the change at its next start\.$/);
});

test("a world whose id is an Object.prototype name gets a line only from its own change", () => {
  const steve = { edition: "java" as const, name: "Steve" };
  // "constructor" is a valid world id, and the only one Object.prototype has.
  const operators = parseOperators({ worlds: [{ id: "constructor", operators: [steve] }] })!;
  const [world] = sectionWorlds(null, operators);
  assert.deepEqual(world, { id: "constructor", name: "constructor" });
  assert.deepEqual(operatorWorlds(steve, [world], operators), ["constructor"]);
  const listing = { list: operators, failed: false, at: 1 };
  assert.equal(operatorLine(world, new Map(), listing), "");
  const made = { player: steve, operation: "add" as const, code: "", after: 1 };
  assert.equal(operatorLine(world, lastIn(world, made), listing), "Steve is an operator in constructor.");
});

test("a removal that went through takes the player out of operators the page couldn't read again", () => {
  const steve = { edition: "java" as const, name: "Steve" };
  const alex = { edition: "java" as const, name: "Alex" };
  const worlds = [survival, creative];
  // Steve was made an operator in Survival (read 3 followed), then the
  // operators' read after his removal (4) failed, so the list from 3 is kept.
  const kept = {
    list: [
      { id: "survival", operators: [alex, steve] },
      { id: "creative", operators: [steve] },
    ],
    failed: true,
    at: 3,
  };
  const shown = retireOperator(kept, { edition: "java", name: "STEVE" }, 4);
  // Operators lists no Steve, keeps Alex, and still says it may be out of date.
  assert.deepEqual(operatorWorlds(steve, worlds, shown.list), []);
  assert.deepEqual(operatorWorlds(alex, worlds, shown.list), ["Survival"]);
  assert.equal(shown.failed, true);
  // The line from making him an operator goes with him.
  const made = { player: steve, operation: "add" as const, code: "", after: 3 };
  assert.equal(operatorLine(survival, lastIn(survival, made), kept), "Steve is an operator in Survival.");
  assert.equal(operatorLine(survival, lastIn(survival, made), shown), "");
  // A list read since the removal is the server's own and stays as read.
  const fresh = { list: [{ id: "survival", operators: [steve] }], failed: false, at: 4 };
  assert.equal(retireOperator(fresh, steve, 4), fresh);
  assert.equal(retireOperator({ ...fresh, at: 5, failed: true }, steve, 4).list, fresh.list);
  // Never read: nothing to take him out of.
  assert.equal(retireOperator(UNREAD, steve, 4), UNREAD);
});

test("an unconfirmed change says the list was read again only while the list on screen is from after it", () => {
  const steve = { edition: "java" as const, name: "Steve" };
  const players = (at: number, failed: boolean) => ({ list: [steve], failed, at });
  // Players was already out of date (from read 3). The change's own read (5)
  // was overtaken by a Retry (6) that failed, and landed late, so the list
  // on screen is still read 3's.
  const unsure = { player: steve, operation: "add" as const, code: "unavailable", after: 5, operatorIn: [] };
  const stale = playerLine(unsure, players(3, true));
  assert.match(stale, /^We couldn’t confirm that Steve was added\. The list couldn’t be read again just now/);
  assert.doesNotMatch(stale, /has been read again/);
  // A list read after the change is on screen: it was read again, even when
  // a later read failed and the section says it may be out of date.
  assert.match(playerLine(unsure, players(5, false)), /The list has been read again and shows what the server has\./);
  assert.match(playerLine(unsure, players(6, true)), /The list has been read again/);
  // A change that went through says the same whatever the list.
  const added = { ...unsure, code: "" };
  assert.equal(playerLine(added, players(3, true)), playerLine(added, players(5, false)));
  const removed = { player: steve, operation: "remove" as const, code: "", after: 5, operatorIn: ["Survival"] };
  assert.equal(playerLine(removed, players(3, true)), "Steve is off the player list and is no longer an operator in Survival.");
  // Operators decides the same way, from the list it shows.
  const op = { player: steve, operation: "add" as const, code: "unavailable", after: 5 };
  const ops = (at: number, failed: boolean) => ({ list: [{ id: "survival", operators: [] }], failed, at });
  assert.match(operatorLine(survival, lastIn(survival, op), ops(3, true)), /The list couldn’t be read again just now/);
  assert.match(operatorLine(survival, lastIn(survival, op), ops(6, true)), /The list has been read again/);
});
