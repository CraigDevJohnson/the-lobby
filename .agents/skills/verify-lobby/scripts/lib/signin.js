"use strict";

// Sign-in for a run launched with --sign-in. The site is not changed. It is
// given two stand-ins through settings it already reads:
//
//   table-stand-in.js    the table the site and the Owner command keep
//                        Members and Sign-in sessions in (SESSIONS_TABLE and
//                        the AWS SDK's endpoint setting)
//   access-stand-in.js   Cloudflare in front of the site: Access on /signin
//                        and /admin, the keys the site checks tokens with
//                        (ACCESS_TEAM_DOMAIN, ACCESS_AUD, ACCESS_ADMIN_AUD)
//                        and the origin secret (ORIGIN_SECRET)
//
// The address a browser uses is then the Access stand-in's, as the deployed
// site's is Cloudflare's.

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { fail, sleep, rel, evidenceDir, saveRun, keepSecrets, secretsOf } = require("./run");
const { alive } = require("./processes");

const TABLE_STAND_IN = path.join(__dirname, "..", "table-stand-in.js");
const ACCESS_STAND_IN = path.join(__dirname, "..", "access-stand-in.js");
// An invented name. No table of this name exists anywhere.
const TABLE = "site-verify-sessions";
// The one invented address on the stand-in's list for /admin (ADR 0010).
const ADULT = "adult@example.test";
// The settings that are made for one run and mean nothing to another. They
// are in the run's scratch folder, never in a process's arguments and never
// in the evidence. Each value says where it came from, so that a copy of one
// would be recognised anywhere.
const SECRET = ["ORIGIN_SECRET", "ACCESS_AUD", "ACCESS_ADMIN_AUD", "WISH_BUYER_KEY"];
const made = () => `verify-lobby-${crypto.randomBytes(32).toString("hex")}`;

// startBackends gives a run with sign-in its Minecraft and Foundry backends:
// the skill's stand-ins, or the one the caller named, or none. A plain launch
// has none unless the caller named one.
async function startBackends(run) {
  for (const tool of ["minecraft", "foundry"]) {
    const choice = run.options[tool];
    if (choice === "none") run[tool] = { kind: "none" };
    else if (choice !== "stand-in") run[tool] = { kind: "given", url: choice };
    else {
      run[tool] = { kind: "stand-in" };
      const started = await startStandIn(run, `${tool}-stand-in`, path.join(__dirname, "..", `${tool}-stand-in.js`), null);
      Object.assign(run[tool], started);
    }
    saveRun(run);
  }
}

async function startStandIn(run, name, script, args) {
  const portFile = path.join(run.scratch, `${name}.port`);
  const logFile = path.join(evidenceDir(run), `${name}.log`);
  const out = fs.openSync(logFile, "a");
  const child = spawn(process.execPath, args ? [script, "--port-file", portFile, ...args] : [script, portFile], {
    cwd: run.scratch,
    env: { PATH: "/usr/bin:/bin" },
    detached: true,
    stdio: ["ignore", out, out],
  });
  fs.closeSync(out);
  child.unref();
  const deadline = Date.now() + 30000;
  // Until the file holds the port: it can be there for a moment with nothing in it.
  while (!fs.existsSync(portFile) || !fs.readFileSync(portFile, "utf8").trim()) {
    if (!alive(child.pid) || Date.now() > deadline) fail(`the ${name} did not start. See ${rel(logFile)}`);
    await sleep(50);
  }
  return { pid: child.pid, url: `http://127.0.0.1:${fs.readFileSync(portFile, "utf8").trim()}` };
}

// startSignIn starts both stand-ins. The Access stand-in learns where the
// site listens from a file, which startSite writes once it has picked a port.
async function startSignIn(run) {
  if (!run.options.signIn) return;
  run.table = { name: TABLE };
  saveRun(run);
  Object.assign(run.table, await startStandIn(run, "table-stand-in", TABLE_STAND_IN, ["--table", TABLE]));
  saveRun(run);

  run.access = { originFile: path.join(run.scratch, "site.address") };
  const access = { signinAud: made(), originSecret: made() };
  const args = ["--origin-file", run.access.originFile, "--secrets-file", path.join(run.scratch, "access.json")];
  // The /admin application exists only when the profiles are configured.
  if (run.options.profiles) {
    access.adminAud = made();
    run.access.adminEmail = ADULT;
    args.push("--admin-email", ADULT);
  }
  fs.writeFileSync(path.join(run.scratch, "access.json"), JSON.stringify(access), { mode: 0o600 });
  const wishBuyerKey = crypto.randomBytes(32).toString("base64");
  keepSecrets(run, { access, wishBuyerKey });
  saveRun(run);
  Object.assign(run.access, await startStandIn(run, "access-stand-in", ACCESS_STAND_IN, args));
  run.address = run.access.url;
  saveRun(run);
}

// The settings that turn sign-in on in the unchanged site. Both endpoint
// settings name the table stand-in: a call to any AWS service goes there, and
// it answers the store's DynamoDB calls and refuses the rest.
function signInEnv(run) {
  if (!run.options.signIn) return {};
  const { access, wishBuyerKey } = secretsOf(run);
  const env = {
    ACCESS_TEAM_DOMAIN: run.access.url,
    ACCESS_AUD: access.signinAud,
    ORIGIN_SECRET: access.originSecret,
    SESSIONS_TABLE: run.table.name,
    AWS_ENDPOINT_URL: run.table.url,
    AWS_ENDPOINT_URL_DYNAMODB: run.table.url,
    WISH_BUYER_KEY: wishBuyerKey,
  };
  if (access.adminAud) env.ACCESS_ADMIN_AUD = access.adminAud;
  return env;
}

// Tells the Access stand-in where the site listens.
function pointAccessAt(run, siteUrl) {
  if (run.options.signIn) fs.writeFileSync(run.access.originFile, `${siteUrl}\n`);
}

module.exports = { startSignIn, startBackends, startStandIn, signInEnv, pointAccessAt, made, ADULT, SECRET };
