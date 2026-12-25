"use strict";

// WebKit, the engine of Safari and of every browser on an iPhone, for the
// checks of a first view. It keeps a file the site refused, even across a
// reload, where Chrome asks again. macOS ships it, and webkit.swift drives it,
// so there is nothing to install on a Mac that can build Swift.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const readline = require("node:readline");
const { spawn, spawnSync } = require("node:child_process");

const NAME = "lobby-verify-webkit";

// Why this computer cannot run these checks, or "". On a Mac without the
// command line tools swiftc only asks to install them, so they are looked for first.
function noWebKit() {
  if (process.platform !== "darwin") return "WebKit comes with macOS only";
  if (spawnSync("xcode-select", ["-p"]).status !== 0) return "there is no Swift compiler. xcode-select --install adds one";
  return "";
}

// buildWebKit gives the program, built into a folder.
function buildWebKit(folder) {
  const program = path.join(folder, NAME);
  const done = spawnSync("swiftc", ["-o", program, path.join(__dirname, "webkit.swift")], { encoding: "utf8" });
  if (done.status !== 0) throw new Error(`webkit.swift does not build:\n${done.stderr || done.error}`);
  return program;
}

// launchWebKit starts the program with a home of its own, where WebKit keeps
// what it stores. started is told of the process before it is waited for.
async function launchWebKit(program, folder, logFile, started) {
  const home = path.join(folder, "webkit");
  fs.mkdirSync(home, { recursive: true });
  const out = fs.openSync(logFile, "a");
  const child = spawn(program, [home], { cwd: folder, env: { PATH: "/usr/bin:/bin", HOME: home, CFFIXED_USER_HOME: home }, stdio: ["pipe", "pipe", out] });
  fs.closeSync(out);
  started({ pid: child.pid });
  // The one thing WebKit keeps in the person's own home all the same.
  child.on("exit", () => fs.rmSync(path.join(os.homedir(), "Library/Preferences", `${NAME}.plist`), { force: true }));

  const waiting = new Map();
  let orders = 0;
  let views = 0;
  const ready = new Promise((resolve, reject) => {
    child.on("exit", () => {
      const ended = new Error(`WebKit ended. See ${logFile}`);
      reject(ended);
      for (const each of waiting.values()) each.reject(ended);
    });
    readline.createInterface({ input: child.stdout }).on("line", (line) => {
      const { id, value, error } = JSON.parse(line);
      if (!id) return resolve();
      const { resolve: done, reject: failed } = waiting.get(id);
      waiting.delete(id);
      return error ? failed(new Error(error)) : done(value);
    });
  });
  await ready;
  const order = (what) =>
    new Promise((resolve, reject) => {
      waiting.set(++orders, { resolve, reject });
      child.stdin.write(`${JSON.stringify({ id: orders, ...what })}\n`);
    });
  return {
    async view(address) {
      const view = `${++views}`;
      await order({ view, open: address });
      return {
        read: async (expression) => JSON.parse(await order({ view, read: `JSON.stringify(${expression})` })),
        close: () => order({ view, close: true }),
      };
    },
    close: () => child.stdin.end(),
  };
}

module.exports = { noWebKit, buildWebKit, launchWebKit };
