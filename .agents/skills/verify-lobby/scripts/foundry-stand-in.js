#!/usr/bin/env node
"use strict";

// A stand-in for Foundry's backend, for verification runs only. `lobby-verify
// launch --sign-in` starts it; nothing else should. The real backend is the
// foundry repo's controller, and nothing here shows anything about it.
//
// It answers what the controller answers, checked against internal/api/api.go,
// internal/api/idle.go, internal/api/party.go, internal/status/status.go and
// docs/status-api.md in the foundry repo at 37e90ef.
// SKILL.md says when to compare again.
//
// It holds one invented server, stopped at first. A start or a stop is under
// way until the next status check that names a Member; that check still says
// starting or stopping, and the one after it says ready or stopped. The VIP
// Lobby's live line names no Member, so it moves nothing, and Lobby Admin's
// Site card asks only for the health check. A stop is refused while the host
// is pending, which it is from a start to the first status check.
// unresponsive, unknown and a failed stop never happen here. A stopped server
// has a last run only when the recipe sets one. Only the admin route gives it.
// A keep-on starts the idle stop's hour again where there is an idle stop to
// put off. The keep-on control makes it refuse, fail, never answer, or be the
// route an older controller does not have.
// The last-run-leak control breaks that rule on purpose: the player route then
// gives it too, to show that the site takes it out.
//
// usage: foundry-stand-in.js <file to write the chosen port to>
// Each request is logged to standard output as one line of JSON.

const { serve, target, log } = require("./lib/local");
const { portraitJpeg } = require("./lib/jpeg");

const JOIN = "https://foundry.example.test/join";
const USERS = "/cdn-cgi/stand-in/users/";
const NO_WORLD = "/cdn-cgi/stand-in/no-world/";
const WORLD = "/cdn-cgi/stand-in/world/";
const STARTED = "/cdn-cgi/stand-in/started-at/";
const IDLE_STOP = "/cdn-cgi/stand-in/idle-stop-at/";
const LAST_RUN = "/cdn-cgi/stand-in/last-run/";
const LAST_RUN_LEAK = "/cdn-cgi/stand-in/last-run-leak/";
const PARTY = "/cdn-cgi/stand-in/party/";
const KEEP_ON = "/cdn-cgi/stand-in/keep-on/";
const PARTY_WORLD = "test-world";
const PARTY_AT = "2026-12-26T23:15:04Z";
const MAX_CONFIRMATION = 1 << 10;
const utc = (at) => `${new Date(at).toISOString().slice(0, 19)}Z`;
const now = () => utc(Date.now());

// Invented parties for verification runs. Every name and world ID is invented
// and every portrait is drawn in code (lib/jpeg.js).
const FULL_MEMBERS = [
  {
    id: "m1",
    name: "Brindle Oakhollow",
    summary: "Level 5 dwarf cleric",
    portrait: true,
    companions: [{ id: "m1c1", name: "Pebble", portrait: true }],
  },
  {
    id: "m2",
    name: "Skylark",
    summary: "Level 5 halfling bard",
    portrait: true,
    companions: [],
  },
  {
    id: "m3",
    name: "Coriander Moss",
    summary: "Level 5 elf ranger",
    portrait: false,
    companions: [{ id: "m3c1", name: "Bramble", portrait: false }],
  },
  {
    id: "m4",
    name: "Tamsin Finch",
    portrait: true,
    companions: [],
  },
];

const LONG_NAME = "Bartholomeus-Windwalker-of-the-Silver-Lantern-Watch-and-Keeper-of-the-North-Gate";
const LONG_SUMMARY = "Level 5 dwarf cleric carrying the silver brass lantern of the northern mountain.";

