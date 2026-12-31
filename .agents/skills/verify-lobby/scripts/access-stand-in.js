#!/usr/bin/env node
"use strict";

// A stand-in for Cloudflare in front of a local instance of The Lobby. It
// does the four things Cloudflare does for the deployed site, and nothing
// else:
//
//   1. It is the address a browser talks to, and forwards every request to
//      the site, adding the X-Origin-Secret header (ADR 0005).
//   2. It is Cloudflare Access on the paths the two Access applications
//      cover, /signin and /admin (ADR 0004, ADR 0010): it asks who the
//      person is, leaves the CF_Authorization cookie, and passes the token
//      to the site in Cf-Access-Jwt-Assertion.
//   3. It answers the /cdn-cgi/access/ addresses itself, as Cloudflare does:
//      the signing keys the site checks tokens against (certs), the page
//      that asks for an address (login), the way back from it (authorized),
//      and logout.
//   4. After Access has run, it invokes the shipped busy-page Worker
//      (edge/busy-page/worker.js, or --worker FILE) in front of the origin,
//      honoring ctx.passThroughOnException().
//
// A recipe can make it answer /api/minecraft/mods with an HTML page of its
// own in place of the site's answer, as Cloudflare does when the site fails
// behind it: POST /cdn-cgi/stand-in/mods-page?status=502, sent to The
// Lobby's address with no Origin, until POST /cdn-cgi/stand-in/mods-forwarded.
// google-page and google-forwarded do the same for /api/soccer/google,
// icloud-page and icloud-forwarded for /api/soccer/icloud, teams-page and
// teams-forwarded for /api/soccer/me, me-page and me-forwarded for /api/me,
// recap-page and recap-forwarded for /api/foundry/recap,
// group-page and group-forwarded for /api/foundry/recap/group, and
// draft-page and draft-forwarded for
// /api/foundry/recap/draft. Any status from 200 to 599 will do. Nothing else
// is answered that way, and the site never sees those requests.
//
// google-connected and icloud-connected take account (a .test address) and
// daily (on or off). Only the provider's status GET gets this answer, until
// the corresponding -forwarded or -page control.
//
// A recipe can also make it take only a few requests at a time, as the site's
// Lambda does: POST /cdn-cgi/stand-in/limit?at=5&hold=1000, sent the same way,
// until POST /cdn-cgi/stand-in/limit-off. It then forwards five requests at a
// time and answers none of them before 1000 ms have passed, so that a burst
// overlaps here as it does in front of a real backend. A slot is free again
// when its answer is sent. Any request past the five is refused at once with
// the 503 API Gateway gives for a Lambda at its limit, and the site never sees
// it. The log has a line for each refusal, and each line under a limit says how
// many slots were taken. With &warm=20 a slot takes 1000 ms only the first time,
// as a Lambda does that has to start, and 20 ms each time after. With &jitter=20
// each request arrives up to 20 ms late, and no two in a row by the same time.
// Nothing is kept, so to the site every view is one that Cloudflare has no copy
// for.
//
// POST /cdn-cgi/stand-in/me-slow?ms=1000 holds just GET /api/me for at
// least a second, until me-slow-off. A limit still applies during the wait.
//
// And it can spoil the page's own files, one address or several:
// file-refused?path=/assets/app-1.js answers that 503, for the first two
// requests with &times=2 and for good without. The others answer 200, sent the
// same way: file-page with a page of the stand-in's own, file-text with a
// comment as text/plain, and file-empty with the comment as a file of the right
// type. file-part begins such a file and never ends it, and file-silent never
// answers. file-late?path=/assets/app-1.js&ms=10000 holds the request for ten
// seconds, and then the site answers it. More than one for the same file take
// effect one after another. file-forwarded ends them all, for every file.
//
// The page that asks is on another site than The Lobby, as Cloudflare's is:
// http://localhost:<port>, where The Lobby is http://127.0.0.1:<port>. Like
// Cloudflare's, it sends the browser back to /cdn-cgi/access/authorized at
// The Lobby's address with a code that works once, and the cookie is set
// there. So the browser arrives at /signin from another site, and whatever
// depends on that (a SameSite rule, a Sec-Fetch-Site check) shows here.
//
// It keeps one CF_Authorization cookie for the address, which holds one
// application's token, as Cloudflare does unless path_cookie_attribute is
// set. Unlike Cloudflare it has no sign-in of its own behind the two
// applications: it asks again for the other one, where Cloudflare would let a
// signed-in person through without asking. So a person being asked again
// here shows nothing about the site.
//
// The site is not changed and is not told this is a stand-in. It is given
// this address as ACCESS_TEAM_DOMAIN and the audiences below as ACCESS_AUD
// and ACCESS_ADMIN_AUD, and checks each token exactly as it checks
// Cloudflare's.
//
// What keeps this on a developer's computer:
//   - it listens on 127.0.0.1 only. It will not start for a site that is not
//     on this computer, and what it dials is always 127.0.0.1;
//   - it answers only requests made to its own two addresses, and takes a
//     sign-in only from its own page (lib/local.js says why);
//   - its signing key is made in memory when it starts and is never written
//     anywhere, so a token stops being checkable when the process ends;
//   - it signs in only invented addresses, which end in .test;
//   - every token names this address, http://127.0.0.1:<port>, as its
//     issuer. The deployed site trusts one issuer, its own
//     https://<team>.cloudflareaccess.com, and fetches keys only from there.
//
// It needs Node 22 or later and no packages.
//
//   node access-stand-in.js --port-file FILE (--origin URL | --origin-file FILE)
//        --secrets-file FILE [--admin-email ADDRESS ...] [--listen PORT]
//        [--worker FILE]
//
// The secrets file holds {"signinAud", "adminAud", "originSecret"}. They are
// not arguments, because every user of a computer can read those.

