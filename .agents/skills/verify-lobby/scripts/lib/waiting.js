"use strict";

// Does Minecraft Admin leave a Member where they are while its answers come
// in? Its sections are there before the mods, so what arrives above the one a
// Member is using must not move it. The browser's own scroll anchoring is off
// here, since not every browser has it. And does the page let go of what was on
// its way when somebody signs out in another tab? checks.js says who opens the
// page and what the backend is slow with.

const { Page } = require("./page");
const { find } = require("./aria");
const { sleep } = require("./run");

const WINDOWS = [
  [1280, 900],
  [390, 844],
];

// These run in the page, and only look. sections says whether the page ever
// showed one, and moved is the furthest the watched element was painted from
// where it was when the watch began.
function look() {
  document.addEventListener("DOMContentLoaded", () => {
    const style = document.createElement("style");
    style.textContent = "* { overflow-anchor: none !important }";
    document.head.append(style);
  });
  window.seen = { sections: false, moved: 0 };
  new MutationObserver(() => (window.seen.sections ||= Boolean(document.getElementById("players")))).observe(document, { childList: true, subtree: true });
}
function watch(el) {
  const top = () => el.getBoundingClientRect().top;
  const from = top();
  const again = () => {
    window.seen.moved = Math.max(window.seen.moved, Math.abs(top() - from));
    requestAnimationFrame(again);
  };
  requestAnimationFrame(again);
}

// A tab of one size, with one person signed in.
async function tab(cdp, origin, session, [width, height], more = "") {
  const { browserContextId } = await cdp.send("Target.createBrowserContext");
  await cdp.send("Storage.setCookies", { browserContextId, cookies: [{ name: "site_session", value: session, url: origin }] });
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank", browserContextId });
  const page = await Page.attach(cdp, targetId, origin);
  page.close = () => cdp.send("Target.disposeBrowserContext", { browserContextId });
  await page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 500 });
  await page.send("Page.addScriptToEvaluateOnNewDocument", { source: `(${look})();${more}` });
  return page;
}

function holdSummary() {
  window.ResizeObserver = class extends ResizeObserver {
    observe(el, options) {
      if (el.matches(".mca-mod-summary")) window.release = () => super.observe(el, options);
      else super.observe(el, options);
    }
  };
}

function holdGoal() {
  const send = window.fetch;
  window.fetch = async (...args) => {
    const response = await send(...args);
    if (args[0] === "/api/minecraft/admin/goal?world=survival") await new Promise((done) => window.release = done);
    return response;
  };
}

// until waits for what the page shows once its answers are in, and then for
// the page to stop changing.
async function until(page, expression) {
  for (let i = 0; i < 200 && !(await page.read(`Boolean(${expression})`)); i++) await sleep(50);
  const there = await page.read(`Boolean(${expression})`);
  await page.settle();
  return there;
}

// Hold one answer alone until the Member is using the page. When two answers
// arrive together, another HoldPlace can hide the break in some arrival orders.
async function stays(cdp, origin, session, { route = "/minecraft/admin", use, wheel = 0, then, hold }) {
  return Promise.all(
    WINDOWS.map(async (size) => {
      const page = await tab(cdp, origin, session, size, hold ? `(${hold})();` : "");
      await page.open(route);
      const held = !hold || await until(page, "window.release");
      await page.read(`(() => { const el = ${use}; el.scrollIntoView({ block: "center" }); el.focus({ preventScroll: true }); })()`);
      if (wheel) {
        await page.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 200, y: 400, deltaX: 0, deltaY: wheel });
        await page.settle(1000);
      }
      const isolated = await page.read(`document.querySelectorAll("#view-admin > section.mcx:not([hidden])").length === 1 &&
        Boolean((${use}).getClientRects().length)`);
      const early = !(await page.read(`Boolean(${then})`));
      await page.read(`(${watch})(${use})`);
      if (hold) await page.read("window.release?.()");
      const came = await until(page, then);
      const { moved } = await page.read("window.seen");
      await page.close();
      return { size: size.join(" by "), waited: held && early && came, moved, isolated, stay: moved <= 2 && isolated };
    }),
  );
}

function watchWorldsBeforeIdentity(identity) {
  const send = window.fetch;
  const held = new Promise((done) => window.release = done);
  window.fetch = async (path, init) => {
    if (path === "/api/me") {
      await held;
      return identity ? Response.json(identity) : new Response("<html>Unavailable</html>");
    }
    const reply = await send(path, init);
    if (path === "/api/minecraft/server") {
      const body = await reply.clone().json();
      window.seen.worlds = reply.ok && body.worlds?.some((world) => world.name === "Survival");
    }
    return reply;
  };
  new MutationObserver(() => {
    const words = document.title + " " + document.getElementById("root")?.innerHTML;
    window.seen.leaked ||= /Survival|Creative|\.mc\.example\.test|\b(Ready|Stopped)\b/i.test(words);
  }).observe(document, { childList: true, subtree: true, characterData: true, attributes: true });
}

