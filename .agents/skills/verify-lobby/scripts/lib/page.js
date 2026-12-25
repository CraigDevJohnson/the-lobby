"use strict";

// One browser tab, driven the way a person would: real mouse and key events
// aimed at elements found by role and name in the accessibility tree.

const fs = require("node:fs");
const path = require("node:path");
const { buildTree, render } = require("./aria");
const { sleep } = require("./run");

const KEYS = {
  Enter: { key: "Enter", code: "Enter", keyCode: 13, text: "\r" },
  Tab: { key: "Tab", code: "Tab", keyCode: 9 },
  Escape: { key: "Escape", code: "Escape", keyCode: 27 },
  Backspace: { key: "Backspace", code: "Backspace", keyCode: 8 },
  Delete: { key: "Delete", code: "Delete", keyCode: 46 },
  Space: { key: " ", code: "Space", keyCode: 32, text: " " },
  ArrowLeft: { key: "ArrowLeft", code: "ArrowLeft", keyCode: 37 },
  ArrowUp: { key: "ArrowUp", code: "ArrowUp", keyCode: 38 },
  ArrowRight: { key: "ArrowRight", code: "ArrowRight", keyCode: 39 },
  ArrowDown: { key: "ArrowDown", code: "ArrowDown", keyCode: 40 },
  PageUp: { key: "PageUp", code: "PageUp", keyCode: 33 },
  PageDown: { key: "PageDown", code: "PageDown", keyCode: 34 },
  End: { key: "End", code: "End", keyCode: 35 },
  Home: { key: "Home", code: "Home", keyCode: 36 },
};
const MODIFIERS = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };

// parseKey reads --key: a name from KEYS or one character, with optional
// modifiers in front, as in Shift+Tab.
function parseKey(spec) {
  const parts = spec.split("+");
  const name = parts.pop() || "+";
  let modifiers = 0;
  for (const part of parts) {
    if (!MODIFIERS[part]) throw new Error(`unknown modifier "${part}" in --key ${spec}; use Alt, Control, Meta or Shift`);
    modifiers |= MODIFIERS[part];
  }
  if (KEYS[name]) return { ...KEYS[name], modifiers };
  if ([...name].length !== 1) {
    throw new Error(`unknown key "${name}"; use one character or one of: ${Object.keys(KEYS).join(", ")}`);
  }
  const upper = name.toUpperCase();
  const code = /^[A-Z]$/.test(upper) ? `Key${upper}` : /^[0-9]$/.test(name) ? `Digit${name}` : "";
  // A letter's or a digit's key code is its character's. Another character's
  // is not: 46 is Delete, not a full stop, so such a key has none.
  return { key: name, code, keyCode: code ? upper.charCodeAt(0) : 0, text: name, modifiers };
}

class Page {
  constructor(cdp, sessionId, origin) {
    this.cdp = cdp;
    this.sessionId = sessionId;
    this.origin = origin;
    this.since = Date.now();
    this.requests = [];
    this.console = [];
    this.dialogs = [];
    this.pending = new Map();
    this.nav = { started: false, done: false };
    this.mainFrame = "";
  }

  static async attach(cdp, targetId, origin) {
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
    const page = new Page(cdp, sessionId, origin);
    cdp.on((message) => {
      if (message.sessionId === sessionId) page.note(message.method, message.params);
    });
    for (const domain of ["Page", "DOM", "Accessibility", "Network", "Runtime", "Log"]) {
      await page.send(`${domain}.enable`);
    }
    // A headless tab counts as focused, so focus moves as it would on screen.
    await page.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    const { frameTree } = await page.send("Page.getFrameTree");
    page.mainFrame = frameTree.frame.id;
    return page;
  }

  send(method, params = {}) {
    return this.cdp.send(method, params, this.sessionId);
  }

