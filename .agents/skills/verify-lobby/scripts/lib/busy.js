"use strict";

const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { ROOT, sleep } = require("./run");
const { launchBrowser } = require("./browser");
const { chromeView, opened, watch } = require("./first");
const { measure, WINDOWS, TEXTS } = require("./fit");
const { open } = require("./local");

const GATEWAY = '{"message":"Service Unavailable"}';
const HTML = "text/html; charset=utf-8";
const action = (route) => route === "/signin" ? "Continue signing in" : "Try again";
const busyPage = (r) => r.status === 503 && r.headers["content-type"] === HTML && r.headers["cache-control"] === "no-store" && r.body.includes("<h1>The Lobby is busy</h1>");

function countRequests(site, health) {
  return site.served.read().split("\n").filter((line) =>
    line.includes('"msg":"request"') && line.includes('"path":"/healthz"') === health).length;
}

async function occupy(site, ask, slots = 5) {
  const before = countRequests(site, true);
  const turn = (what) => ask(site.edge.url, "POST", `/cdn-cgi/stand-in/${what}`);
  const limit = await turn(`limit?at=5&hold=${slots === 5 ? 120000 : 800}`);
  if (limit.status !== 204) throw new Error("Could not set the five-slot limit");
  const unpooledRequest = () => {
    const req = http.get(site.edge.url + "/healthz", { agent: false }, (res) => res.resume());
    req.on("error", () => {});
    return req;
  };
  const requests = Array.from({ length: slots }, unpooledRequest);
  const release = async () => {
    if (!requests.length) return;
    for (const req of requests.splice(0)) req.destroy();
    if ((await turn("limit-off")).status !== 204) throw new Error("Could not release the slots");
  };
  for (let i = 0; i < 250; i++) {
    if (countRequests(site, true) === before + slots) return release;
    await sleep(20);
  }
  await release();
  throw new Error(`Did not occupy ${slots} slots`);
}

async function originalAnswers(bench, site, { ask, cookie, edgeFor, aim, madeUp }, signin) {
  const edge = site.edge.url;
  const direct = await ask(site.address, "GET", "/privacy", { headers: site.through, binary: true });
  const normal = await ask(edge, "GET", "/privacy", { binary: true });
  bench.is("busy: control, a 200 page passes through byte for byte",
    direct.status === 200 && normal.status === 200 && direct.body.equals(normal.body));

  const release = await occupy(site, ask, 4);
  try {
    const before = countRequests(site, false);
    const fifth = await ask(edge, "GET", "/privacy");
    bench.is("busy: control, four occupied slots still reach the site", fifth.status === 200 && countRequests(site, false) === before + 1);
  } finally {
    await release();
  }

  const bookmark = await ask(edge, "GET", "/foundry/admin");
  const missing = await ask(edge, "GET", "/nope");
  const entered = await ask(edge, "GET", "/signin?next=/wish", { headers: { Cookie: `CF_Authorization=${signin}` } });
  const session = cookie(entered, "site_session");
  const left = await ask(edge, "POST", "/signout", { headers: { Cookie: `site_session=${session}`, "Sec-Fetch-Site": "same-origin" } });
  const set = left.headers["set-cookie"] || [];
  bench.is("busy: passes redirects, Set-Cookie headers, and 404 through untouched",
    bookmark.status === 303 && bookmark.headers.location === "/foundry" &&
    missing.status === 404 && missing.body.includes("Page not found") &&
    entered.status === 303 && entered.headers.location === "/wish" && session &&
    left.status === 303 && left.headers.location === "/signed-out" &&
    set.some((c) => c.startsWith("site_signed_out=")) && set.some((c) => c.startsWith("site_signed_out_hold=")),
    [bookmark.status, missing.status, entered.status, left.status, set.length]);

  const examples = [
    ["/privacy", GATEWAY, { "X-Lobby-Response": "1" }],
    ["/soccer", '{"error":"site maintenance"}', {}],
    ["/wish", "The Lobby's screens have not been built.", { "Content-Type": "text/plain" }],
    ["/account", "\uFEFF" + GATEWAY, {}],
  ];
  const origin = http.createServer((req, res) => {
    const [, body, headers] = examples.find(([route]) => route === req.url) ??
      ["", GATEWAY, { "Retry-After": "9", "Set-Cookie": ["a=1; HttpOnly", "b=2; SameSite=Lax"] }];
    res.writeHead(503, { "Content-Type": "application/json", ...headers });
    res.end(body);
  });
  const port = await open(origin);
  bench.closing.push(() => { origin.close(); origin.closeAllConnections(); });
  const file = path.join(bench.work, "custom-origin.address");
  aim(file, `http://127.0.0.1:${port}`);
  const custom = await edgeFor(bench, file, { signinAud: madeUp(), originSecret: madeUp() });
  const changed = [];
  for (const [route, body, headers] of examples) {
    const r = await ask(custom.url, "GET", route, { binary: true });
    if (r.status !== 503 || !Buffer.from(body).equals(r.body) ||
        Object.entries(headers).some(([name, value]) => r.headers[name.toLowerCase()] !== value)) changed.push(route);
  }
  bench.is("busy: passes a site-written 503 through untouched", !changed.length, changed);
  const replaced = await ask(custom.url, "GET", "/foundry");
  bench.is("busy: preserves Retry-After and every Set-Cookie on a replaced gateway 503",
    busyPage(replaced) && replaced.headers["retry-after"] === "9" &&
    replaced.headers["set-cookie"]?.join("|") === "a=1; HttpOnly|b=2; SameSite=Lax");

  const source = fs.readFileSync(path.resolve(bench.scripts, "../../../../edge/busy-page/worker.js"), "utf8");
  const throwing = source.replace("const answer = await forward(request);", 'throw new Error("stand-in failure");');
  for (const armed of [true, false]) {
    const moduleFile = path.join(bench.work, `throw-${armed}.mjs`);
    fs.writeFileSync(moduleFile, armed ? throwing : throwing.replace("ctx.passThroughOnException();", ""));
    const broken = await edgeFor(bench, site.originFile, site.secrets, ["--worker", moduleFile]);
    const result = await ask(broken.url, "GET", "/privacy", { binary: true });
    if (armed) bench.is("busy: the original page survives a Worker exception", result.status === 200 && direct.body.equals(result.body));
    else bench.is("busy: control, the same exception without pass-through stops the request", result.status === 500);
  }
}

