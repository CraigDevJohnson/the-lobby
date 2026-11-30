"use strict";

// What every command shares: where things live, the record of a run, and the
// numbered steps a run leaves behind as evidence.

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// The checkout this skill lives in: .agents/skills/verify-lobby/scripts/lib is five folders down.
const ROOT = path.resolve(__dirname, "../../../../..");
// Evidence, one folder a run. Git ignores it.
const VERIFY = path.join(ROOT, ".verify");
// A link to the newest run's folder. Commands use that run unless told another.
const LATEST = path.join(VERIFY, "latest");

// A Problem is a failure with a plain explanation. It is shown without a stack trace.
class Problem extends Error {}

function fail(message) {
  throw new Problem(message);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function sha256(data) {
  return crypto.createHash("sha256").update(data).digest("hex");
}

// A path as the output shows it: from the root of the checkout.
function rel(file) {
  return path.relative(ROOT, file);
}

function slug(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

// The full path of a program on PATH, or "".
function onPath(name) {
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    const file = path.join(dir, name);
    try {
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return file;
    } catch {
      // Not in this folder.
    }
  }
  return "";
}

function evidenceDir(run) {
  return path.join(VERIFY, run.run);
}

// Where a run keeps what is gone when it ends: its binary, its secrets, its
// browser's profile.
function scratchOf(id) {
  return path.join(os.tmpdir(), `lobby-verify-${id}`);
}

// Written beside and then moved into place, so another command never reads half of it.
function saveRun(run) {
  const file = path.join(evidenceDir(run), "run.json");
  fs.writeFileSync(`${file}.new`, JSON.stringify(run, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(`${file}.new`, file);
}

// The run's record. Commands run the program it names and cleanup removes the
// folder it names, so both must be this run's own, and the id must be an id:
// anything else could name a folder anywhere.
function readRun(id) {
  if (!/^\d{8}-\d{6}-[0-9a-f]{4}$/.test(id)) fail(`"${id}" is not a run id. One looks like 20261129-151336-2c6f`);
  const file = path.join(VERIFY, id, "run.json");
  if (!fs.existsSync(file)) fail(`there is no run ${id} (looked for ${rel(file)})`);
  const run = JSON.parse(fs.readFileSync(file, "utf8"));
  if (run.run !== id) fail(`${rel(file)} is the record of another run, ${run.run}`);
  if (run.scratch !== scratchOf(id) || !run.site || run.site.binary !== path.join(scratchOf(id), "site")) {
    fail(`${rel(file)} names a scratch folder or a program that is not run ${id}'s own, so it is not used. If TMPDIR was something else at launch, set it to that and try again`);
  }
  return run;
}

// The settings that mean something only to this run: the two Access
// audiences and the origin secret. They are kept in the scratch folder, for
// this user alone, and go when the run is cleaned up, so the evidence never
// holds them.
const secretsFile = (run) => path.join(run.scratch, "secrets.json");

function keepSecrets(run, secrets) {
  fs.writeFileSync(secretsFile(run), JSON.stringify(secrets) + "\n", { mode: 0o600 });
}

function secretsOf(run) {
  return fs.existsSync(secretsFile(run)) ? JSON.parse(fs.readFileSync(secretsFile(run), "utf8")) : {};
}

// The environment the site runs in, with the settings run.json leaves out.
function siteEnvOf(run) {
  return { ...run.site.env, ...(secretsOf(run).env || {}) };
}

// Every run that has left a folder in .verify/. The "latest" link is not
// one, and neither is a folder whose record readRun refuses.
function allRuns() {
  if (!fs.existsSync(VERIFY)) return [];
  const runs = [];
  for (const entry of fs.readdirSync(VERIFY, { withFileTypes: true })) {
    if (!entry.isDirectory() || !fs.existsSync(path.join(VERIFY, entry.name, "run.json"))) continue;
    try {
      runs.push(readRun(entry.name));
    } catch {
      // Not a run this helper made.
    }
  }
  return runs;
}

// The id of the run .verify/latest names, or "" when there is none yet.
function latestRunId() {
  try {
    return path.basename(fs.readlinkSync(LATEST));
  } catch {
    return "";
  }
}

// The run a command is for: --run, then LOBBY_VERIFY_RUN, then .verify/latest.
function currentRun(named) {
  const id = named || process.env.LOBBY_VERIFY_RUN || latestRunId();
  if (!id) fail("no run yet. Start one with: lobby-verify launch");
  return readRun(id);
}

// The same, for a command that needs the run's instance to be up.
function liveRun(named) {
  const run = currentRun(named);
  if (run.cleanedAt) fail(`run ${run.run} was cleaned up at ${run.cleanedAt}. Start a new one with: lobby-verify launch`);
  return run;
}

function pointLatestAt(run) {
  fs.rmSync(LATEST, { force: true });
  fs.symlinkSync(run.run, LATEST);
}

function newRunId() {
  const d = new Date();
  const two = (n) => String(n).padStart(2, "0");
  const day = `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}`;
  const time = `${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
  return `${day}-${time}-${crypto.randomBytes(2).toString("hex")}`;
}

function stepsFile(run) {
  return path.join(evidenceDir(run), "steps.jsonl");
}

// The number of the step a command is about to record, as 001, 002, ...
function nextStep(run) {
  let count = 0;
  try {
    count = fs.readFileSync(stepsFile(run), "utf8").split("\n").filter(Boolean).length;
  } catch {
    // The first step of the run.
  }
  return String(count + 1).padStart(3, "0");
}

// record adds one line to the run's steps.jsonl: the command, whether it did
// what was asked, and the files it saved.
function record(run, step, entry) {
  const line = { step, at: new Date().toISOString(), command: process.argv.slice(2).join(" "), ...entry };
  fs.appendFileSync(stepsFile(run), JSON.stringify(line) + "\n");
}

module.exports = {
  ROOT,
  VERIFY,
  LATEST,
  Problem,
  fail,
  sleep,
  sha256,
  rel,
  slug,
  onPath,
  evidenceDir,
  scratchOf,
  saveRun,
  readRun,
  keepSecrets,
  secretsOf,
  siteEnvOf,
  allRuns,
  latestRunId,
  currentRun,
  liveRun,
  pointLatestAt,
  newRunId,
  nextStep,
  record,
};
