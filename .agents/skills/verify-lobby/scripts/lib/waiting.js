"use strict";

// Does Minecraft Admin leave a Member where they are while its answers come
// in? Its sections are there before the mods, so what arrives above the one a
// Member is using must not move it. The browser's own scroll anchoring is off
// here, since not every browser has it. checks.js says who opens the page and
// what the backend is slow with.

const { Page } = require("./page");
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
  await page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 500 });
  await page.send("Page.addScriptToEvaluateOnNewDocument", { source: `(${look})();${more}` });
  return page;
}

// until waits for what the page shows once its answers are in, and then for
// the page to stop changing.
async function until(page, expression) {
  for (let i = 0; i < 200 && !(await page.read(`Boolean(${expression})`)); i++) await sleep(50);
  const there = await page.read(`Boolean(${expression})`);
  await page.settle();
  return there;
}

// stays opens the page at every size, uses one element of it, and says how far
// that moved by the time the answers were in.
async function stays(cdp, origin, session, { route = "/minecraft/admin", use, wheel = 0, then }) {
  return Promise.all(
    WINDOWS.map(async (size) => {
      const page = await tab(cdp, origin, session, size);
      await page.open(route);
      const early = !(await page.read(`Boolean(${then})`));
      await page.read(`(() => { const el = ${use}; el.scrollIntoView({ block: "center" }); el.focus({ preventScroll: true }); })()`);
      if (wheel) {
        await page.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 200, y: 400, deltaX: 0, deltaY: wheel });
        await page.settle(1000);
      }
      const goals = await page.read(`document.getElementById("goals").getBoundingClientRect().top + scrollY - innerHeight`);
      await page.read(`(${watch})(${use})`);
      const came = await until(page, then);
      const { moved } = await page.read("window.seen");
      return { size: size.join(" by "), waited: early && came, moved, goals, stay: moved <= 2 };
    }),
  );
}

// shown says whether the page ever showed a section while the mods' answer,
// held in the page itself, was still to come, and what it says in the end.
async function shown(cdp, origin, session) {
  const hold = `const ask = window.fetch; window.fetch = async (...all) => { if (all[0] === "/api/minecraft/mods") await new Promise((done) => setTimeout(done, 1500)); return ask(...all); };`;
  const page = await tab(cdp, origin, session, WINDOWS[0], hold);
  await page.open("/minecraft/admin");
  const { sections } = await page.read("window.seen");
  return { sections, says: await page.read(`document.querySelector("main").innerText.replace(/\\s+/g, " ").slice(0, 120)`) };
}

module.exports = { stays, shown };