  // become makes the tab a device's: a window of that size, as a phone's is,
  // a default text size, a time zone, and what it says it is. What is left out
  // is the browser's own.
  async become({ width, height, text, timeZone, userAgent }) {
    if (width) await this.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
    if (text) await this.send("Page.setFontSizes", { fontSizes: { standard: text } });
    if (timeZone) await this.send("Emulation.setTimezoneOverride", { timezoneId: timeZone });
    if (userAgent) await this.send("Emulation.setUserAgentOverride", { userAgent });
  }

  // The address as the snapshot shows it: without the instance's origin.
  short(url) {
    if (url === this.origin) return "/";
    return url.startsWith(this.origin + "/") ? url.slice(this.origin.length) : url;
  }

  // note keeps what the page did while a command ran: the requests it made,
  // the errors its console logged, and whether it started loading another page.
  note(method, p) {
    switch (method) {
      case "Network.requestWillBeSent":
        if (p.request.url.startsWith("data:")) return;
        if (p.redirectResponse) {
          this.requests.push(`${p.redirectResponse.status} ${this.pendingLabel(p.requestId)}`);
        }
        this.pending.set(p.requestId, `${p.request.method} ${this.short(p.request.url)}`);
        return;
      case "Network.responseReceived":
        if (!this.pending.has(p.requestId)) return;
        this.requests.push(`${p.response.status} ${this.pendingLabel(p.requestId)}`);
        this.pending.delete(p.requestId);
        return;
      case "Network.loadingFailed":
        if (!this.pending.has(p.requestId)) return;
        this.requests.push(`failed (${p.errorText}) ${this.pendingLabel(p.requestId)}`);
        this.pending.delete(p.requestId);
        return;
      case "Runtime.exceptionThrown":
        if (p.timestamp >= this.since) {
          const e = p.exceptionDetails;
          this.console.push(`uncaught ${(e.exception && e.exception.description) || e.text}`.split("\n")[0]);
        }
        return;
      case "Runtime.consoleAPICalled":
        if (p.type === "error" && p.timestamp >= this.since) {
          this.console.push(`error ${p.args.map((a) => a.value ?? a.description ?? "").join(" ")}`.split("\n")[0]);
        }
        return;
      case "Log.entryAdded":
        if (p.entry.level === "error" && p.entry.timestamp >= this.since) {
          this.console.push(`${p.entry.text}${p.entry.url ? ` (${this.short(p.entry.url)})` : ""}`);
        }
        return;
      case "Page.javascriptDialogOpening":
        this.dialogs.push(`${p.type}: ${p.message}`);
        this.send("Page.handleJavaScriptDialog", { accept: false }).catch(() => {});
        return;
      case "Page.frameStartedLoading":
        if (p.frameId === this.mainFrame) this.nav = { started: true, done: false };
        return;
      case "Page.loadEventFired":
        this.nav.done = true;
        return;
      case "Page.frameStoppedLoading":
      case "Page.navigatedWithinDocument":
        if (p.frameId === this.mainFrame) this.nav.done = true;
        return;
      default:
    }
  }

  pendingLabel(requestId) {
    return this.pending.get(requestId) || "(unknown request)";
  }

  // Reads one value from the page, or what a promise of one gives. Used only
  // to look, never to act.
  async read(expression) {
    const { result } = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    return result.value;
  }

  async tree() {
    const { nodes } = await this.send("Accessibility.getFullAXTree");
    return buildTree(nodes, this.origin);
  }

  // state is the address, the title and the tree as they are now.
  async state() {
    const tree = await this.tree();
    const href = await this.read("location.href");
    return { url: this.short(String(href)), title: tree.name, tree, snapshot: render(tree) };
  }

  // settle waits until the page has loaded and its tree has stopped changing,
  // then returns its state. It does not wait for slow answers from a server:
  // use `browser expect` with a timeout for those.
  async settle(capMs = 6000) {
    const start = Date.now();
    await sleep(150);
    while (this.nav.started && !this.nav.done && Date.now() - start < 15000) await sleep(50);
    let last = null;
    let steady = 0;
    while (Date.now() - start < capMs) {
      await sleep(120);
      let now;
      try {
        if ((await this.read("document.readyState")) !== "complete") {
          steady = 0;
          continue;
        }
        now = render(await this.tree());
      } catch {
        // The page is between two documents. Look again.
        steady = 0;
        last = null;
        continue;
      }
      if (now === last) {
        steady += 1;
        if (steady >= 2) break;
      } else {
        steady = 0;
        last = now;
      }
    }
    return this.state();
  }

