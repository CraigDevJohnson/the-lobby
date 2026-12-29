#!/usr/bin/env node
"use strict";

// A stand-in for Foundry's backend, for verification runs only. `lobby-verify
// launch --sign-in` starts it; nothing else should. The real backend is the
// foundry repo's controller, and nothing here shows anything about it.
//
// It answers what the controller answers, checked against internal/api/api.go,
// internal/api/idle.go, internal/status/status.go and docs/status-api.md in
// the foundry repo at de4bd65 (including world and no_world).
// SKILL.md says when to compare again.
//
// It holds one invented server, stopped at first. A start or a stop is under
// way until the next status check that names a Member; that check still says
// starting or stopping, and the one after it says ready or stopped. The VIP
// Lobby's live line names no Member, so it moves nothing, and Lobby Admin's
// Site card asks only for the health check. A stop is refused while the host
// is pending, which it is from a start to the first status check.
// unresponsive, unknown and a failed stop never happen here.
//
// usage: foundry-stand-in.js <file to write the chosen port to>
// Each request is logged to standard output as one line of JSON.

const { serve, target, log } = require("./lib/local");

const JOIN = "https://foundry.example.test/join";
const USERS = "/cdn-cgi/stand-in/users/";
const NO_WORLD = "/cdn-cgi/stand-in/no-world/";
const WORLD = "/cdn-cgi/stand-in/world/";
const STARTED = "/cdn-cgi/stand-in/started-at/";
const IDLE_STOP = "/cdn-cgi/stand-in/idle-stop-at/";
const MAX_CONFIRMATION = 1 << 10;
const now = () => `${new Date().toISOString().slice(0, 19)}Z`;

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

// A status check that names a Member moves a start or a stop on: the first
// one after a start finds the host running, and the one after it ready.
function readStatus({ member }, admin = false) {
  if (member && (phase === "pending" || phase === "draining")) phase = PHASES[phase].next;
  const seen = status();
  if (!users && noWorld && phase === "ready") seen.checks = { ...seen.checks, no_world: true };
  if (world && !noWorld && phase === "ready") seen.checks = { ...seen.checks, world };
  if (admin && phase === "ready" && users !== null) seen.checks = { ...seen.checks, users };
  // The idle timer counts only while the host runs and nobody is connected.
  if (admin && phase === "ready" && !users && idleStopAt) seen.idle_stop_at = idleStopAt;
  if (member) phase = PHASES[phase].next || phase;
  return [200, seen];
}

function setUsers(value) {
  if (value === "none") users = null;
  else if (/^[0-9]+$/.test(value) && Number.isSafeInteger(Number(value))) users = Number(value);
  else return [400, { code: "bad_request" }];
  return [204];
}

// A time as the controller writes one, or "none" for a status without it.
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;

function setTime(value, set) {
  if (value !== "none" && !(TIME.test(value) && Number.isFinite(Date.parse(value)))) return [400, { code: "bad_request" }];
  set(value === "none" ? "" : value);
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
};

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
};

function answer(req, res, body) {
  const url = target(req);
  const pathname = url && !/\/\/|\/\.\.?(\/|$)/.test(req.url.split("?")[0]) ? url.pathname : "";
  const member = req.headers["x-lobby-member"] || "";
  const control = req.method === "POST" && Object.keys(CONTROLS).find((each) => pathname.startsWith(each));
  const route = control
    ? () => CONTROLS[control](pathname.slice(control.length))
    : ROUTES[`${req.method} ${pathname}`];
  const known = Object.keys(ROUTES).filter((each) => each.endsWith(` ${pathname}`));
  const [code, value] = route ? route({ body, member }) : known.length ? [405, { code: "method_not_allowed" }] : [404, { code: "not_found" }];
  res.writeHead(code, {
    "Cache-Control": "no-store",
    ...(value === undefined ? {} : { "Content-Type": "application/json" }),
    ...(code === 405 ? { Allow: known.map((each) => each.split(" ")[0].replace("GET", "GET, HEAD")).join(", ") } : {}),
  });
  res.end(value === undefined ? "" : JSON.stringify(value));
  log({ method: req.method, path: req.url.startsWith(WORLD) ? WORLD : req.url, member, body, status: code, state: PHASES[phase].state });
}

serve({ portFile: process.argv[2], answer });
