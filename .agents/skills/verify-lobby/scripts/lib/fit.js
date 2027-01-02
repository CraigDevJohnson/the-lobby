"use strict";

// Does every page fit a phone, and a phone with larger text? A page is at
// fault when it is wider than the window, so that it scrolls sideways (WCAG
// 2.2, 1.4.10 Reflow), and when a control it shows is smaller than 24 by 24 px
// (2.5.8 Target Size), or 44 by 44 px in a header. A header may also be no
// taller than HEADERS says. checks.js says which pages are opened, and as whom.

const path = require("node:path");
const { Page } = require("./page");

const WINDOWS = [
  [320, 640],
  [390, 844],
];
// The browser's default text size, as a person sets it: the usual one, and twice that.
const TEXTS = [16, 32];

// The tallest a header may be in px, its border included, by the window's width
// and the text size (#468). The VIP Lobby's limits are for a Member with every
// grant and the lights playing. Its two at 16 px text are what it measured on
// main at fbc9affc.
const HEADERS = {
  "page-header": { 320: { 16: 100, 32: 256 }, 390: { 16: 60, 32: 211 } },
  "lobby-header": { 320: { 16: 212, 32: 288 }, 390: { 16: 112, 32: 253 } },
};

const LIGHTS = "Member with the lights playing";

// measure runs in the page, and only looks.
function measure(width) {
  const name = (el) => {
    const words = (el.getAttribute("aria-label") || el.innerText || el.labels?.[0]?.innerText || "").replace(/\s+/g, " ").trim();
    return `${[el.localName, ...el.classList].join(".")}${words ? ` "${words.slice(0, 40)}"` : ""}`;
  };
  // Is a link part of a sentence? Other links beside it are not words around it.
  const amongWords = (el) => [...el.parentElement.childNodes].some((node) => node !== el && !(node instanceof HTMLAnchorElement) && /[\p{L}\p{N}]/u.test(node.textContent));
  const faults = [];
  const root = document.documentElement;
  const header = document.querySelector(".page-header, .lobby-header");

  if (root.scrollWidth > width) {
    // The innermost element whose box or own words reach furthest, but for what
    // it or a box around it cuts off.
    const cuts = (el) => getComputedStyle(el).overflowX !== "visible";
    const isCut = (el) => {
      for (let at = el.parentElement; at !== document.body; at = at.parentElement) if (cuts(at)) return true;
      return false;
    };
    const rightOf = (node) => {
      const all = document.createRange();
      all.selectNode(node);
      return all.getBoundingClientRect().right;
    };
    let furthest = null;
    let reach = width;
    for (const el of document.querySelectorAll("body *")) {
      const words = cuts(el) ? [] : [...el.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE);
      const right = Math.max(el.getBoundingClientRect().right, ...words.map(rightOf));
      if (right <= width || right < reach || isCut(el)) continue;
      furthest = el;
      reach = right;
    }
    faults.push(`the page is ${root.scrollWidth} px wide${furthest ? `: ${name(furthest)} reaches furthest` : ""}`);
  }

  for (const el of document.querySelectorAll("a[href], button, input, select, textarea, summary, [role=link], [role=button]")) {
    // A field that its label draws, such as a switch, is pressed on the label.
    // What is 1 px square is for screen readers, or a skip link nobody has
    // reached with the keyboard yet.
    const boxes = [el, ...(el.labels ?? [])]
      .filter((each) => each.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      .map((each) => each.getBoundingClientRect())
      .filter((box) => box.width > 1 && box.height > 1);
    const least = header?.contains(el) ? 44 : 24;
    if (!boxes.length || boxes.some((box) => box.width >= least && box.height >= least)) continue;
    // A link among other words is as tall as its line, which 2.5.8 allows.
    if (getComputedStyle(el).display === "inline" && amongWords(el)) continue;
    faults.push(`${name(el)} is ${[boxes[0].width, boxes[0].height].map((px) => Number(px.toFixed(1))).join(" by ")} px`);
  }

  if (document.getElementById("root")?.dataset.initial === "checking") {
    const sign = document.querySelector(".lobby-marquee");
    const title = sign?.querySelector("h1")?.firstChild;
    const bulbs = sign?.querySelectorAll(".marquee-bulb");
    if (!title || !bulbs?.length) {
      faults.push("the marquee is missing its title or lights");
    } else {
      const bounds = sign.getBoundingClientRect();
      for (const bulb of bulbs) {
        const box = bulb.getBoundingClientRect();
        if (box.left < bounds.left || box.right > bounds.right) {
          faults.push("a marquee bulb extends past the sign");
          break;
        }
        if (!box.width || box.width !== box.height) {
          faults.push(`a marquee bulb is ${box.width} by ${box.height} px`);
          break;
        }
      }
      for (const word of title.textContent.matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(title, word.index);
        range.setEnd(title, word.index + word[0].length);
        if (range.getClientRects().length !== 1) faults.push(`the marquee splits "${word[0]}"`);
      }
    }
  }

  const letters = [...document.fonts].map((font) => font.status);
  return {
    faults,
    header: header && {
      kind: header.classList.contains("lobby-header") ? "lobby-header" : "page-header",
      height: header.getBoundingClientRect().height,
      controls: [...header.querySelectorAll("a, button")].filter((el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true })).map((el) => el.innerText),
    },
    as: {
      page: document.getElementById("root")?.dataset.initial,
      width: root.clientWidth,
      text: parseFloat(getComputedStyle(root).fontSize),
      letters: letters.includes("loaded") && !letters.includes("error"),
    },
  };
}