  async open(route) {
    this.nav = { started: true, done: false };
    const result = await this.send("Page.navigate", { url: this.origin + route });
    if (result.errorText) throw new Error(`cannot open ${route}: ${result.errorText}`);
    // A change after the # only: the page stays and nothing loads.
    if (!result.loaderId) this.nav.done = true;
    return this.settle();
  }

  // reload loads the page again where it is, as a person's reload does.
  async reload() {
    this.nav = { started: true, done: false };
    await this.send("Page.reload");
    return this.settle();
  }

  // comeBack goes to another tab and back, so the page is hidden and then
  // shown again, as it is when a person does that. In a browser that keeps a
  // page shown behind another tab, the page never notices, so that is an error
  // and not a step done.
  async comeBack() {
    const becomes = async (wanted) => {
      for (let i = 0; i < 40; i++) {
        if ((await this.read("document.visibilityState")) === wanted) return;
        await sleep(50);
      }
      throw new Error(`the page never became ${wanted}, so this browser does not hide a tab behind another. Name one that does in LOBBY_VERIFY_BROWSER, such as Google Chrome`);
    };
    // A tab that always counts as focused is never hidden.
    await this.send("Emulation.setFocusEmulationEnabled", { enabled: false });
    const { targetId } = await this.cdp.send("Target.createTarget", { url: "about:blank" });
    try {
      await becomes("hidden");
    } finally {
      await this.cdp.send("Target.closeTarget", { targetId });
    }
    await this.send("Page.bringToFront");
    await becomes("visible");
    await this.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  }

  // point scrolls the element into view and returns where a person would
  // click it: its centre, when a click there reaches it. A field drawn by its
  // label, such as a styled radio button, is hidden and cannot be clicked, so
  // the click goes to the centre of its label, as a person's would.
  async point(node) {
    const { result } = await this.send("Runtime.callFunctionOn", {
      objectId: await this.element(node),
      functionDeclaration: `function () {
        this.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
        let blocker = null;
        for (const el of [this, ...(this.labels || [])]) {
          const box = el.getBoundingClientRect();
          if (!box.width || !box.height) continue;
          const x = box.left + box.width / 2;
          const y = box.top + box.height / 2;
          const hit = document.elementFromPoint(x, y);
          if (hit && (el.contains(hit) || hit.contains(el))) return { x, y, label: el !== this };
          blocker = blocker || hit;
        }
        if (!blocker) return { error: "it has no size on the page, or it is outside the window, so nobody could click it" };
        const name = blocker.tagName.toLowerCase() + (blocker.className ? "." + String(blocker.className).trim().split(/\\s+/).join(".") : "");
        return { error: "something else covers it (" + name + "), so a click would not reach it" };
      }`,
      returnByValue: true,
    });
    if (result.value.error) throw new Error(result.value.error);
    return result.value;
  }

  // click presses and releases the left mouse button on the element. It
  // returns true when the click went to the element's label.
  async click(node) {
    const { x, y, label } = await this.point(node);
    this.nav = { started: false, done: false };
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
    return label;
  }

