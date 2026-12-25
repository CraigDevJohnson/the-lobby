"use strict";

// The run's headless browser: finding one on this computer, starting it once,
// and handing each command the run's one tab.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { CDP } = require("./cdp");
const { Page } = require("./page");
const { fail, sleep, rel, onPath, evidenceDir, saveRun } = require("./run");
const { alive, commandOf, startedBy, stop } = require("./processes");
const { addressOf, statusOf } = require("./site");

function firstProgram(candidates) {
  return (
    candidates.find((file) => {
      try {
        fs.accessSync(file, fs.constants.X_OK);
        return fs.statSync(file).isFile();
      } catch {
        return false;
      }
    }) || ""
  );
}

// A Chromium-family browser to drive. A headless-only build comes first: it
// has no windows at all, so it cannot get in the way of the person's own browser.
function findBrowser() {
  const named = process.env.LOBBY_VERIFY_BROWSER;
  if (named) return firstProgram([named]) || fail(`LOBBY_VERIFY_BROWSER names ${named}, which is not a program`);
  const home = os.homedir();
  const caches = [process.env.PLAYWRIGHT_BROWSERS_PATH, path.join(home, "Library/Caches/ms-playwright"), path.join(home, ".cache/ms-playwright")];
  const inside = [
    "chrome-headless-shell",
    "headless_shell",
    "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
    "Chromium.app/Contents/MacOS/Chromium",
    "chrome",
  ];
  for (const prefix of ["chromium_headless_shell-", "chromium-"]) {
    for (const cache of caches.filter(Boolean)) {
      let builds;
      try {
        builds = fs.readdirSync(cache).filter((name) => name.startsWith(prefix));
      } catch {
        continue;
      }
      builds.sort((a, b) => Number(b.slice(prefix.length)) - Number(a.slice(prefix.length)));
      for (const build of builds) {
        const folders = fs.readdirSync(path.join(cache, build)).map((name) => path.join(cache, build, name));
        const found = firstProgram(folders.flatMap((folder) => inside.map((name) => path.join(folder, name))));
        if (found) return found;
      }
    }
  }
  const apps = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium"];
  const found = firstProgram(apps) || ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"].map(onPath).find(Boolean);
  return found || fail("no Chromium-family browser found. Set LOBBY_VERIFY_BROWSER to the path of one");
}

// launchBrowser starts a browser that keeps what it has in one folder, and
// connects to it. started is told of the process before it is waited for, so
// that one which never answers can still be stopped.
async function launchBrowser(folder, logFile, started) {
  const binary = findBrowser();
  const profile = path.join(folder, "browser");
  const downloads = path.join(folder, "downloads");
  fs.mkdirSync(path.join(profile, "Default"), { recursive: true });
  fs.mkdirSync(downloads, { recursive: true });
  // A download nobody asked for with --download lands in the scratch folder, never in ~/Downloads.
  fs.writeFileSync(
    path.join(profile, "Default", "Preferences"),
    JSON.stringify({ download: { default_directory: downloads, prompt_for_download: false } }),
  );
  const portFile = path.join(profile, "DevToolsActivePort");
  fs.rmSync(portFile, { force: true });
  const args = [
    "--headless",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "--window-size=1280,900",
    "--force-device-scale-factor=1",
    "--no-first-run",
    "--no-default-browser-check",
    "--use-mock-keychain",
    "--password-store=basic",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    "--disable-default-apps",
    "--disable-extensions",
    "--disable-breakpad",
    "--no-proxy-server",
    // Chrome on a Mac has a share sheet, which never answers without a window.
    // Without one, a page offers a copy, as it does in a browser that has none.
    "--disable-blink-features=WebShare",
    // The browser can reach this computer and nothing else, so no link on a
    // page can take a run to a live site. localhost, where the Access
    // stand-in asks who is signing in, is 127.0.0.1 and never ::1, where
    // another program may listen on the same port.
    "--host-resolver-rules=MAP localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
  ];
  // Chromium refuses to run as root inside a container without this.
  if (process.platform === "linux" && process.getuid && process.getuid() === 0) args.push("--no-sandbox");
  args.push("about:blank");
  const out = fs.openSync(logFile, "a");
  // Only what a program needs to start: nothing else of this shell's environment.
  const env = Object.fromEntries(["PATH", "HOME", "TMPDIR"].filter((name) => process.env[name]).map((name) => [name, process.env[name]]));
  const child = spawn(binary, args, { cwd: folder, env, detached: true, stdio: ["ignore", out, out] });
  fs.closeSync(out);
  child.unref();
  started({ pid: child.pid, path: binary });

  const deadline = Date.now() + 20000;
  while (!fs.existsSync(portFile)) {
    if (!alive(child.pid)) fail(`the browser exited as it started. See ${rel(logFile)}`);
    if (Date.now() > deadline) fail("the browser did not open its debugging port within 20 s");
    await sleep(50);
  }
  const [port, wsPath] = fs.readFileSync(portFile, "utf8").split("\n");
  const ws = `ws://127.0.0.1:${port}${wsPath}`;
  return { cdp: await CDP.connect(ws), ws };
}

