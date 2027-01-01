#!/usr/bin/env node
"use strict";

// A stand-in for the Minecraft Launcher's backend, for verification runs
// only. `lobby-verify launch --sign-in` starts it; nothing else should. The
// real backend is the minecraft repo's Launcher, and nothing here shows
// anything about it, Crafty Controller or any game.
//
// It models the routes and responses the recipes use, checked against
// lambda/launcher (launcher.go, server.go, allowlist.go, operators.go,
// mods.go, totals.go, archives.go, restore.go and receipt.go) at 9a12bb6
// in minecraft. It models scores with invented data. It does not check
// the AWS site role. Every archive here has its checksum. SKILL.md says when
// to compare again. The Launcher has no health check, so this stand-in's own
// is at an address the Launcher could never have.
//
// It holds two invented worlds. Survival is stopped at first, and starts and
// stops. Creative starts ready with somebody playing.
// A start or a stop is under way until the next status check that names a
// Member; that check still says starting or stopping, and the one after it
// says ready or stopped. Lobby Admin's Site card and The VIP Lobby's live
// line name no Member, so they move nothing. A change to the allowlist or the
// operators takes no time here, and no name is linked to another account.
//
// A recipe can make the mods unreadable, as when the Launcher cannot read
// them: POST /cdn-cgi/stand-in/mods-down, sent to this stand-in's own
// address, makes GET /mods and POST /mods answer the Launcher's 502
// mods_unconfirmed until POST /cdn-cgi/stand-in/mods-up. In the same way
// operators-down makes GET /server/operators answer the Launcher's 502
// operators_unconfirmed until operators-up; a change to the operators still
// goes through. Like the health check, these are at addresses the Launcher
// could never have, and the site never forwards a request to them.
//
// It also answers GET /server/totals, the family goals' counts, from
// invented stops. Each world starts with one confirmed stop; POST
// /cdn-cgi/stand-in/totals-stop adds a later one that raises every player's
// score (AlexTest, Bedrock Two, BuilderTest and LoneMiner, who are invented
// and never an account). totals-down makes the route answer the backend's 502
// totals_unconfirmed until totals-up; totals-missing and totals-found make a
// world answer 404 no_totals and stop.
//
// The Creative-only blocks_placed counter follows docs/minecraft-backend.md.
// The first stop reports zero. From placement-down until placement-up the
// stand-in mimics the older Launcher, which omits the key from totals and
// answers placement queries with 400 bad_request.
//
// GET /server/restore answers each world's last accepted restore, and with
// &check=1 whether it may be restored now. A restore is
// accepted until the status check that ends its start, which finds the backup
// in place: restored. To end it another way, or without that check, POST
// /cdn-cgi/stand-in/restore-restored, restore-failed or restore-unconfirmed,
// with ?world=<id>, while it is still accepted; with none accepted, each
// answers 409 no_restore. After the last two the world is failed, which may be
// restored or started again. A later start or stop leaves the receipt as it
// was, and so does a refused restore. restore-down makes the read answer 502
// restore_unconfirmed until restore-up; a restore itself still goes through.
//
// Both worlds also have kept archives, copies from before a loader upgrade.
// Survival's two are older than its newest ordinary archive, so POST
// /server/archives/release lets either go; Creative's one is newer than its
// only ordinary archive, so it answers 409 no_newer_archive. As on the
// Launcher, a POST /server/restore that names a kept archive makes its release
// answer 409 restore_in_progress while the restore is accepted. After that it
// needs an archive newer than the restore, so it answers 409 no_newer_archive.
// The site never restores a kept archive, so a recipe sends that here itself.
// release-down makes a release that would go through answer 502
// release_unconfirmed, and let nothing go, until release-up.
//
// A recipe can make the backend slow, as a Launcher that has to start first
// is: POST /cdn-cgi/stand-in/slow?ms=1500 holds the answer of every route
// below for 1500 ms, until slow-off. With &path=/mods it holds only the routes
// whose path begins with that. Add &world=survival to hold only requests with
// that world in the query. An empty or unknown world gets 400. The newest
// slow counts, and a request keeps the wait it arrived to. Requests
// that overlap wait beside each other, as they do when each starts a Launcher
// of its own. What a request changes is changed when it arrives. This
// stand-in's own addresses still answer at once, and so does all that the site
// answers by itself: the page, its files, /api/me and the goals' settings. The
// site gives up on a backend after 7 seconds, or after 23 for a change to the
// allowlist or the operators.
//
// usage: minecraft-stand-in.js <file to write the chosen port to>
// Each request is logged to standard output as one line of JSON.