  // clickForDownload clicks, waits for the file the click starts, and returns
  // where the browser put it and the name the site gave it.
  async clickForDownload(node, dir, timeoutMs = 20000) {
    const events = [];
    const stop = this.cdp.on((message) => {
      if (message.method && message.method.startsWith("Browser.download")) events.push(message);
    });
    try {
      await this.cdp.send("Browser.setDownloadBehavior", { behavior: "allowAndName", downloadPath: dir, eventsEnabled: true });
      await this.click(node);
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const begun = events.find((e) => e.method === "Browser.downloadWillBegin");
        const ended =
          begun &&
          events.find(
            (e) => e.method === "Browser.downloadProgress" && e.params.guid === begun.params.guid && e.params.state !== "inProgress",
          );
        if (ended) {
          if (ended.params.state !== "completed") throw new Error(`the download was ${ended.params.state}`);
          return { file: path.join(dir, begun.params.guid), name: begun.params.suggestedFilename, from: this.short(begun.params.url) };
        }
        if (Date.now() > deadline) {
          throw new Error(begun ? "the download did not finish in time" : "the click started no download");
        }
        await sleep(50);
      }
    } finally {
      stop();
    }
  }

  async element(node) {
    const { object } = await this.send("DOM.resolveNode", { backendNodeId: node.backendId });
    return object.objectId;
  }

  // fill clicks the field, selects what it holds, and types the value over it
  // in one insertion, as a paste would. An empty value clears the field.
  async fill(node, value) {
    await this.click(node);
    await this.send("Runtime.callFunctionOn", {
      objectId: await this.element(node),
      functionDeclaration:
        "function () { this.focus(); if (typeof this.select === 'function') this.select(); else document.execCommand('selectAll'); }",
    });
    if (value === "") await this.press("Backspace");
    else await this.send("Input.insertText", { text: value });
  }

  // choose picks an option of a <select> by its label, then tells the page as
  // the browser does when a person picks one. A headless browser has no
  // dropdown to click, so this one step is done on the element itself.
  async choose(node, option) {
    const { result } = await this.send("Runtime.callFunctionOn", {
      objectId: await this.element(node),
      functionDeclaration: `function (wanted) {
        if (!(this instanceof HTMLSelectElement)) return { error: "it is not a <select>" };
        const tidy = (s) => s.replace(/\\s+/g, " ").trim();
        const labels = [...this.options].map((o) => tidy(o.label));
        const at = labels.indexOf(tidy(wanted));
        if (at < 0) return { error: "it has no such option", labels };
        if (this.options[at].disabled || this.disabled) return { error: "that option cannot be chosen", labels };
        this.focus();
        this.selectedIndex = at;
        this.dispatchEvent(new Event("input", { bubbles: true }));
        this.dispatchEvent(new Event("change", { bubbles: true }));
        return { labels };
      }`,
      arguments: [{ value: option }],
      returnByValue: true,
    });
    if (result.value.error) {
      const labels = result.value.labels ? ` Its options: ${result.value.labels.map((l) => `"${l}"`).join(", ")}` : "";
      throw new Error(`${result.value.error}.${labels}`);
    }
  }

  async press(spec) {
    const k = parseKey(spec);
    const base = {
      key: k.key,
      code: k.code,
      // No native key code: with one, the Chrome app on a Mac takes Escape as
      // its own and opens a tab in front of this one, which hides the page.
      windowsVirtualKeyCode: k.keyCode,
      modifiers: k.modifiers,
    };
    this.nav = { started: false, done: false };
    // A key that types a character sends it only when no modifier turns it into a shortcut.
    const types = k.text && !(k.modifiers & ~MODIFIERS.Shift);
    await this.send("Input.dispatchKeyEvent", types ? { ...base, type: "keyDown", text: k.text } : { ...base, type: "rawKeyDown" });
    await this.send("Input.dispatchKeyEvent", { ...base, type: "keyUp" });
  }

  async screenshot(file, fullPage = false) {
    // Compressed for speed: a round of guards takes one of every page at every size.
    const params = { format: "png", optimizeForSpeed: true };
    if (fullPage) {
      const { cssContentSize } = await this.send("Page.getLayoutMetrics");
      params.captureBeyondViewport = true;
      params.clip = { x: 0, y: 0, width: cssContentSize.width, height: cssContentSize.height, scale: 1 };
    }
    const { data } = await this.send("Page.captureScreenshot", params);
    fs.writeFileSync(file, Buffer.from(data, "base64"));
  }
}

module.exports = { Page };
