"use strict";

const { chromeView, opened, watch } = require("./first");
const { sleep } = require("./run");

const TEAMS = ["910102", "910201", "910301", "910302", "910303", "910304", "910305", "910306", "910401", "910402"];
const AFTER = ["900101", "900102", "900201"];
const WORLDS = ["survival", "creative"];
const PARTY_EXPORT = "c9491f50-391f-46e9-a955-8577665723e2";
const PARTY_PORTRAITS = ["m1", "m1c1", "m2", "m4"];

// The outcome of each opening read, even when the page says nothing on
// failure. Names omit /api/ and GET. No body, address fragment or token is
// ever part of a check's name or failure report.
function visits(pages, shared, profiles) {
  const cases = [];
  for (const member of [false, true]) {
    const add = (page, reads, words, route = pages[page].path, variant = "") => {
      const name = [page, variant, member ? "Member" : "Visitor"].filter(Boolean).join(" ");
      cases.push({ name, page, route, member, reads, words });
    };
    const gate = (path) => ({ [path]: member ? 200 : 401 });
    const signIn = ["Sign in to"];
    if (member) add("checking", { me: 200, "lobby/glance": 200 }, ["Manage Lobby", "Your Cabinets are ready.", "Foundry: Off"]);
    else {
      add("welcome", {}, ["Welcome to The Lobby"]);
      add("signed-out", {}, ["You’re signed out"]);
    }
    add("not-found", {}, ["We can’t find that page"], "/nope");
    add("privacy", {}, ["Privacy"]);
    add("account", gate("me/devices"), member ? ["This device"] : signIn);
    add("devices", { "devices/profiles": profiles ? 200 : 503 }, [profiles ? "Both profiles are ready" : "profiles aren’t configured"]);
    add("wish", gate("wish"), member ? ["Family lists", "Watercolor set"] : signIn);
    add("wish-shared", { "POST wish/shared": 200 }, ["Watercolor set"], pages["wish-shared"].path + "#" + shared);
    add("lobby-admin", {
      ...gate("lobby/members"),
      ...(member && { "lobby/recap": 200, "lobby/status": 200 }),
    }, member ? ["Invite a Member", "Foundry recap", "Running version"] : signIn);
    if (member) {
      add("foundry", {
        me: 200,
        "foundry/admin/server": 200,
        "foundry/party": 200,
        ...Object.fromEntries(PARTY_PORTRAITS.map((id) => [`foundry/party/portraits/${PARTY_EXPORT}/${id}`, 200])),
        "foundry/recap": 200,
        "foundry/recap/draft": 200,
        "foundry/recap/group": 200,
      }, ["Foundry is stopped", "Start Foundry", "Open Foundry", "Your party", "What your group will see", "Group settings", "Save group"]);
      cases.at(-1).portraits = PARTY_PORTRAITS.length;
      cases.push({
        page: "foundry", route: pages.foundry.path, name: "foundry player", player: true,
        reads: { me: 200, "foundry/server": 200, "foundry/party": 200, "foundry/recap": 200 },
        words: ["Foundry is stopped", "Craig starts it", "Open Foundry"],
      });
    } else {
      add("foundry", { me: 200, "foundry/server": 401 }, signIn);
    }
    const launcher = { me: 200, ...gate("minecraft/server") };
    const admin = { me: 200 };
    if (member) {
      admin["minecraft/mods"] = 200;
      admin["minecraft/admin/players"] = admin["minecraft/admin/operators"] = 200;
      for (const world of WORLDS) {
        launcher[`minecraft/goal?world=${world}`] = 200;
        admin[`minecraft/admin/goal?world=${world}`] = admin[`minecraft/admin/restore?world=${world}`] = 200;
      }
    }
    add("minecraft", launcher, member ? ["Survival", "Creative", "Join from your device"] : signIn);
    add("minecraft-admin", admin, member ? ["Stand-in Builder", "Creative goal", "Survival operators", "Show backups"] : signIn);

    for (const variant of ["", "ten Teams", "Next Session", "both links"]) {
      const reads = { me: 200, "soccer/league": 200 };
      const words = ["Find a team"];
      if (member) {
        reads["soccer/me"] = reads["soccer/google"] = reads["soccer/icloud"] = 200;
        words.push("Remembered teams");
      }
      const query = new URLSearchParams();
      if (variant === "ten Teams" || variant === "both links") {
        for (const id of TEAMS) {
          query.append("team", id);
          reads[`soccer/teams/${id}`] = 200;
        }
        words.push("10 of 13 games selected");
      }
      if (variant === "Next Session" || variant === "both links") {
        for (const id of AFTER) {
          query.append("after", id);
          reads[`soccer/teams/${id}/next`] = 200;
        }
        words.push("Same name and coach", "More than one possible match", "Not signed up for next Session yet");
      }
      add("soccer", reads, words, pages.soccer.path + (variant ? "?" + query : ""), variant);
    }
  }
  for (const [page, denied] of Object.entries({
    wish: ["wish"],
    "lobby-admin": ["lobby/members"],
    minecraft: ["minecraft/server"],
    "minecraft-admin": [],
    foundry: ["foundry/server"],
  })) {
    const reads = Object.fromEntries(denied.map((path) => [path, 403]));
    reads.me = page === "foundry" ? [200, 200] : 200;
    cases.push({ page, route: pages[page].path, name: page + " without grant", denied: true, reads,
      words: ["You don’t have access", "You’re signed in as"] });
  }
  return cases;
}