async function refused(bench, site, ask, visits, signin, admin) {
  const url = site.edge.url;
  for (const [app, wrong] of [["signin", admin], ["admin", signin]]) {
    for (const credential of ["", wrong]) {
      const r = await ask(url, "GET", "/" + app, { headers: { Cookie: `CF_Authorization=${credential}` } });
      bench.is(`busy: Access checks /${app} before the Worker with ${credential ? "another app's" : "no"} proof`,
        r.status === 302 && r.headers.location?.startsWith(`http://${site.edge.page}/cdn-cgi/access/login?app=${app}&`), r.status);
    }
  }
  const touched = [];
  const others = ["/api/me", "/assets/index.js", "/healthz", "/soccer/link/none.ics", "/nope", "/privacy/", "/Privacy"];
  for (const [method, route] of [
    ["POST", "/privacy"], ["POST", "/signout"], ["TRACE", "/privacy"],
    ...others.map(route => ["GET", route]),
  ]) {
    const r = await ask(url, method, route);
    if (r.status !== 503 || r.headers["content-type"] !== "application/json" || r.body !== GATEWAY) touched.push(`${method} ${route}`);
  }
  bench.is("busy: non-page addresses and non-GET requests keep the gateway 503 untouched", !touched.length, touched);

  const before = site.edge.read().length;
  const goBefore = site.served.read().length;
  const wish = await ask(url, "GET", "/wish/shared?private=example429");
  const sign = await ask(url, "GET", "/signin?next=/wish&private=example429", { headers: { Cookie: `CF_Authorization=${signin}` } });
  const lines = site.edge.read().slice(before) + site.served.read().slice(goBefore);
  const printed = lines + wish.body + sign.body;
  bench.is("busy: busy page HTML and logs hold no part of the request URL",
    busyPage(wish) && busyPage(sign) && lines.includes("refused past the limit") &&
    !["/wish/shared", "/signin", "example429", "private=", "next=", "127.0.0.1"].some((s) => printed.includes(s)));

  const failed = [];
  for (const { route, role, cookies } of visits) {
    const Cookie = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ");
    const r = await ask(url, "GET", route + "?check=1", { headers: { Cookie } });
    if (!busyPage(r) || r.headers["retry-after"] !== undefined || !r.body.includes(`>${action(route)}</button>`)) failed.push(role + " " + route);
  }
  bench.is("busy: every page address and /signin answers 503 no-store busy HTML for Visitors and Members", !failed.length, failed);
}

const INSPECT = `(() => {
  const buttons = document.querySelectorAll("button");
  const headings = document.querySelectorAll("h1");
  return {
    ready: document.readyState === "complete" && document.documentElement.lang === "en" &&
      document.title === "The Lobby is busy" && document.querySelectorAll("main").length === 1 &&
      headings.length === 1 && headings[0].textContent === document.title && buttons.length === 1 &&
      performance.getEntriesByType("resource").every(r => !r.name.startsWith(location.origin)),
    button: buttons[0]?.innerText,
    documentId: (window.lobbyVerifyDocumentId ??= Math.random()),
    background: getComputedStyle(document.body).backgroundColor
  };
})()`;