const PARTY_MODES = {
  default: { export: "c9491f50-391f-46e9-a955-8577665723e2", exported_at: PARTY_AT, members: FULL_MEMBERS },
  one: {
    export: "d15a2b61-4a2e-47fa-b066-9688776834f3",
    exported_at: PARTY_AT,
    members: [{ id: "m1", name: "Brindle Oakhollow", summary: "Level 5 dwarf cleric", portrait: true, companions: [] }],
  },
  empty: { export: "e26b3c72-5b3f-480b-c177-a79988794504", exported_at: PARTY_AT, members: [] },
  none: null,
  malformed: { export: "bad export!", exported_at: "not-a-time", members: [{ id: "bad", name: "" }] },
  fail: "fail",
  "broken-portrait": { export: "f37c4d83-6c40-491c-d288-b8aa998a5615", exported_at: PARTY_AT, members: FULL_MEMBERS },
  long: {
    export: "a0480e41-280e-45d8-9844-7466554612d1",
    exported_at: PARTY_AT,
    members: [
      {
        id: "m1",
        name: LONG_NAME,
        summary: LONG_SUMMARY,
        portrait: true,
        companions: [{ id: "m1c1", name: "Pebble-of-the-Deep-River-Stone-Bridge", portrait: false }],
      },
    ],
  },
};

const PORTRAIT_KINDS = { m1: "cleric", m1c1: "companion", m2: "bard", m4: "wizard" };
let partyMode = "default";

// Where the host is, and what the controller's checks say of it there. Only a
// running host has its agent, its join page and its stops checked.
const off = { agent: "not_checked", foundry: "not_checked", stop: "not_checked" };
const PHASES = {
  stopped: { state: "stopped", checks: { host: "stopped", ...off } },
  pending: { state: "starting", checks: { host: "pending", ...off }, next: "booting" },
  booting: { state: "starting", checks: { host: "running", agent: "online", foundry: "unreachable", stop: "none" }, next: "ready" },
  ready: { state: "ready", checks: { host: "running", agent: "online", foundry: "responding", stop: "none" } },
  draining: { state: "stopping", checks: { host: "running", agent: "online", foundry: "responding", stop: "in_progress" }, next: "halting" },
  halting: { state: "stopping", checks: { host: "stopping", ...off }, next: "stopped" },
};
let phase = "stopped";
let startedAt = "";
let users = null;
let noWorld = false;
let world = "";
let idleStopAt = "";
let lastRun = null;
let lastRunLeaks = false;
let keepOnMode = "contract";

// How a keep-on answers when the recipe sets it. 0 is no answer at all.
const KEEP_ON_MODES = {
  refuse: [409, { code: "not_idle" }],
  fail: [503, { code: "keep_on_failed" }],
  silent: [0],
  missing: [404, { code: "not_found" }],
};

function status(of = phase) {
  const { state, checks } = PHASES[of];
  const answer = { state, join_url: JOIN };
  // EC2 gives a start time only while the host is pending or running.
  if (startedAt && ["pending", "running"].includes(checks.host)) answer.started_at = startedAt;
  return { ...answer, checked_at: now(), checks };
}

// The Member's word that nobody is playing: a JSON object of at most 1 KiB
// whose nobody_playing is true, and nothing after it.
function confirmed(body) {
  if (Buffer.byteLength(body) > MAX_CONFIRMATION) return false;
  try {
    const sent = JSON.parse(body);
    return sent !== null && typeof sent === "object" && sent.nobody_playing === true;
  } catch {
    return false;
  }
}

// What a status check sees of the host, without moving anything on.
function observed(admin) {
  const seen = status();
  if (!users && noWorld && phase === "ready") seen.checks = { ...seen.checks, no_world: true };
  if (world && !noWorld && phase === "ready") seen.checks = { ...seen.checks, world };
  if (admin && phase === "ready" && users !== null) seen.checks = { ...seen.checks, users };
  // The idle timer counts only while the host runs and nobody is connected.
  if (admin && phase === "ready" && !users && idleStopAt) seen.idle_stop_at = idleStopAt;
  if (lastRun && phase === "stopped" && (admin || lastRunLeaks)) seen.last_run = lastRun;
  return seen;
}