const { serve, target, log } = require("./lib/local");

const HEALTH = "/cdn-cgi/stand-in/health";
const CREATIVE = /^\/cdn-cgi\/stand-in\/creative-(empty|busy)$/;
const OUTAGE = /^\/cdn-cgi\/stand-in\/(mods|operators|totals|placement|restore|release)-(down|up)$/;
const TOTALS = /^\/cdn-cgi\/stand-in\/totals-(stop|missing|found)$/;
const RESTORE = /^\/cdn-cgi\/stand-in\/restore-(restored|failed|unconfirmed)$/;
const SLOW = /^\/cdn-cgi\/stand-in\/slow(-off)?$/;
const down = new Set();
// The longest wait setTimeout keeps. It takes a longer one for none at all.
const LONGEST = 2 ** 31 - 1;
let hold = null;
const WORLDS = [
  { id: "survival", name: "Survival", state: "stopped", busy: false, operators: [] },
  { id: "creative", name: "Creative", state: "ready", busy: true, operators: [] },
];
const MOD = {
  id: "fawe",
  name: "Stand-in Builder",
  version: "1.0.0",
  // Long enough to fold behind More where the grid stacks.
  summary:
    "An invented mod that stands in for a real one. It does nothing inside a world. It gives the page a name, a version, a source and a summary long enough to fold, so More has something to show.",
  source: "https://modrinth.com/mod/stand-in-builder",
  default: true,
};
const enabled = { survival: true, creative: true };
const allowlist = [{ edition: "java", name: "VerifyPlayer" }];
const ARCHIVE = { name: "20261016T031500Z.tar.gz", size: 123456789, modified: "2026-10-16T03:15:42Z" };
// Survival also has six older backups, so a page that shows five at a time
// has more to show; Creative has the one.
const OLDER = [1, 2, 3, 4, 5, 6].map((day) => ({
  name: `202610${String(day).padStart(2, "0")}T031500Z.tar.gz`,
  size: 120000000 + day,
  modified: `2026-10-${String(day).padStart(2, "0")}T03:15:42Z`,
}));
// A release takes an archive off its world's list here.
const keep = (stamp) => ({ name: `keep/${stamp}.tar.gz`, size: 110000000, modified: "2026-10-21T18:00:00Z", kept: true });
const kept = { survival: [keep("20261012T110000Z"), keep("20261008T110000Z")], creative: [keep("20261020T110000Z")] };
const ordinary = (world) => world.id === "survival" ? [ARCHIVE, ...OLDER] : [ARCHIVE];
const archives = (world) => [...ordinary(world), ...kept[world.id]];
// The one name no account has.
const NOBODY = "nobodybythatname";

const status = ({ id, name, state, busy }) => {
  const address = `${id}.mc.example.test`;
  const result = { name, state, connection: { java: { address }, bedrock: { address, port: 19132 } } };
  if (id === "creative" && state === "ready" && !busy) result.idle_stop_at = "2030-01-16T02:40:00Z";
  return result;
};
const mods = () => ({ worlds: WORLDS.map(({ id, name }) => ({ id, name, mods: [{ ...MOD, enabled: enabled[id] }] })) });
const same = (a, b) => a.edition === b.edition && a.name.toLowerCase() === b.name.toLowerCase();
const named = ({ edition, name }) => ({ edition, name });

// The Launcher's own rules for a request: ValidateAllowlistRequest, and the
// name an archive has.
const ARCHIVE_NAME = /^(keep\/)?[0-9]{8}T[0-9]{6}Z\.tar\.gz$/;
function validPlayer({ operation, edition, name }) {
  if (operation !== "add" && operation !== "remove") return false;
  if (edition === "java") return /^[A-Za-z0-9_]{3,16}$/.test(name);
  return edition === "bedrock" && typeof name === "string" && name !== "" && name === name.trim() && name.length <= 16 && /^[\p{L}\p{N} _]+$/u.test(name);
}

