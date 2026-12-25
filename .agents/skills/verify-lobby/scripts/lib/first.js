"use strict";

// Does a page open for somebody whose browser has none of its files, while
// Cloudflare has none either and the site answers only so many requests at
// once? And when a file is refused, does the page ask for it again, or say so?
// checks.js says which pages are opened, in which browser, and what is refused.

const { find } = require("./aria");
const { Page } = require("./page");
const { sleep } = require("./run");

// The files a page's HTML names, by what they are.
function named(html) {
  const found = { scripts: new Set(), sheets: new Set(), icons: new Set(), others: new Set() };
  for (const [tag] of html.matchAll(/<(?:script|link)\b[^>]*>/g)) {
    const file = /\b(?:src|href)="([^"]+)"/.exec(tag)?.[1];
    if (!file) continue;
    if (tag.startsWith("<script") || tag.includes('rel="modulepreload"')) found.scripts.add(file);
    if (tag.includes('rel="stylesheet"')) found.sheets.add(file);
    if (/rel="(apple-touch-)?icon"/.test(tag)) found.icons.add(file);
    if (tag.includes('rel="manifest"')) found.others.add(file);
  }
  return found;
}

// This runs in the page. It gives every file the browser asked the site for
// until the load event, whatever named it, and every script and stylesheet
// until React has started, since a screen can ask for more of them as it
// starts. It also gives the ones that a stylesheet asked for, whenever that
// was. Answers of the API are not files.
const FILES = `(async () => {
  if (document.readyState !== "complete") await new Promise((done) => addEventListener("load", done));
  await document.fonts.ready;
  await new Promise((done) => setTimeout(done));
  const { loadEventStart } = performance.getEntriesByType("navigation")[0];
  const reactStart = performance.getEntriesByName("started")[0]?.startTime ?? Infinity;
  const asked = performance.getEntriesByType("resource")
    .map(({ name, initiatorType, startTime }) => ({ file: name.replace(location.origin, ""), sheet: initiatorType === "css", startTime }))
    .filter(({ file }) => /^[/](?!api[/]|cdn-cgi[/])/.test(file))
    .map((each) => ({ ...each, early: each.startTime < loadEventStart || (/[.](js|css)$/.test(each.file) && each.startTime < reactStart) }));
  const files = (wanted) => [...new Set(asked.filter(wanted).map(({ file }) => file))];
  return {
    page: files(({ sheet, early }) => early && !sheet),
    sheet: files(({ sheet }) => sheet),
    manifest: document.querySelector("link[rel=manifest]")?.getAttribute("href"),
  };
})()`;

// The most files a page can wait for at one time. A stylesheet asks for its
// fonts once it is in, so the first of them takes its place. Chrome and Safari
// ask for the icons after the load event, when nothing here is on its way.
// Firefox asks for them once the scripts are in, beside the fonts.
function most(names, asked) {
  const page = new Set([...names.scripts, ...names.sheets, ...names.others, ...asked.page]);
  const first = [...page, ...asked.sheet.slice(1)];
  const later = [...asked.sheet, ...names.icons];
  return later.length > first.length ? later : first;
}

// A file's name without what the build adds to it: Admin.js for Admin-CxZWpfYW.js.
const plainName = (file) => file.replace(/^.*\//, "").replace(/-[\w-]{8}(?=\.\w+$)/, "");

// This runs in the page. It only looks, and leaves a mark, which a page that is
// loaded again has lost. A page that React has not taken over answers no press,
// however whole it looks, and one that it has taken over twice answers each
// twice. React empties a page whose screen it cannot draw. What says that the
// page is at work is a part marked busy, or a status that ends in "…".
const LOOK = `(() => {
  const root = document.getElementById("root");
  const sheets = [...document.querySelectorAll("link[rel=stylesheet][href^='/assets/'], head > style")];
  const busy = [...document.querySelectorAll("[aria-busy=true]")].map(({ localName }) => "<" + localName + " aria-busy>");
  const statuses = [...document.querySelectorAll("[role=status]")].map((each) => each.innerText.trim()).filter((text) => text.endsWith("…"));
  return {
    page: root?.dataset.initial,
    started: Object.keys(root ?? {}).filter((key) => key.startsWith("__reactContainer$")).length === 1,
    drawn: Boolean(root?.innerText.trim()),
    styled: sheets.length > 0 && sheets.every(({ sheet }) => sheet?.cssRules.length > 0),
    says: document.querySelector("[data-recover]")?.innerText ?? "",
    still: [...busy, ...statuses].join(" "),
    load: (window.lobbyVerify ??= Math.random()),
  };
})()`;

const opened = (now) => Boolean(now.page && now.started && now.drawn && now.styled && !now.says);
const gaveUp = (now) => Boolean(now.says);

// A new person's view of a page in Chrome, with nothing kept from another.
// before is given the empty tab, to change it before the page is in. early is a
// script that every page in the tab runs before its own.
async function chromeView(cdp, address, { cookies = {}, before = () => {}, early = "" } = {}) {
  const { origin } = new URL(address);
  const { browserContextId } = await cdp.send("Target.createBrowserContext");
  await cdp.send("Storage.setCookies", { browserContextId, cookies: Object.entries(cookies).map(([name, value]) => ({ name, value, url: origin })) });
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank", browserContextId });
  const page = await Page.attach(cdp, targetId, origin);
  await before(page);
  if (early) await page.send("Page.addScriptToEvaluateOnNewDocument", { source: early });
  await page.send("Page.navigate", { url: address });
  return {
    page,
    read: (expression) => page.read(expression),
    async press(name) {
      const [button] = find(await page.tree(), { role: "button", name });
      if (button) await page.click(button);
    },
    close: () => cdp.send("Target.disposeBrowserContext", { browserContextId }),
  };
}

// meet hands each request of a tab in Chrome for an address like this one to
// work before it leaves the browser. work lets it go or answers it.
function meet(page, address, work) {
  page.cdp.on(({ method, params, sessionId }) => {
    if (method === "Fetch.requestPaused" && sessionId === page.sessionId) work(params.requestId);
  });
  return page.send("Fetch.enable", { patterns: [{ urlPattern: address }] });
}

// watch looks at a view until the page is as wanted, or until so long has
// passed. It says what it saw last, and how often the page was loaded since
// the view was opened.
async function watch(view, wanted, ms = 15000) {
  const loads = (view.loads ??= new Set());
  const began = Date.now();
  let now = {};
  do {
    // Between two documents there is nothing to read.
    now = await view.read(LOOK).catch(() => ({}));
    if (now.page) loads.add(now.load);
    if (wanted(now)) break;
    await sleep(50);
  } while (Date.now() - began < ms);
  return { ...now, as: wanted(now), loads: loads.size, ms: Date.now() - began };
}

module.exports = { FILES, named, most, plainName, opened, gaveUp, chromeView, meet, watch };
