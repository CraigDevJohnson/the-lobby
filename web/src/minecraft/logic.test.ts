import assert from "node:assert/strict";
import { test } from "node:test";
import {
  allUnconfirmed,
  announcement,
  announcements,
  boardOrder,
  canStart,
  canStop,
  canTellWorld,
  cardId,
  describe,
  hasDetails,
  javaAddress,
  lead,
  leadText,
  names,
  pageTitle,
  parseRefusal,
  parseStatus,
  parseWorlds,
  pollDelay,
  refusalMessage,
  segments,
  spokenState,
  STATES,
  unconfirmed,
  UNNAMED,
  worldKey,
  worldTellAddress,
  type ServerState,
  type World,
} from "./logic.ts";

test("parseStatus keeps what the backend sent and nothing else", () => {
  const s = parseStatus({
    name: " Family server ",
    state: "ready",
    connection: { java: { address: "mc.example.net" }, bedrock: { address: "mc.example.net", port: 19132 } },
  });
  assert.deepEqual(s, {
    name: "Family server",
    state: "ready",
    connection: { java: { address: "mc.example.net" }, bedrock: { address: "mc.example.net", port: 19132 } },
  });
});

test("parseStatus refuses an answer without a known state", () => {
  assert.equal(parseStatus({ name: "Family server", state: "running" }), null);
  assert.equal(parseStatus(null), null);
  assert.equal(parseStatus("ready"), null);
});

test("parseStatus drops connection values it can't use rather than guessing", () => {
  const s = parseStatus({
    name: "",
    state: "stopped",
    connection: { java: { address: "  " }, bedrock: { address: "mc.example.net" } },
  });
  assert.deepEqual(s, { name: UNNAMED, state: "stopped", connection: {} });
  const badPort = parseStatus({ state: "stopped", connection: { java: { address: "mc.example.net", port: 70000 } } });
  assert.deepEqual(badPort?.connection, { java: { address: "mc.example.net" } });
});

test("only the ready world with an idle stop reports its approximate local time", () => {
  const ready = { id: "creative", state: "ready" };
  const local = new Date(2026, 9, 11, 19, 40);
  const worlds = parseWorlds({
    worlds: [{ ...ready, idle_stop_at: local.toISOString() }, { id: "survival", state: "ready" }],
  })!;
  assert.equal(worlds[0].idleStopAt, local.getTime());
  assert.equal(describe(worlds[0]).idleMessage, "Nobody’s playing. It turns itself off around 7:40 PM.");
  assert.equal(describe(worlds[1]).idleMessage, undefined);
  assert.equal(allUnconfirmed(worlds)[0].idleStopAt, undefined);
  assert.equal(parseWorlds({ worlds: [ready] })![0].idleStopAt, undefined);
});

test("the idle estimate rounds to the nearest five minutes, including across midnight", () => {
  const message = (hour: number, minute: number, second: number) => {
    const idle_stop_at = new Date(2026, 9, 11, hour, minute, second).toISOString();
    return describe(parseStatus({ state: "ready", idle_stop_at })!).idleMessage;
  };
  assert.match(message(19, 42, 29)!, /around 7:40 PM\.$/);
  assert.match(message(19, 42, 30)!, /around 7:45 PM\.$/);
  assert.match(message(23, 59, 0)!, /around 12:00 AM\.$/);
});