async function privateWorlds(cdp, origin, session, identity, expected) {
  const page = await tab(cdp, origin, session, WINDOWS[0], `(${watchWorldsBeforeIdentity})(${JSON.stringify(identity)})`);
  try {
    await page.open("/minecraft");
    const waiting = await until(page, 'window.seen.worlds && document.querySelector("main").innerText.includes("Checking your access")');
    await page.read("window.release()");
    const refused = await until(page, `document.querySelector('[role="alert"]')?.innerText.includes(${JSON.stringify(expected)})`);
    const privateView = await page.read("!window.seen.leaked && !localStorage.length && !sessionStorage.length");
    return { waiting, refused, privateView };
  } finally {
    await page.close();
  }
}

// An error page can have status 200. Retry still needs the site's answer
// before it may show a section or ask for a list.
async function retryAccess(cdp, origin, session) {
  const page = await tab(cdp, origin, session, WINDOWS[0], `
    let failures = 2;
    const send = window.fetch;
    window.fetch = (path, init) => {
      if (path === "/api/me" && failures-- > 0) return Promise.resolve(new Response("<html>Unavailable</html>"));
      return send(path, init);
    };`);
  await page.open("/minecraft/admin#operators");
  const retry = async () => {
    const [button] = find(await page.tree(), { role: "button", name: "Retry" });
    if (button) await page.click(button);
  };
  await retry();
  await page.settle();
  const failed = await page.read(`!window.seen.sections && !document.getElementById("tab-admin") &&
    document.activeElement.textContent === "Retry" && document.querySelector("main").innerText.includes("Still no answer") &&
    !performance.getEntriesByType("resource").some((r) => r.name.includes("/api/minecraft/"))`);
  await retry();
  await page.settle();
  const recovered = await page.read('document.activeElement.id === "operators" && !!document.querySelector("#panel-operators select")');
  return { failed, recovered };
}

// Start from the player doorway. Count attempted reads, including any
// started and then cancelled before the server could answer.
async function switchViews(cdp, origin, session, change) {
  const page = await tab(cdp, origin, session, WINDOWS[0], `
    window.adminReads = 0;
    const send = window.fetch;
    window.fetch = async (path, init) => {
      if (path.startsWith("/api/minecraft/admin/") || path === "/api/minecraft/mods") window.adminReads++;
      const response = await send(path, init);
      if (path === "/api/minecraft/admin/players" && init.method === "POST") {
        await new Promise((resolve) => window.finishPlayer = resolve);
      }
      return response;
    };`);
  const seen = {};
  const worlds = 'location.pathname === "/minecraft" && document.querySelector(".mc-board")?.getClientRects().length';
  const selected = (id) => `document.getElementById("tab-${id}")?.ariaSelected === "true"`;
  const click = (id) => page.read(`document.getElementById("tab-${id}")?.click()`);
  const field = 'document.getElementById("add-player")';
  await page.open("/minecraft");
  seen.worlds = await page.read(`Boolean(${worlds} && ${selected("worlds")} && !window.adminReads && !window.seen.sections)`);
  await page.read('document.getElementById("tab-worlds")?.focus()');
  await page.press("ArrowRight");
  seen.manual = await page.read(`document.activeElement.id === "tab-admin" && ${selected("worlds")} && !window.adminReads`);
  await page.press("Space");
  await page.settle();
  seen.admin = await page.read(`location.pathname === "/minecraft/admin" && ${selected("admin")} && window.adminReads > 0 &&
    document.activeElement.id === "tab-admin" && document.querySelectorAll("#section-links [role=tab]").length === 5`);
  if (!seen.admin) return seen;
  await click("players");
  await page.read(`${field}.focus()`);
  await page.send("Input.insertText", { text: "MemberDraft" });
  await click("worlds");
  await page.settle();
  const here = await page.read(`Boolean(${worlds} && ${selected("worlds")})`);
  const previous = async () => {
    await page.read("history.back()");
    await page.settle();
    return page.read(`location.hash === "#players" && document.activeElement.id === "players" && ${selected("admin")} && ${selected("players")} && ${field}?.value === "MemberDraft"`);
  };
  const there = await previous();
  await page.read("history.forward()");
  await page.settle();
  seen.history = here && there && !!(await page.read(worlds)) && await previous();

  // A real write can finish after the page has learned of a revocation.
  await page.read('document.querySelector("#panel-players button[type=submit]")?.click()');
  const held = await until(page, "window.finishPlayer");
  const before = await page.read("window.adminReads");
  change("minecraft");
  await back(page);
  await page.settle();
  seen.revoked = await page.read(`Boolean(${worlds} && !document.getElementById("tab-admin") && !${field} &&
    window.adminReads === ${before} && document.querySelector("[role=alert]")?.textContent.includes("Minecraft Admin"))`);
  await page.read("window.finishPlayer?.()");
  await page.settle();
  seen.late = held && await page.read(`window.adminReads === ${before} && !document.body.textContent.includes("MemberDraft")`);
  change("minecraft", "minecraft-admin");
  await back(page);
  await page.settle();
  await click("admin");
  await page.settle();
  seen.fresh = await page.read(`${selected("admin")} && ${field}?.value === "" && window.adminReads > ${before}`);
  return seen;
}