async function inspect(view, label, previousDocument) {
  const until = Date.now() + 5000;
  do {
    const seen = await view.read(INSPECT).catch(() => null);
    if (seen?.ready && seen.button === label && seen.documentId !== previousDocument) return seen;
    await sleep(40);
  } while (Date.now() < until);
  return null;
}

async function showAll(bench, edge, browser, visits) {
  const missed = [];
  const queue = visits.slice();
  const before = edge.read().length;
  async function openNext() {
    while (queue.length) {
      const { route, role, cookies } = queue.shift();
      const view = await browser.open(route, cookies);
      try {
        const seen = await inspect(view, action(route));
        const requests = view.page?.requests;
        if (!seen || (requests && (requests.length !== 1 || requests[0] !== `503 GET ${route}`))) missed.push(role + " " + route);
      } finally {
        await view.close();
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, openNext));
  const lines = edge.read().slice(before).trim().split("\n").filter(Boolean).map((s) => JSON.parse(s));
  const responses = lines.filter((r) => r.did === "returned busy page" && r.status === 503 && r.cache === "no-store");
  const refusals = lines.filter((r) => r.did === "refused past the limit" && r.taken === 5);
  bench.is(`busy: every page address and /signin shows the busy page in ${browser.name}`,
    !missed.length && responses.length === visits.length && refusals.length === visits.length,
    { missed, documents: responses.length, refusals: refusals.length });
}

async function staysBusy(browser) {
  const view = await browser.open("/privacy?stay=full");
  try {
    const first = await inspect(view, "Try again");
    await sleep(900);
    if (!first || (await view.read(INSPECT))?.documentId !== first.documentId) return false;
    await view.press("Try again");
    const second = await inspect(view, "Try again", first.documentId);
    await sleep(900);
    return second && (await view.read(INSPECT))?.documentId === second.documentId && (!view.page || view.page.requests.length === 2);
  } catch {
    return false;
  } finally {
    await view.close();
  }
}

async function fit(bench, cdp, url, signin) {
  const failures = [];
  for (const route of ["/privacy", "/signin"]) {
    const cookies = route === "/signin" ? { CF_Authorization: signin } : {};
    for (const [width, height] of WINDOWS) {
      for (const text of TEXTS) {
        const backgrounds = new Set();
        for (const scheme of ["light", "dark"]) {
          const view = await chromeView(cdp, url + route, {
            cookies,
            before: async (page) => {
              await page.become({ width, height, text });
              await page.send("Emulation.setEmulatedMedia", { features: [
                { name: "prefers-reduced-motion", value: "reduce" },
                { name: "prefers-color-scheme", value: scheme },
              ] });
            },
          });
          try {
            const seen = await inspect(view, action(route));
            const { faults, as } = await view.read(`(${measure})(${width})`);
            await view.page.press("Tab");
            const first = await view.read('document.activeElement === document.querySelector("button")');
            if (!seen || faults.length || as.width !== width || as.text !== text || !first) {
              failures.push({ route, width, text, scheme, faults, first });
            }
            if (seen) backgrounds.add(seen.background);
          } finally {
            await view.close();
          }
        }
        if (backgrounds.size !== 2) failures.push({ route, width, text, reason: "same background in both modes" });
      }
    }
  }
  bench.is("busy: light and dark pages fit a phone at larger text with the button first in focus order", !failures.length, failures);
}

async function recover(bench, site, { browser, visit, view, label, seen }) {
  const { route, page, expected = route, text, keyboard, destination } = visit;
  const before = site.served.read().length;
  if (keyboard && view.page) {
    await view.page.press("Tab");
    await view.page.press("Enter");
  } else {
    await view.press(label);
  }
  const loaded = await watch(view, (state) => opened(state) && state.page === page, 8000);
  const loc = await view.read("location.pathname + location.search + location.hash");
  const content = !text || await visible(view, text);
  const asked = site.served.read().slice(before);
  const extraSignIn = destination && asked.includes('"path":"/signin"');
  bench.is(`busy: ${browser.name} recovers ${visit.name} on the first press`,
    seen && loaded.as && loc === expected && content && !extraSignIn,
    { busy: !!seen, opened: loaded.as, page: loaded.page, sameAddress: loc === expected, content, extraSignIn });
}

async function visible(view, words) {
  const until = Date.now() + 8000;
  do {
    if (await view.read(`document.body.innerText.includes(${JSON.stringify(words)})`).catch(() => false)) return true;
    await sleep(50);
  } while (Date.now() < until);
  return false;
}

async function busy(bench, helpers) {
  const { ask, cookie, siteFor } = helpers;
  const [{ PAGES }, { TOOLS }] = await Promise.all(
    ["pages.ts", "tools.ts"].map((name) => import(pathToFileURL(path.join(ROOT, "web/src", name)))),
  );
  const routes = ["/", "/signin", ...Object.values(PAGES).flatMap(p => p.path ?? []), ...TOOLS.filter(t => t.opens).map(t => t.href)];
  const site = await siteFor(bench);
  const session = await site.signedIn("owner@example.test", ...TOOLS.map((t) => t.id));
  const call = site.callAs(session);
  const own = await call("PUT", "/api/wish/lists", {
    id: "a".repeat(32), kind: "personal", name: "Robin", revision: 0,
    wishes: [{ id: "b".repeat(32), title: "Watercolor set" }],
  });
  const { share } = await call("POST", "/api/wish/share", {
    id: own.id, kind: own.kind, revision: own.revision, action: "enable",
  });
  const signin = (await site.edge.signIn("signin", "owner@example.test")).token;
  const admin = (await site.edge.signIn("admin", "adult@example.test")).token;
  const visits = ["Visitor", "Member"].flatMap(role => routes.map(route => {
    const cookies = role === "Member" ? { site_session: session } : {};
    if (route === "/signin") cookies.CF_Authorization = signin;
    if (route === "/admin") cookies.CF_Authorization = admin;
    if (route === "/signed-out" && role === "Visitor") cookies.site_signed_out = "1";
    return { role, route, cookies };
  }));
  await originalAnswers(bench, site, helpers, signin);

  const { url } = site.edge;
  const { cdp } = await launchBrowser(bench.work, path.join(bench.work, "browser.log"), ({ pid }) => bench.pids.push(pid));
  bench.closing.push(() => cdp.close());
  const browsers = [{ name: "Chromium", open: (route, cookies) => chromeView(cdp, url + route, { cookies }) }];
  const { noWebKit, buildWebKit, launchWebKit } = require(path.join(bench.scripts, "lib/webkit.js"));
  const skip = noWebKit();
  if (skip) {
    bench.skip("busy: every page address and /signin shows the busy page in WebKit", skip);
  } else {
    const wk = await launchWebKit(buildWebKit(bench.work), bench.work, path.join(bench.work, "webkit.log"), ({ pid }) => bench.pids.push(pid));
    bench.closing.push(wk.close);
    browsers.push({
      name: "WebKit",
      async open(route, cookies) {
        const view = await wk.view(url + route, "", cookies);
        return { ...view, press: () => view.read('document.querySelector("button").click()') };
      },
    });
  }

  const entered = await ask(url, "GET", "/signin?next=/wish", { headers: { Cookie: `CF_Authorization=${signin}` } });
  const justSignedIn = cookie(entered, "site_session");
  const recoveries = [
    { name: "a Visitor's root query", route: "/?from=bookmark", page: "welcome", expected: "/lobby?from=bookmark" },
    { name: "a Member's root query", route: "/?from=bookmark", page: "checking", cookies: { site_session: session }, expected: "/vip?from=bookmark", text: "Your Cabinets are ready." },
    { name: "the original query", route: "/privacy?check=again", page: "privacy", keyboard: true },
    { name: "the shared wish and its fragment", route: `/wish/shared?ref=check429#${share.token}`, page: "wish-shared", text: "Watercolor set" },
    { name: "the old Foundry bookmark", route: "/foundry/admin", page: "foundry", cookies: { site_session: session }, expected: "/foundry" },
    { name: "sign-in and its return address", route: "/signin?next=/wish", page: "wish", cookies: { CF_Authorization: signin }, expected: "/wish", text: "Family lists" },
    { name: "the destination without repeating sign-in", route: "/wish", page: "wish", cookies: { site_session: justSignedIn }, text: "Family lists", destination: true },
  ];

  // Open every retry during one hold. A late file from a recovered page
  // could take one of the next hold's five slots.
  const waiting = [];
  const release = await occupy(site, ask);
  const before = countRequests(site, false);
  try {
    await refused(bench, site, ask, visits, signin, admin);
    for (const browser of browsers) await showAll(bench, site.edge, browser, visits);
    const stable = await Promise.all(browsers.map(staysBusy));
    bench.is("busy: does not reload automatically or loop while the site stays full", stable.every(Boolean), stable);
    await fit(bench, cdp, url, signin);
    for (const browser of browsers) {
      for (const visit of recoveries) {
        const view = await browser.open(visit.route, visit.cookies);
        const label = action(visit.route.split("?")[0]);
        const seen = await inspect(view, label);
        waiting.push({ browser, visit, view, label, seen });
      }
    }
    bench.is("busy: no refused document reached Go", countRequests(site, false) === before);
  } finally {
    await release();
  }

  for (const tab of waiting) {
    try {
      await recover(bench, site, tab);
    } finally {
      await tab.view.close();
    }
  }
}

module.exports = { busy };