// A status check that names a Member moves a start or a stop on: the first
// one after a start finds the host running, and the one after it ready.
function readStatus({ member }, admin = false) {
  if (member && (phase === "pending" || phase === "draining")) phase = PHASES[phase].next;
  const seen = observed(admin);
  if (member) phase = PHASES[phase].next || phase;
  return [200, seen];
}

// Where GET /admin/server would give an idle stop, the hour starts again from
// this request. Otherwise there is nothing to put off.
function keepOn() {
  if (keepOnMode !== "contract") return KEEP_ON_MODES[keepOnMode];
  if (!observed(true).idle_stop_at) return [409, { code: "not_idle" }];
  idleStopAt = utc(Date.now() + 60 * 60_000);
  return [200, observed(true)];
}

function setUsers(value) {
  if (value === "none") users = null;
  else if (/^[0-9]+$/.test(value) && Number.isSafeInteger(Number(value))) users = Number(value);
  else return [400, { code: "bad_request" }];
  return [204];
}

// A time as the controller writes one, or "none" for a status without it.
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;
function isTime(value) {
  return TIME.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value.slice(0, 19));
}

function setTime(value, set) {
  if (value !== "none" && !isTime(value)) return [400, { code: "bad_request" }];
  set(value === "none" ? "" : value);
  return [204];
}

// A run as the controller reports one: START, START/STOP or START/STOP/BY.
// The stop is never before the start, and BY is idle or lobby.
function setLastRun(value) {
  if (value === "none") {
    lastRun = null;
    return [204];
  }
  const [started, stopped, by, ...more] = value.split("/");
  const stopFits = stopped === undefined || (isTime(stopped) && stopped >= started);
  const byFits = by === undefined || by === "idle" || by === "lobby";
  if (!isTime(started) || !stopFits || !byFits || more.length) return [400, { code: "bad_request" }];
  lastRun = { started_at: started, stop_requested_at: stopped, stopped_by: by };
  return [204];
}

// What a run sets on the stand-in itself, by the start of the path.
const CONTROLS = {
  [USERS]: setUsers,
  [WORLD]: (value) => {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(value)) return [400, { code: "bad_request" }];
    world = value === "none" ? "" : value;
    return [204];
  },
  [NO_WORLD]: (value) => {
    if (value !== "true" && value !== "false") return [400, { code: "bad_request" }];
    noWorld = value === "true";
    return [204];
  },
  [STARTED]: (value) => setTime(value, (at) => (startedAt = at)),
  [IDLE_STOP]: (value) => setTime(value, (at) => (idleStopAt = at)),
  [LAST_RUN]: setLastRun,
  [LAST_RUN_LEAK]: (value) => {
    if (value !== "true" && value !== "false") return [400, { code: "bad_request" }];
    lastRunLeaks = value === "true";
    return [204];
  },
  [PARTY]: (value) => {
    if (!Object.hasOwn(PARTY_MODES, value)) return [400, { code: "bad_request" }];
    partyMode = value;
    return [204];
  },
  [KEEP_ON]: (value) => {
    if (value !== "contract" && !Object.hasOwn(KEEP_ON_MODES, value)) return [400, { code: "bad_request" }];
    keepOnMode = value;
    return [204];
  },
};

function readParties() {
  if (partyMode === "fail") return [503, { code: "unavailable" }];
  return [200, { worlds: partyMode === "none" ? [] : [PARTY_WORLD] }];
}

function readParty(targetWorld) {
  if (partyMode === "fail") return [503, { code: "unavailable" }];
  const manifest = PARTY_MODES[partyMode];
  if (!manifest || targetWorld !== PARTY_WORLD) return [404, { code: "no_party" }];
  return [200, manifest];
}