// change adds a player to a list or takes them off it, and says whether that changed anything.
function change(players, sent) {
  const at = players.findIndex((each) => same(each, sent));
  if (sent.operation === "add" && at < 0) players.push(named(sent));
  else if (sent.operation === "remove" && at >= 0) players.splice(at, 1);
  else return false;
  return true;
}

// A request's JSON body, read as the Launcher reads it: an object whose
// fields, where it gives them, have these types. optional says no body will do.
function read(body, types, optional) {
  if (body.trim() === "") return optional ? {} : null;
  try {
    const sent = JSON.parse(body);
    if (sent === null) return {};
    if (typeof sent !== "object" || Array.isArray(sent)) return null;
    for (const [name, type] of Object.entries(types)) {
      if (sent[name] === null) delete sent[name];
      if (sent[name] !== undefined && typeof sent[name] !== type) return null;
    }
    return sent;
  } catch {
    return null;
  }
}

const PLAYER = { world: "string", operation: "string", edition: "string", name: "string" };

// What each route answers, as [status, body].
const worldOf = (id) => WORLDS.find((each) => each.id === id);
const orFirst = (id) => worldOf(id || WORLDS[0].id);
const refuse = (code, status = 409, more = {}) => [status, { code, ...more }];
const BAD = refuse("bad_request", 400);
// What the Launcher answers when it cannot read the mods.
const UNREAD_MODS = [502, { code: "mods_unconfirmed" }];
const UNREAD_OPERATORS = [502, { code: "operators_unconfirmed" }];

const receipts = new Map();
const startable = (world) => ["stopped", "failed"].includes(world.state);

function accept(world, archive) {
  const last = receipts.get(world.id);
  const at = Math.max(Date.now(), last ? Date.parse(last.accepted_at) + 1 : 0);
  receipts.set(world.id, { archive, accepted_at: new Date(at).toISOString(), outcome: "accepted" });
  world.state = "starting";
}

function settle(world, outcome) {
  const receipt = receipts.get(world.id);
  if (!receipt || receipt.outcome !== "accepted") return false;
  receipt.outcome = outcome;
  if (outcome !== "restored") world.state = "failed";
  return true;
}

// When an archive was made, from its name.
const madeAt = (name) => Date.parse(name.replace(/^(?:keep\/)?(....)(..)(..)T(..)(..)(..)Z.*$/, "$1-$2-$3T$4:$5:$6Z"));

function release(body) {
  const sent = read(body, { world: "string", archive: "string" });
  if (!sent || !ARCHIVE_NAME.test(sent.archive || "") || !sent.archive.startsWith("keep/")) return BAD;
  const world = orFirst(sent.world);
  if (!world) return refuse("unknown_world");
  const at = kept[world.id].findIndex((each) => each.name === sent.archive);
  if (at < 0) return refuse("archive_not_found", 404);
  const last = receipts.get(world.id);
  const restored = last && last.archive === sent.archive ? last : null;
  if (restored && restored.outcome === "accepted") return refuse("restore_in_progress");
  const since = Math.max(madeAt(sent.archive), restored ? Date.parse(restored.accepted_at) : 0);
  if (!ordinary(world).some((each) => madeAt(each.name) > since)) return refuse("no_newer_archive");
  if (down.has("release")) return [502, { code: "release_unconfirmed" }];
  kept[world.id].splice(at, 1);
  return [200, { world: world.id, released: sent.archive }];
}

function lastRestore(query) {
  const id = query.get("world");
  const check = query.has("check");
  if (!id || !/^[a-z][a-z0-9-]{0,31}$/.test(id) || query.size !== (check ? 2 : 1) || (check && query.get("check") !== "1")) return BAD;
  const world = worldOf(id);
  if (!world) return refuse("unknown_world");
  if (down.has("restore")) return [502, { code: "restore_unconfirmed" }];
  return [200, { world: id, receipt: receipts.get(id) || null, ...(check ? { eligible: startable(world) } : {}) }];
}