// Hold a real Start or Stop refusal until another Member has a working board.
async function lateWorld(cdp, origin, session, { next, action, revoke }) {
  const page = await tab(cdp, origin, session, WINDOWS[0], `
    const send = window.fetch;
    window.fetch = async (path, init) => {
      const response = await send(path, init);
      if (path === "/api/minecraft/server/${action}" && init.method === "POST") {
        window.refusal = response.status;
        await new Promise((resolve) => window.finishWorld = resolve);
      }
      return response;
    };`);
  await page.open("/minecraft");
  await revoke();
  for (const name of action === "start" ? ["Start Survival"] : ["Stop Creative", "Stop Creative"]) {
    const [button] = find(await page.tree(), { role: "button", name });
    if (!button) return { missing: name };
    await page.click(button);
    await page.settle();
  }
  if (!(await until(page, "window.finishWorld"))) return { missing: action };
  const status = await page.read("window.refusal");
  await page.send("Network.setCookie", { name: "site_session", value: next, url: origin });
  await back(page);
  const board = 'document.getElementById("tab-worlds")?.ariaSelected === "true" && document.querySelector(".mc-start")?.innerText === "Start Survival"';
  const ready = await until(page, board);
  await page.read("window.finishWorld()");
  await page.settle();
  return { status, ready, kept: await page.read(`Boolean(${board})`) };
}

// Hold an acceptance past revocation. No restore reaches the backend, so
// the separate receipt check below starts with the same stopped World.
async function lateRestore(cdp, origin, session, change) {
  const page = await tab(cdp, origin, session, WINDOWS[0], `
    window.checks = 0;
    const send = window.fetch;
    window.fetch = async (path, init) => {
      if (path === "/api/minecraft/admin/restore" && init.method === "POST") {
        await new Promise((resolve) => window.accept = resolve);
        return new Response(null, { status: 202 });
      }
      if (path.startsWith("/api/minecraft/admin/restore?")) window.checks++;
      return send(path, init);
    };`);
  await page.open("/minecraft/admin#backups");
  for (const text of ["Show backups of Survival", "Review restore", "Yes, restore"]) {
    const [button] = find(await page.tree(), { role: "button", text });
    if (!button) return { missing: text };
    await page.click(button);
    await page.settle();
  }
  const held = await page.read('typeof window.accept === "function"');
  const before = await page.read("window.checks");
  change("minecraft");
  await back(page);
  await page.settle();
  await page.read("window.accept?.()");
  await page.settle();
  const after = await page.read("window.checks");
  const cleared = await page.read('!document.getElementById("backups") && !document.body.textContent.includes("Waiting")');
  change("minecraft", "minecraft-admin");
  return { held, before, after, cleared };
}