function readPortrait(targetWorld, exportID, id) {
  if (partyMode === "fail") return [503, { code: "unavailable" }];
  const manifest = PARTY_MODES[partyMode];
  if (!manifest || partyMode === "malformed" || targetWorld !== PARTY_WORLD || exportID !== manifest.export) {
    return [404, { code: "no_portrait" }];
  }
  if (partyMode === "broken-portrait" && id === "m1") return [404, { code: "no_portrait" }];
  const entries = manifest.members.flatMap((m) => [m, ...m.companions]);
  const found = entries.find((each) => each.id === id && each.portrait === true);
  if (!found) return [404, { code: "no_portrait" }];
  return [200, portraitJpeg(PORTRAIT_KINDS[id]), "image/jpeg"];
}

function matchPartyRoute(pathname) {
  if (pathname === "/parties") return () => readParties();
  const partyMatch = /^\/parties\/([^/]+)$/.exec(pathname);
  if (partyMatch) return () => readParty(partyMatch[1]);
  const portraitMatch = /^\/parties\/([^/]+)\/([^/]+)\/portraits\/([^/]+)$/.exec(pathname);
  if (portraitMatch) return () => readPortrait(portraitMatch[1], portraitMatch[2], portraitMatch[3]);
  return null;
}

const ROUTES = {
  "GET /healthz": () => [204],
  "GET /server": readStatus,
  "GET /admin/server": (request) => readStatus(request, true),
  "POST /server/start": () => {
    if (PHASES[phase].state === "stopping") return [409, { code: "stopping" }];
    if (phase !== "stopped") return [200, status()];
    phase = "pending";
    startedAt = "";
    noWorld = false;
    world = "";
    idleStopAt = "";
    lastRun = null;
    lastRunLeaks = false;
    keepOnMode = "contract";
    const answer = status();
    startedAt = now();
    return [202, answer];
  },
  "POST /server/stop": ({ body }) => {
    if (!confirmed(body)) return [400, { code: "confirmation_required" }];
    if (["stopped", "stopping"].includes(PHASES[phase].state)) return [200, status()];
    if (phase === "pending") return [409, { code: "starting" }];
    phase = "draining";
    return [202, status()];
  },
  "POST /server/keep-on": keepOn,
};

function answer(req, res, body) {
  const url = target(req);
  const rawPath = req.url.split("?")[0];
  const unclean = /\/\/|\/\.\.?(\/|$)/.test(rawPath);
  const pathname = url && !unclean ? url.pathname : "";
  const member = req.headers["x-lobby-member"] || "";
  const control = req.method === "POST" && Object.keys(CONTROLS).find((each) => pathname.startsWith(each));
  const partyRoute = matchPartyRoute(pathname);
  const readMethod = req.method === "GET" || req.method === "HEAD";
  const methodForRoutes = req.method === "HEAD" ? "GET" : req.method;
  const route = control
    ? () => CONTROLS[control](pathname.slice(control.length))
    : partyRoute
      ? readMethod
        ? partyRoute
        : null
      : ROUTES[`${methodForRoutes} ${pathname}`];
  const known = partyRoute ? ["GET"] : Object.keys(ROUTES).filter((each) => each.endsWith(` ${pathname}`));
  const [code, value, contentType] = route
    ? route({ body, member })
    : known.length
      ? [405, { code: "method_not_allowed" }]
      : [404, { code: "not_found" }];
  const headers = {
    "Cache-Control": "no-store",
    ...(value === undefined ? {} : { "Content-Type": contentType || "application/json" }),
    ...(code === 405 ? { Allow: known.map((each) => each.split(" ")[0].replace("GET", "GET, HEAD")).join(", ") } : {}),
  };
  // A silent keep-on is left waiting; the site gives up on it.
  if (code) {
    res.writeHead(code, headers);
    if (req.method === "HEAD" || value === undefined) res.end();
    else if (Buffer.isBuffer(value)) res.end(value);
    else res.end(JSON.stringify(value));
  }
  log({ method: req.method, path: req.url.startsWith(WORLD) ? WORLD : req.url, member, body, status: code, state: PHASES[phase].state });
}

serve({ portFile: process.argv[2], answer });