test("a UTC estimate uses the viewer's clock even when the calendar day differs", () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = "America/Boise";
    const status = parseStatus({ state: "ready", idle_stop_at: "2030-01-16t02:40:00z" })!;
    assert.equal(describe(status).idleMessage, "Nobody’s playing. It turns itself off around 7:40 PM.");
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test("an idle stop needs a valid instant and a confirmed ready state", () => {
  const at = "2026-10-11T19:40:00.123456789-06:00";
  assert.equal(parseStatus({ state: "ready", idle_stop_at: at })?.idleStopAt, Date.UTC(2026, 9, 12, 1, 40, 0, 123));
  for (const state of STATES.filter((s) => s !== "ready")) {
    assert.equal(parseStatus({ state, idle_stop_at: at })!.idleStopAt, undefined);
  }
  for (const idle_stop_at of [
    null, 42, "now", "2026-10-11", "2026-10-11T19:40:00", "2026-02-30T19:40:00Z",
    "2026-10-11T24:00:00Z", "0001-01-01T00:00:00Z", "2026-10-11T19:40:00+24:00",
  ]) {
    assert.deepEqual(parseStatus({ state: "ready", idle_stop_at }), parseStatus({ state: "ready" }));
  }
});

test("a last-known state is kept only beside unknown", () => {
  assert.equal(parseStatus({ state: "unknown", last_known: "ready" })?.lastKnown, "ready");
  assert.equal(parseStatus({ state: "stopped", last_known: "ready" })?.lastKnown, undefined);
  assert.equal(parseStatus({ state: "unknown", last_known: "unknown" })?.lastKnown, undefined);
});

test("unconfirmed keeps the last confirmed state, labelled as such", () => {
  const ready = parseStatus({
    name: "Family server",
    state: "ready",
    connection: { java: { address: "mc.example.net" } },
  })!;
  const u = unconfirmed(ready);
  assert.equal(u.state, "unknown");
  assert.equal(u.lastKnown, "ready");
  assert.equal(u.connection.java?.address, "mc.example.net");
  assert.match(describe(u).message, /Last known: ready to join, not confirmed now/);
  // Twice in a row still points at the last confirmed state.
  assert.equal(unconfirmed(u).lastKnown, "ready");
});

test("javaAddress adds a port only when there is one", () => {
  assert.equal(javaAddress({ address: "mc.example.net" }), "mc.example.net");
  assert.equal(javaAddress({ address: "mc.example.net", port: 25570 }), "mc.example.net:25570");
  assert.equal(javaAddress({ address: "2001:db8::1", port: 25570 }), "[2001:db8::1]:25570");
});

test("Tell someone waits for both a ready World and a connection", () => {
  const connection = { java: { address: "camp.example.test" } };
  const withAddress = STATES.filter((state) => canTellWorld({ state, name: "Camp", connection }));
  assert.deepEqual(withAddress, ["ready"]);
  assert.equal(canTellWorld({ state: "ready", name: "Camp", connection: {} }), false);
  assert.equal(canTellWorld({
    state: "ready", name: "Camp", connection: { bedrock: { address: "camp.example.test", port: 19132 } },
  }), true);
});

test("a World message can include only the selected device's connection details", () => {
  const connection = {
    java: { address: "2001:db8::1", port: 25570 },
    bedrock: { address: "bedrock.example.test", port: 19132 },
  };
  assert.equal(worldTellAddress(connection, "java"), "[2001:db8::1]:25570");
  assert.equal(worldTellAddress(connection, "bedrock"), "bedrock.example.test, port 19132");
  assert.equal(worldTellAddress(connection, "console"), undefined);
  assert.equal(worldTellAddress({ java: connection.java }, "bedrock"), undefined);
  assert.equal(worldTellAddress({ bedrock: connection.bedrock }, "java"), undefined);
});

test("only a stopped or failed server offers Start", () => {
  assert.deepEqual(
    (["stopped", "starting", "ready", "stopping", "maintenance", "failed", "unknown"] as const).filter(canStart),
    ["stopped", "failed"],
  );
});

test("only a ready server offers Stop", () => {
  assert.deepEqual(
    (["stopped", "starting", "ready", "stopping", "maintenance", "failed", "unknown"] as const).filter(canStop),
    ["ready"],
  );
});

test("parseRefusal keeps the backend's reason and drops the player count", () => {
  assert.deepEqual(parseRefusal({ code: "players_online", players: 2 }), { code: "players_online" });
  assert.deepEqual(parseRefusal({ code: "players_online" }), { code: "players_online" });
  assert.deepEqual(parseRefusal({ code: "players_unknown" }), { code: "players_unknown" });
  assert.deepEqual(parseRefusal({ code: "starting", players: 3 }), { code: "starting" });
  assert.deepEqual(parseRefusal({ code: "unknown_world" }), { code: "unknown_world" });
  assert.equal(parseRefusal({ code: "maintenance" }), null);
  assert.equal(parseRefusal({ code: "no_server" }), null);
  assert.equal(parseRefusal(null), null);
});

test("a refusal says what is in the way, never how many are playing", () => {
  assert.equal(refusalMessage({ code: "players_online" }), "Someone is still playing. Ask them to leave first.");
  assert.equal(
    refusalMessage({ code: "players_unknown" }),
    "The server could not be asked who is playing. Try again in a moment.",
  );
  assert.equal(refusalMessage({ code: "starting" }), "The server is still starting. Wait for it to be ready.");
});

test("announcements speak changes only", () => {
  const ready = parseStatus({ state: "ready", connection: conn("ready.example.test") })!;
  assert.equal(announcement("starting", ready), "The server is ready to join.");
  assert.equal(announcement("ready", ready), "");
  assert.equal(announcement(undefined, parseStatus({ state: "stopped" })!), "");
});

test("lead says what to do now, and admits when there is no address to join with", () => {
  const conn = { java: { address: "mc.example.net" } };
  assert.equal(leadText(lead(null)), "Each World’s status, and how to join it from Minecraft.");
  assert.equal(leadText(lead([{ name: "s", state: "stopped", connection: conn }])), "Start the server, then join from Minecraft.");
  assert.equal(
    leadText(lead([{ name: "s", state: "ready", connection: conn }])),
    "The server is up. Copy the address and join from Minecraft.",
  );
  assert.equal(
    leadText(lead([{ name: "s", state: "ready", connection: {} }])),
    "The server is up, but there’s no address to join with yet.",
  );
  assert.equal(hasDetails({}), false);
  assert.equal(hasDetails({ bedrock: { address: "mc.example.net", port: 19132 } }), true);
});

test("each state has a mark of its own, apart from the two on their way", () => {
  const mark = (state: (typeof STATES)[number]) => describe({ name: "s", state, connection: {} }).mark;
  assert.notEqual(mark("failed"), mark("maintenance"));
  assert.equal(mark("starting"), mark("stopping"));
  const others = STATES.filter((s) => s !== "stopping").map(mark);
  assert.equal(new Set(others).size, others.length);
});

test("describe never points at details that aren't there", () => {
  const ready = describe({ name: "s", state: "ready", connection: {} });
  assert.match(ready.message, /nothing to copy/);
  assert.doesNotMatch(ready.message, /details here/);
});

test("pageTitle puts the server's state first", () => {
  assert.equal(pageTitle(null), "Minecraft · The Lobby");
  assert.equal(
    pageTitle([{ name: "s", state: "ready", connection: {} }]),
    "Ready · Minecraft · The Lobby",
  );
  assert.equal(pageTitle([{ name: "s", state: "ready", connection: conn("one.example.test") }]), "Ready to join · Minecraft · The Lobby");
});

test("segments break a value only after its dots and colons, and lose nothing", () => {
  assert.deepEqual(segments("play.example.net"), ["play.", "example.", "net"]);
  assert.deepEqual(segments("a-very-long-name.example.net"), ["a-very-long-name.", "example.", "net"]);
  for (const v of ["[2001:db8:85a3::8a2e:370:7334]:25570", "192.0.2.10", "19132", "mc.example.net.", ""]) {
    assert.equal(segments(v).join(""), v);
  }
});

// Three worlds as the backend lists them (docs/minecraft-backend.md).
const conn = (host: string) => ({ java: { address: host }, bedrock: { address: host, port: 19132 } });
const listed = {
  name: "Survival",
  state: "stopped",
  connection: conn("survival.mc.example.net"),
  worlds: [
    { id: "survival", name: "Survival", state: "stopped", connection: conn("survival.mc.example.net") },
    { id: "creative", name: "Creative", state: "ready", connection: conn("creative.mc.example.net") },
    { id: "adventure", name: "Adventure", state: "starting", connection: conn("adventure.mc.example.net") },
  ],
};

test("parseWorlds keeps every world, in the backend's order, with its own address", () => {
  const worlds = parseWorlds(listed)!;
  assert.deepEqual(
    worlds.map((w) => [w.id, w.name, w.state, w.connection.java?.address]),
    [
      ["survival", "Survival", "stopped", "survival.mc.example.net"],
      ["creative", "Creative", "ready", "creative.mc.example.net"],
      ["adventure", "Adventure", "starting", "adventure.mc.example.net"],
    ],
  );
  assert.deepEqual(worlds.map(worldKey), ["survival", "creative", "adventure"]);
});

test("open with ready Worlds first, then keep controls in place as states change", () => {
  const first = boardOrder(parseWorlds(listed)!, null);
  assert.deepEqual(first.map(worldKey), ["creative", "survival", "adventure"]);
  const next = parseWorlds({
    worlds: [
      { id: "adventure", name: "Adventure", state: "ready" },
      { id: "survival", name: "Survival", state: "starting" },
      { id: "creative", name: "Creative", state: "unknown" },
      { id: "camp", name: "Camp", state: "ready" },
    ],
  })!;
  const polled = boardOrder(next, first);
  assert.deepEqual(polled.map(worldKey), ["creative", "survival", "adventure", "camp"]);
  assert.deepEqual(polled.map((w) => w.state), ["unknown", "starting", "ready", "ready"]);
  assert.deepEqual(boardOrder(next.slice(0, 2), polled).map(worldKey), ["survival", "adventure"]);
  assert.deepEqual(boardOrder(next, null).map(worldKey), ["adventure", "camp", "survival", "creative"]);
});

test("without a worlds list the page shows the one server, with no id", () => {
  const worlds = parseWorlds({ name: "Family server", state: "ready", connection: conn("mc.example.net") })!;
  assert.equal(worlds.length, 1);
  assert.equal(worlds[0].id, undefined);
  assert.equal(worlds[0].name, "Family server");
  assert.equal(worldKey(worlds[0]), "");
  assert.equal(parseWorlds({ state: "running" }), null);
  assert.equal(parseWorlds(null), null);
});

test("parseWorlds leaves out a world it could not start or stop, and never guesses a state", () => {
  const worlds = parseWorlds({
    ...listed,
    worlds: [
      { id: "Creative!", name: "Bad id", state: "ready" },
      { name: "No id", state: "ready" },
      { id: "survival", name: "Survival", state: "running" },
      { id: "survival", name: "Twice", state: "ready" },
      "creative",
      { id: "creative", name: "Creative", state: "ready" },
    ],
  })!;
  assert.deepEqual(
    worlds.map((w) => [w.id, w.name, w.state]),
    [
      ["survival", "Survival", "unknown"],
      ["creative", "Creative", "ready"],
    ],
  );
  // A list with nothing usable falls back to the top-level status, which
  // repeats the first world.
  const fallback = parseWorlds({ ...listed, worlds: [{ id: "BAD", state: "ready" }] })!;
  assert.deepEqual(
    fallback.map((w) => [w.id, w.name]),
    [[undefined, "Survival"]],
  );
  assert.deepEqual(parseWorlds({ ...listed, worlds: [] })!.length, 1);
});

test("a world's card speaks of the world by name, the one server as the server", () => {
  const ready: World = { id: "creative", name: "Creative", state: "failed", connection: {} };
  assert.equal(
    describe(ready, "Creative").message,
    "Creative didn’t start. You can try starting it again. If it fails again, tell Craig yourself: this page doesn’t let him know.",
  );
  assert.match(describe(ready).message, /^The server didn’t start\. /);
  const unknown = unconfirmed({ ...ready, state: "stopped" });
  assert.equal(
    describe(unknown, "Creative").message,
    "We can’t confirm Creative’s status. Last known: stopped, not confirmed now.",
  );
  assert.equal(announcement("starting", { ...ready, state: "ready" }, "Creative"), "Creative is up, but there’s no address yet.");
  assert.equal(announcement("ready", { ...ready, state: "stopped" }, "Creative"), "Creative has stopped.");
  assert.equal(
    refusalMessage({ code: "players_online" }, "Creative"),
    "Someone is still playing in Creative. Ask them to leave first.",
  );
  assert.match(refusalMessage({ code: "unknown_world" }), /doesn’t have this World any more/);
});

test("the page asks often while any world is on its way somewhere", () => {
  const worlds = parseWorlds(listed)!;
  assert.equal(pollDelay(worlds), 5_000);
  assert.equal(pollDelay(worlds.filter((w) => w.state !== "starting")), 30_000);
  assert.equal(pollDelay([{ ...worlds[0], state: "stopping" }]), 5_000);
});

test("one failed check doesn't slow the page while a world was on its way", () => {
  const worlds = parseWorlds(listed)!;
  // The failed check shows every world as unconfirmed at once.
  const failed = allUnconfirmed(worlds);
  assert.ok(failed.every((w) => w.state === "unknown"));
  assert.equal(pollDelay(failed), 5_000);
  assert.equal(pollDelay([unconfirmed({ ...worlds[0], state: "stopping" })]), 5_000);
  // Nothing was on its way, so it asks rarely.
  assert.equal(pollDelay(allUnconfirmed(worlds.filter((w) => w.state !== "starting"))), 30_000);
  assert.equal(pollDelay([{ ...worlds[0], state: "unknown" }]), 30_000);
});

test("with several worlds, the lead and the tab title name the ones that are up", () => {
  const worlds = parseWorlds(listed)!;
  const oneUp = worlds.map((w) => (w.id === "adventure" ? { ...w, state: "stopped" as const } : w));
  assert.equal(leadText(lead(oneUp)), "Creative is up. Copy its address and join from Minecraft.");
  assert.equal(pageTitle(oneUp), "Creative is ready · Minecraft · The Lobby");
  const twoUp = oneUp.map((w) => (w.id === "survival" ? { ...w, state: "ready" as const } : w));
  assert.equal(leadText(lead(twoUp)), "Survival and Creative are up. Copy an address and join from Minecraft.");
  assert.equal(pageTitle(twoUp), "Survival and Creative are ready · Minecraft · The Lobby");
  const noneUp = worlds.map((w) => (w.id === "creative" ? { ...w, state: "stopped" as const } : w));
  assert.equal(leadText(lead(noneUp)), "Get set up to join while Adventure starts.");
  assert.equal(pageTitle(noneUp), "Adventure starting · Minecraft · The Lobby");
  const allStopped = worlds.map((w) => ({ ...w, state: "stopped" as const }));
  assert.equal(leadText(lead(allStopped)), "Each World runs on its own. Start the one you want, then join it from Minecraft.");
  assert.equal(pageTitle(allStopped), "Minecraft · The Lobby");
  assert.equal(leadText(lead(allUnconfirmed(worlds))), "Check the Worlds’ status before starting one or joining.");
});

test("a named World can be ready without an address, even when nothing can start", () => {
  const worlds = [
    { id: "survival", name: "Survival", state: "stopping" },
    { id: "creative", name: "Creative", state: "ready" },
    { id: "adventure", name: "Adventure", state: "maintenance" },
    { id: "camp", name: "Camp", state: "maintenance" },
  ];
  for (const count of [3, 4]) {
    const board = parseWorlds({ worlds: worlds.slice(0, count) })!;
    assert.equal(pageTitle(board), "Creative is ready · Minecraft · The Lobby");
    assert.deepEqual(lead(board), ["Creative is up, but there’s no address yet."]);
    assert.equal(leadText(lead(board.filter((w) => w.id !== "creative"))), "No World can start right now. This page keeps checking.");
  }
});

test("only offer an address the selected device can use", () => {
  const creative: World = {
    id: "creative", name: "Creative", state: "ready",
    connection: { bedrock: { address: "creative.example.test", port: 19132 } },
  };
  assert.deepEqual(lead([creative], "java"), ["Creative is up. Only the Bedrock address is available."]);
  assert.equal(describe(creative, "Creative", "java").label, "Ready");
  assert.equal(describe(creative, "Creative", "bedrock").label, "Ready to join");
  assert.equal(describe(creative, "Creative", "console").label, "Ready");
  assert.equal(announcement("starting", creative, creative.name, "java"), "Creative is ready. Only the Bedrock address is available.");
  assert.equal(announcement("starting", creative, creative.name, "bedrock"), "Creative is ready to join.");
  assert.equal(announcement("starting", creative, creative.name, "console"), "Creative is ready.");
  assert.equal(pageTitle([{ ...creative, id: undefined }], "java"), "Ready · Minecraft · The Lobby");
  assert.equal(pageTitle([{ ...creative, id: undefined }], "bedrock"), "Ready to join · Minecraft · The Lobby");
  assert.match(leadText(lead([creative], "bedrock")), /Copy its address/);
  assert.doesNotMatch(leadText(lead([creative], "console")), /[Cc]opy|Start /);
  const java = { ...creative, connection: { java: { address: "creative.example.test" } } };
  assert.match(leadText(lead([java], "bedrock")), /Only the Java address/);
  const camp = { ...creative, id: "camp", name: "Camp" };
  assert.equal(leadText(lead([creative, camp], "java")), "Creative and Camp are up. Only Bedrock addresses are available.");
  assert.doesNotMatch(leadText(lead([creative, { ...camp, connection: {} }], "java")), /Only Bedrock/);
  assert.equal(announcements([
    { before: "starting", after: creative, world: "Creative" },
    { before: "starting", after: java, world: "Camp" },
  ], "java"), "Creative is ready. Only the Bedrock address is available. Camp is ready to join.");
  assert.equal(announcements([
    { before: "starting", after: java, world: "Creative" },
    { before: "starting", after: java, world: "Camp" },
  ], "bedrock"), "Creative and Camp are ready. Only Java addresses are available.");
  assert.match(leadText(lead([java, { ...creative, id: "camp", name: "Camp" }], "bedrock")), /^Camp is up/);
  assert.doesNotMatch(leadText(lead([{ ...creative, id: undefined }], "java")), /Copy/);
});

test("a failed start stays in the lead and title alongside ready and starting Worlds", () => {
  const worlds = parseWorlds(listed)!.map((w) => w.id === "survival" ? { ...w, state: "failed" as const } : w);
  for (const summary of [leadText(lead(worlds)), pageTitle(worlds)]) {
    assert.match(summary, /Survival didn’t start/);
    assert.match(summary, /Adventure (is )?starting/);
    assert.match(summary, /Creative is (up|ready)/);
  }
  assert.match(leadText(lead(worlds, "console")), /Survival didn’t start/);
  const retry = worlds.map((w) => w.id === "survival" ? { ...w, state: "starting" as const } : w);
  assert.doesNotMatch(leadText(lead(retry)) + pageTitle(retry), /didn’t start/);
});

test("waits describe what the page can confirm without claiming completion", () => {
  const starting = describe({ name: "Camp", state: "starting", connection: {} });
  assert.match(starting.message, /few minutes/);
  assert.match(starting.message, /page and the tab title/);
  assert.equal(starting.label, "Starting");
  const stopping = describe({ name: "Camp", state: "stopping", connection: {} });
  assert.match(stopping.message, /about ten minutes/);
  assert.match(stopping.message, /once it has stopped/);
  assert.equal(stopping.label, "Stopping");
});

test("a world starting beside a ready one is still named in the lead and the tab title", () => {
  // Survival stopped, Creative ready, Adventure starting.
  const worlds = parseWorlds(listed)!;
  assert.equal(pageTitle(worlds), "Creative is ready, Adventure starting · Minecraft · The Lobby");
  assert.equal(
    leadText(lead(worlds)),
    "Creative is up. Copy its address and join from Minecraft. Adventure is starting.",
  );
  const twoStarting = worlds.map((w) => (w.id === "survival" ? { ...w, state: "starting" as const } : w));
  assert.equal(
    pageTitle(twoStarting),
    "Creative is ready, Survival and Adventure starting · Minecraft · The Lobby",
  );
  assert.equal(
    leadText(lead(twoStarting)),
    "Creative is up. Copy its address and join from Minecraft. Survival and Adventure are starting.",
  );
});

test("the lead links each ready world's name to its card", () => {
  const worlds = parseWorlds(listed)!.map((w) => (w.id === "adventure" ? { ...w, state: "stopped" as const } : w));
  assert.deepEqual(lead(worlds), [
    { world: "Creative", href: "#world-creative" },
    " is up. Copy its address and join from Minecraft.",
  ]);
  assert.equal(cardId(worlds[1]), "world-creative");
  const twoUp = worlds.map((w) => (w.id === "survival" ? { ...w, state: "ready" as const } : w));
  assert.deepEqual(lead(twoUp), [
    { world: "Survival", href: "#world-survival" },
    " and ",
    { world: "Creative", href: "#world-creative" },
    " are up. Copy an address and join from Minecraft.",
  ]);
  // A ready world with nothing to join with is not up, so it has no link.
  const noAddress = worlds.map((w) => (w.id === "creative" ? { ...w, connection: {} } : w));
  assert.ok(lead(noAddress).every((part) => typeof part === "string"));
  // The one server is "the server", with no name to link.
  assert.ok(lead([{ name: "s", state: "ready", connection: conn("mc.example.net") }]).every((p) => typeof p === "string"));
});

test("allUnconfirmed keeps every world and its last confirmed state", () => {
  const worlds = allUnconfirmed(parseWorlds(listed));
  assert.deepEqual(
    worlds.map((w) => [w.id, w.state, w.lastKnown]),
    [
      ["survival", "unknown", "stopped"],
      ["creative", "unknown", "ready"],
      ["adventure", "unknown", "starting"],
    ],
  );
});

test("names lists worlds in prose", () => {
  assert.equal(names([]), "");
  assert.equal(names([{ name: "Creative" }]), "Creative");
  assert.equal(names([{ name: "Survival" }, { name: "Creative" }]), "Survival and Creative");
  assert.equal(names([{ name: "Survival" }, { name: "Creative" }, { name: "Adventure" }]), "Survival, Creative and Adventure");
});

const as = (state: ServerState) => parseStatus({ state, connection: conn("ready.example.test") })!;

test("a missing address is not announced as joinable alongside other ready Worlds", () => {
  const missing = parseStatus({ state: "ready" })!;
  assert.equal(announcement(spokenState(missing), missing, "Creative"), "");
  assert.equal(announcement(spokenState(missing), as("ready"), "Creative"), "Creative is ready to join.");
  assert.equal(
    announcements([
      { before: "starting", after: as("ready"), world: "Survival" },
      { before: "starting", after: missing, world: "Creative" },
      { before: "starting", after: missing, world: "Adventure" },
    ]),
    "Survival is ready to join. Creative and Adventure are up, but there are no addresses yet.",
  );
});

test("a blip that leaves every world unconfirmed is said once", () => {
  const before = parseWorlds(listed)!;
  const after = allUnconfirmed(before);
  const changes = after.map((w, i) => ({ before: before[i].state, after: w, world: w.name }));
  assert.equal(announcements(changes), "We can’t confirm the status of Survival, Creative and Adventure.");
});

test("worlds that change alike share a sentence, and one world keeps its own", () => {
  assert.equal(announcements([{ before: "starting", after: as("ready"), world: "Creative" }]), "Creative is ready to join.");
  assert.equal(announcements([{ before: "starting", after: as("ready") }]), "The server is ready to join.");
  assert.equal(
    announcements([{ before: "ready", after: unconfirmed(as("ready")), world: "Creative" }]),
    "We can’t confirm Creative’s status.",
  );
  assert.equal(
    announcements([
      { before: "starting", after: as("ready"), world: "Survival" },
      { before: "ready", after: as("stopped"), world: "Creative" },
      { before: "starting", after: as("ready"), world: "Adventure" },
    ]),
    "Survival and Adventure are ready to join. Creative has stopped.",
  );
  assert.equal(
    announcements([
      { before: "stopping", after: as("stopped"), world: "Survival" },
      { before: "ready", after: as("stopped"), world: "Creative" },
    ]),
    "Survival and Creative have stopped.",
  );
  assert.equal(
    announcements([
      { before: "stopped", after: as("starting"), world: "Survival" },
      { before: "stopped", after: as("starting"), world: "Creative" },
    ]),
    "Survival and Creative are starting.",
  );
  assert.equal(
    announcements([
      { before: "ready", after: as("maintenance"), world: "Survival" },
      { before: "stopped", after: as("maintenance"), world: "Creative" },
    ]),
    "Survival and Creative: Down for maintenance.",
  );
});

test("worlds that did not change, or were first seen stopped, say nothing", () => {
  assert.equal(
    announcements([
      { before: "ready", after: as("ready"), world: "Survival" },
      { before: undefined, after: as("stopped"), world: "Creative" },
      { before: "starting", after: as("ready"), world: "Adventure" },
    ]),
    "Adventure is ready to join.",
  );
  assert.equal(announcements([]), "");
});
