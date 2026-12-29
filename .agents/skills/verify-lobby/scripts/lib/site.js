"use strict";

// Building the site from this checkout, starting it for a run, and asking it
// questions over plain HTTP.

const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { ROOT, VERIFY, fail, sleep, sha256, rel, evidenceDir, saveRun, keepSecrets, secretsOf, siteEnvOf } = require("./run");
const { alive } = require("./processes");
const { open } = require("./local");
const { startStandIn, signInEnv, pointAccessAt, SECRET } = require("./signin");

// What a change to the running site would touch. `doctor` compares these with launch.
const SOURCES = ["cmd", "internal", "web", "edge", "go.mod", "go.sum", "Taskfile.yaml"];
// What go must not be told from outside: flags that swap files or add tags, a
// workspace, and a settings file that holds either. The binary is built from
// this checkout and nothing else.
const GO_ENV = { GOFLAGS: "", GOWORK: "off", GOENV: "off" };
// Nothing listens on the discard port, so the site finds no soccer backend there.
const NO_BACKEND = "http://127.0.0.1:9";
// The skill's own stand-in for the Let's Plan Soccer backend.
const STAND_IN = path.join(__dirname, "..", "soccer-stand-in.js");
// Invented settings for the family device profiles. The site only writes them into the files.
const KIDS_DOH_URL = "https://verify-kids.cloudflare-gateway.com/dns-query";
const ADULTS_DOH_URL = "https://verify-adults.cloudflare-gateway.com/dns-query";

function git(args) {
  const done = spawnSync("git", ["-C", ROOT, ...args], { encoding: "utf8", maxBuffer: 64 << 20 });
  if (done.status !== 0) fail(`git ${args.join(" ")} failed: ${done.stderr.trim()}`);
  return done.stdout;
}

