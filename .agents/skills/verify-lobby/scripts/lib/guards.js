"use strict";

// `lobby-verify guards` checks what keeps a run closed off and true to what
// it stands in for: which addresses and targets the stand-ins and the helper
// refuse, what each stand-in answers, which tokens and sessions the site
// refuses, and whether the site's store does on the table stand-in what it
// does in memory (checks.js, storecheck/). It drives stand-ins and a site of
// its own, started for the check and stopped after it, never the run's, and
// always on a copy of the scripts in the run's scratch folder.
//
// It also opens every page at a phone's sizes, in a browser of its own, and
// keeps a picture of each with the run's evidence (fit.js). And it opens them
// with nothing cached, while the site answers only so many requests at once
// and refuses some of their files (first.js, webkit.js).
//
// With --mutate it then breaks the guards in mutations.js, one at a time, and
// runs the section that should notice. A break in the screens is built into a
// site of its own for that. A guard whose check still passes when it is broken
// proves nothing, so that is a failure. So is one that broke the whole
// section: every check fails then, whatever it is about.

const fs = require("node:fs");
const path = require("node:path");
const { execFile, spawnSync } = require("node:child_process");
const { promisify } = require("node:util");
const { ROOT, fail, evidenceDir } = require("./run");
const { SOURCES, GO_ENV } = require("./site");
const { check, SECTIONS } = require("./checks");
const { MUTATIONS } = require("./mutations");

const SCRIPTS = path.join(__dirname, "..");
// How many broken guards are tried at once. Each starts some processes of its
// own, and the computer has other things to do.
const AT_ONCE = 2;

// A copy of the scripts where they stand in a checkout, so that what they
// work out from where they are stays inside the copy.
function copyTo(folder) {
  const checkout = path.join(folder, "checkout");
  const copy = path.join(checkout, ".agents/skills/verify-lobby/scripts");
  fs.cpSync(SCRIPTS, copy, { recursive: true });
  fs.cpSync(path.join(ROOT, "edge"), path.join(checkout, "edge"), { recursive: true });
  return copy;
}

// The program that asks both of the site's stores the same things, built from
// this checkout as the site is.
function buildStoreCheck(run) {
  const done = spawnSync("go", ["build", "-o", path.join(run.scratch, "storecheck"), "./.agents/skills/verify-lobby/scripts/storecheck"], {
    cwd: ROOT,
    env: { ...process.env, ...GO_ENV },
    encoding: "utf8",
  });
  if (done.status !== 0) fail(`storecheck does not build, so the store cannot be checked on the table stand-in:\n${done.stderr || done.error}`);
}

// What the site is built from, copied beside the scripts' copy. The screens'
// packages are the checkout's own.
function copySources(checkout) {
  const packages = path.join(ROOT, "web/node_modules");
  for (const name of SOURCES) fs.cpSync(path.join(ROOT, name), path.join(checkout, name), { recursive: true, filter: (from) => from !== packages });
  fs.symlinkSync(packages, path.join(checkout, "web/node_modules"));
}

// The site as a copy of the checkout has it, built as a launch builds it.
async function buildSite(checkout, binary) {
  const build = (command, args, cwd) => promisify(execFile)(command, args, { cwd, env: { ...process.env, ...GO_ENV }, maxBuffer: 16 << 20 });
  await build("npm", ["run", "build"], path.join(checkout, "web"));
  await build("go", ["build", "-o", binary, "./cmd/site"], checkout);
}

