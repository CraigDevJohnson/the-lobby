"use strict";

const assert = require("node:assert/strict");
const { find } = require("./lib/aria");
const { capture, withPage } = require("./lib/browser");
const { chromeView } = require("./lib/first");
const { liveRun, sleep } = require("./lib/run");
const { addressOf } = require("./lib/site");

const LONG = "mountains-and-caverns-on-the-eastern-shore.camp.mc.example.test";
const CASES = ["long", "edition", "trouble", "mixed", "unknown", "later", "first", "missing", "access", "slow"];

function board({ worlds }, count, mode) {
  assert.deepEqual(worlds.map((world) => world.id), ["survival", "creative"]);
  const [survival, creative] = worlds;
  assert.equal(survival.state, "stopped");
  assert.equal(creative.state, "ready");
  const adventure = { id: "adventure", name: "Adventure", state: "stopped" };
  worlds.push(adventure);
  if (count === 4) worlds.push({ id: "camp", name: "Camp", state: "stopped" });
  const last = worlds.at(-1);
  last.name += " on the Far Side of the Mountains";
  last.connection = { java: { address: LONG, port: 25566 }, bedrock: { address: LONG, port: 19133 } };
  if (count === 4) adventure.connection = { java: { address: "adventure.mc.example.test" } };

  switch (mode) {
    case "edition":
      survival.state = "ready";
      delete survival.connection.bedrock;
      delete creative.connection.bedrock;
      break;
    case "access":
      creative.name = "Early answer";
      break;
    case "trouble":
      survival.state = "failed";
      adventure.state = "maintenance";
      if (count === 4) last.state = "stopping";
      break;
    case "mixed":
      survival.state = "unknown";
      break;
    case "unknown":
      for (const world of worlds) world.state = "unknown";
      break;
    case "later":
      survival.state = "stopping";
      break;
    case "missing":
      survival.state = "stopping";
      for (const world of worlds.slice(2)) world.state = "maintenance";
      delete creative.connection;
      break;
    case "slow":
      survival.state = "starting";
      break;
  }
  return { ...survival, worlds };
}