function moveOn(world) {
  if (world.state === "starting") {
    settle(world, "restored");
    world.state = "ready";
  } else if (world.state === "stopping") world.state = "stopped";
}

// ---- Family goals: invented stops and counts ----
const COUNTERS = ["diamond_ore", "logs", "mob_kills", "crafted", "ender_dragon"];
const PLACED = "blocks_placed";
const PLACED_WORLD = "creative";
const PLACED_BY_STOP = { AlexTest: 5, "Bedrock Two": 0, BuilderTest: 5, LoneMiner: 2 };
// What one more stop adds for a player's base, by counter.
const FACTOR = { diamond_ore: 1, logs: 10, mob_kills: 2, crafted: 5, ender_dragon: 0 };
const PLAYERS = [
  { edition: "java", name: "AlexTest", base: 40, first: 300 },
  { edition: "bedrock", name: "Bedrock Two", base: 25, first: 200 },
  // The same as Bedrock Two, so they share a place.
  { edition: "java", name: "BuilderTest", base: 25, first: 150 },
  { edition: "java", name: "LoneMiner", base: 3, first: 20 },
];
// A stop is taken on a whole second, as the backend stamps it.
const whole = (ms) => Math.floor(ms / 1000) * 1000;
const stamp = (ms) => new Date(whole(ms)).toISOString().replace(".000Z", "Z");
const cumulative = (stops) => {
  const scores = {};
  const total = {};
  for (const counter of COUNTERS) {
    total[counter] = 100;
    for (const p of PLAYERS) {
      const score = (p.first + p.base * stops) * (FACTOR[counter] || 0);
      (scores[p.name] ||= {})[counter] = score;
      total[counter] += score;
    }
    total[counter] += 5 * stops * (FACTOR[counter] || 0);
  }
  total[PLACED] = 0;
  for (const { name } of PLAYERS) {
    scores[name][PLACED] = PLACED_BY_STOP[name] * stops;
    total[PLACED] += scores[name][PLACED];
  }
  return { scores, total };
};
// Each world's confirmed stops, oldest first: one an hour ago, then one more
// for each totals-stop.
const stops = Object.fromEntries(WORLDS.map(({ id }) => [id, [{ at: whole(Date.now() - 3600_000), n: 0 }]]));
const missing = new Set();
const SECOND = 1000;