// Survival's two kept copies and Creative's one, on a small phone with large
// text: what each row offers, a question that Escape takes back, a refusal and
// a release. ask reaches the stand-in itself, to restore the older copy as an
// operator could.
async function keptCopies(cdp, origin, session, ask) {
  const page = await tab(cdp, origin, session, [320, 640]);
  await page.become({ text: 32, timeZone: "UTC" });
  await page.open("/minecraft/admin#backups");
  const press = async (text) => {
    const [button] = find(await page.tree(), { role: "button", text });
    if (!button) return false;
    await page.click(button);
    await page.settle();
    return true;
  };
  const rows = () => page.read('[...document.querySelectorAll(".mcx-kept + ul > li")].map((each) => each.querySelector(":scope > button, :scope > .mcx-kept-wait")?.innerText ?? "")');
  // What has focus, and the words around it, or nothing when it is the page.
  const focus = (around) => page.read(`document.activeElement === document.body ? "" : (document.activeElement.closest(${JSON.stringify(around)})?.innerText ?? "")`);
  const sent = () => page.read(answers("/admin/archives/release"));
  const release = async () => (await press("Release Survival’s copy from Oct 8")) && (await press("Yes, release"));

  await press("Show backups of Survival");
  await press("Show backups of Creative");
  const offered = await rows();
  await press("Release Survival’s copy from Oct 8");
  const question = await focus(".mcx-restore");
  const width = await page.read("document.documentElement.scrollWidth");
  await page.press("Escape");
  await page.settle();
  const kept = { focus: await focus(".mcx-kept + ul > li > button"), sent: await sent() };

  await ask("/server/restore", { world: "survival", archive: "keep/20261008T110000Z.tar.gz" });
  await release();
  await until(page, 'document.querySelector(".mcx-kept + ul > li > .mcx-said:not(:empty)")');
  const refused = { focus: await focus(".mcx-said"), rows: await rows() };
  await ask("/cdn-cgi/stand-in/restore-failed?world=survival");

  await press("Release Survival’s copy from Oct 12");
  await press("Yes, release");
  await until(page, 'document.body.innerText.includes("Released Survival")');
  const released = { focus: await focus(".mcx-said"), rows: await rows(), sent: await sent() };
  return { offered, question, width, kept, refused, released };
}

// Selecting a panel must not throw away a draft, even when the tab is hidden.
async function panels(cdp, origin, session) {
  const page = await tab(cdp, origin, session, WINDOWS[0]);
  await page.open("/minecraft/admin#add-player");
  const direct = await until(page, 'document.activeElement.id === "add-player"');
  const field = 'document.getElementById("add-player")';
  await page.read(`(${field}).focus()`);
  await page.send("Input.insertText", { text: "DraftPlayer" });
  const select = async (id) => {
    await page.read(`document.getElementById("tab-${id}").click()`);
    await page.settle();
  };
  await select("goals");
  const selected = await page.read('document.querySelector("#section-links [aria-selected=true]")?.id');
  const visible = await page.read('[...document.querySelectorAll("#view-admin > section.mcx")].filter(el => el.getClientRects().length).map(el => el.id)');
  const hash = await page.read("location.hash");
  await page.read('document.querySelector("#panel-goals .mcx-back").click()');
  await page.settle();
  const shared = await page.read('location.hash === "#goals" && document.activeElement.id === "sections"');
  await select("players");
  const draft = await page.read(`(${field})?.value`);
  // Without a history entry for Goals, Back can leave the page for about:blank.
  const { entries, currentIndex } = await page.send("Page.getNavigationHistory");
  const backToGoals = entries[currentIndex - 1]?.url === `${origin}/minecraft/admin#goals`;
  if (backToGoals) await page.read("history.back()");
  const restored = backToGoals && await until(page, 'location.hash === "#goals" && !document.getElementById("panel-goals").hidden');
  await page.read('location.hash = "#add-player"');
  const adding = await until(page, 'document.activeElement.id === "add-player" && !document.getElementById("panel-players").hidden');
  return { selected, visible, hash, draft, shared, restored, adding, direct };
}

// shown says whether the page ever showed a section while the mods' answer,
// held in the page itself, was still to come, and what it says in the end.
async function shown(cdp, origin, session) {
  const hold = `const ask = window.fetch;
    window.seen.adminReads = 0;
    window.fetch = async (...all) => {
      if (all[0].startsWith("/api/minecraft/admin/") || all[0] === "/api/minecraft/mods") window.seen.adminReads++;
      if (all[0] === "/api/minecraft/mods") await new Promise((done) => setTimeout(done, 1500));
      return ask(...all);
    };`;
  const page = await tab(cdp, origin, session, WINDOWS[0], hold);
  await page.open("/minecraft/admin");
  const { sections, adminReads } = await page.read("window.seen");
  return { sections, adminReads, says: await page.read(`document.querySelector("main").innerText.replace(/\\s+/g, " ").slice(0, 120)`) };
}

// back is what a return to the tab sets off. The tab itself never went away.
const back = (page) => page.read('void document.dispatchEvent(new Event("visibilitychange"))');
const SIGN_IN = 'document.querySelector("main > .lobby-problem")?.innerText.includes("Sign in to use Minecraft Admin.")';
// How many answers the page has had from one address so far.
const answers = (path) => `performance.getEntriesByType("resource").filter((each) => each.name.includes("${path}")).length`;