async function checkWorlds(page, run, count) {
  let mode;
  let reads;
  let failure;
  async function rewriteRead({ requestId, request, responseStatusCode }) {
    const pass = () => page.send("Fetch.continueRequest", { requestId });
    if (request.method !== "GET" || responseStatusCode !== 200) return pass();
    if (request.url === page.origin + "/api/me") {
      if (mode !== "access" && mode !== "edition") return pass();
      for (let i = 0; i < 100 && !reads && !failure; i++) await sleep(50);
      assert.equal(reads, 1, "Status must start before identity answers");
      if (mode === "edition") return pass();
      return page.send("Fetch.fulfillRequest", { requestId, responseCode: 500, body: "" });
    }
    const { body, base64Encoded } = await page.send("Fetch.getResponseBody", { requestId });
    const data = JSON.parse(base64Encoded ? Buffer.from(body, "base64").toString() : body);
    const failed = mode === "first" || (mode === "later" && reads > 0);
    await page.send("Fetch.fulfillRequest", {
      requestId,
      responseCode: failed ? 502 : 200,
      responseHeaders: [{ name: "Content-Type", value: "application/json" }, { name: "Cache-Control", value: "no-store" }],
      body: Buffer.from(JSON.stringify(failed ? {} : board(data, count, mode))).toString("base64"),
    });
    reads++;
  }
  const off = page.cdp.on(({ method, params, sessionId }) => {
    if (sessionId !== page.sessionId || method !== "Fetch.requestPaused") return;
    rewriteRead(params).catch((error) => {
      failure = error;
      page.send("Fetch.failRequest", { requestId: params.requestId, errorReason: "Failed" }).catch(() => {});
    });
  });
  try {
    const patterns = ["/api/minecraft/server", "/api/me"].map((path) => ({ urlPattern: page.origin + path, requestStage: "Response" }));
    await page.send("Fetch.enable", { patterns });
    for (const example of CASES) {
      mode = example;
      reads = 0;
      let state = await page.open("/minecraft");
      if (failure) throw failure;
      assert.equal(reads, 1);
      if (mode === "access") {
        await capture(run, page, "worlds-" + count + "-access", state);
        assert.doesNotMatch(state.title + state.snapshot, /Early answer|Survival|Creative|Adventure|\.mc\.example\.test/);
        const retry = find(state.tree, { role: "button", name: "Retry" });
        assert.equal(retry.length, 1);
        mode = "recovered";
        await page.click(retry[0]);
        state = await page.settle();
        assert.equal(reads, 2, "Retry must fetch fresh status");
        assert.doesNotMatch(state.title + state.snapshot, /Early answer/);
        assert.match(state.title, /Creative is ready/);
      }
      if (mode === "later" || mode === "slow") {
        assert.match(state.snapshot, mode === "later" ? /Stopping/ : /Starting/);
        if (mode === "later") {
          for (let i = 0; i < 100 && reads === 1 && !failure; i++) await sleep(100);
        } else {
          const done = page.cdp.waitFor("Emulation.virtualTimeBudgetExpired", (_, message) => message.sessionId === page.sessionId, 45000);
          await page.send("Emulation.setVirtualTimePolicy", { policy: "pauseIfNetworkFetchesPending", budget: 245000 });
          await done;
        }
        if (failure) throw failure;
        assert(reads > 1, "Expected another status read");
        state = await page.settle();
      }
      await capture(run, page, "worlds-" + count + "-" + mode, state, true);
      const { tree, snapshot } = state;
      assert.equal(find(tree, { role: "button", name: "Check again" }).length, Number(mode === "first"));
      const cards = await page.read('document.querySelectorAll(".mc-server").length');
      assert.equal(cards, mode === "first" ? 0 : count);
      if (mode === "long") {
        assert(snapshot.includes(LONG + ":25566"));
        const order = await page.read('[...document.querySelectorAll(".mc-server")].map((card) => card.dataset.world)');
        assert.deepEqual(order, ["creative", "survival", "adventure", "camp"].slice(0, count));
        assert(await page.read("document.documentElement.scrollWidth <= innerWidth"), "The board is wider than the page");
        const [link] = find(tree, { role: "link", name: "Creative, go to address" });
        assert(link, "Missing shortcut to Creative");
        await page.click(link);
        await page.press("Tab");
        const [copy] = find(await page.tree(), { role: "button", name: "Copy address, Java, Creative" });
        assert(copy?.states.includes("focused"), "The ready shortcut should lead to Copy address");
        const [steps] = find(tree, { role: "link", name: "How to join with Java Edition" });
        await page.click(steps);
        const [back] = find(await page.tree(), { role: "link", name: "Back to Creative" });
        await page.click(back);
        await page.press("Tab");
        const [again] = find(await page.tree(), { role: "button", name: "Copy address, Java, Creative" });
        assert(again?.states.includes("focused"), "The guide should return to the ready address");
        const [bedrock] = find(tree, { role: "radio", name: "Bedrock" });
        await page.click(bedrock);
        await page.settle();
      }
      if (mode === "edition") {
        const [bedrock] = find(tree, { role: "radio", name: "Bedrock" });
        assert(bedrock.states.includes("checked"));
        assert.match(snapshot, /status: Survival and Creative are ready\. Only Java addresses are available\./);
        assert.doesNotMatch(snapshot, /ready to join/i);
        const [java] = find(tree, { role: "radio", name: "Java Edition" });
        await page.click(java);
        await page.settle();
      }
      if (mode === "trouble") {
        assert.match(state.title, /Survival didn’t start/);
        assert.match(await page.read('document.querySelector(".mc-lead").textContent'), /Survival didn’t start\. Creative is up/);
        assert.match(snapshot, /Didn’t start/);
        assert.match(snapshot, /Down for maintenance/);
        if (count === 4) assert.match(snapshot, /Stopping/);
      }
      if (["mixed", "unknown", "later"].includes(mode)) {
        assert.equal(find(tree, { role: "button", name: "Check status again" }).length, 1);
        assert.equal(find(tree, { role: "paragraph", text: "Status unknown" }).length, mode === "mixed" ? 1 : count);
      }
      if (mode === "missing") {
        assert.match(state.title, /Creative is ready/);
        assert.doesNotMatch(snapshot, /button "(Start |Copy address, Java, Creative)/);
        assert.doesNotMatch(snapshot, /Tell someone|Copy message/);
        assert.match(snapshot, /Creative is up, but there’s no address yet/);
        assert.doesNotMatch(snapshot, /Start the one you want/);
      }
      if (mode === "slow") assert.match(snapshot, /taking longer than usual/);
      console.log("PASS", count, example, reads, "status reads");
    }
  } finally {
    off();
  }
}

async function main() {
  const run = liveRun();
  assert(run.options.signIn && run.minecraft.kind === "stand-in" && run.browser, "Use the local Minecraft stand-in");
  await withPage(run, async (browser) => {
    for (const count of [3, 4]) {
      const view = await chromeView(browser.cdp, addressOf(run) + "/minecraft", { before: (page) => page.become(run.device || {}) });
      try {
        const { page } = view;
        const one = async (role, name) => {
          const hits = find((await page.settle()).tree, { role, name });
          assert.equal(hits.length, 1, name);
          return hits[0];
        };
        await page.click(await one("link", "Sign in"));
        await page.fill(await one("textbox", "Email"), "miner@example.test");
        await page.click(await one("button", "Sign in"));
        await one("button", "Start Survival");
        await checkWorlds(page, run, count);
      } finally {
        await view.close();
      }
    }
  });
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