const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const { pipeline } = require("node:stream/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { parseArgs, isDeepStrictEqual } = require("node:util");
const { setTimeout: sleep } = require("node:timers/promises");
const { open, cannotListen, refuse, target } = require("./lib/local");

const { values: options } = parseArgs({
  options: {
    "port-file": { type: "string" },
    origin: { type: "string" },
    "origin-file": { type: "string" },
    "secrets-file": { type: "string" },
    "admin-email": { type: "string", multiple: true },
    listen: { type: "string" },
    worker: { type: "string" },
  },
  strict: true,
});

const workerFile = options.worker || path.resolve(__dirname, "../../../../edge/busy-page/worker.js");
const bypass = require("../../../../edge/busy-page/bypass.json");
const bypassesWorker = (route) => bypass.some((prefix) => route.startsWith(prefix));
let worker;

function die(message) {
  console.error(`access-stand-in: ${message}`);
  process.exit(2);
}

if (!options["port-file"]) die("--port-file is required");
if (!options.origin && !options["origin-file"]) die("--origin or --origin-file is required");
if (!options["secrets-file"]) die("--secrets-file is required");
const secrets = JSON.parse(fs.readFileSync(options["secrets-file"], "utf8"));
if (!secrets.signinAud) die("the secrets file holds no signinAud");

// The only email addresses it takes are invented ones: .test is reserved and
// never belongs to anybody.
const invented = (email) => /^[^@\s\p{C}]+@[a-z0-9.-]+\.test$/u.test(email);

// Only a site on this computer is ever forwarded to.
function localOrigin(text) {
  let url;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || !url.port) return null;
  return url;
}
if (options.origin && !localOrigin(options.origin)) die("--origin takes only a site on this computer, such as http://127.0.0.1:8080");

// The site's address, read when a request needs it: the launcher may write
// the file after this process has started.
function origin() {
  if (options.origin) return localOrigin(options.origin);
  try {
    return localOrigin(fs.readFileSync(options["origin-file"], "utf8").trim());
  } catch {
    // The launcher has not written the file yet.
    return null;
  }
}

// The two Access applications, as infra/modules/site/cloudflare.tf has them.
// An application on a path covers that path and everything under it.
const admins = (options["admin-email"] || []).map((email) => email.trim().toLowerCase());
if (!admins.every(invented)) die("--admin-email takes only an invented address, which ends in .test");
const APPS = [
  { id: "signin", name: "The Lobby sign-in", path: "/signin", aud: secrets.signinAud, allows: () => true },
  // The /admin application exists only while its list names someone.
  ...(secrets.adminAud && admins.length > 0
    ? [{ id: "admin", name: "Family devices", path: "/admin", aud: secrets.adminAud, allows: (email) => admins.includes(email) }]
    : []),
];

function appFor(pathname) {
  return APPS.find((app) => pathname === app.path || pathname.startsWith(app.path + "/")) || null;
}

