"use strict";

// What `lobby-verify guards` checks, in sections that stand on their own, so
// that a broken guard needs only the section that should notice it. Each
// check has a control beside it that passes while the guard lets through what
// it should: a stand-in that answers nothing refuses everything.

const crypto = require("node:crypto");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const { isDeepStrictEqual } = require("node:util");
const { ROOT, sleep } = require("./run");
const { launchBrowser } = require("./browser");
const { find } = require("./aria");
const { look, WINDOWS, TEXTS, HEADERS, LIGHTS } = require("./fit");
const { loadShift } = require("./shift");
const { visits: readVisits, readView } = require("./readViews");
const { FILES, named, most, plainName, opened, gaveUp, chromeView, meet, watch } = require("./first");
const { panels, stays, holdSummary, holdGoal, shown, left, returned, until, privateWorlds, retryAccess, switchViews, lateWorld, lateRestore, keptCopies } = require("./waiting");
const { answered, openRows, sharedDraft } = require("./recap");
const { busy } = require("./busy");
const { alive, stop } = require("./processes");
const { freePort } = require("./site");
const { open } = require("./local");
const { harmless, waysOut } = require("./closed");

const TABLE = "site-verify-guards";
// Two addresses that lead nowhere, ever. A broken stand-in may be started with
// one as its target. Nothing is sent through it, it would dial this computer
// if something were, and there is nowhere for it to arrive.
const NOWHERE = ["http://192.0.2.1:80", "https://site.example.test"];

// aim writes the file that tells an Access stand-in where its site is. What it
// names must be harmless, before any stand-in reads it.
function aim(file, address) {
  if (!harmless(address)) throw new Error(`a check would aim a stand-in at ${address}. Only this computer and the addresses that lead nowhere will do`);
  fs.writeFileSync(file, `${address}\n`);
}

// Connections are kept and used again: a new one for each of some thousand
// requests would use up this computer's ports for a while.
const agent = new http.Agent({ keepAlive: true, maxSockets: 4 });

// One request, sent as it is written: the path is not tidied on the way. Host
// is the address it goes to, unless a header says otherwise.
function ask(address, method, route, { headers = {}, body, binary = false } = {}, again = true) {
  const { hostname, port, host } = new URL(address);
  return new Promise((resolve) => {
    const req = http.request({ host: hostname, port, method, path: route, headers: { Host: host, ...headers }, agent, timeout: 10000 }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        const bytes = Buffer.concat(chunks);
        resolve({ status: res.statusCode, headers: res.headers, body: binary ? bytes : bytes.toString() });
      });
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", (error) => {
      // The other end had closed a kept connection in the meantime: the request never arrived.
      if (again && req.reusedSocket && error.code === "ECONNRESET") resolve(ask(address, method, route, { headers, body, binary }, false));
      else resolve({ status: 0, headers: {}, body: error.message });
    });
    req.end(body);
  });
}

// An answer's JSON, or {} when nothing answered: a broken guard can leave a
// stand-in that other checks cannot reach.
const parsed = (text) => {
  try {
    return JSON.parse(text) || {};
  } catch {
    return {};
  }
};