function totals(query) {
  const id = query.get("world");
  const counter = query.get("counter");
  const fields = counter === null ? ["world"] : ["world", "counter", "start", "before", "leaderboard"];
  if (!id || !/^[a-z][a-z0-9-]{0,31}$/.test(id) || query.size !== fields.length || fields.some((field) => !query.has(field))) return BAD;
  const start = Date.parse(query.get("start") || "");
  const before = Date.parse(query.get("before") || "");
  const board = query.get("leaderboard");
  if (counter !== null) {
    const placed = counter === PLACED && id === PLACED_WORLD && !down.has("placement");
    if (!(COUNTERS.includes(counter) || placed) || !["0", "1"].includes(board) || !(before > start) || before - start > 120 * 86400_000) return BAD;
    if (stamp(start) !== query.get("start") || stamp(before) !== query.get("before")) return BAD;
  }
  if (down.has("totals")) return [502, { code: "totals_unconfirmed" }];
  const world = worldOf(id);
  if (!world) return refuse("unknown_world");
  if (missing.has(world.id)) return refuse("no_totals", 404);
  const list = stops[world.id];
  const last = list[list.length - 1];
  if (counter === null) {
    const read = cumulative(last.n).total;
    if (world.id !== PLACED_WORLD || down.has("placement")) delete read[PLACED];
    return [200, { world: world.id, taken_at: stamp(last.at), totals: read }];
  }
  const first = list.find((each) => each.at === start);
  if (!first) return refuse("no_totals", 404);
  const upTo = list.findLast((each) => each.at < before);
  const from = cumulative(first.n);
  const to = cumulative(upTo.n);
  const result = { world: world.id, counter, start: query.get("start"), taken_at: stamp(upTo.at), total: to.total[counter] - from.total[counter] };
  if (board === "1") {
    const rows = PLAYERS.map(({ edition, name }) => ({ edition, name, score: to.scores[name][counter] - from.scores[name][counter] }))
      .filter((row) => row.score > 0)
      .sort((a, b) => b.score - a.score || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    result.players = rows.map((row) => ({ ...row, rank: 1 + rows.filter((other) => other.score > row.score).length }));
  }
  return [200, result];
}

// A later confirmed stop: a second after the last, or now if that is later.
function stopAgain(world) {
  const list = stops[world.id];
  const last = list[list.length - 1];
  list.push({ at: Math.max(whole(Date.now()), last.at + SECOND), n: last.n + 1 });
}
const ROUTES = {
  "GET /server/totals": ({ query }) => totals(query),
  "GET /server": ({ query, member }) => {
    const one = query.get("world");
    if (one && !worldOf(one)) return refuse("unknown_world");
    const seen = one ? status(worldOf(one)) : { ...status(WORLDS[0]), worlds: WORLDS.map((each) => ({ id: each.id, ...status(each) })) };
    if (member) WORLDS.forEach(moveOn);
    return [200, seen];
  },
  "POST /server/start": ({ body }) => {
    const sent = read(body, { world: "string" }, true);
    if (!sent) return BAD;
    const world = orFirst(sent.world);
    if (!world) return refuse("unknown_world");
    if (!startable(world)) return [200, status(world)];
    world.state = "starting";
    return [202, status(world)];
  },
  "POST /server/stop": ({ body }) => {
    const sent = read(body, { world: "string", force: "boolean" }, true);
    if (!sent) return BAD;
    const world = orFirst(sent.world);
    // Only an operator may force a stop, and the site is not one.
    if (sent.force) return refuse("forbidden", 403);
    if (!world) return refuse("unknown_world");
    if (world.state === "starting") return refuse("starting");
    if (world.state === "failed") return refuse("players_unknown");
    if (world.state !== "ready") return [200, status(world)];
    if (world.busy) return refuse("players_online", 409, { players: 1 });
    world.state = "stopping";
    return [202, status(world)];
  },
  "GET /mods": () => (down.has("mods") ? UNREAD_MODS : [200, mods()]),
  "POST /mods": ({ body }) => {
    if (down.has("mods")) return UNREAD_MODS;
    const sent = read(body, { world: "string", mod: "string", enabled: "boolean" });
    if (!sent || sent.enabled === undefined) return BAD;
    if (!worldOf(sent.world)) return refuse("unknown_world");
    if (sent.mod !== MOD.id) return refuse("unknown_mod");
    enabled[sent.world] = sent.enabled;
    return [200, mods()];
  },
  "GET /server/allowlist": () => [200, { players: allowlist }],
  "POST /server/allowlist": ({ body }) => {
    const sent = read(body, PLAYER);
    if (!sent || !validPlayer(sent)) return BAD;
    const unknown = sent.name.toLowerCase() === NOBODY;
    if (unknown && !(sent.operation === "remove" && sent.edition === "java")) return refuse("player_not_found", 404);
    let changed = change(allowlist, sent);
    // A player leaving the allowlist stops being an operator of every world.
    if (sent.operation === "remove") for (const world of WORLDS) changed = change(world.operators, sent) || changed;
    if (unknown && !changed) return refuse("player_not_found", 404);
    const worlds = WORLDS.filter((world) => world.state === "ready").map((world) => world.id);
    return [200, { edition: sent.edition, operation: sent.operation, allowlist: changed ? "updated" : "unchanged", worlds }];
  },
  "GET /server/archives": ({ query }) => {
    const world = orFirst(query.get("world"));
    if (!world) return refuse("unknown_world");
    return [200, { world: world.id, archives: archives(world) }];
  },
  "POST /server/archives/release": ({ body }) => release(body),
  "GET /server/restore": ({ query }) => lastRestore(query),
  "POST /server/restore": ({ body }) => {
    const sent = read(body, { world: "string", archive: "string" });
    if (!sent || !ARCHIVE_NAME.test(sent.archive || "")) return BAD;
    const world = orFirst(sent.world);
    if (!world) return refuse("unknown_world");
    if (!startable(world)) return refuse("not_stopped", 409, { state: world.state });
    if (!archives(world).some((a) => a.name === sent.archive)) return refuse("archive_not_found", 404);
    accept(world, sent.archive);
    return [202, status(world)];
  },
  "GET /server/operators": () =>
    down.has("operators") ? UNREAD_OPERATORS : [200, { worlds: WORLDS.map(({ id, operators }) => ({ id, operators })) }],
  "POST /server/operators": ({ body }) => {
    const sent = read(body, PLAYER);
    if (!sent || !validPlayer(sent)) return BAD;
    const world = worldOf(sent.world);
    if (!world) return refuse("unknown_world");
    // Only making an operator needs the allowlist: one may always be taken away.
    const listed = allowlist.find((each) => same(each, sent));
    if (sent.operation === "add" && !listed) return refuse("not_allowlisted");
    const changed = change(world.operators, { ...sent, name: listed ? listed.name : sent.name });
    return [200, { world: world.id, operation: sent.operation, operators: changed ? "updated" : "unchanged" }];
  },
};

function answer(req, res, body) {
  const arrived = new Date().toISOString();
  const url = target(req);
  const member = req.headers["x-lobby-member"] || "";
  const pathname = url ? url.pathname : "";
  const route = ROUTES[`${req.method} ${pathname}`];
  const outage = OUTAGE.exec(pathname);
  const creative = CREATIVE.exec(pathname);
  const totalsStep = TOTALS.exec(pathname);
  const ending = RESTORE.exec(pathname);
  const slow = SLOW.exec(pathname);
  let code;
  let value;
  if (req.method === "GET" && pathname === HEALTH) code = 204;
  else if (req.method === "POST" && creative) {
    worldOf("creative").busy = creative[1] === "busy";
    code = 204;
  } else if (req.method === "POST" && totalsStep) {
    const world = orFirst(url.searchParams.get("world"));
    if (totalsStep[1] === "stop") stopAgain(world);
    else if (totalsStep[1] === "missing") missing.add(world.id);
    else missing.delete(world.id);
    code = 204;
  } else if (req.method === "POST" && ending) {
    const world = orFirst(url.searchParams.get("world"));
    if (!world) [code, value] = refuse("unknown_world");
    else if (settle(world, ending[1])) code = 204;
    else [code, value] = refuse("no_restore");
  } else if (req.method === "POST" && outage) {
    if (outage[2] === "down") down.add(outage[1]);
    else down.delete(outage[1]);
    code = 204;
  } else if (req.method === "POST" && slow) {
    const ms = Number(url.searchParams.get("ms"));
    const from = url.searchParams.get("path") ?? "/";
    const world = url.searchParams.get("world");
    const known = Object.keys(ROUTES).some((each) => each.split(" ")[1].startsWith(from));
    if (slow[1]) hold = null;
    else if (world !== null && !worldOf(world)) [code, value] = BAD;
    else if (Number.isInteger(ms) && ms > 0 && ms <= LONGEST && known) hold = { ms, from, world };
    else [code, value] = BAD;
    code ??= 204;
  } else if (route) [code, value] = route({ body, member, query: url.searchParams });
  // Go's own answers, which are words and not JSON.
  else [code, value] = Object.keys(ROUTES).some((each) => each.endsWith(` ${pathname}`)) ? [405, "Method Not Allowed\n"] : [404, "404 page not found\n"];
  const text = value === undefined ? "" : typeof value === "string" ? value : JSON.stringify(value);
  const type = typeof value === "string" ? "text/plain; charset=utf-8" : "application/json";
  const send = () => {
    res.writeHead(code, value === undefined ? {} : { "Content-Type": type, "Cache-Control": "no-store" });
    res.end(text);
    log({ arrived, method: req.method, path: req.url, member, body, status: code });
  };
  if (route && hold && pathname.startsWith(hold.from) && (!hold.world || url.searchParams.get("world") === hold.world)) setTimeout(send, hold.ms);
  else send();
}

serve({ portFile: process.argv[2], answer });