// One person's pages, one after another, in a tab of one size.
async function walk(cdp, origin, { who, cookies, visits, motion = "reduce" }, [width, height], text, pictures) {
  const { browserContextId } = await cdp.send("Target.createBrowserContext");
  await cdp.send("Storage.setCookies", { browserContextId, cookies: Object.entries(cookies).map(([name, value]) => ({ name, value, url: origin })) });
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank", browserContextId });
  const page = await Page.attach(cdp, targetId, origin);
  await page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
  await page.send("Page.setFontSizes", { fontSizes: { standard: text } });
  // A button that is still growing into place has no size to measure yet.
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: motion }] });
  const seen = [];
  for (const visit of visits) {
    page.requests.length = 0;
    await page.open(visit.route);
    // An answer that is still to come would change what the page shows.
    for (let i = 0; i < 20 && page.pending.size > 0; i++) await page.settle();
    const waiting = [...page.pending.values()];
    const found = await page.read(`document.fonts.ready.then(() => (${measure})(${width}))`);
    const refused = page.requests.filter((line) => line.includes(" /api/") && !line.startsWith("2"));
    await page.screenshot(path.join(pictures, `${visit.page}-${who.toLowerCase().replaceAll(" ", "-")}-${width}-text-${text}.png`), true);
    seen.push({ ...visit, who, width, text, size: `${width} by ${height} with ${text} px text`, refused, waiting, ...found });
  }
  return seen;
}

// look opens every person's pages at every size, all sizes at once.
async function look(cdp, origin, people, pictures) {
  const member = people.find((person) => person.who === "Member");
  const visits = member.visits.filter((visit) => visit.page === "checking");
  // Reduced motion hides Pause lights, so The VIP Lobby's header is tallest without it.
  const lights = { ...member, who: LIGHTS, visits, motion: "no-preference" };
  const walks = [...people, lights].flatMap((person) => WINDOWS.flatMap((size) => TEXTS.map((text) => walk(cdp, origin, person, size, text, pictures))));
  walks.push(walk(cdp, origin, { ...member, visits }, [250, 640], 32, pictures));
  return (await Promise.all(walks)).flat();
}

module.exports = { look, measure, WINDOWS, TEXTS, HEADERS, LIGHTS };