async function startBrowser(run) {
  const { cdp, ws } = await launchBrowser(run.scratch, path.join(evidenceDir(run), "browser.log"), (browser) => {
    run.browser = browser;
    saveRun(run);
  });
  run.browser.ws = ws;
  run.browser.product = (await cdp.send("Browser.getVersion")).product;
  const { targetInfos } = await cdp.send("Target.getTargets");
  const tab = targetInfos.find((target) => target.type === "page") || (await cdp.send("Target.createTarget", { url: "about:blank" }));
  run.browser.targetId = tab.targetId;
  saveRun(run);
  return cdp;
}

// withPage connects to the run's browser, starting it the first time or when
// it has died, and hands work the run's one tab.
async function withPage(run, work) {
  let cdp = null;
  if (run.browser && startedBy(run, commandOf(run.browser.pid))) {
    cdp = await CDP.connect(run.browser.ws).catch(() => null);
    // It is up but deaf. Two browsers cannot share a profile, so it goes first.
    if (!cdp) await stop(run.browser.pid);
  }
  if (!cdp) cdp = await startBrowser(run);
  try {
    const { targetInfos } = await cdp.send("Target.getTargets");
    if (!targetInfos.some((target) => target.targetId === run.browser.targetId)) {
      run.browser.targetId = (await cdp.send("Target.createTarget", { url: "about:blank" })).targetId;
      saveRun(run);
    }
    // A Copy button must never reach this computer's clipboard. The page is
    // refused it, and shows what it shows when copying fails. The browser
    // forgets this when the connection closes, so it is said every time.
    for (const name of ["clipboard-write", "clipboard-read"]) {
      await cdp.send("Browser.setPermission", { permission: { name }, setting: "denied", origin: addressOf(run) });
    }
    const page = await Page.attach(cdp, run.browser.targetId, addressOf(run));
    // The device `browser device` chose. The browser forgets it too when the
    // connection closes, so it is said every time, before the page is driven.
    await page.become(run.device || {});
    return await work(page);
  } finally {
    cdp.close();
  }
}

// capture saves the page as it is now: its tree as text and a screenshot.
async function capture(run, page, stem, state, fullPage = false) {
  const base = path.join(evidenceDir(run), stem);
  fs.writeFileSync(`${base}.aria.txt`, `url: ${state.url}\ntitle: ${state.title}\n\n${state.snapshot}\n`);
  await page.screenshot(`${base}.png`, fullPage);
  return [rel(`${base}.aria.txt`), rel(`${base}.png`)];
}

// Does a cookie's Path cover a route? (RFC 6265, 5.1.4)
function covers(path, route) {
  const asked = route.split(/[?#]/)[0];
  return asked === path || (asked.startsWith(path) && (path.endsWith("/") || asked[path.length] === "/"));
}

// The cookies the run's browser would send the instance with a request for
// this route, so a plain request can be the browser's own second view of what
// it is signed in to. The values are Sign-in sessions: they are sent, never
// printed or saved.
async function browserCookies(run, route) {
  if (!run.browser || !startedBy(run, commandOf(run.browser.pid))) fail("the run's browser is not up, so it holds no cookies. Open a page first");
  const cdp = await CDP.connect(run.browser.ws);
  try {
    const { cookies } = await cdp.send("Storage.getCookies");
    const host = new URL(addressOf(run)).hostname;
    return cookies.filter((cookie) => cookie.domain === host && covers(cookie.path, route));
  } finally {
    cdp.close();
  }
}

// forget makes the tab another person's browser: no cookie of any kind, no
// storage, and a blank page. It plants nothing. What the site itself keeps,
// such as a Sign-in session, is still there; the browser just holds no key to it.
async function forget(page) {
  await page.cdp.send("Storage.clearCookies", {}, undefined);
  await page.send("Storage.clearDataForOrigin", { origin: page.origin, storageTypes: "all" });
  await page.send("Page.navigate", { url: "about:blank" });
}

// become gives the browser a Member's Sign-in session (memberSession), as a
// sign-in on another tab does. The open page is not told.
async function become(page, run, session) {
  const [name, value] = session.split("=");
  await page.cdp.send("Storage.setCookies", { cookies: [{ name, value, url: addressOf(run), httpOnly: true, sameSite: "Lax" }] }, undefined);
}

// drop stops the run's browser, so that the next browser command starts a new
// one. A tab that no longer answers would hold up every command after it.
async function drop(run) {
  if (!run.browser || !startedBy(run, commandOf(run.browser.pid))) return false;
  await stop(run.browser.pid);
  return true;
}

// Does the run's browser answer on its debugging port?
async function answers(run) {
  if (!startedBy(run, commandOf(run.browser.pid)) || !run.browser.ws) return false;
  return (await statusOf(`http://127.0.0.1:${new URL(run.browser.ws).port}/json/version`)) === 200;
}

module.exports = { launchBrowser, forget, become, withPage, capture, browserCookies, covers, drop, answers };