// This runs in the page, and only looks. It keeps every word the page's status
// lines say from now on, whether a name was ever drawn, and when the panel came.
function listen(name) {
  const from = performance.now();
  window.heard = { said: [], drawn: false, ended: null };
  const again = () => {
    for (const line of document.querySelectorAll("[role=status]")) if (line.textContent && window.heard.said.at(-1) !== line.textContent) window.heard.said.push(line.textContent);
    window.heard.drawn ||= document.body.textContent.includes(name);
    if (document.querySelector("main > .lobby-problem")) window.heard.ended ??= Math.round(performance.now() - from);
  };
  new MutationObserver(again).observe(document.body, { childList: true, subtree: true, characterData: true });
}

// Keep one response in flight even when the page cancels it. This lets
// the guard witness cancellation and still exercise a late answer.
function arriveLate(prefix) {
  const send = window.fetch;
  window.cancelled = false;
  window.fetch = async (path, init) => {
    if (!path.startsWith(prefix) || init?.method !== "GET") return send(path, init);
    const cancel = () => { window.cancelled = true; };
    init.signal.addEventListener("abort", cancel);
    try {
      return await send(path, { ...init, signal: undefined });
    } finally {
      init.signal.removeEventListener("abort", cancel);
    }
  };
}

// left is a sign-out in another tab while the page has four reads on their way
// and more waiting: what it draws and says from the return on. The restore
// check is the last to answer. Of the others, the lists hold a player the page
// has never shown, and answer while /api/me is on its way.
async function left(cdp, origin, session, { turn, signOut, add, slowSite }) {
  const page = await tab(cdp, origin, session, WINDOWS[0]);
  await page.open("/minecraft/admin#backups");
  const check = '[...document.querySelectorAll("button")].find((each) => each.textContent.startsWith("Check for a result of Survival"))';
  await until(page, check);
  await page.read(`(${arriveLate})("/api/minecraft/admin/restore?world=survival")`);
  await turn("restore-restored?world=survival");
  await add("LatePlayer");
  await turn("slow?ms=4000");
  await page.read(`${check}.click()`);
  await sleep(300);
  await turn("slow?ms=2000");
  await back(page);
  await sleep(500);
  await signOut();
  await slowSite();
  const before = await page.read(`({ lists: ${answers("/admin/players")}, checks: ${answers("/admin/restore?world=survival")} })`);
  await page.read(`(${listen})("LatePlayer")`);
  await back(page);
  await until(page, SIGN_IN);
  const lists = await page.read(`(() => {
    const last = (path) => performance.getEntriesByType("resource").filter((each) => each.name.includes(path)).at(-1).responseEnd;
    return ${answers("/admin/players")} === ${before.lists} + 1 && last("/admin/players") < last("/api/me");
  })()`);
  const early = (await page.read(answers("/admin/restore?world=survival"))) === before.checks;
  await until(page, `${answers("/admin/restore?world=survival")} > ${before.checks}`);
  await sleep(100);
  return { lists, early, cancelled: await page.read("window.cancelled"), ...(await page.read("window.heard")), asks: await page.read(SIGN_IN) };
}

// returned is a sign-out in another tab and then a sign-in, all while a read of
// the mods is on its way. What tells the page of the sign-out is its own return,
// or else a switch. It says whether the mods are listed before that read answers.
async function returned(cdp, origin, session, { turn, signOut, signIn, bySwitch }) {
  const slow = () => turn("slow?ms=5000&path=/mods");
  const toggle = 'document.querySelector(".mca-grid [role=switch]")';
  if (!bySwitch) await slow();
  const page = await tab(cdp, origin, session, WINDOWS[0], `(${arriveLate})("/api/minecraft/mods");`);
  await page.open("/minecraft/admin");
  if (bySwitch) {
    await until(page, toggle);
    await slow();
    const before = await page.read(answers("/api/me"));
    await back(page);
    await until(page, `${answers("/api/me")} > ${before}`);
  }
  await signOut();
  if (bySwitch) await page.read(`${toggle}.click()`);
  else await back(page);
  const asked = await until(page, SIGN_IN);
  await turn("slow-off");
  await page.send("Network.setCookie", { name: "site_session", value: await signIn(), url: origin });
  const before = await page.read(answers("/api/minecraft/mods"));
  await back(page);
  for (let i = 0; i < 40 && !(await page.read(`Boolean(${toggle})`)); i++) await sleep(50);
  return { asked, listed: await page.read(`Boolean(${toggle})`), reads: (await page.read(answers("/api/minecraft/mods"))) - before };
}

module.exports = { tab, until, holdSummary, holdGoal, privateWorlds, retryAccess, switchViews, lateWorld, lateRestore, keptCopies, panels, stays, shown, left, returned };
