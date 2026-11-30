"use strict";

// Looking into a file of the run's evidence for a recipe: which lines hold
// the words it names, and how many there are.

const fs = require("node:fs");
const path = require("node:path");
const { sleep } = require("./run");

// How long a check that nothing is there waits before it says so. A log's
// line is written after the answer it is about.
const SETTLE_MS = 500;

// inspect reads one file and judges it. match lists words that a line must
// all hold to count. The lines that do must be as many as count, or at least
// one when count is null. With last, the last of them must hold those words
// too. With missing, there must be no such file. A check that waits for lines
// waits up to timeout for them.
async function inspect(folder, name, { match, count, last, missing, timeout }) {
  const file = path.resolve(folder, name);
  const did = [
    `expected ${missing ? `no file ${name}` : count === null ? `a line in ${name}` : `${count} line(s) in ${name}`}`,
    match.length ? `with ${match.join(" and ")}` : "",
    last.length ? `, the last of them with ${last.join(" and ")}` : "",
  ].filter(Boolean).join(" ").replace(" ,", ",");
  const no = (saw) => ({ ok: false, did, saw, lines: [] });
  if (path.relative(folder, file).startsWith("..")) return no("that is not a file of the run's evidence");
  const started = Date.now();
  for (;;) {
    const there = fs.existsSync(file) && fs.statSync(file).isFile();
    if (missing) return { ok: !there, did, saw: there ? "there is one" : "there is none", lines: [] };
    const waited = Date.now() - started;
    const found = there ? fs.readFileSync(file, "utf8").split("\n").filter((line) => line && match.every((each) => line.includes(each))) : [];
    const end = found.length ? found[found.length - 1] : "";
    const enough = count === null ? found.length > 0 && last.every((each) => end.includes(each)) : found.length === count;
    const settled = count === 0 ? waited >= SETTLE_MS : true;
    const over = waited >= timeout || (count !== null && found.length > count);
    if ((there && enough && settled) || over) {
      const ok = there && enough;
      const saw = !there ? "there is no such file" : `${found.length} line(s)${last.length && found.length && !ok ? ", and the last is not such a line" : ""}`;
      return { ok, did, saw, lines: (last.length ? [end] : found.slice(-3)).filter(Boolean).map((line) => (line.length > 300 ? `${line.slice(0, 300)} ...` : line)) };
    }
    await sleep(100);
  }
}

module.exports = { inspect };