// ---- the signing key and its tokens ---------------------------------------

const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const KID = crypto.randomBytes(16).toString("hex");
const SESSION_SECONDS = 24 * 60 * 60; // session_duration = "24h"
// The Lobby's address, which is also what every token names as its issuer,
// and the sign-in page's. One port, two sites.
let ISSUER = "";
let ASKING = "";

const b64url = (data) => Buffer.from(data).toString("base64url");

// A token shaped like the application token Cloudflare Access issues.
function mint(app, email) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", kid: KID, typ: "JWT" }));
  const claims = {
    aud: [app.aud],
    email,
    exp: now + SESSION_SECONDS,
    iat: now,
    nbf: now,
    iss: ISSUER,
    type: "app",
    identity_nonce: crypto.randomBytes(8).toString("hex"),
    sub: crypto.randomUUID(),
    country: "US",
  };
  const body = `${header}.${b64url(JSON.stringify(claims))}`;
  return `${body}.${crypto.sign("RSA-SHA256", Buffer.from(body), privateKey).toString("base64url")}`;
}

// The claims of a token this process signed for this application, or null.
function checked(token, app) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0], "base64url"));
    if (header.alg !== "RS256" || header.kid !== KID) return null;
    if (!crypto.verify("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), publicKey, Buffer.from(parts[2], "base64url"))) return null;
    const claims = JSON.parse(Buffer.from(parts[1], "base64url"));
    const now = Math.floor(Date.now() / 1000);
    if (claims.iss !== ISSUER || !(claims.exp > now) || !Array.isArray(claims.aud) || !claims.aud.includes(app.aud)) return null;
    return claims;
  } catch {
    return null;
  }
}

// ---- small helpers ---------------------------------------------------------

const COOKIE = "CF_Authorization";

function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0) out[part.slice(0, at).trim()] = part.slice(at + 1).trim();
  }
  return out;
}