async function broken(run, folder, index, attempt, times) {
  const [file, from, to, name] = MUTATIONS[index];
  const label = `mutant ${index + 1}${times > 1 ? ` (${attempt}/${times})` : ""}`;
  const checkout = path.join(folder, "checkout");
  const scripts = copyTo(folder);
  const screens = file.startsWith("web/");
  const worker = file.startsWith("edge/");
  if (screens) copySources(checkout);
  const copy = screens || worker ? checkout : scripts;
  const source = fs.readFileSync(path.join(copy, file), "utf8");
  const found = source.split(from).length - 1;
  const section = name.split(":")[0];
  const say = (caught, saw) => ({ caught, line: `${caught ? "CAUGHT" : "MISSED"}  ${label}: ${file}: ${name}: ${saw}` });
  if (found !== 1) return say(false, `the text to break is there ${found} times, not once`);
  if (!SECTIONS[section]) return say(false, `there is no section ${section}`);
  fs.writeFileSync(path.join(copy, file), source.replace(from, () => to));
  let site = run.site;
  if (screens) {
    site = { ...site, binary: path.join(folder, "site") };
    try {
      await buildSite(checkout, site.binary);
    } catch (error) {
      return say(false, `the broken screens do not build: ${error.stdout || ""}${error.stderr || error.message}`);
    }
  }
  const results = await check({ ...run, site }, scripts, path.join(folder, "work"), [section]);
  const skipped = results.find((each) => each.skipped);
  if (skipped) return { skipped: true, line: `SKIP    ${label}: ${file}: ${name}: ${skipped.skipped}` };
  const result = results.find((each) => each.name === name);
  if (!result) return say(false, `there is no such check${results.some((each) => !each.held) ? `; ${results.find((each) => !each.held).saw}` : ""}`);
  // A break that leaves nothing working fails every check, and shows nothing about this one.
  if (!results.some((each) => /: control,/.test(each.name) && each.held)) return say(false, `no control of the section held: ${result.saw}`);
  return say(!result.held, result.held ? "the check still passed" : `saw ${result.saw || "that it did not hold"}`);
}

async function guards(run, step, report, { mutate, only, times, readMatrix }) {
  const selected = [];
  for (const [index, [file, , , name]] of MUTATIONS.entries()) {
    if (!only || file.includes(only) || name.includes(only)) selected.push(index);
  }
  if (!selected.length) fail(`--only ${JSON.stringify(only)} matched no guard in mutations.js`);
  const total = selected.length * times;
  if (!Number.isSafeInteger(total)) fail("--times is too large for the selected guards");
  const sections = only ? [...new Set(selected.map((index) => MUTATIONS[index][3].split(":")[0]))] : Object.keys(SECTIONS);
  const root = path.join(run.scratch, "guards");
  fs.rmSync(root, { recursive: true, force: true });
  if (sections.includes("store")) buildStoreCheck(run);
  const lines = [];
  const say = (line) => {
    lines.push(line);
    report(line);
  };
  if (only) say(`PARTIAL  --only ${JSON.stringify(only)}: checked only ${sections.join(", ")}`);
  const work = path.join(root, "as-written", "work");
  const base = await check({ ...run, readMatrix }, copyTo(path.join(root, "as-written")), work, sections);
  const pictures = sections.includes("fit") ? path.join(evidenceDir(run), `${step}-fit`) : null;
  if (pictures) fs.cpSync(path.join(work, "fit", "pictures"), pictures, { recursive: true });
  for (const { name, held, saw, skipped } of base) say(skipped ? `SKIP  ${name}: ${skipped}` : `${held ? "PASS" : "FAIL"}  ${name}${held ? "" : `: ${saw}`}`);
  let ok = base.every((each) => each.held);
  let noticed = 0;
  let skipped = 0;
  if (ok && mutate) {
    const results = [];
    let next = 0;
    const worker = async () => {
      while (next < total) {
        const slot = next++;
        const index = selected[Math.floor(slot / times)];
        const folder = path.join(root, `mutant-${slot + 1}`);
        try {
          results[slot] = await broken(run, folder, index, (slot % times) + 1, times);
        } finally {
          fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
        }
        noticed += results[slot].caught ? 1 : 0;
        skipped += results[slot].skipped ? 1 : 0;
        report(results[slot].line);
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
    for (const result of results) lines.push(result.line);
    ok = noticed + skipped === total;
    if (only && skipped === total) {
      say("FAIL  this computer skipped every break selected by --only");
      ok = false;
    }
  }
  say(`${base.filter((each) => each.held).length} of ${base.length} checks held${mutate ? `, and ${noticed} of ${total - skipped} broken guards were noticed` : ""}`);
  return { ok, lines, pictures };
}

module.exports = { guards };