// sourceState is the commit plus every source file that differs from it, each
// with a digest. Its fingerprint changes whenever something the build reads changes.
function sourceState() {
  const commit = git(["rev-parse", "HEAD"]).trim();
  const entries = git(["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", ...SOURCES]).split("\0");
  const files = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) continue;
    // A rename or copy is followed by the name it came from.
    if (/[RC]/.test(entry.slice(0, 2))) i += 1;
    const name = entry.slice(3);
    let digest = "gone";
    try {
      digest = sha256(fs.readFileSync(path.join(ROOT, name)));
    } catch {
      // Deleted in the working tree.
    }
    files.push([name, digest]);
  }
  files.sort();
  return { commit, files, fingerprint: sha256(JSON.stringify([commit, files])) };
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// Only one launch builds at a time: the screens are built into
// internal/web/dist, which every launch from this checkout shares.
function withBuildLock(owner, work) {
  const lock = path.join(VERIFY, "build.lock");
  const note = path.join(lock, "owner.json");
  const deadline = Date.now() + 10 * 60 * 1000;
  for (;;) {
    try {
      fs.mkdirSync(lock);
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    let holder = null;
    try {
      holder = JSON.parse(fs.readFileSync(note, "utf8"));
    } catch {
      // The holder has not written its name yet, or died before it could.
    }
    let age;
    try {
      age = Date.now() - fs.statSync(lock).mtimeMs;
    } catch {
      continue;
    }
    if ((holder && !alive(holder.pid)) || (!holder && age > 5000)) {
      fs.rmSync(lock, { recursive: true, force: true });
      continue;
    }
    if (Date.now() > deadline) fail(`another launch has held ${rel(lock)} for ten minutes. Remove it if that launch is dead`);
    sleepSync(500);
  }
  fs.writeFileSync(note, JSON.stringify({ pid: process.pid, run: owner, at: new Date().toISOString() }));
  try {
    return work();
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }
}

// build makes the screens with the repo's own command, then the site binary
// with them built in. The binary goes to the run's scratch folder.
function build(run) {
  const logFile = path.join(evidenceDir(run), "build.log");
  const step = (title, command, args, settings = {}) => {
    process.stdout.write(`${title} ... `);
    const started = Date.now();
    fs.appendFileSync(logFile, `\n$ ${command} ${args.join(" ")}\n`);
    const log = fs.openSync(logFile, "a");
    const done = spawnSync(command, args, { cwd: ROOT, env: { ...process.env, ...settings }, stdio: ["ignore", log, log] });
    fs.closeSync(log);
    if (done.status !== 0) {
      console.log("failed");
      if (done.error) fail(`${command} could not run: ${done.error.message}`);
      const tail = fs.readFileSync(logFile, "utf8").trimEnd().split("\n").slice(-40).join("\n");
      fail(`${command} ${args.join(" ")} failed. The end of ${rel(logFile)}:\n${tail}`);
    }
    console.log(`ok (${((Date.now() - started) / 1000).toFixed(1)} s)`);
  };
  withBuildLock(run.run, () => {
    step("building the screens: task ui:build", "task", ["ui:build"]);
    step("building the site: go build ./cmd/site", "go", ["build", "-o", run.site.binary, "./cmd/site"], GO_ENV);
  });
  provenance(run);
  run.site.sha256 = sha256(fs.readFileSync(run.site.binary));
}

// provenance reads the stamp go build put in the binary, and keeps it with the
// evidence: which commit it was built from, whether the checkout had changes,
// and whether it was built with tags the deployed site is not built with.
function provenance(run) {
  const done = spawnSync("go", ["version", "-m", run.site.binary], { encoding: "utf8" });
  if (done.status !== 0) fail(`go version -m could not read the site binary: ${(done.stderr || String(done.error)).trim()}`);
  fs.writeFileSync(path.join(evidenceDir(run), "go-version-m.txt"), done.stdout);
  const setting = (name) => (new RegExp(`^\\s*build\\s+${name}=(.*)$`, "m").exec(done.stdout) || [])[1] || "";
  return { revision: setting("vcs\\.revision"), modified: setting("vcs\\.modified"), tags: setting("-tags") };
}

// A throwaway certificate to stand in for the family's Gateway root
// certificate, so both profiles can be rendered. Its key is deleted. The
// certificate is kept with the evidence as gateway-root.crt, so a recipe can
// check that the adult profile carries exactly this one.
function standInCertificate(run) {
  const key = path.join(run.scratch, "gateway-root.key");
  const certificate = path.join(run.scratch, "gateway-root.crt");
  const done = spawnSync(
    "openssl",
    ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-subj", "/CN=verify-lobby stand-in Gateway root", "-days", "3", "-out", certificate],
    { encoding: "utf8" },
  );
  fs.rmSync(key, { force: true });
  if (done.status !== 0) fail(`openssl could not make the stand-in certificate: ${(done.stderr || String(done.error)).trim()}`);
  fs.copyFileSync(certificate, path.join(evidenceDir(run), "gateway-root.crt"));
  return fs.readFileSync(certificate, "utf8");
}

// The whole environment the site gets. Nothing is inherited, so no AWS
// profile, table name or backend address on this computer can reach it:
// the store is memory, sign-in is disabled and no request is signed. A run
// launched with --sign-in adds the settings that point the site's own
// sign-in and store at the run's two stand-ins (lib/signin.js).
function siteEnv(run, port, certificate) {
  const env = {
    PATH: "/usr/bin:/bin",
    HOME: path.join(run.scratch, "home"),
    SITE_ENV: "local",
    SITE_ADDR: `127.0.0.1:${port}`,
    SOCCER_BACKEND_URL: run.soccer.url,
    SOCCER_BACKEND_SIGNING: "off",
    AWS_EC2_METADATA_DISABLED: "true",
    // The keys are words, not credentials, and every AWS service's address is
    // this computer's discard port, so no AWS call can leave it. A run with
    // sign-in puts the table stand-in's address here instead.
    AWS_ENDPOINT_URL: NO_BACKEND,
    AWS_REGION: "us-west-2",
    AWS_ACCESS_KEY_ID: "AKIDEXAMPLE",
    AWS_SECRET_ACCESS_KEY: "stand-in",
    AWS_CONFIG_FILE: path.join(run.scratch, "home", "no-aws-config"),
    AWS_SHARED_CREDENTIALS_FILE: path.join(run.scratch, "home", "no-aws-credentials"),
  };
  if (run.options.profiles) {
    env.KIDS_DOH_URL = KIDS_DOH_URL;
    env.ADULTS_DOH_URL = ADULTS_DOH_URL;
    env.GATEWAY_ROOT_CA_PEM = certificate;
  }
  // The other two Tool backends, on this computer and called plainly.
  if (run.minecraft.url) Object.assign(env, { MINECRAFT_BACKEND_URL: run.minecraft.url, MINECRAFT_BACKEND_SIGNING: "off" });
  if (run.foundry.url) Object.assign(env, { FOUNDRY_BACKEND_URL: run.foundry.url, FOUNDRY_BACKEND_SIGNING: "off" });
  if (run.foundry.kind === "stand-in") env.FOUNDRY_CAMPAIGNS = JSON.stringify({ "test-world": "The Test Campaign" });
  return { ...env, ...signInEnv(run) };
}

// startSoccer gives the run its Let's Plan Soccer backend: the skill's
// stand-in, a backend the caller already runs on this computer, or none.
async function startSoccer(run) {
  const choice = run.options.soccer;
  if (choice === "none") {
    run.soccer = { kind: "none", url: NO_BACKEND };
    return;
  }
  if (choice !== "stand-in") {
    run.soccer = { kind: "given", url: choice };
    return;
  }
  run.soccer = { kind: "stand-in" };
  saveRun(run);
  Object.assign(run.soccer, await startStandIn(run, "soccer-stand-in", STAND_IN, null));
  saveRun(run);
}

async function freePort() {
  const server = net.createServer();
  const port = await open(server);
  await new Promise((resolve) => server.close(resolve));
  return port;
}

// The address requests and pages go to: the site's own, or, in a run
// launched with --sign-in, the Access stand-in in front of it. direct is the
// site's own address either way, which is what goes around Cloudflare.
function addressOf(run, direct = false) {
  return direct || !run.address ? run.site.url : run.address;
}

// One plain HTTP request to the run's instance. Unless the caller sets a
// User-Agent, it names this helper, so the site's log shows who asked.
function request(run, method, route, { headers = {}, body, direct = false } = {}) {
  const named = Object.keys(headers).some((name) => name.toLowerCase() === "user-agent");
  const sent = named ? headers : { "User-Agent": `lobby-verify/${run.run}`, ...headers };
  const port = Number(new URL(addressOf(run, direct)).port);
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, method, path: route, headers: sent, agent: false, timeout: 30000 },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      },
    );
    req.on("timeout", () => req.destroy(new Error(`${method} ${route} did not answer within 30 s`)));
    req.on("error", reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

// memberSession signs a Member in as a browser of their own would, apart from
// the run's, and gives the cookie that browser would hold for the site. It is
// a Sign-in session: send it, and never print or save it.
async function memberSession(run, email) {
  if (!run.options.signIn) fail("--as signs a Member in, which needs a run launched with --sign-in");
  const held = (res, name) => ([].concat(res.headers["set-cookie"] || []).join("\n").match(new RegExp(`^${name}=[^;]+`, "m")) || [""])[0];
  const asked = await request(run, "POST", "/cdn-cgi/access/login", {
    headers: { Host: `localhost:${new URL(run.access.url).port}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ app: "signin", email, redirect_url: "/signin" }).toString(),
  });
  const back = String(asked.headers.location || "");
  const token = back.startsWith(`${run.access.url}/`) ? held(await request(run, "GET", back.slice(run.access.url.length)), "CF_Authorization") : "";
  const session = token && held(await request(run, "GET", "/signin", { headers: { Cookie: token } }), "site_session");
  if (!session) fail(`${email} could not sign in. Add them with: lobby-verify cli -- site member add ${email} ...`);
  return session;
}

// The status a program on this computer answers a GET with, or why it did
// not. A redirect is an answer: it is never followed anywhere.
function statusOf(url) {
  return fetch(url, { redirect: "manual", signal: AbortSignal.timeout(10000) }).then(
    (res) => res.status,
    (error) => (error.cause && error.cause.code) || error.message,
  );
}

// Is the process answering on the port the one this run started? The site
// logs every request with its User-Agent, so a request with a one-time
// User-Agent must show up in this run's own site.log.
async function answersAsOurs(run) {
  const once = crypto.randomBytes(8).toString("hex");
  let res;
  try {
    res = await request(run, "GET", "/healthz", { headers: { "User-Agent": `lobby-verify/${run.run} ${once}` } });
  } catch (error) {
    return { ok: false, detail: `nothing answers at ${addressOf(run)} (${error.code || error.message})` };
  }
  if (res.status !== 200 || res.body.toString() !== "ok\n") {
    return { ok: false, detail: `${addressOf(run)}/healthz answered ${res.status}, not 200 ok` };
  }
  const log = path.join(evidenceDir(run), "site.log");
  for (let i = 0; i < 40; i++) {
    if (fs.readFileSync(log, "utf8").includes(once)) {
      return { ok: true, detail: `${addressOf(run)}/healthz answered ok, and this run's site.log has the request` };
    }
    await sleep(50);
  }
  return { ok: false, detail: `something answers at ${addressOf(run)}, but this run's site did not log the request, so another process owns the port` };
}

// Does the binary carry the screens? Without them the site answers 503.
async function servesScreens(run) {
  const res = await request(run, "GET", "/lobby");
  const body = res.body.toString();
  if (res.status === 200 && body.includes('data-initial="welcome"')) return { ok: true, detail: "/lobby serves the Landing page built into the binary" };
  return { ok: false, detail: `/lobby answered ${res.status}: ${body.slice(0, 120).trim()}` };
}

// startSite runs the binary on a free port and waits until it is usable: it
// answers, the answer is this run's, and it serves the screens.
async function startSite(run) {
  const certificate = run.options.profiles ? standInCertificate(run) : "";
  const log = path.join(evidenceDir(run), "site.log");
  for (let attempt = 1; ; attempt++) {
    const port = await freePort();
    // run.json keeps the settings without the values that are this run's secrets.
    const env = siteEnv(run, port, certificate);
    const secrets = secretsOf(run);
    const names = Object.keys(env).filter((name) => SECRET.includes(name));
    keepSecrets(run, { ...secrets, env: Object.fromEntries(names.map((name) => [name, env[name]])) });
    run.site.env = { ...env, ...Object.fromEntries(names.map((name) => [name, "(made for this run, and not kept)"])) };
    pointAccessAt(run, `http://127.0.0.1:${port}`);
    const out = fs.openSync(log, "a");
    const child = spawn(run.site.binary, [], { cwd: run.scratch, env: siteEnvOf(run), detached: true, stdio: ["ignore", out, out] });
    fs.closeSync(out);
    child.unref();
    let exited = false;
    child.on("exit", () => {
      exited = true;
    });
    Object.assign(run.site, { pid: child.pid, port, url: `http://127.0.0.1:${port}` });
    saveRun(run);

    const deadline = Date.now() + 20000;
    let last = { ok: false, detail: "it did not start" };
    while (!exited && Date.now() < deadline) {
      last = await answersAsOurs(run);
      if (last.ok) last = await servesScreens(run);
      if (last.ok) return;
      await sleep(100);
    }
    const tail = fs.readFileSync(log, "utf8").trimEnd().split("\n").slice(-12).join("\n");
    // Another process took the port between picking it and binding it.
    if (exited && /address already in use/.test(tail) && attempt < 3) continue;
    fail(`the site is not usable: ${exited ? "it exited" : last.detail}. The end of ${rel(log)}:\n${tail}`);
  }
}

module.exports = { SOURCES, GO_ENV, sourceState, build, provenance, startSoccer, startSite, freePort, request, memberSession, addressOf, statusOf, answersAsOurs, servesScreens };
