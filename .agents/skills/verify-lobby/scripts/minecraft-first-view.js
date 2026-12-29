"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { withPage } = require("./lib/browser");
const { liveRun, evidenceDir } = require("./lib/run");
const { until } = require("./lib/waiting");

function watchStart() {
  const observer = new MutationObserver(() => {
    const start = [...document.querySelectorAll("button")].find((button) => button.textContent.trim() === "Start Survival");
    if (!start || start.disabled || start.ariaDisabled === "true" || !start.checkVisibility()) return;
    window.startReady = performance.now();
    observer.disconnect();
  });
  observer.observe(document, { childList: true, subtree: true, attributes: true });
}

function timing() {
  const reads = performance.getEntriesByType("resource")
    .filter((r) => r.name === location.origin + "/api/me" || r.name === location.origin + "/api/minecraft/server")
    .map((r) => ({ path: new URL(r.name).pathname, sent: r.startTime, answered: r.responseEnd, status: r.responseStatus }));
  return { startMs: window.startReady, reads };
}

async function measure(page) {
  await page.send("Network.setCacheDisabled", { cacheDisabled: true });
  const script = await page.send("Page.addScriptToEvaluateOnNewDocument", { source: `(${watchStart})()` });
  try {
    await page.open("/minecraft");
    assert(await until(page, "window.startReady"), "Start Survival did not appear");
    const result = await page.read(`(${timing})()`);
    assert.deepEqual(result.reads.map((r) => r.path).sort(), ["/api/me", "/api/minecraft/server"]);
    assert(result.reads.every((r) => r.status === 200 && r.answered <= result.startMs));
    return result;
  } finally {
    await page.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: script.identifier });
    await page.send("Network.setCacheDisabled", { cacheDisabled: false });
  }
}

async function main() {
  const run = liveRun();
  assert(run.options.signIn && run.minecraft.kind === "stand-in" && run.browser, "Use a signed-in browser with the Minecraft stand-in");
  const result = await withPage(run, measure);
  const line = JSON.stringify({ run: run.run, ...result });
  fs.appendFileSync(path.join(evidenceDir(run), "minecraft-first-view.jsonl"), line + "\n");
  console.log(line);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