const cookie = (res, name) => ([].concat(res.headers["set-cookie"] || []).map((each) => new RegExp(`^${name}=([^;]+)`).exec(each)).find(Boolean) || [])[1] || "";
const throws = (work) => {
  try {
    work();
    return false;
  } catch {
    return true;
  }
};
const json = (body) => ({ headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

// What a section is given: is() to say what held, and the means to start the
// scripts under test. Everything it starts is stopped when it ends.
class Bench {
  constructor(run, scripts, work) {
    Object.assign(this, { run, scripts, work, results: [], pids: [], closing: [], count: 0 });
    fs.mkdirSync(path.join(work, "home"), { recursive: true });
  }

  is(name, held, saw = "") {
    this.results.push({ name, held: Boolean(held), saw: String(typeof saw === "object" ? JSON.stringify(saw) : saw).replace(/\s+/g, " ").slice(0, 160) });
  }

  // Checks that this computer cannot run, and why.
  skip(name, why) {
    this.results.push({ name, held: true, skipped: why });
  }

  launch(program, args, env) {
    const log = path.join(this.work, `${++this.count}.log`);
    const out = fs.openSync(log, "a");
    const child = spawn(program, args, { cwd: this.work, env: { PATH: "/usr/bin:/bin", ...env }, stdio: ["ignore", out, out] });
    fs.closeSync(out);
    this.pids.push(child.pid);
    const ended = new Promise((resolve) => {
      child.on("exit", (code, signal) => resolve(code === null ? signal : code));
      child.on("error", (error) => resolve(error.message));
    });
    return { pid: child.pid, log, ended, read: () => fs.readFileSync(log, "utf8") };
  }

  // A stand-in, once it has written its port or given up. The backends take
  // the port's file as their one argument.
  async standIn(name, args) {
    const at = args ? args.indexOf("--origin") : -1;
    // Before it starts, and so before anything listens.
    if (at >= 0 && !harmless(args[at + 1])) throw new Error(`a check would aim a stand-in at ${args[at + 1]}. Only this computer and the addresses that lead nowhere will do`);
    const portFile = path.join(this.work, `${++this.count}-${name}.port`);
    const started = this.launch(process.execPath, [path.join(this.scripts, `${name}.js`), ...(args ? ["--port-file", portFile, ...args] : [portFile])]);
    const text = () => (fs.existsSync(portFile) ? fs.readFileSync(portFile, "utf8").trim() : "");
    for (let i = 0; i < 1000 && !text() && alive(started.pid); i++) await sleep(30);
    const port = text();
    return { ...started, port, url: `http://127.0.0.1:${port || 1}` };
  }

  bound(started) {
    const done = spawnSync("lsof", ["-nP", "-a", "-p", String(started.pid), "-iTCP", "-sTCP:LISTEN", "-Fn"], { encoding: "utf8" });
    return done.stdout.split("\n").filter((line) => line.startsWith("n")).map((line) => line.slice(1)).join(" ");
  }

  // What every stand-in must hold to: it answers its own address and nobody
  // else's, and no request ends it.
  async closed(what, started, route, { origin = true } = {}) {
    const control = await ask(started.url, "GET", route);
    this.is(`${what}: control, answers its own address`, control.status >= 200 && control.status < 400, control.status);
    this.is(`${what}: listens on 127.0.0.1 only`, this.bound(started) === `127.0.0.1:${started.port}`, this.bound(started));
    const other = await ask(started.url, "GET", route, { headers: { Host: `evil.test:${started.port}` } });
    this.is(`${what}: refuses a request made to another name`, other.status === 421, other.status);
    if (origin) {
      const page = await ask(started.url, "POST", route, { headers: { Origin: "http://evil.test", "Content-Type": "text/plain" }, body: "{}" });
      this.is(`${what}: refuses a request a page sent`, page.status === 421, page.status);
    }
    for (const each of ["//", "/%", "http://", "/a\\b"]) await ask(started.url, "GET", each);
    for (const body of ["null", "[", "[]", "1"]) await ask(started.url, "POST", route, { body });
    const still = await ask(started.url, "GET", route);
    this.is(`${what}: an odd request does not end it`, still.status === control.status, still.status || still.body);
  }

  async end() {
    for (const close of this.closing) close();
    for (const pid of this.pids) if (alive(pid)) await stop(pid);
  }
}

// ---- the Access stand-in ------------------------------------------------------

// The Access stand-in in front of an origin, and the ways to use it.
async function edgeFor(bench, originFile, secrets, extra = []) {
  const file = path.join(bench.work, `${++bench.count}-secrets.json`);
  fs.writeFileSync(file, JSON.stringify(secrets));
  const started = await bench.standIn("access-stand-in", ["--origin-file", originFile, "--secrets-file", file, ...extra]);
  // The sign-in page's address: the same port, as another site.
  const page = `localhost:${started.port}`;
  const post = (app, email, headers = {}, back = "/") =>
    ask(started.url, "POST", "/cdn-cgi/access/login", {
      headers: { Host: page, "Content-Type": "application/x-www-form-urlencoded", ...headers },
      body: new URLSearchParams({ app, email, redirect_url: back }).toString(),
    });
  // The whole way a person takes: the page, then back with the code it gave.
  const signIn = async (app, email, back) => {
    const given = await post(app, email, {}, back);
    const to = String(given.headers.location || "");
    if (!to.startsWith(`${started.url}/`)) return { status: given.status, token: "", location: to };
    const landed = await ask(started.url, "GET", to.slice(started.url.length));
    return { status: landed.status, token: cookie(landed, "CF_Authorization"), location: String(landed.headers.location || ""), code: to.slice(started.url.length) };
  };
  return { ...started, page, post, signIn };
}

const madeUp = () => `verify-lobby-guards-${crypto.randomBytes(16).toString("hex")}`;

async function access(bench) {
  let reached = 0;
  const echo = http.createServer((req, res) => {
    reached += 1;
    res.end(JSON.stringify({ ...req.headers, path: req.url }));
  });
  const echoPort = await open(echo);
  bench.closing.push(() => {
    echo.close();
    echo.closeAllConnections();
  });
  const originFile = path.join(bench.work, "site.address");
  aim(originFile, `http://127.0.0.1:${echoPort}`);
  const secrets = { signinAud: madeUp(), adminAud: madeUp(), originSecret: madeUp() };
  const edge = await edgeFor(bench, originFile, secrets, ["--admin-email", "adult@example.test"]);
  bench.is("access: control, it starts", edge.port, edge.read());
  await bench.closed("access", edge, "/healthz", { origin: false });

  const secretsFile = path.join(bench.work, "far.json");
  fs.writeFileSync(secretsFile, JSON.stringify(secrets));
  const far = [];
  for (const target of NOWHERE) far.push(await bench.standIn("access-stand-in", ["--origin", target, "--secrets-file", secretsFile]));
  bench.is("access: will not start for a target off this computer", far.every((each) => !each.port && /only a site on this computer/.test(each.read())), far.map((each) => each.read()));
  for (const each of far) if (each.port) await stop(each.pid);
  const near = await ask(edge.url, "GET", "/healthz");
  bench.is("access: control, forwards to a site on this computer", near.status === 200, near.status);
  aim(originFile, `http://0.0.0.0:${echoPort}`);
  const elsewhere = await ask(edge.url, "GET", "/healthz");
  bench.is("access: will not forward to a target that is not loopback", elsewhere.status === 502 && /no site to forward to/.test(elsewhere.body), `${elsewhere.status} ${elsewhere.body.slice(-60)}`);
  // Nothing listens on ::1 at this port, so an answer is from 127.0.0.1.
  aim(originFile, `http://[::1]:${echoPort}`);
  const dialed = await ask(edge.url, "GET", "/healthz");
  bench.is("access: dials 127.0.0.1, whatever a target names", dialed.status === 200, `${dialed.status} ${dialed.body.slice(-60)}`);
  aim(originFile, `http://127.0.0.1:${echoPort}`);

  const spoofed = await ask(edge.url, "GET", "/x", { headers: { "X-Origin-Secret": "mine", "Cf-Access-Jwt-Assertion": "mine" } });
  const got = parsed(spoofed.body);
  bench.is("access: drops a token the client sent, and sends its own origin secret", got["cf-access-jwt-assertion"] === undefined && got["x-origin-secret"] === secrets.originSecret, spoofed.body);
  const slashes = await ask(edge.url, "GET", "//");
  bench.is("access: forwards // as it came", slashes.status === 200 && parsed(slashes.body).path === "//", `${slashes.status} ${slashes.body}`);

  // Who may sign in, and to what.
  const allowed = await edge.signIn("admin", "adult@example.test");
  bench.is("access: control, /admin lets the listed address in", allowed.status === 302 && allowed.token, allowed.status);
  const stranger = await edge.signIn("admin", "member@example.test");
  bench.is("access: /admin refuses an address off its list", stranger.status === 403 && !stranger.token, stranger.status);
  const real = await edge.signIn("signin", "somebody@example.com");
  bench.is("access: refuses an address that does not end in .test", real.status === 400 && !real.token, real.status);
  const split = await edge.signIn("signin", "somebody@example.com\u2028x.test");
  bench.is("access: refuses an address that only seems to end in .test", split.status === 400 && !split.token, split.status);
  const notInvented = await edgeFor(bench, originFile, secrets, ["--admin-email", "somebody@example.com"]);
  bench.is("access: will not start with an /admin list that names a real domain", !notInvented.port, notInvented.read());
  const signed = await edge.signIn("signin", "owner@example.test");
  const gate = (route, token) => ask(edge.url, "GET", route, { headers: { Cookie: `CF_Authorization=${token}` } });
  bench.is("access: control, the sign-in token opens /signin", (await gate("/signin", signed.token)).status === 200);
  const wrong = await gate("/signin", allowed.token);
  bench.is("access: the /admin token does not open /signin", wrong.status === 302, wrong.status);
  const wrongToo = await gate("/admin", signed.token);
  bench.is("access: the sign-in token does not open /admin", wrongToo.status === 302, wrongToo.status);

  // The sign-in page is another site, and the way back from it works once.
  const asked = await ask(edge.url, "GET", "/signin?next=/wish");
  bench.is("access: asks who it is on another site than the site's own", String(asked.headers.location).startsWith(`http://${edge.page}/cdn-cgi/access/login?app=signin&`), asked.headers.location);
  const onSite = await ask(edge.url, "POST", "/cdn-cgi/access/login", { headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "app=signin&email=owner%40example.test" });
  bench.is("access: takes no sign-in at the site's own address", onSite.status === 404 && !cookie(onSite, "CF_Authorization"), onSite.status);
  const posted = await edge.post("signin", "owner@example.test");
  bench.is("access: sets no cookie on the sign-in page's site", posted.status === 302 && !posted.headers["set-cookie"], `${posted.status} ${posted.headers["set-cookie"]}`);
  const again = await ask(edge.url, "GET", signed.code || "/");
  bench.is("access: a code works once", again.status === 403 && !cookie(again, "CF_Authorization"), again.status);
  const sentFrom = (from) => edge.post("signin", "owner@example.test", { Origin: from });
  bench.is("access: control, takes a sign-in from its own page", (await sentFrom(`http://${edge.page}`)).status === 302);
  const cross = await sentFrom("http://evil.test");
  bench.is("access: refuses a sign-in sent from another page", cross.status === 403, cross.status);

  // Where a sign-in may lead.
  const led = async (back) => (await edge.signIn("signin", "owner@example.test", back)).location;
  bench.is("access: control, a sign-in goes back to the page that asked", (await led("/wish?a=b")) === `${edge.url}/wish?a=b`, await led("/wish?a=b"));
  const outs = ["//example.test", "/\t/example.test", "/\\example.test", "/.//example.test", "https://example.test/", "/%0d%0a/é", "/a\nb", "javascript:x"];
  const gone = [];
  for (const back of outs) {
    const to = await led(back);
    if (!to.startsWith(`${edge.url}/`) || new URL(to).origin !== edge.url) gone.push(`${JSON.stringify(back)} -> ${to}`);
  }
  bench.is("access: a sign-in leads nowhere but the site", gone.length === 0, gone);

  const turn = (name) => ask(edge.url, "POST", `/cdn-cgi/stand-in/${name}`);
  for (const provider of ["google", "icloud"]) {
    const route = `/api/soccer/${provider}`;
    const fixture = (account) => turn(`${provider}-connected?account=${encodeURIComponent(account)}&daily=on`);
    const read = async (method) => parsed((await ask(edge.url, method, route)).body);
    const control = await fixture("player@example.test");
    const status = await read("GET");
    const connected = status.connected && status.account === "player@example.test" && status.calendars?.length === 2 && status.daily === true;
    bench.is(`access: control, ${provider} shows an invented Connected calendar`, control.status === 204 && connected, control.status);
    bench.is(`access: ${provider} fixture only answers GET`, (await read("POST")).path === route);
    const refused = await fixture("player@example.com");
    const unchanged = await read("GET");
    bench.is(`access: ${provider} refuses a calendar account outside .test`, refused.status === 404 && unchanged.account === "player@example.test", refused.status);
    await turn(`${provider}-forwarded`);
    bench.is(`access: ${provider} forwards again`, (await read("GET")).path === route);
  }

  // The limit a recipe can set on requests at a time.
  const HOLD = 400;
  const timed = async (route = "/x") => {
    const began = Date.now();
    return { ...(await ask(edge.url, "GET", route)), ms: Date.now() - began };
  };
  const together = async (route) => {
    const before = reached;
    const answers = await Promise.all(Array.from({ length: 4 }, () => timed(route)));
    return { admitted: answers.filter((each) => each.status === 200), refused: answers.filter((each) => each.status === 503), reached: reached - before };
  };
  const short = ({ admitted, refused, reached: asked }) => `${admitted.length} answered in ${admitted.map((each) => each.ms)} ms, ${refused.length} refused in ${refused.map((each) => each.ms)} ms, ${asked} reached the site`;
  await turn(`me-slow?ms=${HOLD}`);
  const [me, server] = await Promise.all([timed("/api/me"), timed("/api/minecraft/server")]);
  await turn("me-slow-off");
  const normal = await timed("/api/me");
  bench.is("access: only the identity answer waits until me-slow-off", me.status === 200 && me.ms >= HOLD - 5 &&
    server.status === 200 && server.ms < HOLD && normal.status === 200 && normal.ms < HOLD, [me.ms, server.ms, normal.ms]);
  const set = await turn(`limit?at=2&hold=${HOLD}`);
  const burst = await together();
  bench.is("access: control, a limit of two lets two of four through", set.status === 204 && burst.admitted.length === 2, `${set.status}, ${short(burst)}`);
  bench.is("access: a limit refuses the rest, and the site never sees them", burst.refused.length === 2 && burst.reached === 2, short(burst));
  bench.is("access: a limit refuses at once, as API Gateway does", burst.refused.length > 0 && burst.refused.every((each) => each.ms < HOLD && each.headers["content-type"] === "application/json" && each.body === '{"message":"Service Unavailable"}'), burst.refused);
  bench.is("access: a limit holds each request it lets through", burst.admitted.length > 0 && burst.admitted.every((each) => each.ms >= HOLD - 5), short(burst));
  const next = await timed();
  bench.is("access: a limit's slot is free once its answer is sent", next.status === 200, next.status);
  const pages = await together("/privacy?from=bookmark");
  const busyPage = (r) => r.headers["cache-control"] === "no-store" &&
    r.headers["content-type"] === "text/html; charset=utf-8" && r.body.includes("<h1>The Lobby is busy</h1>");
  bench.is("access: a refused document shows the busy page", pages.refused.length === 2 && pages.refused.every(busyPage), pages.refused.map((r) => r.headers["content-type"]));
  const nonsense = await Promise.all(["limit", "limit?at=0&hold=1", "limit?at=2.5&hold=1", "limit?at=2&hold=soon", "limit?at=2&hold=1&warm=soon", "limit?at=2&hold=1&jitter=-1"].map(turn));
  bench.is("access: refuses a limit it cannot read", nonsense.every((each) => each.status === 404), nonsense.map((each) => each.status));
  await turn(`limit?at=4&hold=${HOLD}&warm=0`);
  const cold = await together();
  const warm = await together();
  bench.is("access: control, a slot takes the whole time on its first request", cold.admitted.length === 4 && cold.admitted.every((each) => each.ms >= HOLD - 5), short(cold));
  bench.is("access: a slot that has answered before takes the shorter time", warm.admitted.length === 4 && warm.admitted.every((each) => each.ms < HOLD), short(warm));
  await turn("limit?at=4&hold=0&jitter=1000");
  const spread = (await together()).admitted.map((each) => each.ms);
  // The stand-in spreads any four in a row over at least 618 of the 1000 ms.
  bench.is("access: a limit with jitter lets requests arrive apart", spread.length === 4 && Math.max(...spread) - Math.min(...spread) > 300, `in ${spread} ms`);
  // One that would refuse two of the four, were it still there.
  await turn(`limit?at=2&hold=${HOLD}`);
  await turn("limit-off");
  const freed = await together();
  bench.is("access: limit-off forwards every request again", freed.admitted.length === 4 && freed.admitted.every((each) => each.ms < HOLD), short(freed));

  // The files a recipe can spoil.
  const FILE = "/assets/a-12345678.js";
  const answers = async (route, times) => {
    const before = reached;
    const all = [];
    for (let i = 0; i < times; i++) all.push(await ask(edge.url, "GET", route));
    return { all, codes: all.map((each) => each.status).join(" "), reached: reached - before };
  };
  await turn(`file-refused?path=${FILE}&times=2`);
  const other = await answers("/assets/b-12345678.js", 1);
  bench.is("access: control, a refused file leaves the others as they are", other.codes === "200" && other.reached === 1, other.codes);
  const twice = await answers(FILE, 3);
  bench.is("access: refuses a file as often as it is told, as API Gateway does", twice.codes === "503 503 200" && twice.reached === 1 && twice.all[0].body === '{"message":"Service Unavailable"}', twice.codes);
  await turn(`file-refused?path=${FILE}`);
  const good = await answers(FILE, 8);
  bench.is("access: refuses a file for good when no number is given", good.codes === "503 ".repeat(8).trim() && good.reached === 0, good.codes);
  await turn("file-forwarded");
  // Three ways one after another, for a script and for a stylesheet.
  const came = [];
  for (const file of [FILE, "/assets/a-12345678.css"]) {
    for (const way of ["page", "text", "empty"]) await turn(`file-${way}?path=${file}&times=1`);
    came.push(...(await answers(file, 4)).all.map((each) => `${each.status} ${/^[^;]*/.exec(each.headers["content-type"] ?? "")}`));
  }
  bench.is("access: answers a file wrongly in the ways it is told, one after another", came.join() === "200 text/html,200 text/plain,200 text/javascript,200 ,200 text/html,200 text/plain,200 text/css,200 ", came);
  // What has come of an answer after half a second.
  const progress = () =>
    new Promise((resolve) => {
      let state = "unanswered";
      const req = http.get(edge.url + FILE, (res) => {
        state = "unfinished";
        res.on("error", () => {}).on("end", () => resolve("whole")).resume();
      });
      req.on("error", () => {});
      setTimeout(() => {
        resolve(state);
        req.destroy();
      }, 500);
    });
  await turn(`file-part?path=${FILE}&times=1`);
  await turn(`file-silent?path=${FILE}&times=1`);
  const states = [await progress(), await progress(), await progress()];
  bench.is("access: leaves a file unfinished, or unanswered, when it is told", states.join() === "unfinished,unanswered,whole", states);
  await turn(`file-refused?path=${FILE}&times=1`);
  await turn(`file-late?path=${FILE}&times=1&ms=${HOLD}`);
  const turns = [];
  for (let i = 0; i < 3; i++) turns.push(await timed(FILE));
  const [, late, prompt] = turns;
  bench.is("access: holds a file for the time it is told, and then the site answers", turns.map((each) => each.status).join() === "503,200,200" &&
    parsed(late.body).path === FILE && late.ms >= HOLD - 5 && prompt.ms < HOLD, turns.map(({ status, ms }) => `${status} in ${ms} ms`));
  const untimed = await Promise.all(["", "&ms=0", "&ms=-1", "&ms=2.5", "&ms=soon", "&ms=2147483648"].map((ms) => turn(`file-late?path=${FILE}${ms}`)));
  bench.is("access: refuses to hold a file for a time it cannot read", untimed.every((each) => each.status === 404), untimed.map((each) => each.status));
  const unread = await Promise.all(["file-refused", "file-refused?path=/wish", `file-refused?path=${FILE}&times=0`, `file-refused?path=${FILE}&times=few`].map(turn));
  bench.is("access: refuses a file it cannot read", unread.every((each) => each.status === 404), unread.map((each) => each.status));
  await turn(`file-refused?path=${FILE}`);
  await turn("file-forwarded");
  const back = await answers(FILE, 1);
  bench.is("access: file-forwarded forwards every file again", back.codes === "200" && back.reached === 1, back.codes);
}

// ---- the table stand-in -------------------------------------------------------

async function tableFor(bench) {
  const started = await bench.standIn("table-stand-in", ["--table", TABLE]);
  const db = async (operation, input, service = "DynamoDB_20120810") =>
    ask(started.url, "POST", "/", {
      headers: { "X-Amz-Target": `${service}.${operation}` },
      body: JSON.stringify({ ...(operation === "TransactWriteItems" ? {} : { TableName: TABLE }), ...input }),
    });
  return { ...started, db };
}

async function table(bench) {
  const stand = await tableFor(bench);
  const { db } = stand;
  bench.is("table: control, it starts", stand.port, stand.read());
  await bench.closed("table", stand, "/healthz");
  const key = { id: { S: "session#x" } };
  const put = await db("PutItem", { Item: { ...key, kind: { S: "session" } } });
  bench.is("table: control, takes a write the store makes", put.status === 200, put.body);
  const refused = async (what, operation, input, service) => {
    const answer = await db(operation, input, service);
    // Refused for what it is, and not because a condition did not hold.
    const why = String(parsed(answer.body).__type).split("#")[1];
    const held = ["ValidationException", "UnknownOperationException", "AccessDeniedException", "ResourceNotFoundException"].includes(why);
    bench.is(`table: refuses ${what}`, answer.status === 400 && held, `${answer.status} ${answer.body}`);
  };
  const scan = (filter, names, values) => ({ ConsistentRead: true, FilterExpression: filter, ExpressionAttributeNames: names, ExpressionAttributeValues: values });
  const a = { "#a": "kind" };
  const v = { ":v": { S: "session" } };
  const kept = await db("Scan", scan("#a = :v", a, v));
  bench.is("table: control, answers a filter the store sends", kept.status === 200 && parsed(kept.body).Count === 1, kept.body);
  const other = await db("Scan", scan("#a = :v", a, { ":v": { N: "1" } }));
  bench.is("table: a value of another type is not equal", other.status === 200 && parsed(other.body).Count === 0, other.body);
  await refused("the operation Query", "Query", {});
  await refused("the operation BatchWriteItem", "BatchWriteItem", {});
  await refused("the parameter Limit", "Scan", { Limit: 1 });
  await refused("the parameter IndexName", "Scan", { IndexName: "x" });
  await refused("begins_with()", "Scan", scan("begins_with(#a, :v)", a, v));
  await refused("the comparison <>", "Scan", scan("#a <> :v", a, v));
  const count = async (filter, names, values) => parsed((await db("Scan", scan(filter, names, values))).body).Count;
  const turned = [await count("NOT #a = :v", a, v), await count("NOT #a = :w", a, { ":w": { S: "other" } })];
  bench.is("table: NOT turns a condition round", turned.join() === "0,1", turned);
  const typed = [await count("attribute_type(#a, :t)", a, { ":t": { S: "S" } }), await count("attribute_type(#a, :t)", a, { ":t": { S: "NULL" } })];
  bench.is("table: attribute_type() tells the types apart", typed.join() === "1,0", typed);
  await refused("attribute_type() of a type DynamoDB doesn't have", "Scan", scan("attribute_type(#a, :t)", a, { ":t": { S: "STRING" } }));
  await refused("contains() on a string", "Scan", scan("contains(#a, :v)", a, v));
  await db("PutItem", { Item: { id: { S: "session#null" }, kind: { S: "session" }, l: { NULL: true } } });
  const inNull = await db("Scan", scan("contains(#l, :v)", { "#l": "l" }, v));
  bench.is("table: contains() finds nothing in a null", inNull.status === 200 && parsed(inNull.body).Count === 0, inNull.body);
  await db("DeleteItem", { Key: { id: { S: "session#null" } } });
  await db("PutItem", { Item: { id: { S: "session#set" }, kind: { S: "session" }, s: { SS: ["one", "two"] } } });
  const inSet = [await count("contains(#s, :v)", { "#s": "s" }, { ":v": { S: "two" } }), await count("contains(#s, :v)", { "#s": "s" }, { ":v": { S: "tw" } })];
  bench.is("table: contains() finds a whole string in a set of them", inSet.join() === "1,0", inSet);
  await db("DeleteItem", { Key: { id: { S: "session#set" } } });
  await refused("an attribute name without a placeholder", "Scan", scan("email = :v", undefined, v));
  await refused("a placeholder nothing uses", "Scan", scan("#a = :v", { ...a, "#b": "x" }, v));
  const update = (text, names, values, more = {}) => ({ Key: key, UpdateExpression: text, ExpressionAttributeNames: names, ExpressionAttributeValues: values, ...more });
  await refused("ReturnValues ALL_OLD", "UpdateItem", update("SET #a = :v", a, v, { ReturnValues: "ALL_OLD" }));
  const carried = await db("UpdateItem", update("SET #a = :v", a, v, { ConditionExpression: "attribute_not_exists(#a)", ReturnValuesOnConditionCheckFailure: "ALL_OLD" }));
  const none = await db("UpdateItem", { ...update("SET #a = :v", a, v, { ConditionExpression: "attribute_exists(#a)", ReturnValuesOnConditionCheckFailure: "ALL_OLD" }), Key: { id: { S: "session#none" } } });
  bench.is(
    "table: an update its condition refuses carries the item, when asked and there is one",
    carried.status === 400 && parsed(carried.body).Item?.id?.S === "session#x" && none.status === 400 && parsed(none.body).Item === undefined,
    `${carried.body} ${none.body}`,
  );
  await refused("ReturnValuesOnConditionCheckFailure ALL_NEW", "UpdateItem", update("SET #a = :v", a, v, { ConditionExpression: "attribute_not_exists(#a)", ReturnValuesOnConditionCheckFailure: "ALL_NEW" }));
  await refused("ReturnValuesOnConditionCheckFailure on a PutItem", "PutItem", { Item: { ...key, kind: { S: "session" } }, ConditionExpression: "attribute_not_exists(#a)", ExpressionAttributeNames: a, ReturnValuesOnConditionCheckFailure: "ALL_OLD" });
  await refused("the update DELETE", "UpdateItem", update("DELETE #a :v", a, v));
  await refused("if_not_exists()", "UpdateItem", update("SET #a = if_not_exists(#a, :v)", a, v));
  await refused("a ConditionCheck", "TransactWriteItems", { TransactItems: [{ ConditionCheck: { TableName: TABLE, Key: key } }] });
  await refused("another AWS service's call", "GetParameters", {}, "AmazonSSM");
  await refused("another table", "GetItem", { TableName: "another", Key: key });

  // What DynamoDB itself refuses.
  const item = (more, id = "session#y") => ({ Item: { id: { S: id }, kind: { S: "session" }, ...more } });
  bench.is("table: control, takes a number, a set and a nested list", (await db("PutItem", item({ n: { N: "-1.5e3" }, s: { SS: ["a", "b"] }, l: { L: [{ M: { n: { N: "7" } } }] } }))).status === 200);
  await refused("an empty map of names", "Scan", { ConsistentRead: true, ExpressionAttributeNames: {} });
  await refused("an empty map of values", "PutItem", { ...item({}, "session#fresh"), ConditionExpression: "attribute_not_exists(#a)", ExpressionAttributeNames: { "#a": "id" }, ExpressionAttributeValues: {} });
  await refused("a key over 2048 bytes", "GetItem", { Key: { id: { S: `session#${"k".repeat(2048)}` } } });
  bench.is("table: control, takes a key of 2048 bytes", (await db("GetItem", { Key: { id: { S: "k".repeat(2048) } } })).status === 200);
  await refused("an item over 400 KB", "PutItem", item({ s: { S: "x".repeat(400 * 1024) } }));
  bench.is("table: control, takes an item under 400 KB", (await db("PutItem", item({ s: { S: "x".repeat(399 * 1024) } }))).status === 200);
  await refused("a number that is not one", "PutItem", item({ n: { N: "seven" } }));
  await refused("a number that is not one, inside a list", "PutItem", item({ l: { L: [{ M: { n: { N: "" } } }] } }));
  await refused("a number of 39 digits", "PutItem", item({ n: { N: "1".repeat(39) } }));
  await refused("an empty set", "PutItem", item({ s: { SS: [] } }));
  await refused("a set that holds a value twice", "PutItem", item({ s: { SS: ["a", "a"] } }));
  await db("DeleteItem", { Key: { id: { S: "session#y" } } });

  // No real person's address, however the write is put.
  const person = (id, email, more = {}) => ({ Item: { id: { S: id }, kind: { S: "member" }, ...(email ? { email: { S: email } } : {}), ...more } });
  bench.is("table: control, keeps a Member with an invented address", (await db("PutItem", person("member#ok@example.test", "ok@example.test"))).status === 200);
  bench.is("table: control, keeps a calendar of an invented address", (await db("PutItem", { Item: { id: { S: "soccer#ok@example.test" }, kind: { S: "soccer" } } })).status === 200);
  bench.is("table: control, keeps a Wish list of an invented address", (await db("PutItem", { Item: { id: { S: "wish#personal#x#ok@example.test" }, kind: { S: "wish" } } })).status === 200);
  for (const id of ["soccer#ok@example.test", "wish#personal#x#ok@example.test"]) await db("DeleteItem", { Key: { id: { S: id } } });
  const real = [
    ["a Member whose address does not end in .test", "PutItem", person("member#somebody@example.com", "somebody@example.com")],
    ["a Member whose key ends in a newline", "PutItem", person("member#somebody@example.com\n", "somebody@example.com\n")],
    ["a Member whose key holds a line separator", "PutItem", person("member#somebody@example.com\u2028.test", "somebody@example.com\u2028.test")],
    ["a Member whose key is written in capitals", "PutItem", person("MEMBER#ok@example.test", "ok@example.test")],
    ["a Member whose email is another's", "PutItem", person("member#ok@example.test", "somebody@example.com")],
    ["a Member with no email", "PutItem", person("member#ok@example.test", "")],
    ["a Member under another kind of key", "PutItem", person("person#ok@example.test", "ok@example.test")],
    ["an update that changes a Member's email", "UpdateItem", { Key: { id: { S: "member#ok@example.test" } }, UpdateExpression: "SET #e = :e", ExpressionAttributeNames: { "#e": "email" }, ExpressionAttributeValues: { ":e": { S: "somebody@example.com" } } }],
    ["an update that makes a record a Member", "UpdateItem", update("SET #a = :m", a, { ":m": { S: "member" } })],
    ["a calendar whose key holds a real address", "PutItem", { Item: { id: { S: "soccer#somebody@example.com" }, kind: { S: "soccer" } } }],
    ["a Wish list whose key holds a real address", "PutItem", { Item: { id: { S: "wish#personal#x#somebody@example.com" }, kind: { S: "wish" } } }],
    ["a co-editor with a real address", "PutItem", { Item: { id: { S: "wisheditors#x" }, kind: { S: "wisheditors" }, members: { SS: ["x#ok@example.test", "x#somebody@example.com"] } } }],
    ["a recap whose writer has a real address", "PutItem", { Item: { id: { S: "recap#x" }, kind: { S: "recap" }, members: { SS: ["x#ok@example.test"] }, writer: { S: "x#somebody@example.com" } } }],
    ["a recap whose publisher has a real address", "PutItem", { Item: { id: { S: "recap#x" }, kind: { S: "recap" }, members: { SS: ["x#ok@example.test"] }, publisher: { S: "x#somebody@example.com" } } }],
    ["a session of a real address", "PutItem", { Item: { id: { S: "session#z" }, kind: { S: "session" }, email: { S: "somebody@example.com" } } }],
  ];
  for (const each of real) await refused(...each);
  await refused("a transaction that would keep a real address", "TransactWriteItems", { TransactItems: [{ Put: { TableName: TABLE, ...item({}, "session#t") } }, { Put: { TableName: TABLE, ...person("member#somebody@example.com", "somebody@example.com") } }] });
  const half = await db("GetItem", { Key: { id: { S: "session#t" } }, ConsistentRead: true });
  bench.is("table: a refused transaction changes nothing", half.status === 200 && !parsed(half.body).Item, half.body);

  // A Scan: its order, and its pages.
  const ids = ["a", "b", "c", "d", "e", "f"].map((letter) => `wish#${letter}`);
  for (const id of ids) await db("PutItem", { Item: { id: { S: id }, kind: { S: "wish" } } });
  const order = [];
  const pages = [];
  let from;
  for (let i = 0; i < 30; i++) {
    const page = parsed((await db("Scan", { ...scan("#a = :v", a, { ":v": { S: "wish" } }), ...(from ? { ExclusiveStartKey: from } : {}) })).body);
    pages.push(page.ScannedCount);
    order.push(...(page.Items || []).map((each) => each.id.S));
    from = page.LastEvaluatedKey;
    if (!from) break;
  }
  const sha = (id) => crypto.createHash("sha1").update(id).digest("hex");
  const hashed = [...ids].sort((x, y) => (sha(x) < sha(y) ? -1 : 1));
  bench.is("table: a Scan answers in the order of the keys' SHA-1 digests", order.join() === hashed.join() && order.join() !== ids.join(), order);
  bench.is("table: a Scan answers a few items a page, and says there are more", pages.length > 3 && pages.every((each) => each <= 2) && order.length === ids.length, `${pages.length} pages of ${pages.join()}`);

  // A read that does not ask to be strong sees the item as it was before its last write.
  const read = async (strong) => (parsed((await db("GetItem", { Key: key, ...(strong ? { ConsistentRead: true } : {}) })).body).Item || { n: { S: "nothing" } }).n;
  for (const n of ["one", "two"]) await db("PutItem", { Item: { ...key, kind: { S: "session" }, n: { S: n } } });
  bench.is("table: control, a strong read sees the last write", ((await read(true)) || {}).S === "two");
  const weak = await read(false);
  bench.is("table: a read that is not strong misses the last write", (weak || {}).S === "one", weak);
  bench.is("table: control, and sees it the next time", ((await read(false)) || {}).S === "two");
  await db("PutItem", { Item: { ...key, kind: { S: "session" }, n: { S: "three" } } });
  const found = [];
  let next;
  for (let i = 0; i < 30; i++) {
    const page = parsed((await db("Scan", { FilterExpression: "#a = :v", ExpressionAttributeNames: a, ExpressionAttributeValues: v, ...(next ? { ExclusiveStartKey: next } : {}) })).body);
    found.push(...(page.Items || []).map((each) => (each.n || {}).S));
    next = page.LastEvaluatedKey;
    if (!next) break;
  }
  bench.is("table: a Scan that is not strong misses the last write", found.includes("two") && !found.includes("three"), found);
}

// ---- the store on the table stand-in --------------------------------------------

// What storecheck shows last: taking Foundry's player grant away is not held
// to the recap's revision, which the recap's writer moves with every save.
const UNHELD = "store: nothing the recap's writer saves or publishes between a read of the recap and the write after it holds up taking Foundry from a Member";

// The site's two stores, asked the same things (storecheck/main.go).
async function store(bench) {
  const stand = await tableFor(bench);
  const program = path.join(bench.run.scratch, "storecheck");
  bench.is("store: control, the table stand-in starts", stand.port, stand.read());
  for (const seed of [1, 2, 3]) {
    const done = bench.launch(program, ["-endpoint", stand.url, "-table", TABLE, "-seed", String(seed), "-steps", "3000"], { HOME: path.join(bench.work, "home") });
    const status = await done.ended;
    const said = done.read();
    if (!/answered every one alike/.test(said)) return bench.is("store: both stores answer the same calls alike", false, `exit ${status}: ${said}`);
    if (status !== 0 || !/held up taking Foundry from a Member/.test(said)) return bench.is(UNHELD, false, `exit ${status}: ${said}`);
    // The next seed starts from an empty table.
    if (seed < 3) {
      const ids = [];
      for (let from, i = 0; i < 1000; i++) {
        const page = parsed((await stand.db("Scan", { ConsistentRead: true, ...(from ? { ExclusiveStartKey: from } : {}) })).body);
        ids.push(...(page.Items || []).map((each) => each.id.S));
        from = page.LastEvaluatedKey;
        if (!from) break;
      }
      for (const id of ids) await stand.db("DeleteItem", { Key: { id: { S: id } } });
    }
  }
  bench.is("store: both stores answer the same calls alike", true);
  bench.is(UNHELD, true);
}

// ---- the site's own checks, with stand-ins it trusts ------------------------------

// A site of the checks' own between an Access stand-in and a table stand-in,
// with the Tools' backends it is given, and the ways to use it.
async function siteFor(bench, backends = {}) {
  const port = await freePort();
  const address = `http://127.0.0.1:${port}`;
  const originFile = path.join(bench.work, "site.address");
  aim(originFile, address);
  const secrets = { signinAud: madeUp(), adminAud: madeUp(), originSecret: madeUp() };
  const list = ["--admin-email", "adult@example.test"];
  const edge = await edgeFor(bench, originFile, secrets, list);
  const stand = await tableFor(bench);
  // Where a request the site makes of another computer ends. It is the site's
  // proxy, and it names what was asked, refuses it and sends nothing on.
  const asked = [];
  const wall = http.createServer((req, res) => {
    asked.push(req.url);
    res.writeHead(502).end();
  });
  wall.on("connect", (req, socket) => {
    asked.push(req.url);
    socket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
  });
  const wallAt = `http://127.0.0.1:${await open(wall)}`;
  bench.closing.push(() => {
    wall.close();
    wall.closeAllConnections();
  });
  const env = {
    HOME: path.join(bench.work, "home"),
    SITE_ENV: "local",
    SITE_ADDR: `127.0.0.1:${port}`,
    ACCESS_TEAM_DOMAIN: edge.url,
    ACCESS_AUD: secrets.signinAud,
    ACCESS_ADMIN_AUD: secrets.adminAud,
    ORIGIN_SECRET: secrets.originSecret,
    SESSIONS_TABLE: TABLE,
    // Nothing listens there. With no address at all the site would ask the
    // backend that the soccer repo's own task run serves.
    SOCCER_BACKEND_URL: "http://127.0.0.1:9",
    SOCCER_BACKEND_SIGNING: "off",
    // Only the general endpoint setting: a call to another AWS service must
    // come here too.
    AWS_ENDPOINT_URL: stand.url,
    AWS_REGION: "us-west-2",
    AWS_ACCESS_KEY_ID: "AKIDEXAMPLE",
    AWS_SECRET_ACCESS_KEY: "stand-in",
    AWS_EC2_METADATA_DISABLED: "true",
    AWS_CONFIG_FILE: path.join(bench.work, "none"),
    AWS_SHARED_CREDENTIALS_FILE: path.join(bench.work, "none"),
  };
  for (const [name, url] of Object.entries(backends)) Object.assign(env, { [`${name}_BACKEND_URL`]: url, [`${name}_BACKEND_SIGNING`]: "off" });
  if (backends.FOUNDRY) env.FOUNDRY_CAMPAIGNS = JSON.stringify({ "test-world": "The Test Campaign" });
  // The profiles' settings, as the run was given them, so a file can be served.
  for (const name of ["KIDS_DOH_URL", "ADULTS_DOH_URL", "GATEWAY_ROOT_CA_PEM"]) if (bench.run.site.env[name]) env[name] = bench.run.site.env[name];
  // Before it starts. A guard is broken on purpose here, and a broken stand-in
  // may answer the site anything. So the site has no settings for email, which
  // it would send straight to Fastmail.
  const ways = waysOut(env);
  if (ways.length) throw new Error(`the checks would start a site that could reach another computer: ${ways.join("; ")}`);
  // The other AWS service the site calls is Parameter Store, for the Google
  // settings. The one route asked for them only redirects. Should the site
  // ask Google or Apple anything all the same, the request ends at the wall.
  Object.assign(env, { GOOGLE_PARAMETERS: "/verify/google/", HTTP_PROXY: wallAt, HTTPS_PROXY: wallAt });
  const served = bench.launch(bench.run.site.binary, [], env);
  const through = { "X-Origin-Secret": secrets.originSecret };
  for (let i = 0; i < 400 && (await ask(address, "GET", "/healthz", { headers: through })).status !== 200; i++) await sleep(50);
  const invite = (email, ...tools) => spawnSync(bench.run.site.binary, ["member", "add", email, ...tools], { cwd: bench.work, env, encoding: "utf8" });
  const enter = (token, more = {}) => ask(address, "GET", "/signin", { headers: { ...through, ...more, "Cf-Access-Jwt-Assertion": token } });
  // A new Member's Sign-in session, and a request with one.
  const signedIn = async (email, ...tools) => {
    invite(email, ...tools);
    return cookie(await enter((await edge.signIn("signin", email)).token), "site_session");
  };
  const callAs = (session) => async (method, route, body) => {
    const headers = { ...through, Cookie: `site_session=${session}`, "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" };
    return parsed((await ask(address, method, route, { headers, body: body && JSON.stringify(body) })).body);
  };
  return { address, originFile, secrets, list, edge, stand, asked, wallAt, env, served, through, invite, enter, signedIn, callAs };
}

async function site(bench) {
  const { address, originFile, secrets, list, edge, stand, asked, wallAt, env, served, through, invite, enter } = await siteFor(bench);
  const owner = invite("owner@example.test", "lobby-admin", "soccer");
  bench.is("site: control, the Owner command reaches the same table", owner.status === 0, owner.stdout + owner.stderr);
  const why = () => served.read().split("\n").filter((line) => line.includes("access token rejected")).pop() || "";

  const signin = await edge.signIn("signin", "owner@example.test");
  const adult = await edge.signIn("admin", "adult@example.test");
  // The same stand-in with another key, so its tokens are right in all but the signature.
  const rogue = await edgeFor(bench, originFile, secrets, list);
  const foreign = { signin: (await rogue.signIn("signin", "owner@example.test")).token, admin: (await rogue.signIn("admin", "adult@example.test")).token };
  const forged = (token) => [...token.split(".").slice(0, 2), Buffer.from("no signature").toString("base64url")].join(".");

  const good = await enter(signin.token);
  const session = cookie(good, "site_session");
  bench.is("site: control, accepts the Owner's token and starts a session", good.headers.location === "/vip" && session, good.headers.location);
  const audience = await enter(adult.token);
  bench.is("site: refuses a token with the wrong audience", audience.headers.location === "/lobby?signin=failed" && /expected audience/.test(why()), `${audience.headers.location} ${why()}`);
  const other = await enter(foreign.signin);
  bench.is("site: refuses a token another key signed", other.headers.location === "/lobby?signin=failed" && /failed to verify signature/.test(why()), `${other.headers.location} ${why()}`);

  // /admin, where the Sign-in session plays no part and the token is all there is.
  for (const route of ["/admin", "/admin/profiles/kids-ipad.mobileconfig", "/api/devices/profiles"]) {
    const get = async (token) => (await ask(address, "GET", route, { headers: { ...through, ...(token ? { "Cf-Access-Jwt-Assertion": token } : {}) } })).status;
    const seen = await get(adult.token);
    bench.is(`site: control, ${route} takes the /admin application's token`, adult.token && seen === (route === "/admin" || env.KIDS_DOH_URL ? 200 : 503), seen);
    const cases = { "no token": "", "the sign-in application's token": signin.token, "a token another key signed": foreign.admin, "a token with no signature": forged(adult.token) };
    for (const [what, token] of Object.entries(cases)) {
      const status = await get(token);
      bench.is(`site: ${route} refuses ${what}`, status === 403 && (token || what === "no token"), status);
    }
  }

  // A Sign-in session counts while the store has it, and no longer.
  const who = async (held) => parsed((await ask(address, "GET", "/api/me", { headers: { ...through, Cookie: `site_session=${held}` } })).body).role;
  bench.is("site: control, recognises a session it started", (await who(session)) === "member", await who(session));
  const second = cookie(await enter(signin.token), "site_session");
  bench.is("site: control, recognises a second session", second && second !== session && (await who(second)) === "member");
  await ask(address, "POST", "/signout", { headers: { ...through, Cookie: `site_session=${second}`, "Sec-Fetch-Site": "same-origin" } });
  bench.is("site: refuses a session it has ended", (await who(second)) === "visitor", await who(second));
  bench.is("site: control, ending one session leaves the other", (await who(session)) === "member", await who(session));

  const around = await ask(address, "GET", "/api/me");
  bench.is("site: refuses a request that went around the stand-in", around.status === 403, around.status);
  const add = await ask(address, "POST", "/api/lobby/members/add", {
    headers: { ...through, Cookie: `site_session=${session}`, "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" },
    body: JSON.stringify({ email: "member@example.test", tools: ["wish"] }),
  });
  bench.is("site: control, the Owner adds a Member", add.status === 200, `${add.status} ${add.body}`);
  const connect = await ask(address, "GET", "/soccer/google/connect", { headers: { ...through, Cookie: `site_session=${session}` } });
  bench.is("site: control, goes back to /soccer when it cannot read its Google settings", connect.headers.location === "/soccer?google=unavailable", `${connect.status} ${connect.headers.location}`);
  bench.is("site: a call to another AWS service goes to the table stand-in, which refuses it", /AmazonSSM[^\n]*answers DynamoDB calls only/.test(stand.read()), "no AmazonSSM line in the table stand-in's log");
  await stand.db("DeleteItem", { Key: { id: { S: `session#${session}` } } });
  bench.is("site: refuses a session the store does not know", (await who(session)) === "visitor", await who(session));

  // What left the site. An invite would have gone with the Member's adding,
  // whose line in the log is written after its answer.
  for (let i = 0; i < 100 && !served.read().includes('"path":"/api/lobby/members/add"'); i++) await sleep(20);
  const log = served.read().split("\n");
  const mail = log.filter((line) => /"email: |invite email/.test(line));
  bench.is("site: tries to send no email", log.some((line) => line.includes('"path":"/api/lobby/members/add"')) && !mail.length && parsed(add.body).invite === undefined, mail.join(" ") || add.body);
  const reached = asked.splice(0);
  const control = await ask(wallAt, "GET", "http://site.example.test/");
  bench.is("site: control, a request to another computer would be named and refused", control.status === 502 && asked.join() === "http://site.example.test/", `${control.status} ${asked}`);
  bench.is("site: asks nothing of another computer", reached.length === 0, reached);
}

// ---- the backends: what each repo's own code answers ------------------------------

// A backend stand-in, and ways to ask it things.
async function backend(bench, name) {
  const started = await bench.standIn(name, null);
  const call = async (method, route, body, headers = {}) => {
    const res = await ask(started.url, method, route, body === undefined ? { headers } : { ...json(body), headers: { "Content-Type": "application/json", ...headers } });
    const value = parsed(res.body);
    return { status: res.status, code: value.code || "", value, saw: `${res.status} ${res.body.slice(0, 120)}` };
  };
  const is = async (what, answer, status, code = "", more = () => true) => {
    const got = await answer;
    bench.is(`${name.replace("-stand-in", "")}: ${what}`, got.status === status && got.code === code && more(got.value), got.saw);
  };
  return { ...started, call, is };
}

async function soccer(bench) {
  const { call, is, ...started } = await backend(bench, "soccer-stand-in");
  await bench.closed("soccer", started, "/healthz");
  const events = (text) => String(text || "").split("BEGIN:VEVENT").length - 1;
  await is("control, answers a Member link's Teams with their games", call("POST", "/feeds", { teams: [["910101"]] }), 200, "", (v) => events(v.calendar) === 5);
  await is("no Remembered teams are an empty calendar", call("POST", "/feeds", { teams: [] }), 200, "", (v) => v.calendar.startsWith("BEGIN:VCALENDAR") && events(v.calendar) === 0 && v.teams.length === 0);
  await is("Team IDs the league no longer knows are an empty calendar", call("POST", "/feeds", { teams: [["900999"]] }), 200, "", (v) => events(v.calendar) === 0 && v.teams[0][0] === "900999");
  await is("a Team ID that is gone does not take the others with it", call("POST", "/feeds", { teams: [["910101"], ["900999"]] }), 200, "", (v) => events(v.calendar) === 5);
  await is("a followed Team keeps its earlier Session's games", call("POST", "/feeds", { teams: [["900101"]] }), 200, "", (v) => v.teams[0].join() === "910101,900101" && events(v.calendar) === 6);
  await is("a Team followed while it has a game to play keeps that game", call("POST", "/feeds", { teams: [["910501"]] }), 200, "", (v) => v.teams[0].join() === "920501,910501" && events(v.calendar) === 1);
  await is("a Team followed early has no games posted yet", call("GET", "/teams/920501"), 200, "", (v) => v.teams[0].name === "Verify Siskins" && v.games.length === 0);
  await is("a Team the league fails for is no calendar", call("POST", "/feeds", { teams: [["910101"], ["999503"]] }), 503, "league_unavailable");
  // Ten Remembered teams with the Session before of each: every Team ID the stand-in knows.
  const newest = ["910101", "910102", "910201", "910299", "910301", "910302", "910303", "910304", "910305", "910306"];
  const before = ["910401", "910402", "910403", "910404", "910501", "910502", "920501", "900101", "900102", "900201"];
  const full = newest.map((id, i) => [id, before[i]]);
  await is("a feed takes ten Remembered teams with two Team IDs each", call("POST", "/feeds", { teams: full }), 200, "", (v) => v.teams.length === 10 && v.calendar.includes(`X-TEAMS:${full.flat().join()}\r\n`));
  await is("a feed of eleven Remembered teams is refused", call("POST", "/feeds", { teams: Array(11).fill(["910101"]) }), 400, "invalid_team_id");
  await is("a Team ID of five digits is refused", call("POST", "/feeds", { teams: [["91010"]] }), 400, "invalid_team_id");
  const some = (count) => Array.from({ length: count }, (_, i) => String(910101 + i));
  // The site sends /calendar every Team ID of a Member, and /links a person's pick.
  for (const [route, most] of [["/calendar", 20], ["/links", 10]]) {
    const ids = { team_ids: ["910101"] };
    await is(`control, ${route} takes a choice`, call("POST", route, { ...ids, excluded: [], since: "2000-01-01T00:00:00Z" }).then((a) => ({ ...a, value: {}, code: "" })), route === "/links" ? 201 : 200);
    await is(`${route} refuses a field the backend does not know`, call("POST", route, { ...ids, color: "red" }), 400, "bad_request");
    await is(`${route} refuses a Team ID of five digits`, call("POST", route, { team_ids: ["91010"] }), 400, "invalid_team_id");
    await is(`${route} refuses no Team at all`, call("POST", route, { team_ids: [] }), 400, "invalid_team_id");
    await is(`${route} takes ${most} Team IDs`, call("POST", route, { team_ids: some(most) }).then((a) => ({ ...a, value: {}, code: "" })), route === "/links" ? 201 : 200);
    await is(`${route} refuses ${most + 1} Team IDs`, call("POST", route, { team_ids: some(most + 1) }), 400, "invalid_team_id", (v) => v.details[0] === `at most ${most} teams can be combined`);
    await is(`${route} answers 503 when the league fails for any Team`, call("POST", route, { team_ids: ["910101", "999503"] }), 503, "league_unavailable");
    await is(`${route} answers 404 when the league knows no Team`, call("POST", route, { team_ids: ["123456"] }), 404, "team_not_found");
  }
  await is("/feeds refuses a field the backend does not know", call("POST", "/feeds", { teams: [], after: "x" }), 400, "bad_request");
  await is("an unknown Team beside a known one leaves the known one", call("POST", "/links", { team_ids: ["910101", "123456"] }), 201, "", (v) => v.teams.length === 1 && v.failed[0].reason === "not_found");
  await is("/schedule answers the Teams it could read and why not the others", call("GET", "/schedule?team=910101&team=123456&team=999503"), 200, "", (v) => v.teams.length === 1 && v.failed.length === 2);
  const asked = (count) => `/schedule?${some(count).map((id) => `team=${id}`).join("&")}`;
  await is("/schedule takes ten Team IDs", call("GET", asked(10)), 200);
  await is("/schedule refuses eleven Team IDs", call("GET", asked(11)), 400, "invalid_team_id");
  await is("/schedule of a Team nobody has is 404", call("GET", "/schedule?team=123456"), 404, "team_not_found");
  await is("/schedule of a Team the league fails for is 503", call("GET", "/schedule?team=999503"), 503, "league_unavailable");
  await is("/teams of a Team ID of five digits is refused", call("GET", "/teams/91010"), 400, "invalid_team_id");
  await is("a link nobody made is refused", call("GET", "/links/WyI5MTAxMDIiXQ.ics"), 404, "invalid_link");
  await is("another method is refused", call("POST", "/schedule", {}), 405, "method_not_allowed");
  // The games Next games is driven with (features/lobby-next-games.md), and a recipe's control over one Team.
  const fields = (v) => v.games.map((game) => game.field).join();
  await is("control, a Team in the next seven days answers with its games", call("GET", "/teams/910403"), 200, "", (v) => fields(v) === "22,23");
  await is("two Teams share one game in the week", call("GET", "/schedule?team=910401&team=910402"), 200, "", (v) => fields(v) === "21,23,24" && v.games[0].team_ids.join() === "910401,910402");
  await is("a Team nobody has cannot be turned down", call("POST", "/cdn-cgi/stand-in/team-down?team=123456"), 404, "team_not_found");
  await is("turning a Team down answers nothing more", call("POST", "/cdn-cgi/stand-in/team-down?team=910403"), 204);
  await is("a Team turned down answers as the league's outage", call("GET", "/teams/910403"), 503, "league_unavailable");
  await is("a Team turned down leaves the others answering", call("GET", "/teams/910401"), 200, "", (v) => fields(v) === "21,23");
  await is("a Team with no archive is the league's outage", call("GET", "/teams/910403?last_known=true"), 503, "league_unavailable");
  await call("POST", "/cdn-cgi/stand-in/archive?days=2");
  await is("last known games are dated", call("GET", "/teams/910403?last_known=true"), 200, "", (v) => fields(v) === "22,23" && Date.parse(v.as_of) - Date.parse(v.last_known.checked_at) >= 2 * 86400000);
  await is("last known games are only for who asks", call("GET", "/teams/910403"), 503, "league_unavailable");
  await is("last known games are never a calendar", call("POST", "/links?last_known=true", { team_ids: ["910403"] }), 503, "league_unavailable");
  await is("a Team the league answers for is not last known", call("GET", "/teams/910401?last_known=true"), 200, "", (v) => v.last_known === undefined);
  await call("POST", "/cdn-cgi/stand-in/archive?days=8");
  await is("last known games go after seven days", call("GET", "/teams/910403?last_known=true"), 503, "league_unavailable");
  await call("POST", "/cdn-cgi/stand-in/archive");
  await call("POST", "/cdn-cgi/stand-in/team-up?team=910403");
  await is("a Team turned up answers again", call("GET", "/teams/910403"), 200, "", (v) => fields(v) === "22,23");
}

async function minecraft(bench) {
  const { call, is, ...started } = await backend(bench, "minecraft-stand-in");
  await bench.closed("minecraft", started, "/server");
  await is("the Launcher has no health check", call("GET", "/healthz"), 404);
  await is("control, its own health check is where the Launcher has none", call("GET", "/cdn-cgi/stand-in/health"), 204);
  await is("control, /server lists the worlds", call("GET", "/server"), 200, "", (v) => v.worlds.length === 2 && v.worlds[0].id === "survival" && v.id === undefined);
  await is("a world it does not have is refused", call("POST", "/server/start", { world: "nether" }), 409, "unknown_world");
  await is("a world that is not a word is refused", call("POST", "/server/start", { world: 7 }), 400, "bad_request");
  await is("a forced stop is for an operator", call("POST", "/server/stop", { world: "creative", force: true }), 403, "forbidden");
  const player = (operation, name, more = {}) => ({ operation, edition: "java", name, ...more });
  await is("an allowlist change answers what became of it, and no player", call("POST", "/server/allowlist", player("add", "Steve_1")), 200, "", (v) => v.allowlist === "updated" && v.players === undefined && v.worlds.join() === "creative");
  await is("the same change again changes nothing", call("POST", "/server/allowlist", player("add", "steve_1")), 200, "", (v) => v.allowlist === "unchanged");
  await is("an operation that is not add or remove is refused", call("POST", "/server/allowlist", player("ban", "Steve_1")), 400, "bad_request");
  await is("a Java name of two letters is refused", call("POST", "/server/allowlist", player("add", "St")), 400, "bad_request");
  await is("a name no account has is refused", call("POST", "/server/allowlist", player("add", "NobodyByThatName")), 404, "player_not_found");
  const op = (operation, name, world = "survival") => call("POST", "/server/operators", player(operation, name, { world }));
  await is("an operator change answers what became of it, and no player", op("add", "Steve_1"), 200, "", (v) => v.operators === "updated" && v.worlds === undefined && v.world === "survival");
  await is("only a player on the allowlist is made an operator", op("add", "Alex_1"), 409, "not_allowlisted");
  await is("an operator of a world it does not have is refused", op("add", "Steve_1", "nether"), 409, "unknown_world");
  const operators = async () => (await call("GET", "/server/operators")).value.worlds.flatMap((world) => world.operators.map((each) => each.name)).join();
  bench.is("minecraft: control, the operator is listed", (await operators()) === "Steve_1", await operators());
  await call("POST", "/server/allowlist", player("remove", "Steve_1"));
  bench.is("minecraft: a player off the allowlist is no operator any more", (await operators()) === "", await operators());
  await is("an operator may be taken away without the allowlist", op("remove", "Steve_1"), 200, "", (v) => v.operators === "unchanged");
  await is("a restore takes only an archive's name", call("POST", "/server/restore", { world: "survival", archive: "../../etc" }), 400, "bad_request");
  await is("a missing archive cannot start a restore", call("POST", "/server/restore", { world: "survival", archive: "20261104T000000Z.tar.gz" }), 404, "archive_not_found");
  await is("a restore of a world that is not stopped is refused", call("POST", "/server/restore", { world: "creative", archive: "20261016T031500Z.tar.gz" }), 409, "not_stopped", (v) => v.state === "ready");
  await is("a mod switch that says neither on nor off is refused", call("POST", "/mods", { world: "survival", mod: "fawe" }), 400, "bad_request");
  const last = (query) => call("GET", `/server/restore?${query}`);
  const end = (outcome) => call("POST", `/cdn-cgi/stand-in/restore-${outcome}?world=survival`);
  const ended = (outcome) => (v) => v.receipt.outcome === outcome;
  const watch = () => call("GET", "/server", undefined, { "X-Lobby-Member": "miner@example.test" });
  await is("a refused restore leaves no receipt", last("world=creative"), 200, "", (v) => v.world === "creative" && v.receipt === null && v.eligible === undefined);
  await is("a world that runs may not be restored", last("world=creative&check=1"), 200, "", (v) => v.eligible === false);
  await is("control, a stopped world may be restored", last("world=survival&check=1"), 200, "", (v) => v.receipt === null && v.eligible === true);
  await is("a restore's receipt needs a world", last("check=1"), 400, "bad_request");
  await is("a check that is not 1 is refused", last("world=survival&check=0"), 400, "bad_request");
  await is("a receipt's query names one world", last("world=survival&world=creative"), 400, "bad_request");
  await is("a receipt of a world it does not have is refused", last("world=nether"), 409, "unknown_world");
  await is("no restore can end before one is accepted", end("failed"), 409, "no_restore");
  const again = () => call("POST", "/server/restore", { world: "survival", archive: "20261016T031500Z.tar.gz" });
  await is("control, a restore of a stopped world begins", again(), 202, "", (v) => v.state === "starting");
  const first = (await last("world=survival&check=1")).value;
  bench.is("minecraft: an accepted restore has its receipt, and holds the world", first.receipt.archive === "20261016T031500Z.tar.gz" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(first.receipt.accepted_at) && first.receipt.outcome === "accepted" && first.eligible === false, JSON.stringify(first));
  await call("GET", "/server");
  await is("a check that names no Member ends no restore", last("world=survival"), 200, "", ended("accepted"));
  await call("POST", "/cdn-cgi/stand-in/restore-down");
  await is("an unavailable receipt returns no eligibility", last("world=survival&check=1"), 502, "restore_unconfirmed", (v) => v.receipt === undefined && v.eligible === undefined);
  await call("POST", "/cdn-cgi/stand-in/restore-up");
  await end("failed");
  await is("a failed restore says so, and may be tried again", last("world=survival&check=1"), 200, "", (v) => v.receipt.outcome === "failed" && v.receipt.accepted_at === first.receipt.accepted_at && v.eligible === true);
  await is("a failed world has nobody to ask before a stop", call("POST", "/server/stop", { world: "survival" }), 409, "players_unknown");
  await again();
  await is("a second restore of one backup has a later receipt", last("world=survival"), 200, "", (v) => v.receipt.outcome === "accepted" && v.receipt.accepted_at > first.receipt.accepted_at);
  await end("unconfirmed");
  await is("a restore nobody could confirm says so", last("world=survival"), 200, "", ended("unconfirmed"));
  await call("POST", "/server/start", { world: "survival" });
  await watch();
  await is("a later start leaves the receipt as it was", last("world=survival"), 200, "", ended("unconfirmed"));
  await call("POST", "/server/stop", { world: "survival" });
  await watch();
  await again();
  await watch();
  await is("a restore is in place once its world has started", last("world=survival&check=1"), 200, "", (v) => v.receipt.outcome === "restored" && v.eligible === false);

  const [newer, older] = ["keep/20261012T110000Z.tar.gz", "keep/20261008T110000Z.tar.gz"];
  const release = (archive, world = "survival") => call("POST", "/server/archives/release", { world, archive });
  const keeps = async () => (await call("GET", "/server/archives?world=survival")).value.archives.flatMap((each, i) => (each.kept ? [`${i} ${each.name}`] : [])).join();
  const both = `7 ${newer},8 ${older}`;
  const listed = await keeps();
  bench.is("minecraft: kept archives come after the ordinary ones, newest first", listed === both, listed);
  await is("a release takes only a kept archive's name", release("20261016T031500Z.tar.gz"), 400, "bad_request");
  await is("a release in a world it does not have is refused", release(newer, "nether"), 409, "unknown_world");
  await is("a missing kept archive cannot be released", release("keep/20261104T000000Z.tar.gz"), 404, "archive_not_found");
  await is("a release needs a newer ordinary archive", release("keep/20261020T110000Z.tar.gz", "creative"), 409, "no_newer_archive");
  await call("POST", "/cdn-cgi/stand-in/release-down");
  const unsure = await release(newer);
  const unmoved = await keeps();
  bench.is("minecraft: an unconfirmed release lets nothing go", unsure.status === 502 && unsure.value.code === "release_unconfirmed" && unmoved === both, `${unsure.saw}, ${unmoved}`);
  await call("POST", "/cdn-cgi/stand-in/release-up");
  await call("POST", "/server/stop", { world: "survival" });
  await watch();
  await is("control, a kept archive may be restored", call("POST", "/server/restore", { world: "survival", archive: older }), 202);
  await is("a kept archive that is being restored cannot be released", release(older), 409, "restore_in_progress");
  await end("restored");
  await is("a restored kept archive needs an archive newer than its restore", release(older), 409, "no_newer_archive");
  await is("control, a release answers the world and the archive", release(newer), 200, "", (v) => v.world === "survival" && v.released === newer);
  const left = await keeps();
  bench.is("minecraft: a released archive leaves the list", left === `7 ${older}`, left);

  // The wait a recipe can set on the backend's answers.
  const HOLD = 400;
  const minHold = HOLD - 5;
  const turn = (name) => call("POST", `/cdn-cgi/stand-in/${name}`);
  const timed = async (...request) => {
    const began = Date.now();
    return { ...(await call(...request)), ms: Date.now() - began };
  };
  const short = (answers) => answers.map(({ saw, ms }) => `${ms} ms ${saw.slice(0, 30)}`).join(", ");
  const set = await turn(`slow?ms=${HOLD}`);
  const slowed = await Promise.all([timed("GET", "/mods"), timed("GET", "/server/allowlist"), timed("GET", "/server/restore?world=survival"), timed("POST", "/server/stop", { world: "nether" })]);
  bench.is("minecraft: slow holds each of the backend's answers", set.status === 204 && slowed.every((each) => each.ms >= minHold), `${set.status}, ${short(slowed)}`);
  bench.is("minecraft: a slow answer is the answer it would have been", slowed.map((each) => each.status).join() === "200,200,200,409" && slowed[0].value.worlds.length === 2, short(slowed));
  const own = await timed("GET", "/cdn-cgi/stand-in/health");
  bench.is("minecraft: slow does not hold the stand-in's own addresses", own.status === 204 && own.ms < minHold, short([own]));
  const nonsense = await Promise.all(["slow", "slow?ms=0", "slow?ms=-1", "slow?ms=1.5", "slow?ms=soon"].map(turn));
  bench.is("minecraft: refuses a wait it cannot read", nonsense.every((each) => each.status === 400), short(nonsense));
  const long = await turn("slow?ms=2147483648");
  bench.is("minecraft: refuses a wait longer than a timer keeps", long.status === 400, short([long]));
  const nowhere = await turn(`slow?ms=${HOLD}&path=/mod/`);
  bench.is("minecraft: refuses to hold a path it has no route for", nowhere.status === 400, short([nowhere]));
  await turn(`slow?ms=${HOLD}&path=/server/a`);
  const [held, ...free] = await Promise.all([timed("GET", "/server/allowlist"), timed("GET", "/server/operators"), timed("GET", "/mods")]);
  bench.is("minecraft: slow with a path holds the routes that begin with it", held.ms >= minHold, short([held]));
  bench.is("minecraft: slow with a path holds no other route", free.every((each) => each.status === 200 && each.ms < minHold), short(free));
  await turn("slow-off");
  const quick = await timed("GET", "/server/allowlist");
  bench.is("minecraft: slow-off answers at once again", quick.status === 200 && quick.ms < minHold, short([quick]));
  const unknownWorld = await Promise.all([turn(`slow?ms=${HOLD}&path=/server/restore&world=nether`), turn(`slow?ms=${HOLD}&path=/server/restore&world=`)]);
  bench.is("minecraft: refuses to hold a world it does not have", unknownWorld.every((each) => each.status === 400), unknownWorld.map((each) => each.status));
  await turn(`slow?ms=${HOLD}&path=/server/restore&world=survival`);
  const [heldWorld, otherWorld] = await Promise.all([timed("GET", "/server/restore?world=survival"), timed("GET", "/server/restore?world=creative")]);
  bench.is("minecraft: slow with a world holds that world", heldWorld.status === 200 && heldWorld.ms >= minHold, `Survival answered ${heldWorld.status} after ${heldWorld.ms} ms`);
  bench.is("minecraft: slow with a world holds no other world", otherWorld.status === 200 && otherWorld.ms < minHold, `Creative answered ${otherWorld.status} after ${otherWorld.ms} ms`);
  await turn("slow-off");
}

async function foundry(bench) {
  const { call, is, ...started } = await backend(bench, "foundry-stand-in");
  await bench.closed("foundry", started, "/healthz");
  const named = { "X-Lobby-Member": "gm@example.test" };
  const users = (value) => call("POST", `/cdn-cgi/stand-in/users/${value}`);
  const noWorld = (value) => call("POST", `/cdn-cgi/stand-in/no-world/${value}`);
  const startedAt = (value) => call("POST", `/cdn-cgi/stand-in/started-at/${value}`);
  const idleStopAt = (value) => call("POST", `/cdn-cgi/stand-in/idle-stop-at/${value}`);
  const lastRun = (value) => call("POST", `/cdn-cgi/stand-in/last-run/${value}`);
  const leak = (value) => call("POST", `/cdn-cgi/stand-in/last-run-leak/${value}`);
  const admin = () => call("GET", "/admin/server", undefined, named);
  const player = () => call("GET", "/server", undefined, named);
  const noCount = (v) => !Object.hasOwn(v.checks, "users");
  const ready = (v) => v.state === "ready";
  const noIdleStop = (v) => !Object.hasOwn(v, "idle_stop_at");
  const [began, ended] = ["2026-10-14T01:02:00Z", "2026-10-14T05:41:00Z"];
  const noRun = (v) => !Object.hasOwn(v, "last_run");
  const ran = (want) => (v) => v.state === "stopped" && isDeepStrictEqual(v.last_run, want);
  const idled = ran({ started_at: began, stop_requested_at: ended, stopped_by: "idle" });
  const checks = (...want) => (v) => ["host", "agent", "foundry", "stop"].map((name) => v.checks[name]).join() === want.join();
  const both = (...tests) => (v) => tests.every((test) => test(v));
  const begun = (v) => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(v.started_at || "");
  const whole = (v) => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(v.checked_at);
  await is("control, stopped, with nothing checked", player(), 200, "", both(checks("stopped", "not_checked", "not_checked", "not_checked"), whole, noCount, (v) => v.started_at === undefined));
  await is("an invalid count is refused", users("-1"), 400, "bad_request");
  await is("an unsafe count is refused", users("9007199254740992"), 400, "bad_request");
  await is("control, set the count to two", users(2), 204);
  await is("admin omits the count while stopped", admin(), 200, "", both(noCount, (v) => v.state === "stopped"));
  await is("a start answers pending, and no start time yet", call("POST", "/server/start"), 202, "", both(checks("pending", "not_checked", "not_checked", "not_checked"), (v) => v.state === "starting" && v.started_at === undefined));
  await is("a check that names no Member moves nothing", call("GET", "/server"), 200, "", both(checks("pending", "not_checked", "not_checked", "not_checked"), begun));
  await is("a stop straight after a start is refused", call("POST", "/server/stop", { nobody_playing: true }), 409, "starting");
  await is("admin omits the count while starting", admin(), 200, "", both(checks("running", "online", "unreachable", "none"), begun, noCount, (v) => v.state === "starting"));
  await is("the next one finds it responding", player(), 200, "", both(checks("running", "online", "responding", "none"), begun, ready, noCount));
  await is("admin reports two connected", admin(), 200, "", both(ready, (v) => v.checks.users === 2));
  await is("the player status omits the count after an admin read", player(), 200, "", both(ready, noCount));
  await is("control, set the count to zero", users(0), 204);
  await is("admin reports an explicit zero", admin(), 200, "", both(ready, (v) => v.checks.users === 0));
  await is("the player status omits zero too", player(), 200, "", both(ready, noCount));
  await is("control, clear the count", users("none"), 204);
  await is("admin omits a missing count", admin(), 200, "", both(ready, noCount));
  const setup = (v) => v.checks.no_world === true;
  const noFlag = (v) => !Object.hasOwn(v.checks, "no_world");
  await is("control, return to setup", noWorld(true), 204);
  await is("players see setup without a count or idle time", player(), 200, "", both(ready, setup, noCount, noIdleStop));
  await is("admin also sees setup", admin(), 200, "", both(ready, setup, noCount));
  await is("a start response omits the flag", call("POST", "/server/start"), 200, "", both(ready, noFlag));
  await is("control, somebody connects", users(1), 204);
  await is("a positive count overrides setup", player(), 200, "", both(ready, noFlag, noCount));
  await is("control, clear the setup sample", noWorld(false), 204);
  await is("control, clear the connected count", users("none"), 204);
  await is("clearing setup drops the flag", admin(), 200, "", both(ready, noFlag));
  await is("a start time not in whole UTC seconds is refused", startedAt("2026-12-24T02:02:00.5Z"), 400, "bad_request");
  await is("control, set the start time", startedAt("2026-12-24T02:02:00Z"), 204);
  await is("both routes report the start time", player(), 200, "", both(ready, noIdleStop, (v) => v.started_at === "2026-12-24T02:02:00Z"));
  await is("an idle stop that is not a time is refused", idleStopAt("soon"), 400, "bad_request");
  await is("control, set the idle stop", idleStopAt("2026-12-24T06:40:00Z"), 204);
  await is("admin reports the idle stop", admin(), 200, "", both(ready, (v) => v.idle_stop_at === "2026-12-24T06:40:00Z"));
  await is("the player status omits the idle stop", player(), 200, "", both(ready, noIdleStop));
  await is("control, one person connects", users(1), 204);
  await is("admin omits the idle stop while someone is connected", admin(), 200, "", both(ready, noIdleStop));
  await is("control, they leave", users("none"), 204);
  await is("control, clear the start time", startedAt("none"), 204);
  await is("admin omits a missing start time", admin(), 200, "", both(ready, (v) => v.started_at === undefined));
  await is("control, set the start time again", startedAt("2026-12-24T02:02:00Z"), 204);
  await is("control, set the last run", lastRun(`${began}/${ended}/idle`), 204);
  await is("admin omits the last run while the host is on", admin(), 200, "", both(ready, noRun));
  await is("a stop without the Member's word is refused", call("POST", "/server/stop", { nobody_playing: false }), 400, "confirmation_required");
  await is("a stop whose body is null is refused", call("POST", "/server/stop", null), 400, "confirmation_required");
  await is("control, a stop with it is under way", call("POST", "/server/stop", { nobody_playing: true }), 202, "", both(checks("running", "online", "responding", "in_progress"), begun, noIdleStop));
  await is("a start while it stops is refused", call("POST", "/server/start"), 409, "stopping");
  await is("the host stops, with nothing checked and no idle stop", admin(), 200, "", both(checks("stopping", "not_checked", "not_checked", "not_checked"), noCount, noIdleStop, (v) => v.state === "stopping" && v.started_at === undefined));
  await is("and is stopped", player(), 200, "", both(checks("stopped", "not_checked", "not_checked", "not_checked"), noCount, (v) => v.state === "stopped"));
  await is("admin reports the last run once the host is stopped", admin(), 200, "", idled);
  await is("the player status omits the last run", player(), 200, "", noRun);
  await is("control, send the last run to players too", leak(true), 204);
  await is("the player status gives the last run when told to", player(), 200, "", idled);
  await is("control, keep the last run from players again", leak(false), 204);
  await is("the player status omits the last run again", player(), 200, "", noRun);
  await is("a last run on an impossible date is refused", lastRun("2026-02-30T01:02:00Z"), 400, "bad_request");
  await is("a last run that stops before it starts is refused", lastRun(`${ended}/${began}`), 400, "bad_request");
  await is("a last run stopped by anything else is refused", lastRun(`${began}/${ended}/gm`), 400, "bad_request");
  await is("control, set a last run without a stop", lastRun(began), 204);
  await is("admin reports the start alone", admin(), 200, "", ran({ started_at: began }));
  await is("control, clear the last run", lastRun("none"), 204);
  await is("admin omits a missing last run", admin(), 200, "", noRun);
  await is("another method is refused", call("POST", "/server", {}), 405, "method_not_allowed");
  await is("a path not in clean form is no route", call("GET", "//server"), 404, "not_found");

  // Keep-on. The hour starts again only where an admin is given an idle stop.
  const keep = () => call("POST", "/server/keep-on", undefined, named);
  const keepOnAnswers = (mode) => call("POST", `/cdn-cgi/stand-in/keep-on/${mode}`);
  await is("a keep-on of a stopped host has nothing to put off", keep(), 409, "not_idle");
  await is("control, start it again", call("POST", "/server/start"), 202);
  await call("GET", "/server", undefined, named);
  await is("a keep-on before there is an idle stop has nothing to put off", keep(), 409, "not_idle");
  await is("control, set an idle stop far off", idleStopAt("2030-01-01T00:00:00Z"), 204);
  const pressed = Date.now();
  const kept = await keep();
  const after = Date.parse(kept.value.idle_stop_at) - pressed;
  bench.is(
    "foundry: a keep-on starts the idle stop's hour again from the request",
    kept.status === 200 && kept.value.state === "ready" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(kept.value.idle_stop_at) && after > 3_590_000 && after < 3_610_000,
    kept.saw,
  );
  await is("the next admin read gives the time the keep-on gave", admin(), 200, "", (v) => v.idle_stop_at === kept.value.idle_stop_at);
  await is("the player status omits the idle stop after a keep-on", player(), 200, "", both(ready, noIdleStop));
  await is("control, somebody connects after the keep-on", users(1), 204);
  await is("a keep-on with somebody connected has nothing to put off", keep(), 409, "not_idle");
  await is("control, they leave again", users("none"), 204);
  await is("an unknown keep-on mode is refused", keepOnAnswers("bogus"), 400, "bad_request");
  await is("control, refuse every keep-on", keepOnAnswers("refuse"), 204);
  await is("a keep-on is refused when told to be", keep(), 409, "not_idle");
  await is("control, fail every keep-on", keepOnAnswers("fail"), 204);
  await is("a keep-on fails when told to", keep(), 503, "keep_on_failed");
  await is("control, answer keep-on as a controller without the route", keepOnAnswers("missing"), 204);
  await is("a controller without the keep-on route answers not_found", keep(), 404, "not_found");
  await is("control, answer no keep-on", keepOnAnswers("silent"), 204);
  const heard = await Promise.race([keep().then((got) => got.saw), sleep(1000).then(() => "nothing")]);
  bench.is("foundry: a silent keep-on gets no answer", heard === "nothing", heard);
  await is("control, fail every keep-on again", keepOnAnswers("fail"), 204);
  await is("control, stop the host", call("POST", "/server/stop", { nobody_playing: true }), 202);
  await call("GET", "/server", undefined, named);
  await is("control, start it once more", call("POST", "/server/start"), 202);
  await is("a start sets keep-on back to the contract", keep(), 409, "not_idle");

  // Party reads and stand-in modes.
  const party = (mode) => call("POST", `/cdn-cgi/stand-in/party/${mode}`);
  const jpg = (route) => ask(started.url, "GET", route, { binary: true });
  const isJpeg = (res) =>
    res.status === 200 &&
    res.headers["content-type"] === "image/jpeg" &&
    res.body.length > 0 &&
    res.body.length <= 100000 &&
    res.body[0] === 0xff &&
    res.body[1] === 0xd8 &&
    res.body[2] === 0xff &&
    res.body[res.body.length - 2] === 0xff &&
    res.body[res.body.length - 1] === 0xd9;
  const startsBefore = started.read().split('"/server/start"').length - 1;
  const stopsBefore = started.read().split('"/server/stop"').length - 1;
  await is("control, /parties lists the invented world", call("GET", "/parties"), 200, "", (v) => v.worlds?.join() === "test-world");
  const full = await call("GET", "/parties/test-world");
  bench.is(
    "foundry: /parties/{world} answers the invented party in export order",
    full.status === 200 &&
      /^[A-Za-z0-9-]{1,40}$/.test(full.value.export || "") &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(full.value.exported_at || "") &&
      full.value.members?.length === 4 &&
      full.value.members[0].id === "m1" &&
      full.value.members[0].companions?.[0]?.id === "m1c1" &&
      full.value.members[2].portrait === false &&
      full.value.members[3].summary === undefined,
    full.saw,
  );
  await is("an unknown world has no party", call("GET", "/parties/other-world"), 404, "no_party");
  const m1 = await jpg(`/parties/test-world/${full.value.export}/portraits/m1`);
  const m1c1 = await jpg(`/parties/test-world/${full.value.export}/portraits/m1c1`);
  bench.is("foundry: portrait routes serve drawn JPEGs under 100 KB", isJpeg(m1) && isJpeg(m1c1), `${m1.status}/${m1.body.length} ${m1c1.status}/${m1c1.body.length}`);
  await is("a member without a portrait returns no_portrait", call("GET", `/parties/test-world/${full.value.export}/portraits/m3`), 404, "no_portrait");
  await is("an older export ID returns no_portrait", call("GET", "/parties/test-world/older-export/portraits/m1"), 404, "no_portrait");
  await is("a non-GET party request is refused", call("POST", "/parties", {}), 405, "method_not_allowed");
  await is("an unknown party mode is refused", party("bogus"), 400, "bad_request");

  await is("control, switch party to one", party("one"), 204);
  const one = await call("GET", "/parties/test-world");
  bench.is("foundry: party of one has one member and a new export ID", one.status === 200 && one.value.members?.length === 1 && one.value.export !== full.value.export, one.saw);
  await is("the previous export ID is rejected after switching modes", call("GET", `/parties/test-world/${full.value.export}/portraits/m1`), 404, "no_portrait");
  const oneJpg = await jpg(`/parties/test-world/${one.value.export}/portraits/m1`);
  bench.is("foundry: party of one serves its portrait JPEG", isJpeg(oneJpg), `${oneJpg.status}/${oneJpg.body.length}`);

  await is("control, switch party to empty", party("empty"), 204);
  await is("an empty export still lists the world", call("GET", "/parties"), 200, "", (v) => v.worlds?.join() === "test-world");
  await is("an empty export answers an empty members array", call("GET", "/parties/test-world"), 200, "", (v) => Array.isArray(v.members) && v.members.length === 0);

  await is("control, switch party to none", party("none"), 204);
  await is("no export answers an empty worlds list", call("GET", "/parties"), 200, "", (v) => Array.isArray(v.worlds) && v.worlds.length === 0);
  await is("no export returns no_party", call("GET", "/parties/test-world"), 404, "no_party");

  await is("control, switch party to malformed", party("malformed"), 204);
  await is("malformed answers an invalid export payload", call("GET", "/parties/test-world"), 200, "", (v) => v.export === "bad export!");

  await is("control, switch party to fail", party("fail"), 204);
  await is("fail answers unavailable on /parties", call("GET", "/parties"), 503, "unavailable");
  await is("fail answers unavailable on /parties/{world}", call("GET", "/parties/test-world"), 503, "unavailable");
  await is("fail answers unavailable on portraits", call("GET", `/parties/test-world/${full.value.export}/portraits/m1`), 503, "unavailable");

  await is("control, switch party to broken-portrait", party("broken-portrait"), 204);
  const broken = await call("GET", "/parties/test-world");
  await is("broken-portrait fails m1 while serving m2", call("GET", `/parties/test-world/${broken.value.export}/portraits/m1`), 404, "no_portrait");
  const brokenM2 = await jpg(`/parties/test-world/${broken.value.export}/portraits/m2`);
  bench.is("foundry: broken-portrait keeps serving other portraits", isJpeg(brokenM2), `${brokenM2.status}/${brokenM2.body.length}`);

  await is("control, switch party to long", party("long"), 204);
  await is("long answers an 80-character name and summary", call("GET", "/parties/test-world"), 200, "", (v) => v.members?.[0]?.name?.length === 80 && v.members?.[0]?.summary?.length === 80);

  await is("control, restore default party", party("default"), 204);
  const logText = started.read();
  bench.is(
    "foundry: party reads log every request without starting or stopping the host",
    logText.includes('"/parties"') &&
      logText.split('"/server/start"').length - 1 === startsBefore &&
      logText.split('"/server/stop"').length - 1 === stopsBefore,
    `starts=${logText.split('"/server/start"').length - 1} stops=${logText.split('"/server/stop"').length - 1}`,
  );
}

// ---- the helper --------------------------------------------------------------------

async function helper(bench) {
  const { localAddress, localBackend, harmless: aimable, inventedOnly, waysOut, noProxy } = require(path.join(bench.scripts, "lib/closed.js"));
  const { open: opened } = require(path.join(bench.scripts, "lib/local.js"));
  const { listening } = require(path.join(bench.scripts, "lib/processes.js"));
  const { readRun, siteEnvOf } = require(path.join(bench.scripts, "lib/run.js"));
  const { covers } = require(path.join(bench.scripts, "lib/browser.js"));
  const { inspect } = require(path.join(bench.scripts, "lib/evidence.js"));
  const { noWebKit } = require(path.join(bench.scripts, "lib/webkit.js"));
  const good = ["http://127.0.0.1:8081", "http://localhost:8081/", "http://[::1]:8081"];
  bench.is("helper: control, takes a backend on this computer", good.every((each) => localAddress(each)), good.filter((each) => !localAddress(each)));
  bench.is("helper: control, gives the site the address and not the text", localBackend("--x", "http://localhost:8081/") === "http://localhost:8081");
  const off = ["https://site.example.test", "http://192.0.2.1:80", "http://0.0.0.0:80", "http://127.0.0.1.example.test", "https://127.0.0.1:1"];
  // Addresses that one program reads as this computer and another does not.
  const odd = ["http://0177.0.0.1:80", "http://2130706433:80", "http://127.1:80", "http://0x7f000001:80", "http://x@127.0.0.1:80", "http://127.0.0.1:80/path", "http://127.0.0.1:80?x", "http://127.0.0.1:80#x", " http://127.0.0.1:80", "http://127.0.0.1:80\n"];
  bench.is("helper: refuses a backend off this computer", off.every((each) => !localAddress(each)), off.filter((each) => localAddress(each)));
  bench.is("helper: refuses an address that can be read in two ways", odd.every((each) => !localAddress(each)), odd.filter((each) => localAddress(each)));

  // What the checks themselves may aim a stand-in at.
  const near = ["http://127.0.0.1:80", "http://192.0.2.1:80", "http://198.51.100.7:80", "https://site.example.test", "http://0.0.0.0:80"];
  bench.is("helper: control, a check may aim a stand-in at this computer and at nowhere", near.every((each) => aimable(each)), near.filter((each) => !aimable(each)));
  const real = ["https://www.example.com", "https://lobby.example.org/", "http://192.0.2.1.example.com", "https://site.example.test.example.com", "https://x@192.0.2.1", "http://10.0.0.1:80", "https://192.0.20.1", "http://0.0.0.0.example.com:80", "", "site.example.test"];
  bench.is("helper: no check may aim a stand-in at a real host", real.every((each) => !aimable(each)), real.filter((each) => aimable(each)));
  bench.is("helper: no check may aim a stand-in at a name that only begins with a reserved address", !aimable("http://192.0.2.1.example.com") && !aimable("https://site.example.test.example.com"));

  // A server that gets no port, or an error of another kind, in place of one that listens.
  const failing = (code, times) => {
    const server = new EventEmitter();
    server.asked = 0;
    server.listen = (port, host) => setImmediate(() => {
      server.asked += 1;
      if (server.asked <= times) server.emit("error", Object.assign(new Error(code), { code }));
      else server.emit("listening");
    });
    server.address = () => ({ port: 4711 });
    return server;
  };
  const tried = async (code, times) => {
    const server = failing(code, times);
    const said = await opened(server, 0, { tries: 3, every: 1 }).catch((error) => error.code);
    return `${said} after ${server.asked}`;
  };
  bench.is("helper: control, a server that can listen does", (await tried("", 0)) === "4711 after 1", await tried("", 0));
  bench.is("helper: waits when this computer has no port to give", (await tried("EADDRNOTAVAIL", 2)) === "4711 after 3", await tried("EADDRNOTAVAIL", 2));
  bench.is("helper: gives up when it never has one", (await tried("EADDRNOTAVAIL", 99)) === "EADDRNOTAVAIL after 4", await tried("EADDRNOTAVAIL", 99));
  bench.is("helper: does not wait for another error", (await tried("EADDRINUSE", 2)) === "EADDRINUSE after 1", await tried("EADDRINUSE", 2));

  // Whether a port is closed, as cleanup judges it.
  const server = http.createServer();
  const held = await open(server);
  bench.is("helper: control, a port that listens is open", await listening(held));
  await new Promise((resolve) => server.close(resolve));
  bench.is("helper: control, a port nothing listens on is closed", !(await listening(held)));
  const { connect } = net;
  net.connect = () => {
    const socket = Object.assign(new EventEmitter(), { destroy: () => {}, setTimeout: () => {} });
    setImmediate(() => socket.emit("error", Object.assign(new Error("no port"), { code: "EADDRNOTAVAIL" })));
    return socket;
  };
  bench.is("helper: a port that could not be asked is not closed", await listening(held));
  net.connect = connect;

  // macOS 14's kernel is 23.
  const [older, newer] = ["22.6.0", "23.0.0"].map((release) => noWebKit({ platform: "darwin", release }));
  bench.is("helper: control, macOS 14 is new enough for WebKit's checks", !/macOS/.test(newer), newer);
  bench.is("helper: skips WebKit's checks on an older macOS, and says why", older === "these checks need macOS 14 or later", older);

  const fine = ["member@example.test", '{"email":"member@example.test"}', "app=signin&email=owner@example.test&redirect_url=/signin", "email=owner%40example.test&x=1", "Let's Plan Soccer", "Field 4 @ 7"];
  bench.is("helper: control, takes an invented address", fine.every((each) => !throws(() => inventedOnly([each]))), fine.filter((each) => throws(() => inventedOnly([each]))));
  const people = ["somebody@example.com", "somebody@test.example", "a@example.test,b@example.org", '{"email":"x@y.example"}', "somebody@example.com&.test", "email=somebody%40example.com", '{"email":"somebody\\u0040example.com"}', "somebody@example\u2028.com", "somebody@example.test\u2028.com", "somebody%2540example.com"];
  bench.is("helper: refuses an address that does not end in .test", people.every((each) => throws(() => inventedOnly([each]))), people.filter((each) => !throws(() => inventedOnly([each]))));

  const env = siteEnvOf(bench.run);
  bench.is("helper: control, finds no way out in the run's own environment", waysOut(env).length === 0, waysOut(env));
  const ways = [{ AWS_ENDPOINT_URL: "https://dynamodb.us-west-2.amazonaws.com" }, { AWS_ENDPOINT_URL: "" }, { AWS_ENDPOINT_URL_SSM: "https://ssm.us-west-2.amazonaws.com" }, { AWS_PROFILE: "some-profile" }, { AWS_ACCESS_KEY_ID: "another" }, { FOUNDRY_BACKEND_URL: "https://site.example.test" }, { HTTP_PROXY: "http://192.0.2.1:80" }, { SMTP_PARAMETERS: "/verify/smtp/" }, { INVITE_FROM: "The Lobby <lobby@example.test>" }, { GOOGLE_PARAMETERS: "/verify/google/" }, { WISH_PARAMETERS: "/verify/wish/" }];
  bench.is("helper: finds each way out it is given", ways.every((way) => waysOut({ ...env, ...way }).length > 0), ways.filter((way) => !waysOut({ ...env, ...way }).length).map((way) => Object.keys(way)));
  const spelled = [{ FOUNDRY_BACKEND_URL: "http://0177.0.0.1:80" }, { SOCCER_BACKEND_URL: "http://127.0.0.1:80/" }, { ACCESS_TEAM_DOMAIN: "http://127.1:80" }];
  bench.is("helper: finds an address that is not written the one way", spelled.every((way) => waysOut({ ...env, ...way }).length > 0), spelled.filter((way) => !waysOut({ ...env, ...way }).length));
  bench.is("helper: control, runs where no proxy is read", !throws(() => noProxy({ PATH: "/bin" }, [])));
  const proxied = [[{ NODE_USE_ENV_PROXY: "1" }, []], [{}, ["--use-env-proxy"]], [{ NODE_OPTIONS: "--use-env-proxy" }, []]];
  bench.is("helper: will not run where its requests would go to a proxy", proxied.every((each) => throws(() => noProxy(...each))));

  // A run's record is read only when it is that run's, and names its own
  // program and folder. The records are made beside the copy of the scripts.
  if (!bench.scripts.startsWith(bench.run.scratch)) throw new Error("the checks run on a copy of the scripts, in the run's scratch folder");
  const root = path.join(bench.scripts, "../../../..", ".verify");
  const made = (id, change) => {
    const record = { run: id, scratch: path.join(require("node:os").tmpdir(), `lobby-verify-${id}`) };
    const full = { ...record, site: { binary: path.join(record.scratch, "site") }, ...change };
    fs.mkdirSync(path.join(root, id), { recursive: true });
    fs.writeFileSync(path.join(root, id, "run.json"), JSON.stringify(full));
    const read = !throws(() => readRun(id));
    fs.rmSync(path.join(root, id), { recursive: true, force: true });
    return read;
  };
  bench.is("helper: control, reads a run's own record", made("20260101-000000-aaaa", {}));
  bench.is("helper: refuses a record that names another program", !made("20260101-000000-aaab", { site: { binary: "/bin/echo" } }));
  bench.is("helper: refuses a record that names another folder", !made("20260101-000000-aaac", { scratch: bench.work }));
  bench.is("helper: refuses a record of another run", !made("20260101-000000-aaad", { run: "20260101-000000-aaae" }));
  bench.is("helper: refuses a run id that is a path", !made("x/../20260101-000000-aaaf", {}));

  const paths = [["/", "/api/me"], ["/api/wish/shared", "/api/wish/shared"], ["/api/wish/shared", "/api/wish/shared/purchase"], ["/api/wish/", "/api/wish/lists?x=/"]];
  bench.is("helper: control, sends a cookie where its path covers the route", paths.every((each) => covers(...each)), paths.filter((each) => !covers(...each)));
  const not = [["/api/wish/shared", "/api/wish"], ["/api/wish/shared", "/api/wish/sharedx"], ["/api/wish/shared", "/?/api/wish/shared"]];
  bench.is("helper: sends no cookie anywhere else", not.every((each) => !covers(...each)), not.filter((each) => covers(...each)));

  // The check of a file of the evidence.
  fs.writeFileSync(path.join(bench.work, "a.log"), "one x\ntwo x\nthree y\n");
  const look = async (name, more) => (await inspect(bench.work, name, { match: [], count: null, last: [], missing: false, timeout: 300, ...more })).ok;
  bench.is("helper: control, finds lines in a file", (await look("a.log", { match: ["x"] })) && (await look("a.log", { match: ["x"], count: 2 })) && (await look("a.log", { match: ["z"], count: 0 })) && (await look("a.log", { match: [], last: ["three"] })) && (await look("no.log", { missing: true })));
  bench.is("helper: a file that is not there passes no check of its lines", !(await look("no.log", { match: ["x"], count: 0 })) && !(await look("no.log", { match: ["x"] })));
  bench.is("helper: a count that is not so does not pass", !(await look("a.log", { match: ["x"], count: 1 })) && !(await look("a.log", { match: ["x"], count: 3 })) && !(await look("a.log", { match: ["x"], count: 0 })));
  bench.is("helper: a last line that is another does not pass", !(await look("a.log", { match: [], last: ["two"] })));
  bench.is("helper: a file that is there is not missing", !(await look("a.log", { missing: true })));
  fs.writeFileSync(path.join(bench.work, "..", "outside.log"), "one\n");
  bench.is("helper: reads no file outside the evidence", !(await look("../outside.log", {})));
}

// ---- every page on a phone, and with larger text ----------------------------------

async function fit(bench) {
  const pictures = path.join(bench.work, "pictures");
  fs.mkdirSync(pictures);
  const [{ PAGES }, { TOOLS }] = await Promise.all(["pages.ts", "tools.ts"].map((name) => import(pathToFileURL(path.join(ROOT, "web/src", name)))));
  const backends = {};
  for (const name of ["soccer", "minecraft", "foundry"]) backends[name.toUpperCase()] = (await bench.standIn(`${name}-stand-in`, null)).url;
  const { edge, invite, enter, signedIn, callAs } = await siteFor(bench, backends);

  // Something for the pages to show. No wish has a Product link: the site would
  // ask that page for a picture.
  const session = await signedIn("owner@example.test", ...TOOLS.map((tool) => tool.id));
  invite("somebody.with.a.long.address@example.test", "soccer", "minecraft");
  // Two other devices, so Your devices has rows to list, with the longest name
  // a row can have, and offers to sign them all out.
  for (const browser of ["SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36", "Chrome/131.0.0.0 Mobile Safari/537.36"]) {
    await enter((await edge.signIn("signin", "owner@example.test")).token, { "User-Agent": `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) ${browser}` });
  }
  const call = callAs(session);
  const wish = { title: "A wish whose title is long enough to wrap on a phone", notes: "Any colour but orange", occasion: "Birthday", priority: "high", category: "Clothes", budget: "25-49", quantity: 3 };
  const save = (kind, name, id) =>
    call("PUT", "/api/wish/lists", { id: id.repeat(32), kind, name, notes: "Shoes are a 9", links: ["https://lists.example.test/registry"], revision: 0, wishes: [{ id: id.repeat(32), ...wish }] });
  await save("managed", "Grandma", "a");
  const own = await save("personal", "Owner", "b");
  const { share } = await call("POST", "/api/wish/share", { id: own.id, kind: own.kind, revision: own.revision, action: "enable", show_notes: true, show_list_notes: true });
  const remembered = await call("POST", "/api/soccer/me/teams", { team_ids: ["910101"] });
  await call("POST", "/api/foundry/server/start");
  let foundry = {};
  for (let i = 0; i < 3; i++) foundry = await call("GET", "/api/foundry/server");
  // Nobody connected and an idle stop ahead put Keep it on for an hour on the card.
  const idleStop = `${new Date(Date.now() + 50 * 60_000).toISOString().slice(0, 19)}Z`;
  for (const set of ["users/0", `idle-stop-at/${idleStop}`]) await ask(backends.FOUNDRY, "POST", `/cdn-cgi/stand-in/${set}`);
  // The owner's group has a published recap, and the owner writes it: a draft
  // that differs offers Publish beside Withdraw, and a text near its limit says
  // how much of it is left. On Lobby Admin the group has a long name, and a
  // Member in it who can't open Foundry yet.
  const members = ["owner@example.test", "somebody.with.a.long.address@example.test"];
  const group = await call("POST", "/api/lobby/recap", { revision: 0, name: "The company of the long and winding road to the frozen lake", members, writer: members[0], campaign: "The Test Campaign" });
  const card = {
    session: 11,
    played_on: "2026-12-12",
    last_decision: "You gave the brass key to the lamplighters instead of selling it to Master Vane.",
    objective: "Reach the Hollow Bell before the new moon and find out what the key opens.",
    open_question: "Who has been putting out the lanterns on the road north of Brindle?",
  };
  const written = await call("PUT", "/api/foundry/recap/draft", { revision: group.revision, draft: card });
  const published = await call("POST", "/api/foundry/recap/publish", { revision: written.revision });
  const objective = "Follow the map to the drowned chapel before the lamplighters get there. ".repeat(3).trim();
  const recap = await call("PUT", "/api/foundry/recap/draft", { revision: published.revision, draft: { ...card, session: 12, objective } });
  bench.is(
    "fit: control, the pages have something to show",
    share && remembered.teams?.length === 1 && foundry.state === "ready" && group.members?.length === 2 && group.campaign === "The Test Campaign" && recap.standing?.kind === "published" && recap.changed,
    { share: Boolean(share), remembered, foundry, group, recap },
  );

  // Where a page shows most of what it can. The not-found page has no address
  // of its own: the site answers any address without a page of its own with it.
  const routes = { "not-found": "/nope", soccer: "/soccer?team=910101&team=910301&team=910303&team=910305", "wish-shared": `/wish/shared#${share?.token}` };
  const visits = Object.entries(PAGES).map(([page, { path: at }]) => ({ page, at: at || routes[page], route: routes[page] || at }));
  const lost = visits.filter(({ route }) => !route).map(({ page }) => page);
  bench.is("fit: control, every page in pages.ts has an address to open", visits.length > 0 && !lost.length, `no address for ${lost}: give it one in fit() in checks.js`);

  // A Visitor and a Member each open every page, but the ones only the other
  // is shown. The mark is what a sign-out leaves for a minute, without which
  // the site does not serve the signed-out page. /admin takes its own token.
  const people = [
    { who: "Visitor", cookies: { site_signed_out: "1" }, not: ["checking", "devices"] },
    { who: "Member", cookies: { site_session: session, CF_Authorization: (await edge.signIn("admin", "adult@example.test")).token }, not: ["welcome", "signed-out"] },
  ].map(({ not, ...person }) => ({ ...person, visits: visits.filter(({ page, route }) => route && !not.includes(page)) }));

  const { cdp } = await launchBrowser(bench.work, path.join(bench.work, "browser.log"), ({ pid }) => bench.pids.push(pid));
  bench.closing.push(() => cdp.close());
  const seen = await look(cdp, edge.url, people, pictures);
  // What was measured was the page asked for, at the size asked for, in the
  // site's own letters, with every answer in. A Visitor is refused what a Tool asks for; a Member is not.
  const off = seen.filter(({ page, who, width, text, as, refused, waiting }) => as.page !== page || as.width !== width || as.text !== text || !as.letters || waiting.length || (who !== "Visitor" && refused.length));
  bench.is("fit: control, each page was opened as asked", seen.length > 0 && !off.length, off.map(({ page, who, size, as, refused, waiting }) => `${page} as a ${who} at ${size}: ${JSON.stringify(as)} ${[...refused, ...waiting.map((each) => `no answer yet: ${each}`)]}`));
  // The Landing page and the signed-out page open with the welcome's header, which has no limit.
  // A header that isn't drawn has no height to hold to one.
  const limitOf = ({ width, text, header }) => HEADERS[header?.kind]?.[width]?.[text];
  const unlimited = seen.filter((view) => WINDOWS.some(([width]) => width === view.width) && !["welcome", "signed-out"].includes(view.page) && !(limitOf(view) > 0 && view.header.height > 0));
  bench.is("fit: control, every other page shows a header with a limit", !unlimited.length, unlimited.map(({ page, who, size, header }) => `${page} as a ${who} at ${size}: ${header ? `${header.kind}, ${header.height} px` : "no header"}`));
  const lit = seen.filter(({ who }) => who === LIGHTS);
  const without = lit.filter(({ header }) => !["Pause lights", "Manage Lobby", "Your devices", "Sign out"].every((name) => header?.controls.includes(name)));
  bench.is("fit: control, The VIP Lobby's header was measured with Pause lights, Manage Lobby, Your devices and Sign out", lit.length === WINDOWS.length * TEXTS.length && !without.length, [`${lit.length} sizes`, ...without.map(({ size, header }) => `${size}: ${header?.controls}`)]);
  for (const view of seen) {
    const { at, who, size, faults, header } = view;
    bench.is(`fit: ${at} as a ${who} fits ${size}`, !faults.length, faults.join("; "));
    const limit = limitOf(view);
    if (limit) bench.is(`fit: the header on ${at} as a ${who} is at most ${limit} px tall at ${size}`, header.height <= limit, `it is ${header.height.toFixed(1)} px`);
  }
}

async function shift(bench) {
  const { PAGES } = await import(pathToFileURL(path.join(ROOT, "web/src/pages.ts")));
  const pages = Object.entries(PAGES).filter(([, spec]) => spec.memberFile);
  const soccer = await bench.standIn("soccer-stand-in", null);
  const { edge } = await siteFor(bench, { SOCCER: soccer.url });
  const { cdp } = await launchBrowser(bench.work, path.join(bench.work, "browser.log"), ({ pid }) => bench.pids.push(pid));
  bench.closing.push(() => cdp.close());

  const sizes = WINDOWS.flatMap(([width, height]) => TEXTS.map((text) => ({ width, height, text })));
  bench.is("shift: control, the catalog has pages with two openings", pages.length > 0);
  for (const [page, { path: route }] of pages) {
    const results = await Promise.all(sizes.map((size) => loadShift(cdp, edge.url, route, size)));
    const over = [];
    let complete = true;
    for (const [i, seen] of results.entries()) {
      const { width, height, text } = sizes[i];
      const label = `${route} at ${width} by ${height} with ${text} px text`;
      const statuses = seen.answers.map((answer) => answer.responseStatus);
      const valid = seen.valid && seen.page === page && seen.signIn === route && statuses.every((status) => status === 200 || status === 401);
      bench.is(`shift: control, ${label} painted before the answers, shift ${seen.total.toFixed(4)}`, valid, seen);
      if (!valid) complete = false;
      else if (seen.total >= 0.1) over.push(`${label}: ${seen.total.toFixed(4)}`);
    }
    if (complete) bench.is(`shift: ${route} stays below 0.1 for a Visitor`, !over.length, over.join("; "));
  }
}

// ---- Minecraft Admin while its answers are on their way ----------------------------

async function waiting(bench) {
  const minecraft = await bench.standIn("minecraft-stand-in", null);
  const { edge, signedIn: session, invite } = await siteFor(bench, { MINECRAFT: minecraft.url });
  const admin = await session("owner@example.test", "minecraft", "minecraft-admin");
  const player = await session("somebody@example.test", "minecraft");
  const turn = (name) => ask(minecraft.url, "POST", `/cdn-cgi/stand-in/${name}`);
  const { cdp } = await launchBrowser(bench.work, path.join(bench.work, "browser.log"), ({ pid }) => bench.pids.push(pid));
  bench.closing.push(() => cdp.close());

  // React starting alone doesn't prove a recovered screen can open Admin.
  const script = await ownScript(edge.url, "/minecraft/admin");
  await ask(edge.url, "POST", "/cdn-cgi/stand-in/" + spoil("refused", script, 2));
  const recovered = await chromeView(cdp, edge.url + "/minecraft/admin#goals", { cookies: { site_session: admin } });
  const ready = await watch(recovered, opened);
  await recovered.page.settle();
  const refusals = recovered.page.requests.filter((line) => line === "503 GET " + script).length;
  const focused = await recovered.read('document.activeElement.id === "goals" && !!document.querySelector("#panel-goals button")');
  bench.is("waiting: an admin bookmark works after two script refusals", ready.as && ready.loads === 1 && refusals === 2 && focused, { refusals, focused });
  await recovered.close();
  await ask(edge.url, "POST", "/cdn-cgi/stand-in/file-forwarded");

  const missingAdmin = await chromeView(cdp, edge.url + "/minecraft", {
    cookies: { site_session: admin },
    before: (page) => meet(page, "*/assets/Admin-*.js", (requestId) =>
      page.send("Fetch.fulfillRequest", { requestId, responseCode: 404, body: "" })),
  });
  const adminDownloads = () => missingAdmin.page.requests.filter((line) => line.includes(" GET /assets/Admin-")).length;
  const playable = await until(missingAdmin.page, 'document.querySelector(".mc-start")');
  bench.is("waiting: Worlds downloads no Admin script", playable && !adminDownloads());
  const [tab] = find(await missingAdmin.page.tree(), { role: "tab", name: "Admin" });
  if (tab) await missingAdmin.page.click(tab);
  const reload = await until(missingAdmin.page, 'document.querySelector("main").innerText.includes("Reload the page")');
  bench.is("waiting: a removed Admin script offers a reload after confirming the 404", reload && adminDownloads() === 2, adminDownloads());
  await missingAdmin.close();

  for (const [who, identity, expected] of [
    ["signed out", { role: "visitor" }, "Sign in to use Minecraft."],
    ["without access", { role: "member", email: "reader@example.test" }, "You don’t have access"],
    ["unreadable", null, "We couldn’t check your access."],
  ]) {
    const seen = await privateWorlds(cdp, edge.url, player, identity, expected);
    bench.is(`waiting: early Worlds stay private when identity is ${who}`, seen.waiting && seen.refused && seen.privateView, seen);
  }

  const retry = await retryAccess(cdp, edge.url, admin);
  bench.is("waiting: unreadable access keeps Retry focused and starts no management requests", retry.failed, retry);
  bench.is("waiting: Retry opens the bookmarked section after access is confirmed", retry.recovered, retry);

  const change = (...tools) => invite("owner@example.test", ...tools);
  const views = await switchViews(cdp, edge.url, admin, change);
  bench.is("waiting: control, Worlds opens with normal controls and no admin reads", views.worlds, views);
  bench.is("waiting: arrow keys move focus without opening Admin", views.manual, views);
  bench.is("waiting: the Admin tab loads all sections after confirmation", views.admin, views);
  bench.is("waiting: Back and Forward restore the view, section and draft", views.history, views);
  bench.is("waiting: revocation removes management and keeps the world controls", views.revoked, views);
  bench.is("waiting: a late player change cannot start a read after revocation", views.late, views);
  bench.is("waiting: returning after a grant starts with a fresh admin view", views.fresh, views);

  const late = await lateRestore(cdp, edge.url, admin, change);
  bench.is("waiting: an accepted restore after revocation stays silent and starts no read", late.held && late.cleared && late.before > 0 && late.before === late.after, late);

  const tabs = await panels(cdp, edge.url, admin);
  bench.is("waiting: Goals alone is visible after selection", tabs.visible.join() === "panel-goals", tabs);
  bench.is("waiting: Goals is marked selected", tabs.selected === "tab-goals", tabs);
  bench.is("waiting: the address follows the tab", tabs.hash === "#goals", tabs);
  bench.is("waiting: Back returns to Goals after using Back to sections", tabs.shared && tabs.restored, tabs);
  bench.is("waiting: a direct visit focuses the player field once loaded", tabs.direct, tabs);
  bench.is("waiting: the add-player link opens Players and focuses the field", tabs.adding, tabs);
  bench.is("waiting: a player draft survives a tab change", tabs.draft === "DraftPlayer", tabs);

  const held = async (what, seen) => {
    bench.is(`waiting: control, ${what} while the page was open`, seen.every((each) => each.waited), seen);
    for (const { size, stay, moved } of seen) bench.is(`waiting: what is in use stays put as ${what}, ${size}`, stay, `it moved ${moved} px`);
  };
  const field = 'document.getElementById("add-player")';
  const heading = (id) => `document.getElementById("${id}")`;
  const goals = '[...document.querySelectorAll(".mcg-admin button")].length === 2 && document.querySelector(".mca-grid [role=switch]")';
  await turn("slow?ms=2000&path=/mods");
  const first = await stays(cdp, edge.url, admin, { route: "/minecraft/admin#players", use: field, then: goals });
  await held("the mods and the goals arrive", first);
  for (const { size, isolated } of first) bench.is(`waiting: Players alone is visible before mods arrive, ${size}`, isolated, size);
  await held("the mods arrive after a scroll from the address's section", await stays(cdp, edge.url, admin, { route: "/minecraft/admin#players", use: heading("players"), wheel: -120, then: goals }));
  await turn("slow?ms=2000&path=/server/operators");
  await held("the operators arrive after the players", await stays(cdp, edge.url, admin, { route: "/minecraft/admin#backups", use: heading("backups"), then: 'document.querySelector("section[aria-labelledby=players] .mcx-item") && document.querySelector("section[aria-labelledby=operators] select")' }));
  await turn("mods-down");
  await turn("operators-down");
  await turn("slow?ms=2000&path=/server/operators");
  await held("two reads fail", await stays(cdp, edge.url, admin, { route: "/minecraft/admin#players", use: heading("players"), then: 'document.getElementById("retry-failed")' }));
  for (const name of ["mods-up", "operators-up", "slow-off"]) await turn(name);

  const footer = `document.querySelector('footer a[href="/privacy"]')`;
  await turn("slow?ms=2000&path=/mods");
  await held("the mods arrive above the footer", await stays(cdp, edge.url, admin, { route: "/minecraft/admin#mods", use: footer, then: 'document.querySelector(".mca-grid [role=switch]")' }));
  await turn("slow?ms=2000&path=/server/allowlist");
  await held("the player list arrives above the footer", await stays(cdp, edge.url, admin, { route: "/minecraft/admin#players", use: footer, then: field }));
  await turn("slow-off");
  await held(
    "a mod's summary folds",
    await stays(cdp, edge.url, admin, {
      route: "/minecraft/admin#mod-survival.fawe",
      hold: holdSummary,
      use: 'document.getElementById("mod-survival.fawe")',
      then: 'document.querySelector(".mca-mod-summary[data-long]")',
    }),
  );
  await held(
    "a World's goal arrives",
    await stays(cdp, edge.url, admin, {
      route: "/minecraft/admin#goals",
      hold: holdGoal,
      use: 'document.querySelector(".mcg-admin + .mcg-admin .mcg-summary button")',
      wheel: -20,
      then: 'document.querySelectorAll(".mcg-admin .mcg-summary button").length === 2',
    }),
  );

  const granted = await shown(cdp, edge.url, admin);
  bench.is("waiting: control, a Member with the grant has the sections before the mods", granted.sections && granted.adminReads > 0, granted);
  const refused = await shown(cdp, edge.url, player);
  bench.is("waiting: a Member without the grant is never shown a section", !refused.sections && refused.says.includes("You don’t have access to Minecraft Admin."), refused);
  bench.is("waiting: a player following an admin bookmark makes no admin request", refused.adminReads === 0, refused);

  // Each page has a Sign-in session of its own, which ends while it is open.
  const mine = () => session("owner@example.test", "minecraft", "minecraft-admin");
  const away = (of) => ({ turn, signOut: () => ask(edge.url, "POST", "/signout", { headers: { Cookie: `site_session=${of}` } }) });
  const starting = await session("starter@example.test", "minecraft");
  const signedOut = await lateWorld(cdp, edge.url, starting, { next: admin, action: "start", revoke: away(starting).signOut });
  bench.is("waiting: a late Start sign-out leaves the next Member's worlds alone", signedOut.status === 401 && signedOut.ready && signedOut.kept, signedOut);
  const stopping = await session("stopper@example.test", "minecraft");
  const denied = await lateWorld(cdp, edge.url, stopping, { next: admin, action: "stop", revoke: () => invite("stopper@example.test") });
  bench.is("waiting: a late Stop denial leaves the next Member's worlds alone", denied.status === 403 && denied.ready && denied.kept, denied);

  for (const [how, bySwitch] of [["a return", false], ["a switch", true]]) {
    const first = await mine();
    const again = await returned(cdp, edge.url, first, { ...away(first), signIn: mine, bySwitch });
    bench.is(`waiting: control, ${how} after a sign-out asks the Member to sign in`, again.asked, again);
    bench.is(`waiting: a Member who signed in again after ${how} has the mods before an older read of them answers`, again.listed && again.reads === 1, again);
  }

  // A Worlds tab polling /server would finish the stand-in's restore
  // before the next tab can ask for its result.
  const { browserContextIds } = await cdp.send("Target.getBrowserContexts");
  for (const browserContextId of browserContextIds) await cdp.send("Target.disposeBrowserContext", { browserContextId });
  const copies = await keptCopies(cdp, edge.url, await mine(), (route, body) => ask(minecraft.url, "POST", route, body && json(body)));
  const line = "This copy can be released once Creative has a newer backup.";
  bench.is("waiting: only a kept copy with a newer backup has Release, and another says what it waits for", copies.offered.length === 3 && copies.offered.slice(0, 2).every((each) => each.startsWith("Release")) && copies.offered[2] === line, copies);
  bench.is("waiting: the kept copies and their question fit 320 by 640 with 32 px text", copies.question.includes("The Owner can bring it back for 14 days.") && copies.width === 320, copies);
  bench.is("waiting: Escape releases no kept copy, and Release has focus again", copies.kept.focus.startsWith("Release") && copies.kept.sent === 0, copies);
  bench.is("waiting: a refused kept copy stays, and its row says why with focus", copies.refused.focus.includes("is being restored from this copy") && copies.refused.rows.length === 3, copies);
  bench.is("waiting: a released kept copy leaves its list, and the result has focus", copies.released.focus.startsWith("Released Survival’s copy from Oct 12") && copies.released.rows.length === 2 && copies.released.sent === 2, copies);
  await ask(minecraft.url, "POST", "/server/restore", json({ world: "survival", archive: "20261016T031500Z.tar.gz" }));
  const add = (name) => ask(minecraft.url, "POST", "/server/allowlist", json({ operation: "add", edition: "java", name }));
  // So that /api/me takes long enough for the lists to answer before it.
  const slowSite = () => ask(edge.url, "POST", "/cdn-cgi/stand-in/limit?at=50&hold=300");
  const last = await mine();
  const gone = await left(cdp, edge.url, last, { ...away(last), add, slowSite });
  bench.is("waiting: control, the lists answer before /api/me, and the restore check after it", gone.lists && gone.early && gone.asks, gone);
  bench.is("waiting: losing access cancels the outstanding restore check", gone.cancelled, gone);
  bench.is("waiting: no list from before a sign-out is drawn while /api/me is on its way", gone.asks && !gone.drawn, gone);
  bench.is("waiting: a restore's result is not said once access has ended", gone.asks && !gone.said.length, gone);

  await ask(edge.url, "POST", "/cdn-cgi/stand-in/limit-off");
  await turn("slow?ms=2000&path=/server/restore&world=survival");
  await held(
    "a World's restore receipt arrives",
    await stays(cdp, edge.url, await mine(), {
      route: "/minecraft/admin#backups",
      use: 'document.querySelector("#panel-backups .mcx-world + .mcx-world .mcx-toggle")',
      then: 'document.getElementById("panel-backups").innerText.includes("Restored")',
    }),
  );
  await turn("slow-off");
}

// ---- Lobby Admin while the recap's answers are slow, lost or refused ----------------

async function recap(bench) {
  const backend = await bench.standIn("foundry-stand-in", null);
  const { edge, signedIn, invite, callAs } = await siteFor(bench, { FOUNDRY: backend.url });
  const owner = await signedIn("owner@example.test", "foundry", "lobby-admin");
  const who = "somebody.with.a.long.address@example.test";
  const writer = callAs(await signedIn(who, "foundry"));
  await callAs(owner)("POST", "/api/lobby/recap", { revision: 0, name: "The Lantern Company", members: [who], writer: who });
  const draft = { session: 3, played_on: "2026-12-12", last_decision: "The lamplighters kept the tower key.", objective: "Cross the frozen lake before dawn.", open_question: "Who rang the drowned bell?" };
  const { revision } = await writer("PUT", "/api/foundry/recap/draft", { revision: 1, draft });
  await writer("POST", "/api/foundry/recap/publish", { revision });
  const { cdp } = await launchBrowser(bench.work, path.join(bench.work, "browser.log"), ({ pid }) => bench.pids.push(pid));
  bench.closing.push(() => cdp.close());

  const seen = await answered(cdp, edge.url, owner);
  bench.is("recap: control, the card and the writer's row show the group, with a card published", seen.there, seen);
  bench.is("recap: control, every press found its control", !seen.missed.length, seen);
  bench.is("recap: the card waits while a grant is on its way", seen.cardWaited, seen);
  bench.is("recap: the group is read again after a grant", seen.readsAfterGrant === 1, seen);
  bench.is("recap: the list waits while the card saves", seen.listWaited && seen.saved, seen);
  bench.is("recap: a lost save is said only with what the site has", !seen.early && seen.lost && seen.name === "The Lantern Guild", seen);
  bench.is("recap: a lost save that nothing can be read after says to check again", seen.unread, seen);
  bench.is("recap: Remove and the Foundry tick ask conditionally when the group can't be read", seen.remove && seen.take, seen);
  bench.is("recap: Check again says what the site has after a lost save", seen.again, seen);
  bench.is("recap: the card and its questions fit 320 by 640 with 32 px text", seen.stands.every((each) => each?.width === 320), seen);
  bench.is("recap: the card's controls and every answer are at least 2.75rem tall", seen.stands.every((each) => each && !each.low.length), seen);
  bench.is("recap: Add Member is the one custard control", seen.stands.every((each) => each?.custard.join() === "Add Member"), seen);

  const admin = "host@example.test";
  const session = await signedIn(admin, "foundry-admin");
  const shared = await sharedDraft(cdp, edge.url, session, async () => {
    const { revision } = await writer("GET", "/api/foundry/recap/draft");
    await writer("PUT", "/api/foundry/recap/draft", { revision, draft: { ...draft, open_question: "Who took the key?" } });
  }, () => invite(admin, "foundry"));
  bench.is("recap: control, a Foundry Admin outside the group sees the roster and shared draft", shared.opened, shared);
  bench.is("recap: the writer's save and the admin's unsaved words survive a conflict", shared.conflict, shared);
  bench.is("recap: a group failure leaves joining, Start and the draft alone", shared.isolated, shared);
  bench.is("recap: a late group answer cannot restore the roster after admin access ends", shared.dropped, shared);
}

// ---- Lobby Admin's Member rows on a phone, once Change access opens them --------------

// Rows load closed, so fit() measures none open. No one row offers every
// control: Sign out everywhere needs a Member signed in on a device, and Copy
// invite one who is not. Both hold all that the page offers, so each row also
// has its longest summary and the lines under its boxes.
async function rows(bench) {
  const { edge, signedIn, invite } = await siteFor(bench);
  const owner = await signedIn("owner@example.test", "lobby-admin");
  const [here, away] = ["somebody.with.a.long.address@example.test", "somebody.else.with.a.long.address@example.test"];
  const grants = ["soccer", "wish", "foundry-admin", "minecraft-admin"];
  await signedIn(here, ...grants);
  invite(away, ...grants);
  const { cdp } = await launchBrowser(bench.work, path.join(bench.work, "browser.log"), ({ pid }) => bench.pids.push(pid));
  bench.closing.push(() => cdp.close());

  const sizes = WINDOWS.flatMap(([width, height]) => TEXTS.map((text) => ({ width, height, text })));
  const seen = await Promise.all(sizes.map((size) => openRows(cdp, edge.url, owner, [here, away], size)));
  const closed = ["Change access for"];
  const boxes = ["Foundry", "Let’s Plan Soccer", "Minecraft", "Wish Lists", "Foundry Admin", "Minecraft Admin"];
  const every = [
    [...closed, ...boxes, "Sign out everywhere for", "Remove"],
    [...closed, ...boxes, "Copy invite for", "Remove"],
  ];
  const off = seen.filter((each) => !each.drawn || !isDeepStrictEqual(each.closed, [closed, closed]) || !isDeepStrictEqual(each.open, every));
  bench.is("rows: control, Change access opens each row to every control it offers", !off.length, off);
  for (const { size, fits, width } of seen) bench.is(`rows: an open row fits ${size}`, fits, `the page is ${width} px wide`);
  const low = seen.filter((each) => each.low.length).map((each) => `${each.size}: ${each.low}`);
  bench.is("rows: an open row's controls are at least 2.75rem tall", !low.length, low.join("; "));
}

// The status card's "Keep it on for an hour", and its route as the page
// reaches it, through the Access stand-in. A section of its own, so a broken
// keep-on guard runs only these checks.
async function keepon(bench) {
  const backend = await bench.standIn("foundry-stand-in", null);
  const { edge, signedIn, invite, callAs } = await siteFor(bench, { FOUNDRY: backend.url });
  const host = "host@example.test";
  const session = await signedIn(host, "foundry", "foundry-admin");
  const { cdp } = await launchBrowser(bench.work, path.join(bench.work, "browser.log"), ({ pid }) => bench.pids.push(pid));
  bench.closing.push(() => cdp.close());
  const loss = "You can no longer start or stop Foundry.";
  const route = "/api/foundry/server/keep-on";
  const name = "Keep it on for an hour";
  const stand = (set) => ask(backend.url, "POST", `/cdn-cgi/stand-in/${set}`);
  const idleIn = (minutes) => stand(`idle-stop-at/${new Date(Date.now() + minutes * 60_000).toISOString().slice(0, 19)}Z`);
  const logged = (line) => backend.read().split(line).length - 1;
  const keepOns = () => logged('"path":"/server/keep-on"');
  const reads = () => logged(`"path":"/admin/server","member":"${host}"`);
  const post = async (who, { path = route, from = "same-origin", body } = {}) => {
    const headers = { "Sec-Fetch-Site": from, ...(who && { Cookie: `site_session=${who}` }), ...(body && { "Content-Type": "application/json" }) };
    const res = await ask(edge.url, "POST", path, { headers, body });
    const value = parsed(res.body);
    return { status: res.status, code: value.code, value, saw: `${res.status} ${res.body.slice(0, 120)}` };
  };

  // The second status check after a start finds the host ready.
  const status = () => callAs(session)("GET", "/api/foundry/admin/server");
  await callAs(session)("POST", "/api/foundry/server/start");
  await status();
  const on = await status();
  bench.is("keepon: control, the admin's host is on", on.state === "ready", on.state);
  await stand("users/0");
  await idleIn(20);
  const member = await signedIn("player@example.test", "foundry");
  const unsent = keepOns();
  const byPlayer = await post(member);
  bench.is("keepon: a player's keep-on is refused before the backend", byPlayer.status === 403 && byPlayer.code === "no_access" && keepOns() === unsent, byPlayer.saw);
  const byVisitor = await post();
  bench.is("keepon: a Visitor's keep-on is refused before the backend", byVisitor.status === 401 && byVisitor.code === "signed_out" && keepOns() === unsent, byVisitor.saw);
  const crossSite = await post(session, { from: "cross-site" });
  bench.is("keepon: a cross-site keep-on is refused before the backend", crossSite.status === 403 && crossSite.code === "cross_site" && keepOns() === unsent, crossSite.saw);
  const answered = await post(session);
  bench.is("keepon: a keep-on names the admin to the backend, and answers with the new idle stop and no last run",
    answered.status === 200 && Boolean(answered.value.idle_stop_at) && !Object.hasOwn(answered.value, "last_run") &&
    logged(`"path":"/server/keep-on","member":"${host}"`) === 1, answered.saw);
  const started = await post(session, { path: "/api/foundry/server/start" });
  bench.is("keepon: a start's answer has no idle stop",
    started.status === 200 && started.value.state === "ready" && !Object.hasOwn(started.value, "idle_stop_at"), started.saw);

  await idleIn(20);
  const card = await chromeView(cdp, edge.url + "/foundry", {
    cookies: { site_session: session },
    early: `
      const send = window.fetch;
      window.fetch = async (url, init) => {
        const res = await send(url, init);
        if (window.holdKeepOn && url === "${route}") await new Promise((done) => (window.release = done));
        return res;
      };
      window.kept = 0;
      new MutationObserver((changes) => {
        for (const { target } of changes) {
          const el = target.nodeType === 3 ? target.parentElement : target;
          if (el?.matches?.('[role=status]') && el.textContent.includes("stays on until")) window.kept++;
        }
      }).observe(document, { childList: true, characterData: true, subtree: true });
    `,
  });
  const read = async () => (await card.page.settle()).snapshot;
  const press = async (label) => {
    await card.press(label);
    return read();
  };
  const button = (s, label) => s.split("\n").find((line) => line.includes(`button "${label}"`)) || "";
  const time = (s) => /Stops by itself around (.+?) if nobody joins/.exec(s)?.[1];
  const onState = () => card.read('document.activeElement.classList.contains("fd-state")');

  const first = await read();
  bench.is("keepon: Keep it on is offered beside the idle stop's line, never in custard",
    button(first, name) && time(first) && await card.read('[...document.querySelectorAll("main .tactile")].map(el => el.textContent).join() === "Open Foundry"'));
  await card.read("window.holdKeepOn = true");
  const [sent, checked, stops] = [keepOns(), reads(), logged('"path":"/server/stop"')];
  const asking = await press(name);
  await card.press("Stop Foundry");
  await card.press("Check again");
  await card.press("Asking…");
  const still = await read();
  bench.is("keepon: a keep-on reads Asking… and holds every other press on the card",
    ["Asking…", "Stop Foundry", "Check again"].every((label) => button(asking, label).includes("[disabled]")) &&
    button(still, "Asking…") && !still.includes("Nobody is, stop") &&
    keepOns() === sent + 1 && reads() === checked && logged('"path":"/server/stop"') === stops);
  await until(card.page, "window.release");
  await card.read("window.holdKeepOn = false; window.release?.()");
  const done = await read();
  bench.is("keepon: a keep-on that worked is said once, with the line's new time, and focus stays",
    time(done) && time(done) !== time(first) && done.includes(`status: Foundry stays on until around ${time(done)} if nobody joins.`) &&
    await card.read("window.kept") === 1 && button(done, name).includes("[focused]"), `${time(first)} then ${time(done)}, ${button(done, name)}`);

  // The check after a refusal finds another time than the card showed.
  await stand("keep-on/refuse");
  await idleIn(40);
  const [sentThen, checkedThen] = [keepOns(), reads()];
  const refused = await press(name);
  const notice = `That didn’t work. Foundry still stops by itself around ${time(refused)}.`;
  bench.is("keepon: a refused keep-on checks once and says it didn't work, with that check's time",
    time(refused) && time(refused) !== time(done) && refused.includes(`paragraph: ${notice}`) && refused.includes(`status: ${notice}`) &&
    !refused.includes("stays on until") && keepOns() === sentThen + 1 && reads() === checkedThen + 1 && button(refused, name).includes("[focused]"));
  const next = await press("Check again");
  bench.is("keepon: the next answer clears the keep-on notice", time(next) && !next.includes("paragraph: That didn’t work"));

  await stand("users/1");
  const checkedLast = reads();
  const gone = await press(name);
  bench.is("keepon: a failed keep-on says nothing more once the line has gone",
    gone.includes('button "Stop Foundry"') && !time(gone) && !button(gone, name) && !gone.includes("That didn’t work") &&
    !gone.includes("stays on until") && reads() === checkedLast + 1 && await onState());

  await stand("users/0");
  await stand("idle-stop-at/none");
  await stand("keep-on/contract");
  const bare = await press("Check again");
  bench.is("keepon: Keep it on shows only beside the idle stop's line",
    bare.includes('button "Stop Foundry"') && !time(bare) && !button(bare, name));

  await idleIn(0.15);
  const showing = await press("Check again");
  await card.read('document.querySelector(".fd-keep-button")?.focus()');
  await until(card.page, '!document.querySelector(".fd-keep-button")');
  const over = await read();
  bench.is("keepon: the line's time passing takes Keep it on away and puts focus on the state",
    button(showing, name) && !button(over, name) && !time(over) && await onState());

  // The answer is held past the line's time.
  const due = Date.now() + 6000;
  await idleIn(0.1);
  await press("Check again");
  await card.read("window.holdKeepOn = true; window.release = null");
  await card.press(name);
  await sleep(Math.max(0, due + 1500 - Date.now()));
  const outlasting = await read();
  await until(card.page, "window.release");
  await card.read("window.holdKeepOn = false; window.release()");
  const landed = await read();
  bench.is("keepon: a keep-on on its way outlasts the line's time, and focus stays",
    button(outlasting, "Asking…") && time(landed) && button(landed, name).includes("[focused]"), button(landed, name));

  // Safari leaves focus where it was on a click, here in the stop question.
  const asked = await press("Stop Foundry");
  const unpressed = keepOns();
  await card.read('document.querySelector(".fd-keep-button").click()');
  const replaced = await read();
  bench.is("keepon: a press that takes the stop question away puts its focus on the state",
    asked.includes("Nobody is, stop") && !replaced.includes("Nobody is, stop") && keepOns() === unpressed + 1 && await onState());

  await idleIn(20);
  await press("Check again");
  invite(host, "foundry");
  const unlogged = keepOns();
  const lost = await press(name);
  bench.is("keepon: a keep-on refused for admin access leaves the card without admin controls and says so",
    card.page.requests.includes(`403 POST ${route}`) && lost.includes('link "Open Foundry"') && !button(lost, name) &&
    !button(lost, "Stop Foundry") && !time(lost) && !lost.includes("Group settings") && lost.includes("paragraph: " + loss) &&
    lost.includes("status: " + loss) && keepOns() === unlogged, card.page.requests.filter((line) => line.includes("keep-on")).join(", "));
  await card.close();

  invite(host, "foundry", "foundry-admin");
  const stopped = await post(session, { path: "/api/foundry/server/stop", body: JSON.stringify({ nobody_playing: true }) });
  bench.is("keepon: a stop's answer has no idle stop",
    stopped.status === 202 && stopped.value.state === "stopping" && !Object.hasOwn(stopped.value, "idle_stop_at"), stopped.saw);
}

// The status card can lose admin access between any two requests. Use
// real grant changes. Count what the live region says, including repeats.
async function controls(bench) {
  const backend = await bench.standIn("foundry-stand-in", null);
  const { edge, signedIn, invite, callAs } = await siteFor(bench, { FOUNDRY: backend.url });
  const host = "host@example.test";
  const session = await signedIn(host, "foundry", "foundry-admin");
  for (const set of ["last-run/2026-10-14T01:02:00Z/2026-10-14T05:41:00Z/idle", "last-run-leak/true"]) {
    await ask(backend.url, "POST", `/cdn-cgi/stand-in/${set}`);
  }
  const { cdp } = await launchBrowser(bench.work, path.join(bench.work, "browser.log"), ({ pid }) => bench.pids.push(pid));
  bench.closing.push(() => cdp.close());
  const loss = "You can no longer start or stop Foundry.";
  const view = await chromeView(cdp, edge.url + "/foundry", {
    cookies: { site_session: session },
    early: `
      // The stand-in doesn't fail a stop or report an offline agent.
      // Change only those answers, and only when the check asks for it.
      const send = window.fetch;
      window.fetch = async (url, init) => {
        if (window.offline && url === "/api/foundry/server/stop") {
          return Response.json({ code: "agent_offline" }, { status: 409 });
        }
        const res = await send(url, init);
        if (!window.failedStop || url !== "/api/foundry/admin/server" || !res.ok) return res;
        const body = await res.json();
        body.checks.stop = "failed";
        return Response.json(body);
      };
      window.losses = 0;
      new MutationObserver((changes) => {
        for (const { target } of changes) {
          const el = target.nodeType === 3 ? target.parentElement : target;
          if (el?.matches?.('[role=status]') && el.textContent.includes(${JSON.stringify(loss)})) window.losses++;
        }
      }).observe(document, { childList: true, characterData: true, subtree: true });
    `,
  });
  const { page } = view;
  const read = async () => (await page.settle()).snapshot;
  const press = async (name) => {
    await view.press(name);
    return read();
  };
  const back = async () => {
    // This isolated context stays visible behind another window. The
    // recipe drives a real tab return in the main browser.
    await page.read('void document.dispatchEvent(new Event("visibilitychange"))');
    return read();
  };
  const restore = async () => {
    invite(host, "foundry", "foundry-admin");
    return back();
  };
  const player = (s) => s.includes('link "Open Foundry"') && s.includes("Foundry stops by itself after an hour") &&
    !/button "(Start Foundry|Stop Foundry|Nobody is, stop|Keep it on for an hour)"|On since|Stops by itself around|Last on|Last started|It stopped by itself|It was stopped from|Foundry reports|Group settings|Write the recap/.test(s);
  const lost = async (s, count) => player(s) && s.includes("paragraph: " + loss) &&
    s.includes("status: " + loss) && await view.read("window.losses") === count;
  const has = (name) => page.requests.includes(name);
  const initial = await read();
  bench.is("controls: control, the admin can start and join on Foundry", initial.includes('button "Start Foundry"') &&
    initial.includes('link "Open Foundry"') && initial.includes("Group settings") && initial.includes("Write the recap") && has("200 GET /api/foundry/admin/server"));
  bench.is("controls: a stopped card tells an admin about the last run, and announces only the status",
    initial.includes("paragraph: Last on ") && initial.includes("paragraph: It stopped by itself after an hour with nobody in it.") &&
    initial.includes("status: Foundry is stopped.") && !/status: .*(Last on|It stopped)/.test(initial));
  await page.become({ width: 320, height: 568 });
  const label = await view.read(`document.fonts.ready.then(() => {
    const range = document.createRange();
    range.selectNodeContents(document.querySelector(".fd-start"));
    const { top, bottom } = range.getBoundingClientRect();
    return { top, bottom, height: innerHeight, width: document.documentElement.scrollWidth };
  })`);
  bench.is("controls: Start Foundry fits the first screen with the last run at 320 by 568",
    label?.height === 568 && label.width === 320 && label.top >= 0 && label.bottom <= label.height, label);
  await page.send("Emulation.clearDeviceMetricsOverride");
  const given = parsed((await ask(backend.url, "GET", "/server")).body);
  const passed = await callAs(session)("GET", "/api/foundry/server");
  bench.is("controls: the site takes the last run out of the player status",
    given.last_run?.stopped_by === "idle" && passed.state === "stopped" && !Object.hasOwn(passed, "last_run"),
    { sent: Object.hasOwn(given, "last_run"), received: Object.hasOwn(passed, "last_run"), state: passed.state });

  invite(host, "foundry");
  const start = await press("Start Foundry");
  bench.is("controls: refusing Start keeps the player card and announces the loss once",
    has("403 POST /api/foundry/server/start") && has("200 GET /api/foundry/server") && await lost(start, 1));
  const checked = await press("Check again");
  bench.is("controls: the next answer clears the loss", player(checked) && !checked.includes(loss) && await view.read("window.losses") === 1);

  await restore();
  const starting = await press("Start Foundry");
  await press("Check again");
  await ask(backend.url, "POST", "/cdn-cgi/stand-in/users/2");
  const ready = await press("Check again");
  bench.is("controls: starting leads to joining and a quiet Stop", starting.includes("status: Foundry is starting.") &&
    ready.includes('button "Stop Foundry"') && ready.includes("On since") && ready.includes('button "Copy message"') &&
    await view.read('[...document.querySelectorAll("main .tactile")].map(el => el.textContent).join() === "Open Foundry"'));
  for (const how of ["Keep it running", "Escape"]) {
    const question = await press("Stop Foundry");
    if (how === "Escape") await page.press("Escape");
    else await view.press(how);
    const kept = await read();
    bench.is(`controls: ${how} returns focus and sends no stop`, question.includes("Foundry reports 2 connected.") &&
      kept.includes('button "Stop Foundry" [focused]') && !page.requests.some((s) => s.includes("POST /api/foundry/server/stop")));
  }

  await view.read("window.offline = true");
  await press("Stop Foundry");
  const refused = await press("Nobody is, stop");
  bench.is("controls: a refused stop returns focus while Stop is still offered",
    refused.includes("couldn’t take a stop a moment ago") && refused.includes('button "Stop Foundry" [focused]'));
  await view.read("window.offline = false; window.failedStop = true");
  const failed = await press("Check again");
  bench.is("controls: a failed stop has its own title and announcement",
    (await page.state()).title === "Stop failed · Foundry · The Lobby" &&
    failed.includes("status: Foundry’s stop failed. Press Stop Foundry to try again."));
  await press("Stop Foundry");
  invite(host, "foundry");
  const returned = await back();
  bench.is("controls: tab return clears the question and admin details", await lost(returned, 2) && returned.includes('button "Copy message"'));
  await view.read("window.failedStop = false");
  const regained = await restore();
  bench.is("controls: the next automatic answer clears the loss from the live region",
    regained.includes('button "Stop Foundry"') && !regained.includes(loss));
  invite(host, "foundry");
  const status = await press("Check again");
  bench.is("controls: a refused status switches to player reads", has("403 GET /api/foundry/admin/server") && await lost(status, 3));
  await restore();
  await press("Stop Foundry");
  invite(host, "foundry");
  const stop = await press("Nobody is, stop");
  bench.is("controls: refusing Stop keeps joining and closes the question", has("403 POST /api/foundry/server/stop") && await lost(stop, 4));

  // A failed identity check hides the writer's form without abandoning it.
  const owner = await signedIn("owner@example.test", "lobby-admin");
  await callAs(owner)("POST", "/api/lobby/recap", { revision: 0, name: "Lantern Road", members: [host], writer: host });
  await restore();
  const turn = (name) => ask(edge.url, "POST", `/cdn-cgi/stand-in/${name}`);
  const guarded = () => view.read('!window.dispatchEvent(new Event("beforeunload", { cancelable: true }))');
  const words = "Who drew the map?";
  const [field] = find(await page.tree(), { role: "textbox", name: "Open question" });
  await turn("draft-page?status=502");
  if (field) await page.fill(field, words);
  bench.is("controls: control, a failed draft save keeps the writer's words",
    field && await until(page, 'document.body.textContent.includes("Your words are still here.")') && await guarded());
  await turn("draft-forwarded");
  await turn("me-page?status=502");
  const unknown = await back();
  bench.is("controls: unknown identity hides the editor and guards the unsaved draft",
    player(unknown) && await guarded());
  await turn("me-forwarded");
  const recovered = await back();
  const saved = await press("Try again");
  bench.is("controls: the same writer can save the original words after an inconclusive check",
    recovered.includes(words) && saved.includes("Draft saved.") && !(await guarded()) &&
    (await callAs(session)("GET", "/api/foundry/recap/draft")).draft?.open_question === words);

  await turn("me-page?status=502");
  await page.reload();
  const first = await read();
  await turn("me-forwarded");
  const identified = await back();
  bench.is("controls: a new editor waits for a confirmed identity",
    player(first) && identified.includes(words));
  invite(host, "foundry");
  const writer = await back();
  bench.is("controls: the named writer keeps the editor without admin access",
    identified.includes("Group settings") && writer.includes(words) && writer.includes("Write the recap") &&
    writer.includes('link "Open Foundry"') && !writer.includes("Group settings") && !writer.includes('button "Stop Foundry"'));
  await view.close();
}

// ---- a first view, with nothing kept anywhere, and a refused file ------------------

// The local five-slot budget reserves half the site's ten slots for others.
// The first answer in each slot includes startup. The second case leaves
// this page only two of the five slots.
const LAMBDA = "hold=400&warm=20&jitter=20";
const AT_A_TIME = 5;
const LIMITS = [
  ["with five requests at a time", `limit?at=${AT_A_TIME}&${LAMBDA}`],
  ["while others hold three of the five", `limit?at=2&${LAMBDA}`],
];

// lanes does each job behind an Access stand-in that no other job is behind,
// since a limit counts everybody's requests. The first is always behind the
// site's own, whose sign-in the site takes. Jobs that mostly wait can be done
// more at a time.
async function lanes(bench, { edge, originFile, secrets, list }, jobs, abreast = 5) {
  const edges = [edge];
  while (edges.length < abreast) edges.push(await edgeFor(bench, originFile, secrets, list));
  const left = [...jobs];
  await Promise.all(
    edges.map(async ({ url }) => {
      while (left.length) await left.shift()(url, (name) => ask(url, "POST", `/cdn-cgi/stand-in/${name}`));
    }),
  );
  return edges;
}

// Limits the requests of a view that is yet to open. The page before it in its
// lane is closed, but may ask for a last file or two, and would take a place.
async function limitNext(turn, limit) {
  await sleep(500);
  await turn(limit);
}

const seenAs = ({ page, started, styled, says, loads, ms }) => `${page || "no page"} ${styled ? "with" : "without"} its styles, ${started ? "taken over" : "not taken over"} by React${says ? `, says "${says}"` : ""}, after ${ms} ms and ${loads} loads`;

// A file check can pass while a calendar, live line or whole list is
// missing. Give every page a separate first view with its own five slots.
async function reads(bench) {
  const [{ PAGES }, { TOOLS }] = await Promise.all(["pages.ts", "tools.ts"].map((name) => import(pathToFileURL(path.join(ROOT, "web/src", name)))));
  const backends = {};
  for (const name of ["soccer", "minecraft", "foundry"]) backends[name.toUpperCase()] = (await bench.standIn(`${name}-stand-in`, null)).url;
  const site = await siteFor(bench, backends);
  const owner = "owner@example.test";
  const session = await site.signedIn(owner, ...TOOLS.map((tool) => tool.id));
  const limited = await site.signedIn("limited@example.test", "soccer");
  const player = await site.signedIn("player@example.test", "foundry");
  const adult = (await site.edge.signIn("admin", "adult@example.test")).token;
  const call = site.callAs(session);
  // No Product link. A share makes the POST lookup real, and the writer
  // reads a draft after the recap has answered.
  const own = await call("PUT", "/api/wish/lists", {
    id: "a".repeat(32), kind: "personal", name: "Robin", revision: 0,
    wishes: [{ id: "b".repeat(32), title: "Watercolor set" }],
  });
  const { share } = await call("POST", "/api/wish/share", { id: own.id, kind: own.kind, revision: own.revision, action: "enable" });
  const group = await call("POST", "/api/lobby/recap", { revision: 0, name: "The Lantern Guild", members: [owner], writer: owner, campaign: "The Test Campaign" });
  bench.is("reads: control, a Member can open every Cabinet, write the recap and share a wish", session && limited && player && adult && share?.token && group.writer === owner && group.campaign === "The Test Campaign");
  const visits = readVisits(PAGES, share?.token, Boolean(bench.run.site.env.KIDS_DOH_URL));
  const missing = Object.keys(PAGES).filter((page) => !visits.some((visit) => visit.page === page));
  bench.is("reads: control, every page in pages.ts has an expected outcome", !missing.length, missing);
  const { cdp } = await launchBrowser(bench.work, path.join(bench.work, "browser.log"), ({ pid }) => bench.pids.push(pid));
  bench.closing.push(() => cdp.close());
  const count = bench.run.readMatrix ? 20 : 1;
  const test = async (visit, url, turn) => {
    const reader = visit.player ? player : visit.denied ? limited : visit.member ? session : null;
    const cookies = reader ? { site_session: reader } : {};
    if (visit.page === "devices") cookies.CF_Authorization = adult;
    if (visit.page === "signed-out") cookies.site_signed_out = "1";
    const open = async (refusals) => {
      await limitNext(turn, LIMITS[0][1]);
      return readView(cdp, url, visit, cookies, refusals);
    };
    const views = [];
    for (let i = 0; i < count; i++) views.push(await open(0));
    if (Object.keys(visit.reads).length) views.push(await open(2));
    await turn("limit-off");
    const most = Math.max(...views.map((view) => view.peak ?? 0));
    const loaded = views.slice(0, count).filter((view) => view.ready).length;
    bench.is(`reads: ${visit.name} asks for at most four reads at once`, most <= 4, most);
    bench.is(`reads: ${visit.name} loads ${count}/${count} first views`, loaded === count, { loaded, failure: views.find((view) => !view.ready) });
    if (views.length > count) bench.is(`reads: ${visit.name} recovers after two refusals`, views.at(-1).ready, views.at(-1));
  };
  // Only the first edge issued the Family devices token.
  const devices = visits.filter((v) => v.page === "devices");
  const others = visits.filter((v) => v.page !== "devices");
  await lanes(bench, site, [
    async (url, turn) => { for (const visit of devices) await test(visit, url, turn); },
    ...others.map((visit) => (url, turn) => test(visit, url, turn)),
  ]);
}

async function first(bench) {
  const { PAGES } = await import(pathToFileURL(path.join(ROOT, "web/src/pages.ts")));
  const site = await siteFor(bench);
  site.invite("owner@example.test");
  // Three pages are served only to a Member, to somebody Access let in, and to
  // somebody who has just signed out.
  const session = cookie(await site.enter((await site.edge.signIn("signin", "owner@example.test")).token), "site_session");
  const cookies = { devices: { CF_Authorization: (await site.edge.signIn("admin", "adult@example.test")).token }, checking: { site_session: session }, "signed-out": { site_signed_out: "1" } };
  const routes = { "not-found": "/nope" };
  const visits = Object.entries(PAGES).map(([page, { path: at }]) => ({ page, at: at || page, route: at || routes[page], cookies: cookies[page] }));
  const show = (visit, url) => chromeView(cdp, url + visit.route, { cookies: visit.cookies });
  for (const [page, { path: route, memberFile }] of Object.entries(PAGES)) {
    if (memberFile) visits.push({ page, at: `${route} for a Member`, route, cookies: { site_session: session } });
  }
  // First, so that it is behind the site's own Access stand-in.
  visits.sort((a, b) => Number(b.page === "devices") - Number(a.page === "devices"));
  const { cdp } = await launchBrowser(bench.work, path.join(bench.work, "browser.log"), ({ pid }) => bench.pids.push(pid));
  bench.closing.push(() => cdp.close());

  const edges = await lanes(
    bench,
    site,
    visits.map((visit) => async (url, turn) => {
      const view = async () => {
        const shown = await show(visit, url);
        const seen = await watch(shown, (now) => opened(now) && now.page === visit.page);
        const asked = await shown.read(FILES).catch(() => null);
        await shown.close();
        return { ...seen, asked: asked ?? { page: [], sheet: [] } };
      };
      visit.free = await view();
      const Cookie = Object.entries(visit.cookies ?? {}).map(([name, value]) => `${name}=${value}`).join("; ");
      visit.html = (await ask(url, "GET", visit.route, { headers: { Cookie } })).body;
      visit.names = named(visit.html);
      visit.limited = [];
      for (const [, limit] of LIMITS) {
        await limitNext(turn, limit);
        visit.limited.push(await view());
      }
      await turn("limit-off");
      for (const file of [...visit.names.scripts, ...visit.names.sheets]) await turn(spoil("refused", file, 2));
      visit.refused = await view();
      await turn("file-forwarded");
    }),
  );
  // The script that every page shares, refused for good to all of them at once.
  await ask(site.edge.url, "POST", `/cdn-cgi/stand-in/${spoil("refused", [...visits[0].names.scripts][0])}`);
  await Promise.all(
    visits.map(async (visit) => {
      const shown = await show(visit, site.edge.url);
      visit.said = await watch(shown, gaveUp, LONGEST);
      await shown.close();
    }),
  );

  const unopened = visits.filter(({ free }) => !free.as);
  bench.is("first: control, every page in pages.ts opens with no limit", visits.length > 0 && !unopened.length, unopened.map(({ at, free }) => `${at}: ${seenAs(free)}`).join("; "));
  const unseen = visits.filter(({ free, names }) => !free.asked.sheet.some((file) => file.endsWith(".woff2")) || ![...names.scripts, ...names.sheets].every((file) => free.asked.page.includes(file)));
  bench.is("first: control, a page is seen to ask for the scripts and stylesheets its HTML names, and for its fonts", !unseen.length, unseen.map(({ at, free }) => `${at} asked for ${[...free.asked.page, ...free.asked.sheet].map(plainName)}`).join("; "));
  bench.is("first: control, a limit of two refuses some of what each page asks for", edges.every((edge) => edge.read().includes("refused past the limit")));
  const unlinked = visits.filter(({ free }) => free.asked.manifest !== "/manifest.webmanifest");
  bench.is("first: every page links the manifest once it has loaded", !unlinked.length, unlinked.map(({ at }) => at).join(" "));
  const lobby = visits.find(({ page }) => page === "checking").html;
  bench.is("first: the VIP Lobby waits for access before showing Manage Lobby", lobby.includes('href="/account"') && !lobby.includes('href="/lobby/admin"'));
  const busy = visits.filter(({ html }) => html.includes('aria-busy="true"'));
  bench.is("first: control, most pages say that they are at work until React has started", busy.length > visits.length / 2, busy.map(({ at }) => at).join(" "));
  for (const { at, free, names, limited, refused, said } of visits) {
    const files = most(names, free.asked);
    bench.is(`first: ${at} waits for at most five files at once`, files.length <= AT_A_TIME, `${files.length}: ${files.map(plainName).join(" ")}`);
    LIMITS.forEach(([how], i) => bench.is(`first: ${at} opens ${how}`, limited[i].as, seenAs(limited[i])));
    bench.is(`first: ${at} opens after two refusals of each script and stylesheet`, refused.as && refused.loads === 1, seenAs(refused));
    bench.is(`first: ${at} says that it didn't finish, and not that it is still at work`, said.as && !said.still, `${seenAs(said)}, still says "${said.still}"`);
  }
}

// The control that spoils a file: how, which, and how many times, or for good.
const spoil = (way, file, times) => `file-${way}?path=${file}${times ? `&times=${times}` : ""}`;

// One view of a page with files spoiled, kept in seen as what work makes of it.
const spoiled = (seen, name, knobs, show, work) => async (url, turn) => {
  for (const knob of [knobs].flat()) await turn(knob);
  const shown = await show(url);
  seen[name] = await work(shown, turn, url);
  await turn("file-forwarded");
  await shown.close();
};

// The page asks for nine seconds, and then says so.
const DEADLINE = 9000;
const LONGEST = DEADLINE + 3000;

// The page's message for a file refused for good, and what its button does once
// the file is back.
async function forGood(shown, turn) {
  const said = await watch(shown, gaveUp, LONGEST);
  await turn("file-forwarded");
  if (said.as) await shown.press("Reload the page");
  return { said, back: await watch(shown, opened, 5000) };
}

async function readUntil(shown, expression, wanted) {
  let now = null;
  for (let i = 0; i < 100; i++) {
    now = await shown.read(expression).catch(() => null);
    if (wanted(now)) break;
    await sleep(50);
  }
  return now;
}

// What a view runs before the page's own scripts. Files that are not the page's
// own, and that never come: a script and a script to fetch ahead from another
// address, as an extension may add, and a stylesheet from Cloudflare's part of
// the site's. They come after the head, whose script has to be there to see
// them fail. And a page that may store nothing.
const STRANGERS = `new MutationObserver((_, watching) => {
  if (!document.body) return;
  watching.disconnect();
  addEventListener("error", ({ target }) => (window.strangers = (window.strangers ?? 0) + /stranger/.test(target.src ?? target.href)), true);
  const address = "http://127.0.0.1:1/assets/stranger";
  document.head.append(
    Object.assign(document.createElement("script"), { type: "module", src: address + ".js" }),
    Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/cdn-cgi/stranger.css" }),
    Object.assign(document.createElement("link"), { rel: "modulepreload", href: address + "-ahead.js" }),
  );
}).observe(document, { childList: true, subtree: true })`;
const NO_STORAGE = 'Object.defineProperty(window, "sessionStorage", { get() { throw new DOMException("denied", "SecurityError"); } })';

const ADMIN = "/minecraft/admin";
// The script of its own that a page's HTML names, after the ones it shares.
const ownScript = async (url, route) => [...named((await ask(url, "GET", route)).body).scripts].pop();

// What a page does with a refused file, in the browser that show opens it in.
async function refusals(bench, what, site, show) {
  const { opened: isOpen } = require(path.join(bench.scripts, "lib/first.js"));
  const html = (await ask(site.edge.url, "GET", ADMIN)).body;
  const { scripts, sheets } = named(html);
  const files = [...scripts, ...sheets];
  const script = await ownScript(site.edge.url, ADMIN);
  const [shared] = scripts;
  const [sheet] = sheets;
  const adult = (await site.edge.signIn("admin", "adult@example.test")).token;
  // What can come in place of a file, or not come at all. A page without its
  // screen is empty, and one without its styles can't be read.
  const wrong = {
    "a script that comes back as a page": [spoil("page", script)],
    "a script that comes back as text after two refusals": [spoil("refused", script, 2), spoil("text", script)],
    "a script that comes back without its screen after two refusals": [spoil("refused", script, 2), spoil("empty", script)],
    "a stylesheet that comes back as a page after a refusal": [spoil("refused", sheet, 1), spoil("page", sheet)],
    "a script that isn't answered after a refusal": [spoil("refused", script, 1), spoil("silent", script)],
    "a script that isn't finished after a refusal": [spoil("refused", script, 1), spoil("part", script)],
    "a stylesheet that isn't finished after a refusal": [spoil("refused", sheet, 1), spoil("part", sheet)],
  };
  // A file of the right type, which the browser takes. The page needn't ask for long to see what it lacks.
  const hollow = Object.fromEntries(files.map((file) => [`${plainName(file)} with nothing in it`, spoil("empty", file)]));
  const seen = {};
  const view = (name, knobs, work, early) => spoiled(seen, name, knobs, (url) => show(url + ADMIN, { early }), work);
  await lanes(bench, site, [
    spoiled(seen, "ended", spoil("refused", shared), (url) => show(`${url}/admin`, { cookies: { CF_Authorization: adult } }), async (shown, turn) => {
      const said = await watch(shown, (now) => now.page === "devices" && gaveUp(now), LONGEST);
      if (!said.as) return { said };
      await shown.read('void fetch("/cdn-cgi/access/logout", { redirect: "manual" }).then(({ ok }) => (window.signedOut = ok))');
      const signedOut = await readUntil(shown, "window.signedOut", Boolean);
      if (!signedOut) return { said, signedOut };
      await turn("file-forwarded");
      await shown.press("Reload the page");
      const atSignIn = `({
        path: location.pathname,
        asks: location.host === ${JSON.stringify(site.edge.page)} && location.pathname === "/cdn-cgi/access/login" && Boolean(document.querySelector("form [name=email]")),
      })`;
      return { said, signedOut, at: await readUntil(shown, atSignIn, (now) => now?.asks) };
    }),
    view("slow", [spoil("refused", script, 1), `${spoil("late", shared, 1)}&ms=${DEADLINE + 1500}`], async (shown) => {
      const said = await watch(shown, (now) => now.page === "minecraft-admin" && !now.started && gaveUp(now), LONGEST);
      return { said, back: await watch(shown, opened) };
    }),
    view("whole", "file-forwarded", async (shown) => {
      const whole = await watch(shown, opened);
      await shown.read('void document.getElementById("root").replaceChildren()');
      return { ...whole, emptied: await watch(shown, isOpen, 0) };
    }),
    view("script", spoil("refused", script), forGood),
    view("sheet", spoil("refused", sheet), forGood),
    // Let the empty replacement arrive before React starts.
    view("emptySheet", [spoil("empty", sheet), spoil("refused", script, 3)], (shown) => watch(shown, (now) => now.started && gaveUp(now), LONGEST)),
    ...Object.entries(wrong).map(([name, knobs]) => view(name, knobs, (shown) => watch(shown, gaveUp, LONGEST))),
    ...Object.entries(hollow).map(([name, knob]) => view(name, knob, (shown) => watch(shown, gaveUp, LONGEST / 2))),
    ...[script, sheet].map((file) => view(`${file} once`, spoil("page", file, 1), (shown) => watch(shown, opened))),
    // Vite's word for a file that could not be imported, on a page that has started.
    view("late", "file-forwarded", async (shown) => {
      await watch(shown, opened);
      await shown.read('void dispatchEvent(new Event("vite:preloadError"))');
      return watch(shown, () => false, 2000);
    }),
    view("denied", spoil("refused", script, 2), (shown) => watch(shown, opened), NO_STORAGE),
    view("strangers", "file-forwarded", async (shown) => ({ ...(await watch(shown, () => false, LONGEST)), failed: await shown.read("window.strangers") }), STRANGERS),
    view("ahead", spoil("refused", script, 2), (shown) => watch(shown, opened), STRANGERS),
    // The page starts again, and its stylesheet never comes. What React draws
    // by then is its own.
    view("both", [spoil("refused", sheet), spoil("refused", script, 2)], async (shown) => {
      const one = await watch(shown, (now) => now.started);
      await shown.read(`void document.body.insertAdjacentHTML("beforeend", '<main aria-busy="true"><p role="status">Saving…</p></main>')`).catch(() => {});
      return { one, said: await watch(shown, gaveUp, LONGEST) };
    }),
    // Each visit needs a different script. Worlds and Admin share one,
    // so the second visit would otherwise reuse the browser's copy.
    view("tab", spoil("refused", script, 2), async (shown, turn, url) => {
      const go = async (route, times) => {
        const file = await ownScript(url, route);
        await turn(spoil("refused", file, times));
        await shown.read(`void (location.href = ${JSON.stringify(route)})`).catch(() => {});
        return file;
      };
      const one = await watch(shown, opened);
      const second = await go("/account", 2);
      const two = await watch(shown, (now) => opened(now) && now.page === "account");
      const third = await go("/wish");
      await watch(shown, (now) => now.page === "wish");
      return { one, two, scripts: [script, second, third], ...(await forGood(shown, turn)) };
    }),
    ...files.map((file) => view(file, spoil("refused", file, 2), (shown) => watch(shown, opened))),
  ], 15);

  bench.is(`${what}: control, ${ADMIN} opens with no file refused`, seen.whole.as && seen.whole.loads === 1, seenAs(seen.whole));
  bench.is(`${what}: a page with nothing drawn in it is not taken for open`, seen.whole.as && !seen.whole.emptied.as, seenAs(seen.whole.emptied));
  for (const file of files) bench.is(`${what}: ${ADMIN} opens after two refusals of ${plainName(file)}, loaded once`, seen[file].as && seen[file].loads === 1, seenAs(seen[file]));
  for (const [name, { said, back }] of [["script", seen.script], ["stylesheet", seen.sheet]]) {
    bench.is(`${what}: a ${name} refused for good ends in a message, and the page is loaded once`, said.as && said.says.includes("This page didn’t finish loading.") && said.loads === 1, seenAs(said));
    bench.is(`${what}: the message's button opens the page once the ${name} is back`, said.as && back.as, seenAs(back));
  }
  const { slow, ended } = seen;
  bench.is(`${what}: the message leaves a page that starts after all, loaded once`,
    slow.said.as && slow.said.says.includes("This page didn’t finish loading.") && slow.back.as && slow.back.page === "minecraft-admin" && slow.back.loads === 1,
    `${slow.said.as ? "said" : "not said"} in ${slow.said.ms} ms, then ${seenAs(slow.back)}`);
  bench.is(`${what}: control, /admin says that it didn't finish while the Access sign-in is good`, ended.said.as && ended.said.says.includes("This page didn’t finish loading."), seenAs(ended.said));
  bench.is(`${what}: the message's button leads to the sign-in once the Access sign-in has ended`, ended.signedOut && ended.at?.asks, { signedOut: ended.signedOut, ...ended.at });
  for (const name of Object.keys({ ...wrong, ...hollow })) bench.is(`${what}: ${name} ends in a message, and the page is loaded once`, seen[name].as && seen[name].loads === 1, seenAs(seen[name]));
  bench.is(`${what}: the empty stylesheet message stays when React starts`, seen.emptySheet.as && seen.emptySheet.loads === 1, seenAs(seen.emptySheet));
  for (const file of [script, sheet]) bench.is(`${what}: ${ADMIN} opens when ${plainName(file)} comes back as a page once, loaded once`, seen[`${file} once`].as && seen[`${file} once`].loads === 1, seenAs(seen[`${file} once`]));
  bench.is(`${what}: control, the page says it is still at work until then`, html.includes('aria-busy="true"'));
  bench.is(`${what}: under the message nothing says the page is still at work`, seen.script.said.as && !seen.script.said.still, seen.script.said.still);
  bench.is(`${what}: a message on a page that has started takes nothing from it`, seen.both.one.as && seen.both.said.as && seen.both.said.still === "<main aria-busy> Saving…", `${seenAs(seen.both.said)}, still says "${seen.both.said.still}"`);
  bench.is(`${what}: a file that can't be imported later on changes nothing on a page that has started`, opened(seen.late) && seen.late.loads === 1, seenAs(seen.late));
  bench.is(`${what}: a page that may not store anything opens after two refusals`, seen.denied.as, seenAs(seen.denied));
  bench.is(`${what}: control, three files that somebody added fail in the page`, seen.strangers.failed === 3, seen.strangers.failed);
  bench.is(`${what}: files that somebody added bring no message, and the page is started and loaded once`, opened(seen.strangers) && seen.strangers.loads === 1, seenAs(seen.strangers));
  bench.is(`${what}: files that somebody added keep no page from opening after two refusals`, seen.ahead.as && seen.ahead.loads === 1, seenAs(seen.ahead));
  bench.is(`${what}: control, three visits in one tab use distinct scripts`, new Set(seen.tab.scripts).size === 3, seen.tab.scripts);
  bench.is(`${what}: a second page in the tab opens after two refusals of its script`, seen.tab.one.as && seen.tab.two.as, seenAs(seen.tab.two));
  bench.is(`${what}: a third page's message opens it at the first press`, seen.tab.said.as && seen.tab.back.as, seenAs(seen.tab.back));
}

async function refused(bench) {
  const site = await siteFor(bench);
  const { cdp } = await launchBrowser(bench.work, path.join(bench.work, "browser.log"), ({ pid }) => bench.pids.push(pid));
  bench.closing.push(() => cdp.close());
  await refusals(bench, "refused", site, (address, options) => chromeView(cdp, address, options));

  // What only Chrome can be told to do.
  const seen = {};
  const view = async (name, route, times, before, work) =>
    spoiled(seen, name, spoil("refused", await ownScript(site.edge.url, route), times), (url) => chromeView(cdp, url + route, { before }), work);
  // A page that somebody added a script to, which the browser waits for before
  // it calls the page read.
  const { body } = await ask(site.edge.url, "GET", ADMIN);
  const waits = Buffer.from(body.replace("</body>", '<script defer src="/assets/stranger.js"></script></body>')).toString("base64");
  const [shared] = named(body).scripts;
  const own = await ownScript(site.edge.url, ADMIN);
  const later = (page, ms) => (requestId) => setTimeout(() => page.send("Fetch.continueRequest", { requestId }).catch(() => {}), ms);
  let turnedAway = 0;
  await lanes(bench, site, await Promise.all([
    spoiled(
      seen,
      "waits",
      [spoil("refused", shared, 2), spoil("silent", "/assets/stranger.js")],
      (url) => chromeView(cdp, url + ADMIN, { before: (page) => meet(page, `*${ADMIN}`, (requestId) => page.send("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "text/html; charset=utf-8" }], body: waits })) }),
      (shown) => watch(shown, opened),
    ),
    // The page's own script is refused before the shared one is in. So the
    // browser has been told by the time the page wants it, and asks once more.
    spoiled(
      seen,
      "itself",
      [spoil("refused", own, 1), spoil("silent", own)],
      (url) => chromeView(cdp, url + ADMIN, { before: (page) => meet(page, `*${shared}`, later(page, 1000)) }),
      (shown) => watch(shown, gaveUp, LONGEST),
    ),
    // The link is pressed once the page has begun to ask again, and what it
    // leads to takes longer to answer than the script to come back.
    view(
      "leaving",
      "/lobby",
      3,
      (page) => meet(page, "*/signin*", later(page, 3000)),
      async (shown) => {
        await watch(shown, (now) => now.page);
        await sleep(400);
        await shown.read('document.querySelector("a[href^=\'/signin\']").click()');
        const at = await readUntil(shown, "location.pathname", (path) => path === "/cdn-cgi/access/login");
        const [came, led] = [/^200 .*[.]js$/, /^302 .*signin$/].map((line) => shown.page.requests.findIndex((each) => line.test(each)));
        return { at, inTime: came >= 0 && (led < 0 || came < led) };
      },
    ),
    // The site refuses the page itself, once, when the button is pressed.
    view("kept", ADMIN, undefined, () => {}, async (shown, turn) => {
      await watch(shown, gaveUp, LONGEST);
      await meet(shown.page, `*${ADMIN}`, (requestId) => {
        const answer = turnedAway++ ? ["Fetch.continueRequest", {}] : ["Fetch.fulfillRequest", { responseCode: 503, body: "" }];
        shown.page.send(answer[0], { requestId, ...answer[1] }).catch(() => {});
      });
      await turn("file-forwarded");
      await shown.press("Reload the page");
      return watch(shown, opened, 5000);
    }),
  ]));
  bench.is("refused: a page that waits for another script opens after two refusals of index.js", seen.waits.as, seenAs(seen.waits));
  bench.is("refused: a script that the browser asks for again by itself, and isn't answered, ends in a message", seen.itself.as && seen.itself.loads === 1, seenAs(seen.itself));
  bench.is("refused: control, the page has its script back before the pressed link's page answers", seen.leaving.inTime);
  bench.is("refused: a link pressed while the page asks again still leads there", seen.leaving.at === "/cdn-cgi/access/login", seen.leaving.at);
  bench.is("refused: the message's button keeps the page while the site refuses it, then opens it", turnedAway > 1 && seen.kept.as, `${seenAs(seen.kept)}, asked for ${turnedAway} times`);
}

// The same in Safari's engine, and a first view of a page of each kind.
async function webkit(bench) {
  const { noWebKit, buildWebKit, launchWebKit } = require(path.join(bench.scripts, "lib/webkit.js"));
  const why = noWebKit();
  if (why) return bench.skip("webkit: a first view and a refused file in Safari's engine", why);
  const program = buildWebKit(bench.work);
  const launch = async (...where) => {
    const browser = await launchWebKit(program, bench.work, path.join(bench.work, "webkit.log"), ({ pid }) => bench.pids.push(pid), ...where);
    bench.closing.push(browser.close);
    return browser;
  };
  // Preferences written during a run, and those that were there before one.
  const preferences = path.join(bench.work, "preferences");
  const kept = path.join(preferences, `${path.basename(program)}.plist`);
  fs.mkdirSync(preferences);
  const made = await launch(preferences);
  fs.writeFileSync(kept, "");
  made.close();
  for (let i = 0; i < 100 && fs.existsSync(kept); i++) await sleep(50);
  bench.is("webkit: control, the helper removes its preferences when it ends", !fs.existsSync(kept));
  fs.writeFileSync(kept, "");
  const later = await launch(preferences);
  later.close();
  await later.ended;
  bench.is("webkit: the helper leaves preferences it didn't make", fs.existsSync(kept));

  const site = await siteFor(bench);
  const browser = await launch();
  const show = async (address, { early, cookies } = {}) => {
    const view = await browser.view(address, early, cookies);
    return { ...view, press: () => view.read('document.querySelector("[data-recover] button").click()') };
  };
  const views = ["/lobby", "/minecraft/admin", "/soccer", "/wish"].flatMap((route) => LIMITS.map(([how, limit]) => ({ route, how, limit })));
  await lanes(
    bench,
    site,
    views.map((each) => async (url, turn) => {
      await limitNext(turn, each.limit);
      const shown = await show(url + each.route);
      each.seen = await watch(shown, opened);
      await shown.close();
      await turn("limit-off");
    }),
  );
  for (const { route, how, seen } of views) bench.is(`webkit: ${route} opens ${how}`, seen.as, seenAs(seen));
  await refusals(bench, "webkit", site, show);
}

// ---- the front of the site: /lobby, /vip, the three redirects and notices ---------

const FRONT_DOC = /^\d+ GET \/(?:$|\?|#|(?:lobby|vip)(?:$|\?|#))/;
const FRONT_NOTICES = [
  { name: "failed", query: "signin=failed", text: "Sign-in didn’t finish. Please try again." },
  { name: "not-invited", query: "signin=not-invited", text: "That address hasn’t been invited to The Lobby." },
  { name: "not-invited masked", query: "signin=not-invited&as=j%E2%80%A6%40example.test", text: "j…@example.test hasn’t been invited to The Lobby." },
  { name: "unavailable", query: "signin=unavailable", text: "Sign-in isn’t available right now. Please try again later." },
];

async function visitFront(cdp, origin, route, { cookies = {}, want, ms = 3000 }) {
  const early = `
    window.frontSeen = { checking: false };
    const note = () => {
      const root = document.getElementById("root");
      if (root?.dataset.initial === "checking" && root.textContent.includes("Checking your access")) {
        window.frontSeen.checking = true;
      }
    };
    document.addEventListener("DOMContentLoaded", note);
    new MutationObserver(note).observe(document, { childList: true, subtree: true });
  `;
  const view = await chromeView(cdp, origin + route, { cookies, early });
  const readNow = () =>
    view
      .read(
        `(() => {
          const root = document.getElementById("root");
          const status = [...document.querySelectorAll("[role=status]")].map((el) => el.innerText.trim()).join(" ");
          return {
            page: root?.dataset.initial || "",
            started: Object.keys(root ?? {}).filter((key) => key.startsWith("__reactContainer$")).length === 1,
            pathname: location.pathname,
            search: location.search,
            title: document.title,
            text: root?.innerText || "",
            status,
            checking: Boolean(window.frontSeen?.checking),
            load: (window.lobbyVerify ??= Math.random()),
          };
        })()`,
      )
      .catch(() => null);
  const wait = async (predicate, timeout = ms) => {
    const loads = (view.frontLoads ??= new Set());
    const began = Date.now();
    let now = null;
    while (Date.now() - began < timeout) {
      now = await readNow();
      if (now?.page) loads.add(now.load);
      if (now && predicate(now)) break;
      await sleep(50);
    }
    await view.page.settle(1500);
    now = (await readNow()) || now || {};
    if (now.page) loads.add(now.load);
    const docs = view.page.requests.filter((line) => FRONT_DOC.test(line));
    let banner = [];
    try {
      banner = find(await view.page.tree(), { role: "link", within: "banner" }).map(({ name, url }) => ({ name, url }));
    } catch {
      banner = [];
    }
    return { ...now, loads: loads.size, docs, banner };
  };
  const first = await wait(want);
  return { view, first, wait };
}

async function front(bench) {
  const { edge, signedIn } = await siteFor(bench);
  const member = await signedIn("owner@example.test", "soccer", "lobby-admin");
  const memberCookie = { Cookie: `site_session=${member}` };
  const staleValue = "ended-session-cookie";
  const emptyCookie = { Cookie: "site_session=" };
  const get = (route, headers = {}) => ask(edge.url, "GET", route, { headers });
  const saw = (res) => `${res.status} location=${res.headers.location ?? "none"} cache=${res.headers["cache-control"] ?? "none"}`;
  const redirect = (res, status, location) =>
    res.status === status && res.headers.location === location && res.headers["cache-control"] === "no-store";
  const sameSite = (res, wantPath) => {
    const loc = res.headers.location || "";
    if (!loc.startsWith(`${wantPath}?`) || loc.startsWith("//")) return false;
    try {
      const url = new URL(loc, edge.url);
      return url.origin === edge.url && url.pathname === wantPath;
    } catch {
      return false;
    }
  };

  const landing = await get("/lobby");
  bench.is(
    "front: control, /lobby serves the Landing page to a Visitor",
    landing.status === 200 && landing.headers["cache-control"] === "no-store" && landing.body.includes('data-initial="welcome"'),
    saw(landing),
  );
  const vip = await get("/vip", memberCookie);
  bench.is(
    "front: control, /vip serves the checking page to a Member",
    vip.status === 200 && vip.headers["cache-control"] === "no-store" && vip.body.includes('data-initial="checking"'),
    saw(vip),
  );

  const rootVisitor = await get("/");
  bench.is("front: / redirects a Visitor to /lobby", redirect(rootVisitor, 303, "/lobby"), saw(rootVisitor));
  const rootMember = await get("/", memberCookie);
  bench.is("front: / redirects a Member to /vip", redirect(rootMember, 303, "/vip"), saw(rootMember));
  const lobbyMember = await get("/lobby", memberCookie);
  bench.is("front: /lobby redirects a Member to /vip", redirect(lobbyMember, 303, "/vip"), saw(lobbyMember));
  const vipVisitor = await get("/vip");
  bench.is("front: /vip redirects a Visitor to /lobby", redirect(vipVisitor, 303, "/lobby"), saw(vipVisitor));

  const emptyAnswers = await Promise.all([get("/", emptyCookie), get("/lobby", emptyCookie), get("/vip", emptyCookie)]);
  bench.is(
    "front: an empty session cookie counts as a Visitor",
    redirect(emptyAnswers[0], 303, "/lobby") &&
      emptyAnswers[1].status === 200 &&
      emptyAnswers[1].headers["cache-control"] === "no-store" &&
      emptyAnswers[1].body.includes('data-initial="welcome"') &&
      redirect(emptyAnswers[2], 303, "/lobby"),
    emptyAnswers.map(saw).join("; "),
  );

  const carried = await Promise.all([
    get("/?signin=failed"),
    get("/?signin=failed&from=home", memberCookie),
    get("/lobby?signin=not-invited&as=j%E2%80%A6%40example.test", memberCookie),
    get("/vip?from=bookmark&x=1"),
  ]);
  const maskedLoc = (() => {
    try {
      return new URL(carried[2].headers.location || "", edge.url);
    } catch {
      return null;
    }
  })();
  bench.is(
    "front: the three redirects carry the query string",
    redirect(carried[0], 303, "/lobby?signin=failed") &&
      redirect(carried[1], 303, "/vip?signin=failed&from=home") &&
      carried[2].status === 303 &&
      carried[2].headers["cache-control"] === "no-store" &&
      String(carried[2].headers.location || "").startsWith("/vip?") &&
      maskedLoc?.pathname === "/vip" &&
      maskedLoc?.searchParams.get("signin") === "not-invited" &&
      maskedLoc?.searchParams.get("as") === "j…@example.test" &&
      redirect(carried[3], 303, "/lobby?from=bookmark&x=1"),
    carried.map(saw).join("; "),
  );

  const uncached = [rootVisitor, rootMember, lobbyMember, vipVisitor];
  bench.is(
    "front: the three redirects are never cached",
    uncached.every((res) => res.status === 303 && res.headers["cache-control"] === "no-store"),
    uncached.map(saw).join("; "),
  );

  const hostile = await Promise.all([
    get("/?//evil.test"),
    get("/?https://evil.test", memberCookie),
    get("/lobby?//evil.test", memberCookie),
    get("/vip?//evil.test"),
  ]);
  bench.is(
    "front: no redirect leads off the site",
    hostile[0].status === 303 &&
      sameSite(hostile[0], "/lobby") &&
      hostile[1].status === 303 &&
      sameSite(hostile[1], "/vip") &&
      hostile[2].status === 303 &&
      sameSite(hostile[2], "/vip") &&
      hostile[3].status === 303 &&
      sameSite(hostile[3], "/lobby"),
    hostile.map(saw).join("; "),
  );

  const variants = await Promise.all(
    [
      ["/lobby/", "/lobby"],
      ["/Lobby?signin=failed", "/lobby?signin=failed"],
      ["/vip/", "/vip"],
      ["/VIP?a=1", "/vip?a=1"],
    ].map(async ([route, want]) => ({ route, want, res: await get(route) })),
  );
  bench.is(
    "front: slash and case variants of /lobby and /vip redirect 308 with query and no-store",
    variants.every(({ want, res }) => redirect(res, 308, want)),
    variants.map(({ route, res }) => `${route}: ${saw(res)}`).join("; "),
  );

  const ownerToken = (await edge.signIn("signin", "owner@example.test")).token;
  const strangerToken = (await edge.signIn("signin", "stranger@example.test")).token;
  const [signedDefault, signedBadNext, signedStranger] = await Promise.all([
    get("/signin", { Cookie: `CF_Authorization=${ownerToken}` }),
    get("/signin?next=https://evil.test", { Cookie: `CF_Authorization=${ownerToken}` }),
    get("/signin", { Cookie: `CF_Authorization=${strangerToken}` }),
  ]);
  const strangerLoc = (() => {
    try {
      return new URL(signedStranger.headers.location || "", edge.url);
    } catch {
      return null;
    }
  })();
  bench.is(
    "front: /signin returns to /vip by default and to /lobby for a non-member",
    signedDefault.status === 303 &&
      signedDefault.headers.location === "/vip" &&
      signedBadNext.status === 303 &&
      signedBadNext.headers.location === "/vip" &&
      signedStranger.status === 303 &&
      String(signedStranger.headers.location || "").startsWith("/lobby?") &&
      strangerLoc?.pathname === "/lobby" &&
      strangerLoc?.searchParams.get("signin") === "not-invited" &&
      strangerLoc?.searchParams.get("as") === "s…@example.test",
    [signedDefault, signedBadNext, signedStranger].map(saw).join("; "),
  );

  const paint = await Promise.all(
    FRONT_NOTICES.map(async (notice) => ({ notice, res: await get(`/lobby?${notice.query}`) })),
  );
  bench.is(
    "front: /lobby serves each sign-in notice at first paint",
    paint.every(
      ({ notice, res }) =>
        res.status === 200 &&
        res.headers["cache-control"] === "no-store" &&
        res.body.includes('data-initial="welcome"') &&
        res.body.includes(notice.text),
    ),
    paint.map(({ notice, res }) => `${notice.name}: ${res.status} has=${res.body.includes(notice.text)}`).join("; "),
  );
  const unmasked = await get("/lobby?signin=not-invited&as=plain@example.test");
  bench.is(
    "front: /lobby ignores an unmasked as= address on a not-invited notice",
    unmasked.status === 200 &&
      unmasked.body.includes("That address hasn’t been invited to The Lobby.") &&
      !unmasked.body.includes("plain@example.test"),
    `${unmasked.status} leaked=${unmasked.body.includes("plain@example.test")}`,
  );

  const { cdp } = await launchBrowser(bench.work, path.join(bench.work, "browser.log"), ({ pid }) => bench.pids.push(pid));
  bench.closing.push(() => cdp.close());

  const runVisit = async (route, options) => {
    const run = await visitFront(cdp, edge.url, route, options);
    try {
      return run.first;
    } finally {
      await run.view.close();
    }
  };
  const isLanding = (now) =>
    now.started && now.pathname === "/lobby" && now.search === "" && /Welcome to\s+The Lobby/.test(now.text);
  const isVip = (now) =>
    now.started && now.pathname === "/vip" && now.text.includes("The VIP Lobby") && now.text.includes("Your Cabinets are ready.");
  const bannerHref = (state, name) => state.banner.find((link) => link.name === name)?.url || "";

  const vipDirect = await runVisit("/vip", { cookies: { site_session: member }, want: isVip });
  bench.is(
    "front: control, /vip opens The VIP Lobby for a signed-in Member",
    isVip(vipDirect) &&
      vipDirect.loads === 1 &&
      vipDirect.docs.join() === "200 GET /vip" &&
      bannerHref(vipDirect, "The VIP Lobby") === "/vip",
    { pathname: vipDirect.pathname, loads: vipDirect.loads, docs: vipDirect.docs, banner: vipDirect.banner },
  );

  const [visitorRoot, visitorLobby, visitorVip] = await Promise.all([
    runVisit("/", { want: isLanding }),
    runVisit("/lobby", { want: isLanding }),
    runVisit("/vip", { want: isLanding }),
  ]);
  bench.is(
    "front: a Visitor opening /, /lobby or /vip sees the Landing page at /lobby",
    [visitorRoot, visitorLobby, visitorVip].every((seen) => isLanding(seen) && bannerHref(seen, "The Lobby") === "/lobby") &&
      visitorRoot.docs.join() === "303 GET /,200 GET /lobby" &&
      visitorLobby.docs.join() === "200 GET /lobby" &&
      visitorVip.docs.join() === "303 GET /vip,200 GET /lobby",
    [visitorRoot, visitorLobby, visitorVip].map(({ pathname, docs, banner }) => ({ pathname, docs, banner })),
  );

  const manifestRes = await get("/manifest.webmanifest");
  const manifest = parsed(manifestRes.body);
  const [memberRoot, memberLobby] = await Promise.all([
    runVisit(manifest.start_url || "/", { cookies: { site_session: member }, want: isVip }),
    runVisit("/lobby", { cookies: { site_session: member }, want: isVip }),
  ]);
  bench.is(
    "front: a Member opening / or /lobby sees The VIP Lobby at /vip",
    manifestRes.status === 200 &&
      manifest.id === "/" &&
      manifest.start_url === "/" &&
      manifest.scope === "/" &&
      [memberRoot, memberLobby].every((seen) => isVip(seen) && bannerHref(seen, "The VIP Lobby") === "/vip") &&
      memberRoot.docs.join() === "303 GET /,200 GET /vip" &&
      memberLobby.docs.join() === "303 GET /lobby,200 GET /vip",
    { manifest: { id: manifest.id, start_url: manifest.start_url, scope: manifest.scope }, root: memberRoot.docs, lobby: memberLobby.docs },
  );

  const staleRun = await visitFront(cdp, edge.url, "/vip", {
    cookies: { site_session: staleValue },
    want: isLanding,
  });
  let staleReload;
  try {
    staleRun.view.page.requests.length = 0;
    await staleRun.view.page.reload();
    staleReload = await staleRun.wait(isLanding);
  } finally {
    await staleRun.view.close();
  }
  const staleFromLobby = await runVisit("/lobby", {
    cookies: { site_session: staleValue },
    want: isLanding,
  });
  const stale = staleRun.first;
  bench.is(
    "front: an unknown session cookie on /vip ends on the Landing page at /lobby in one document",
    stale.page === "checking" &&
      stale.checking &&
      isLanding(stale) &&
      stale.title === "Welcome to The Lobby" &&
      !stale.text.includes("The VIP Lobby") &&
      stale.loads === 1 &&
      stale.docs.join() === "200 GET /vip" &&
      isLanding(staleReload) &&
      staleReload.docs.join() === "200 GET /lobby" &&
      staleFromLobby.page === "checking" &&
      isLanding(staleFromLobby) &&
      staleFromLobby.loads === 1 &&
      staleFromLobby.docs.join() === "303 GET /lobby,200 GET /vip",
    {
      vip: { page: stale.page, checking: stale.checking, pathname: stale.pathname, loads: stale.loads, docs: stale.docs },
      reload: { pathname: staleReload.pathname, docs: staleReload.docs },
      fromLobby: { pathname: staleFromLobby.pathname, loads: staleFromLobby.loads, docs: staleFromLobby.docs },
    },
  );

  const visitorNoticeCases = [
    ...FRONT_NOTICES.map((notice) => ({ ...notice, route: `/lobby?${notice.query}`, redirect: false })),
    { name: "old /?signin=failed", query: "signin=failed", text: FRONT_NOTICES[0].text, route: "/?signin=failed", redirect: true },
  ];
  const visitorNotices = await Promise.all(
    visitorNoticeCases.map(async (each) => {
      const seen = await runVisit(each.route, {
        want: (now) => isLanding(now) && now.status.includes(each.text),
      });
      return { each, seen };
    }),
  );
  bench.is(
    "front: each sign-in notice at /lobby shows and cleans the address",
    visitorNotices.every(({ each, seen }) =>
      isLanding(seen) &&
      seen.status.includes(each.text) &&
      seen.loads === 1 &&
      (each.redirect
        ? seen.docs.join() === "303 GET /?signin=failed,200 GET /lobby?signin=failed"
        : seen.docs.length === 1 && seen.docs[0].startsWith("200 GET /lobby?")),
    ),
    visitorNotices.map(({ each, seen }) => `${each.name}: ${seen.pathname}${seen.search} status="${seen.status.slice(0, 40)}" docs=${seen.docs.join()}`).join("; "),
  );

  const staleNoticeCases = [
    ...FRONT_NOTICES.map((notice) => ({ ...notice, route: `/lobby?${notice.query}`, start: "303 GET /lobby?" })),
    { name: "old /?signin=failed", query: "signin=failed", text: FRONT_NOTICES[0].text, route: "/?signin=failed", start: "303 GET /?" },
  ];
  const staleNotices = await Promise.all(
    staleNoticeCases.map(async (each) => {
      const seen = await runVisit(each.route, {
        cookies: { site_session: staleValue },
        want: (now) => isLanding(now) && now.status.includes(each.text),
      });
      return { each, seen };
    }),
  );
  bench.is(
    "front: each sign-in notice at /lobby survives the redirect for an ended session",
    staleNotices.every(
      ({ each, seen }) =>
        seen.page === "checking" &&
        isLanding(seen) &&
        seen.status.includes(each.text) &&
        seen.loads === 1 &&
        seen.docs.length === 2 &&
        seen.docs[0].startsWith(each.start) &&
        seen.docs[1].startsWith("200 GET /vip?"),
    ),
    staleNotices.map(({ each, seen }) => `${each.name}: ${seen.pathname}${seen.search} status="${seen.status.slice(0, 40)}" loads=${seen.loads} docs=${seen.docs.join()}`).join("; "),
  );
}

const SECTIONS = {
  access, table, store, site, front, soccer, minecraft, foundry, helper, fit, shift, waiting, recap, rows, controls, keepon, first, reads, refused, webkit,
  busy: (bench) => busy(bench, { ask, cookie, edgeFor, siteFor, aim, madeUp }),
};

// check runs the sections against the scripts in one folder, and returns each
// check's name with whether it held.
async function check(run, scripts, work, names = Object.keys(SECTIONS)) {
  const results = [];
  for (const name of names) {
    const bench = new Bench(run, scripts, path.join(work, name));
    try {
      await SECTIONS[name](bench);
    } catch (error) {
      bench.is(`${name}: the checks could be finished`, false, error.stack);
    } finally {
      await bench.end();
    }
    results.push(...bench.results);
  }
  return results;
}

module.exports = { check, SECTIONS };