function log(req, did, extra = {}) {
  // Never the token or a cookie, nor a calendar link's secret, as the site's
  // own log leaves it out. The addresses here are invented ones.
  const path = req.url.split("?")[0].replace(/^(\/soccer\/link\/(?:member\/)?).*/, "$1{left out}");
  const hide = extra.status === 503 && !bypassesWorker(path);
  console.log(JSON.stringify({ time: new Date().toISOString(), method: req.method, path: hide ? "{page}" : path, did, ...extra }));
}

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function pageHtml(title, body) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem}
label,input,button{display:block;font:inherit;margin:.5rem 0}input{width:100%;padding:.5rem}button{padding:.5rem 1rem}
.note{border:2px dashed #b45309;padding:.5rem 1rem;background:#fffbeb}</style></head>
<body><main>
<p class="note" role="note">This is a stand-in for Cloudflare Access, running on this computer. It sends no email and asks for no code.</p>
${body}
</main></body></html>
`;
}

function pageResponse(status, title, body, headers = {}) {
  return new Response(pageHtml(title, body), {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

function page(res, status, title, body, headers = {}) {
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(pageHtml(title, body));
}

// A place on The Lobby to go back to, as a whole address, and never another
// site: what the text leads a browser to is read first, and then compared. A
// browser drops a tab from an address and reads a backslash as a slash, so
// the text alone does not say where it leads.
function safeReturn(value, fallback) {
  const text = String(value || "");
  if (/^\/[\x21-\x7e]*$/.test(text)) {
    try {
      const url = new URL(text, ISSUER);
      if (url.origin === ISSUER) return url.href;
    } catch {
      // Not an address at all.
    }
  }
  return ISSUER + fallback;
}

function readBody(req, limit = 8 << 10) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

// ---- /cdn-cgi/access/: answered here, never forwarded ----------------------

function certs(req, res) {
  const jwk = publicKey.export({ format: "jwk" });
  const body = JSON.stringify({ keys: [{ kid: KID, kty: "RSA", alg: "RS256", use: "sig", e: jwk.e, n: jwk.n }] });
  res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(body);
  log(req, "gave the signing keys");
}

function loginPage(req, res, url, problem = "") {
  const app = APPS.find((each) => each.id === url.searchParams.get("app"));
  if (!app) {
    page(res, 404, "No such application", "<h1>No such application</h1>");
    log(req, "named no application");
    return;
  }
  const back = safeReturn(url.searchParams.get("redirect_url"), app.path);
  page(
    res,
    problem ? 403 : 200,
    `Sign in · ${app.name}`,
    `<h1>Sign in to ${escapeHtml(app.name)}</h1>
${problem ? `<p role="alert">${escapeHtml(problem)}</p>` : ""}
<form method="post" action="/cdn-cgi/access/login">
<input type="hidden" name="app" value="${escapeHtml(app.id)}">
<input type="hidden" name="redirect_url" value="${escapeHtml(back.slice(ISSUER.length))}">
<label for="email">Email</label>
<input id="email" name="email" type="email" autocomplete="off" required>
<button type="submit">Sign in</button>
</form>`,
  );
  log(req, problem ? "refused the address" : "asked who is signing in", { app: app.id });
}

async function login(req, res) {
  let form;
  try {
    form = new URLSearchParams(await readBody(req));
  } catch {
    page(res, 400, "Bad request", "<h1>Bad request</h1>");
    return;
  }
  const app = APPS.find((each) => each.id === form.get("app"));
  const email = String(form.get("email") || "").trim().toLowerCase();
  const back = safeReturn(form.get("redirect_url"), app ? app.path : "/");
  if (req.headers.origin !== undefined && req.headers.origin !== ASKING) {
    page(res, 403, "Not from here", "<h1>A sign-in is taken only from this stand-in's own page</h1>");
    log(req, "refused a sign-in sent from another page");
    return;
  }
  if (!app || !invented(email)) {
    page(res, 400, "Bad request", "<h1>That is not an address this stand-in can sign in</h1><p>It takes only invented addresses, which end in .test.</p>");
    log(req, "refused a sign-in it could not read");
    return;
  }
  if (!app.allows(email)) {
    const url = new URL(`${ASKING}/cdn-cgi/access/login?app=${app.id}&redirect_url=${encodeURIComponent(back.slice(ISSUER.length))}`);
    loginPage(req, res, url, "That account does not have access.");
    return;
  }
  const code = crypto.randomBytes(16).toString("hex");
  codes.set(code, { app, email, back, until: Date.now() + CODE_MS });
  res.writeHead(302, { Location: `${ISSUER}/cdn-cgi/access/authorized?code=${code}`, "Cache-Control": "no-store" });
  res.end();
  log(req, "proved who is signing in", { app: app.id, email });
}

// The codes given out and not yet used. Each works once, for a minute.
const codes = new Map();
const CODE_MS = 60000;

// authorized is the way back from the sign-in page: it sets the cookie at The
// Lobby's own address and goes on to the page that asked.
function authorized(req, res, url) {
  const code = url.searchParams.get("code") || "";
  const given = codes.get(code);
  codes.delete(code);
  if (!given || given.until < Date.now()) {
    page(res, 403, "That sign-in is over", "<h1>That sign-in is over. Press Sign in again</h1>");
    log(req, "refused a code it did not give, or that was used");
    return;
  }
  res.writeHead(302, {
    Location: given.back,
    "Cache-Control": "no-store",
    // Not Secure: this runs over plain http on 127.0.0.1.
    "Set-Cookie": `${COOKIE}=${mint(given.app, given.email)}; Path=/; Max-Age=${SESSION_SECONDS}; HttpOnly; SameSite=Lax`,
  });
  res.end();
  log(req, "signed in", { app: given.app.id, email: given.email });
}

function logout(req, res) {
  page(res, 200, "Signed out · stand-in for Cloudflare Access", "<h1>You are signed out of the stand-in for Cloudflare Access</h1>", {
    "Set-Cookie": `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`,
  });
  log(req, "ended the Access sign-in");
}

// ---- a recipe's own Cloudflare error page ----------------------------------

const routeByKnob = {
  me: "/api/me",
  mods: "/api/minecraft/mods",
  google: "/api/soccer/google",
  icloud: "/api/soccer/icloud",
  teams: "/api/soccer/me",
  recap: "/api/foundry/recap",
  draft: "/api/foundry/recap/draft",
  group: "/api/foundry/recap/group",
};
const errorStatusByRoute = new Map();
const connectedByRoute = new Map();

// The limit a recipe set, or null: how many of its slots are taken, and how
// many more have answered before.
let limit = null;
let meDelay = 0;

const REFUSED_BODY = '{"message":"Service Unavailable"}';

function refusedResponse() {
  return new Response(REFUSED_BODY, { status: 503, headers: { "Content-Type": "application/json" } });
}

// What API Gateway answers for a Lambda at its limit.
function refused(res) {
  res.writeHead(503, { "Content-Type": "application/json" });
  res.end(REFUSED_BODY);
}

// The ways to spoil a file, and the files a recipe spoiled: for each, one way
// after another, with how many more times.
const typeOf = (file) => (file.endsWith(".css") ? "text/css" : "text/javascript");
const comment = (res, type) => res.writeHead(200, { "Content-Type": type }).end("/* unavailable */");
const WAYS = {
  "file-refused": refused,
  "file-page": (res) => page(res, 200, "Not the file", "<h1>The stand-in for Cloudflare answered in place of the file</h1>"),
  "file-text": (res) => comment(res, "text/plain"),
  "file-empty": (res, file) => comment(res, typeOf(file)),
  "file-part": (res, file) => res.writeHead(200, { "Content-Type": typeOf(file) }).write("/* "),
  "file-silent": () => {},
};
const spoiled = new Map();

const MAX_TIMER_MS = 2147483647;
function delayMs(query) {
  const ms = Number(query.get("ms"));
  return Number.isInteger(ms) && ms >= 1 && ms <= MAX_TIMER_MS ? ms : null;
}

// turn does what a knob asks and gives the words and the values for the log, or
// null when there is no such knob.
function turn(name, query) {
  if (name === "me-slow-off") {
    meDelay = 0;
    return { did: "answers /api/me at the usual speed" };
  }
  if (name === "me-slow") {
    const ms = delayMs(query);
    if (ms === null) return null;
    meDelay = ms;
    return { did: "holds the answer to /api/me", ms };
  }
  if (name === "limit-off") {
    limit = null;
    return { did: "forwards every request again" };
  }
  if (name === "limit") {
    const at = Number(query.get("at"));
    const hold = Number(query.get("hold"));
    const warm = Number(query.get("warm") ?? hold);
    const jitter = Number(query.get("jitter") ?? 0);
    if (!Number.isInteger(at) || at < 1 || ![hold, warm, jitter].every((ms) => Number.isInteger(ms) && ms >= 0)) return null;
    limit = { at, hold, warm, jitter, asked: 0, taken: 0, ready: 0 };
    return { did: "forwards only so many requests at a time", at, hold, warm, jitter };
  }
  if (name === "file-forwarded") {
    spoiled.clear();
    return { did: "forwards every file again" };
  }
  const late = name === "file-late";
  if (late || Object.hasOwn(WAYS, name)) {
    const file = query.get("path") || "";
    const times = Number(query.get("times") ?? Infinity);
    const ms = late ? delayMs(query) : undefined;
    if (!file.startsWith("/assets/") || !(times >= 1) || ms === null) return null;
    spoiled.set(file, [...(spoiled.get(file) ?? []), { way: name, times, ms }]);
    return { did: "spoils a file", file, way: name, times, ms };
  }
  const [, which, action] = /^([a-z]+)-(page|connected|forwarded)$/.exec(name) || [];
  const path = Object.hasOwn(routeByKnob, which || "") ? routeByKnob[which] : null;
  if (action === "connected" && (which === "google" || which === "icloud")) {
    const account = query.get("account") ?? "";
    const daily = query.get("daily");
    if (!invented(account) || (daily !== "on" && daily !== "off")) return null;
    errorStatusByRoute.delete(path);
    connectedByRoute.set(path, {
      available: true,
      connected: true,
      account,
      calendars: [{ id: "practice", name: "Practice" }, { id: "games", name: "Game days" }],
      calendar_id: "games",
      daily: daily === "on",
    });
    return { did: `shows a connected calendar for ${path}`, daily };
  }
  const status = Number(query.get("status"));
  if (path && action === "page" && Number.isInteger(status) && status >= 200 && status <= 599) {
    connectedByRoute.delete(path);
    errorStatusByRoute.set(path, status);
    return { did: `answers ${path} with its own page`, status };
  }
  if (path && action === "forwarded") {
    connectedByRoute.delete(path);
    errorStatusByRoute.delete(path);
    return { did: `forwards ${path} again` };
  }
  return null;
}

function knob(req, res, url) {
  if (req.headers.origin !== undefined) {
    refuse(res, "this stand-in takes a recipe's knob only from the helper, and no page");
    log(req, "refused a knob sent from a page");
    return;
  }
  const turned = turn(url.pathname.slice("/cdn-cgi/stand-in/".length), url.searchParams);
  if (!turned) {
    page(res, 404, "Not found", "<h1>The stand-in has no such knob</h1>");
    log(req, "has no such knob");
    return;
  }
  res.writeHead(204, { "Cache-Control": "no-store" });
  res.end();
  const { did, ...values } = turned;
  log(req, did, values);
}

// ---- everything else: forwarded to the site --------------------------------

// Headers a browser must never be able to set for itself, and the ones that
// belong to one connection.
const DROPPED = new Set([
  "x-origin-secret",
  "cf-access-jwt-assertion",
  "cf-access-authenticated-user-email",
  "connection",
  "keep-alive",
  "proxy-connection",
  "te",
  "trailer",
  "upgrade",
]);

async function forwardOrigin(req, token) {
  const to = origin();
  if (!to) {
    log(req, "had no site to forward to");
    return pageResponse(502, "The site is not answering", "<h1>The stand-in has no site to forward to yet</h1>");
  }
  const slots = limit;
  // The golden ratio's multiples keep apart, so any four in a row spread over
  // more than half of the time.
  if (slots?.jitter) await sleep(((slots.asked++ * 0.618034) % 1) * slots.jitter);
  if (slots && slots.taken >= slots.at) {
    log(req, "refused past the limit", { status: 503, taken: slots.taken });
    return refusedResponse();
  }
  const taken = slots ? ++slots.taken : undefined;
  const delay = req.method === "GET" && req.url.split("?")[0] === "/api/me" ? meDelay : 0;
  const wait = Math.max(delay, slots ? (slots.ready ? slots.warm : slots.hold) : 0);
  if (slots?.ready) slots.ready -= 1;
  const began = Date.now();
  let held = Boolean(slots);
  const free = () => {
    if (held) {
      slots.taken -= 1;
      slots.ready += 1;
    }
    held = false;
  };
  const headers = {};
  for (const [name, value] of Object.entries(req.headers)) {
    if (!DROPPED.has(name)) headers[name] = value;
  }
  if (secrets.originSecret) headers["x-origin-secret"] = secrets.originSecret;
  if (token) headers["cf-access-jwt-assertion"] = token;
  const answer = await new Promise((resolve, reject) => {
    // The validated origin supplies only the port. No target can change the host we dial.
    const upstream = http.request({ host: "127.0.0.1", port: to.port, method: req.method, path: req.url, headers, agent: false }, resolve);
    upstream.on("error", reject);
    req.pipe(upstream);
  }).catch((error) => {
    free();
    log(req, "could not reach the site", { error: error.code });
    return null;
  });
  if (!answer) return pageResponse(502, "The site is not answering", "<h1>The site is not answering</h1>");

  if (slots || wait) await sleep(Math.max(0, wait - (Date.now() - began)));
  free();
  log(req, token ? "forwarded with the Access token" : "forwarded", { status: answer.statusCode, taken });
  const upstreamHeaders = new Headers();
  for (const [name, values] of Object.entries(answer.headersDistinct)) {
    if (!DROPPED.has(name) && name !== "transfer-encoding") {
      for (const value of values) upstreamHeaders.append(name, value);
    }
  }
  const empty = req.method === "HEAD" || [204, 205, 304].includes(answer.statusCode);
  if (empty) answer.resume();
  return new Response(empty ? null : answer, { status: answer.statusCode, headers: upstreamHeaders });
}

async function forward(req, res, token) {
  let result;
  // Node accepts TRACE on the wire but the Fetch Request constructor rejects it.
  if (bypassesWorker(req.url) || req.method === "TRACE") {
    result = await forwardOrigin(req, token);
  } else {
    const request = new Request(ISSUER + req.url, { method: req.method, headers: req.headers, redirect: "manual" });
    const headers = [...request.headers];
    let pass = false;
    const ctx = { passThroughOnException() { pass = true; } };
    const send = (forwarded) => {
      if (forwarded !== request || !isDeepStrictEqual([...forwarded.headers], headers)) {
        return new Response("Worker changed the request", { status: 500 });
      }
      return forwardOrigin(req, token);
    };
    try {
      result = await worker.createWorker(send).fetch(request, {}, ctx);
    } catch {
      if (!pass) return page(res, 500, "Worker error", "<h1>The Worker failed</h1>");
      result = await forwardOrigin(req, token);
    }
    if (result.status === 503 && result.headers.get("content-type") === "text/html; charset=utf-8") {
      log(req, "returned busy page", { status: result.status, cache: result.headers.get("cache-control") });
    }
  }

  const headers = Object.fromEntries(result.headers);
  const cookies = result.headers.getSetCookie();
  if (cookies.length) headers["set-cookie"] = cookies;
  res.writeHead(result.status, headers);
  if (result.body) await pipeline(result.body, res);
  else res.end();
}

// The Host of a request says which of the two sites it is for, and a request
// for neither is refused: a name somebody else controls may lead here too.
async function answer(req, res) {
  const here = req.headers.host === ISSUER.slice("http://".length);
  if (!here && req.headers.host !== ASKING.slice("http://".length)) {
    refuse(res, "this stand-in answers only requests made to its own addresses");
    log(req, "refused a request made to another name");
    return;
  }
  const url = target(req);
  if (!url) {
    page(res, 400, "Bad request", "<h1>Bad request</h1>");
    log(req, "could not read the address");
    return;
  }
  const { pathname } = url;
  if (pathname.startsWith("/cdn-cgi/") || !here) {
    const asked = `${req.method} ${pathname.replace("/cdn-cgi/access/", "")}`;
    if (here && asked === "GET certs") return certs(req, res);
    if (here && asked === "GET authorized") return authorized(req, res, url);
    if (here && asked === "GET logout") return logout(req, res);
    if (here && req.method === "POST" && pathname.startsWith("/cdn-cgi/stand-in/")) return knob(req, res, url);
    if (!here && asked === "GET login") return loginPage(req, res, url);
    if (!here && asked === "POST login") return await login(req, res);
    page(res, 404, "Not found", "<h1>The stand-in does not answer this Cloudflare address</h1>");
    log(req, "does not answer this address");
    return;
  }
  const calendar = connectedByRoute.get(pathname);
  if (calendar && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(calendar));
    log(req, "showed a connected calendar fixture");
    return;
  }
  const errorPage = errorStatusByRoute.get(pathname);
  if (errorPage) {
    page(res, errorPage, `Error ${errorPage}`, `<h1>Error ${errorPage}</h1><p>The stand-in for Cloudflare answered in place of the site.</p>`);
    log(req, "answered in place of the site", { status: errorPage });
    return;
  }
  const spoil = spoiled.get(pathname)?.find((each) => each.times > 0);
  if (spoil) {
    spoil.times -= 1;
    log(req, "spoiled the file", { way: spoil.way, ms: spoil.ms });
    if (spoil.ms === undefined) return WAYS[spoil.way](res, pathname);
    await sleep(spoil.ms);
  }
  const app = appFor(pathname);
  if (!app) return forward(req, res, "");
  const token = cookies(req)[COOKIE];
  if (checked(token, app)) return forward(req, res, token);
  // Not signed in to this application: Access asks, and comes back here.
  res.writeHead(302, {
    Location: `${ASKING}/cdn-cgi/access/login?app=${app.id}&redirect_url=${encodeURIComponent(req.url)}`,
    "Cache-Control": "no-store",
  });
  res.end();
  log(req, "sent to sign in", { app: app.id });
}

// Whatever goes wrong in one request ends that request and nothing else.
const server = http.createServer((req, res) => {
  req.on("error", () => {});
  answer(req, res).catch((error) => {
    if (res.headersSent) res.destroy();
    else page(res, 400, "Bad request", "<h1>Bad request</h1>");
    log(req, "could not answer", { error: error.message });
  });
});

async function listen() {
  worker = await import(pathToFileURL(workerFile));
  const port = await open(server, Number(options.listen || 0));
  ISSUER = `http://127.0.0.1:${port}`;
  ASKING = `http://localhost:${port}`;
  fs.writeFileSync(options["port-file"], `${port}\n`);
  console.log(
    JSON.stringify({
      time: new Date().toISOString(),
      did: "listening",
      address: ISSUER,
      signInPage: ASKING,
      applications: APPS.map((app) => ({ id: app.id, path: app.path })),
      originSecret: Boolean(secrets.originSecret),
    }),
  );
}

listen().catch(cannotListen);

for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => process.exit(0));
