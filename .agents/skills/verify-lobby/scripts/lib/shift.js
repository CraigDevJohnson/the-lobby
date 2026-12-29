"use strict";

const { chromeView, meet, opened, watch } = require("./first");
const { sleep } = require("./run");

const HOLD_MS = 1500;

function observe() {
  if (!PerformanceObserver.supportedEntryTypes.includes("layout-shift")) throw new Error("layout-shift is unavailable");
  let total = 0;
  const count = (entries) => {
    for (const entry of entries) if (!entry.hadRecentInput) total += entry.value;
  };
  const observer = new PerformanceObserver((list) => count(list.getEntries()));
  observer.observe({ type: "layout-shift", buffered: true });
  window.loadShift = () => {
    count(observer.takeRecords());
    const paint = performance.getEntriesByName("first-contentful-paint")[0]?.startTime;
    const reads = performance.getEntriesByType("resource").filter((entry) => entry.name.startsWith(location.origin + "/api/"));
    const next = document.querySelector('a[href^="/signin?next="]');
    return {
      total, paint, reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
      answers: reads.map(({ startTime, responseStart, responseStatus }) => ({ startTime, responseStart, responseStatus })),
      width: innerWidth, height: innerHeight, text: parseFloat(getComputedStyle(document.documentElement).fontSize),
      signIn: next && new URL(next.href).searchParams.get("next"),
    };
  };
}

async function loadShift(cdp, origin, route, { width, height, text }, cookies = {}) {
  const held = [];
  const view = await chromeView(cdp, origin + route, {
    cookies,
    early: `(${observe})()`,
    before: async (page) => {
      await page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
      await page.become({ text });
      await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
      await meet(page, "*/api/*", (requestId) => {
        held.push(sleep(HOLD_MS).then(() => page.send("Fetch.continueRequest", { requestId })).catch(() => false));
      });
    },
  });
  try {
    const ready = await watch(view, opened);
    const { page } = view;
    const until = Date.now() + 15000;
    let settled = false;
    while (!settled && Date.now() < until) {
      const idle = !page.pending.size;
      const reads = held.length;
      await page.settle();
      settled = idle && !page.pending.size && reads === held.length;
    }
    const seen = await view.read("window.loadShift()");
    if (!seen) throw new Error(`${route}: no layout-shift measurement`);
    const { answers, paint } = seen;
    const delayed = held.length > 0 && held.length === answers.length && (await Promise.all(held)).every(Boolean);
    const afterPaint = paint > 0 && answers.every(({ startTime, responseStart }) =>
      responseStart > paint && responseStart - startTime >= HOLD_MS - 1);
    const rightSize = seen.width === width && seen.height === height && seen.text === text;
    const valid = ready.as && ready.loads === 1 && settled && rightSize && seen.reduced && delayed && afterPaint;
    return { ...seen, valid, page: ready.page };
  } finally {
    await view.close();
  }
}

module.exports = { loadShift };