// Installed before the first script. Count at fetch, before Chromium can
// serialize requests on its connections. In the extra refusal case, give
// every read API Gateway's answer twice. Only the site can finish the read.
function observe(refusals) {
  const send = window.fetch;
  const seen = window.lobbyReads = { active: 0, peak: 0, calls: {}, last: 0 };
  window.fetch = async (input, init) => {
    const url = new URL(input.url ?? input, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith("/api/")) return send(input, init);
    const method = init?.method ?? input.method ?? "GET";
    const world = url.searchParams.has("world") ? "?world=" + url.searchParams.get("world") : "";
    const key = (method === "GET" ? "" : method + " ") + url.pathname.slice(5) + world;
    if (["foundry/server", "foundry/admin/server"].includes(key) && !seen.calls.me?.some((r) => r.site)) {
      seen.earlyStatus = true;
    }
    const attempts = seen.calls[key] ??= [];
    if (key === "minecraft/server" && !attempts.length) {
      seen.firstStatus = !seen.calls.me?.some((r) => r.site) && !performance.getEntriesByName("started").length;
    }
    if ((key === "minecraft/mods" || key.startsWith("minecraft/admin/")) && !seen.calls.me?.some((r) => r.site)) {
      seen.earlyManagement = true;
    }
    const current = { status: 0 };
    attempts.push(current);
    seen.peak = Math.max(seen.peak, ++seen.active);
    try {
      const refuse = attempts.length <= refusals && (method === "GET" || key === "POST wish/shared");
      const response = refuse ? Response.json({ message: "Service Unavailable" }, { status: 503 }) : await send(input, init);
      current.status = response.status;
      current.site = response.headers.has("X-Lobby-Response");
      return response;
    } finally {
      seen.active--;
      seen.last = performance.now();
    }
  };
}

// Include mounted sections hidden by an admin tab. A page that drew its
// headings before receiving data must still finish every expected request.
function result({ reads, words, portraits = 0 }, refusals) {
  const { calls, active, peak, last, earlyStatus } = window.lobbyReads;
  const root = document.getElementById("root");
  const missing = words.filter((word) => !root.textContent.includes(word));
  if (portraits) {
    const imgs = Array.from(root.querySelectorAll("img.fd-party-portrait"));
    if (imgs.length !== portraits || imgs.some((img) => !img.src.startsWith("blob:") || !img.complete || img.naturalWidth === 0)) {
      missing.push(`party portraits (${imgs.length}/${portraits})`);
    }
  }
  if (Array.from(root.querySelectorAll("button")).some((button) => /^(Retry|Try again)/.test(button.textContent.trim()))) missing.push("still offering Retry");
  const extra = Object.keys(calls).filter((name) => !(name in reads));
  if (earlyStatus) extra.push("Foundry status before identity");
  if (window.lobbyReads.earlyManagement) extra.push("Minecraft management before identity");
  if ("minecraft/server" in reads && !window.lobbyReads.firstStatus) missing.push("Minecraft status before identity and React");
  const failed = Object.entries(reads).flatMap(([name, status]) => {
    const tries = calls[name] ?? [];
    const wanted = Array.isArray(status) ? status : [status];
    const answers = tries.filter((each) => each.site);
    const refused = tries.filter((each) => !each.site);
    if (refused.length >= refusals && refused.length <= 2 && refused.every((each) => each.status === 503) &&
        tries.at(-1)?.site && answers.length === wanted.length && answers.every((each, i) => each.status === wanted[i])) return [];
    return [name + " " + (tries.map((each) => each.status).join("/") || "missing")];
  });
  const ready = !active && !missing.length && !failed.length && !extra.length;
  const quiet = !active && performance.now() - last > (ready ? 150 : 2500);
  return { ready: ready && quiet, peak, failed, extra, missing, quiet };
}

async function readView(cdp, origin, visit, cookies, refusals) {
  const view = await chromeView(cdp, origin + visit.route, { cookies, early: `(${observe})(${refusals})` });
  try {
    const openedPage = await watch(view, opened);
    if (!openedPage.as || openedPage.page !== visit.page || openedPage.loads !== 1) return { ready: false, page: openedPage.page };
    const { reads, words, portraits = 0 } = visit;
    const look = `(${result})(${JSON.stringify({ reads, words, portraits })}, ${refusals})`;
    const until = Date.now() + 20000;
    let now;
    do {
      now = await view.read(look);
      if (now.quiet) break;
      await sleep(50);
    } while (Date.now() < until);
    return now;
  } finally {
    await view.close();
  }
}

module.exports = { visits, readView };
