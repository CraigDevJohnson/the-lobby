"use strict";

// The processes a run starts, and how they are stopped. Nothing here stops a
// process by its name: only one whose command line ties it to the run, or
// one that such a process started.

const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { fail, sleep } = require("./run");

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

// What ps prints. A ps that could not run says nothing about any process, so
// it is never read as "there is none": in a sandbox that forbids it, a run's
// processes would be taken for gone while they run.
function ps(args) {
  const done = spawnSync("ps", args, { encoding: "utf8", maxBuffer: 16 << 20 });
  if (done.error || done.status === null) {
    fail(`ps cannot run here (${done.error ? done.error.code || done.error.message : done.signal}), so there is no telling which processes are the run's, and nothing was stopped. Run this where ps can run`);
  }
  return done;
}

// The command line of a process, or "" when it is gone.
function commandOf(pid) {
  if (!alive(pid)) return "";
  const done = ps(["-p", String(pid), "-o", "command="]);
  const command = done.stdout.trim();
  if (command) return command;
  if (alive(pid)) fail(`ps says nothing about pid ${pid}, which is running, so nothing was stopped. Run this where ps can run`);
  return "";
}

// Every process on this computer, with its parent and its command line.
function processes() {
  const listing = ps(["-axo", "pid=,ppid=,command="]).stdout;
  if (!listing.trim()) fail("ps lists no process at all, so nothing was stopped. Run this where ps can run");
  return listing
    .split("\n")
    .map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line))
    .filter(Boolean)
    .map((match) => ({ pid: Number(match[1]), parent: Number(match[2]), command: match[3] }));
}

// Is this command line a process the run started? Its program is the run's
// own site binary, its check of the store or a site the guards broke, it is a
// browser on a profile in the run's scratch folder, or it is one of the
// stand-ins writing its port there.
function startedBy(run, command) {
  return (
    command.startsWith(run.site.binary) ||
    command.startsWith(path.join(run.scratch, "storecheck")) ||
    command.startsWith(path.join(run.scratch, "guards") + path.sep) ||
    command.includes(`--user-data-dir=${run.scratch}${path.sep}`) ||
    (command.includes(run.scratch + path.sep) && /-stand-in\.js .*-stand-in\.port/.test(command))
  );
}

// Sends a signal. False means the process was already gone.
function signal(pid, name) {
  try {
    process.kill(pid, name);
    return true;
  } catch {
    return false;
  }
}

// stop asks the process to end, waits five seconds, then ends it.
async function stop(pid) {
  signal(pid, "SIGTERM");
  for (let i = 0; i < 50 && alive(pid); i++) await sleep(100);
  if (alive(pid)) signal(pid, "SIGKILL");
  for (let i = 0; i < 20 && alive(pid); i++) await sleep(100);
}

// Does something listen on this port? Only a refusal says that nothing does.
// A connection that could not be tried, as on a computer that has no port left
// to make one from, or that gets no answer, says nothing: it counts as open.
function listening(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port });
    const answer = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.once("connect", () => answer(true));
    socket.once("error", (error) => answer(error.code !== "ECONNREFUSED"));
    socket.setTimeout(2000, () => answer(true));
  });
}

// The ports the run's own processes listened on: the site, the stand-in
// soccer backend and the browser's debugging port. A backend named with
// --soccer-backend is not the run's, so its port is not here.
function portsOf(run) {
  const ports = [];
  const add = (what, port) => {
    if (Number(port) > 0) ports.push([what, Number(port)]);
  };
  add("site", run.site.port);
  if (run.soccer && run.soccer.kind === "stand-in" && run.soccer.url) add("soccer stand-in", new URL(run.soccer.url).port);
  if (run.table && run.table.url) add("table stand-in", new URL(run.table.url).port);
  if (run.access && run.access.url) add("Access stand-in", new URL(run.access.url).port);
  for (const tool of ["minecraft", "foundry"]) if (run[tool] && run[tool].pid && run[tool].url) add(`${tool} stand-in`, new URL(run[tool].url).port);
  if (run.browser && run.browser.ws) add("browser", new URL(run.browser.ws).port);
  return ports;
}

// teardown stops the processes the run started and removes its scratch
// folder. It never touches the evidence. It returns what it did, line by
// line, how many of the run's ports still answer afterwards, and how many of
// its processes are still running. It throws, before it stops or removes
// anything, when ps cannot run.
async function teardown(run) {
  processes();
  const done = [];
  const started = [
    ["browser", run.browser && run.browser.pid],
    ["site", run.site.pid],
    ["soccer stand-in", run.soccer && run.soccer.pid],
    ["minecraft stand-in", run.minecraft && run.minecraft.pid],
    ["foundry stand-in", run.foundry && run.foundry.pid],
    ["Access stand-in", run.access && run.access.pid],
    ["table stand-in", run.table && run.table.pid],
  ];
  for (const [what, pid] of started) {
    if (!pid) continue;
    const command = commandOf(pid);
    if (!command) {
      done.push(`${what}: pid ${pid} was already gone`);
    } else if (!startedBy(run, command)) {
      done.push(`${what}: pid ${pid} now belongs to something else, so it was left alone`);
    } else {
      // The browser runs helper processes. They end with it; any that do not are stopped.
      const all = processes();
      const helpers = [];
      const collect = (parent) => {
        for (const child of all.filter((each) => each.parent === parent)) {
          helpers.push(child);
          collect(child.pid);
        }
      };
      collect(pid);
      await stop(pid);
      const outlived = helpers.filter((helper) => commandOf(helper.pid) === helper.command.trim() && signal(helper.pid, "SIGKILL"));
      done.push(`${what}: stopped pid ${pid}${outlived.length ? ` and ${outlived.length} helper(s) that outlived it` : ""}`);
    }
  }
  // A second net, for a process whose pid never reached run.json.
  const leftovers = processes().filter((each) => each.pid !== process.pid && startedBy(run, each.command));
  for (const each of leftovers) {
    if (signal(each.pid, "SIGKILL")) done.push(`leftover: stopped pid ${each.pid}`);
  }
  for (let i = 0; i < 20 && leftovers.some((each) => alive(each.pid)); i++) await sleep(100);
  const left = processes().filter((each) => each.pid !== process.pid && startedBy(run, each.command));
  for (const each of left) done.push(`WARNING: pid ${each.pid} is this run's and is still running: ${each.command.slice(0, 120)}`);
  // Every port the run listened on must be closed now. A run cleaned up
  // earlier gave its ports back then, and another program may hold one by
  // now, so its ports are not looked at again.
  let open = 0;
  if (!run.cleanedAt) {
    for (const [what, port] of portsOf(run)) {
      if (await listening(port)) {
        open += 1;
        done.push(
          `WARNING: port ${port}, which was this run's ${what} port, is not known to be closed. What may listen there is not a process this run can tie to itself, so it was left alone. See what it is with: lsof -nP -iTCP:${port} -sTCP:LISTEN`,
        );
      } else {
        done.push(`${what} port ${port}: closed`);
      }
    }
  }
  if (left.length > 0) {
    done.push(`scratch: kept ${run.scratch}, which a process that is still running uses`);
  } else {
    fs.rmSync(run.scratch, { recursive: true, force: true });
    done.push(`scratch: removed ${run.scratch}`);
  }
  return { lines: done, open, left: left.length };
}

module.exports = { alive, commandOf, startedBy, stop, listening, teardown };
