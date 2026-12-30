import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runnerImport } from "vite";
import {
  deliverTell,
  isShareCancel,
  supportsWebShare,
  tellButtonLabel,
  tellMessage,
  tellOutcomeText,
  tellPageUrl,
} from "./tell.ts";

const page = "https://lobby.test/minecraft";
const message = "Creative is up. Join from The Lobby: https://lobby.test/minecraft";

test("the link goes to the Tool on this site without a query or World fragment", () => {
  assert.equal(tellPageUrl(page + "?source=invite#world-creative", "/minecraft"), page);
  assert.equal(tellPageUrl(page, "/foundry"), "https://lobby.test/foundry");
  assert.equal(tellPageUrl("", "/minecraft"), "/minecraft");
  assert.equal(tellPageUrl("bad origin", "/foundry"), "/foundry");
});

test("a World message names the World and includes its address only on request", () => {
  const world = { kind: "world", name: " Creative ", address: " play.test:25566 " } as const;
  assert.equal(tellMessage(world, page, false), message);
  assert.equal(tellMessage(world, page, true), message + "\nAddress: play.test:25566");
  const bedrock = { ...world, address: "play.test, port 19132" };
  assert.equal(tellMessage(bedrock, page, true), message + "\nAddress: play.test, port 19132");
  assert.equal(tellMessage({ ...world, address: " " }, page, true), message);
  for (const name of [undefined, " "]) {
    assert.equal(
      tellMessage({ kind: "world", name }, page, true),
      "The Minecraft server is up. Join from The Lobby: https://lobby.test/minecraft",
    );
  }
});

test("the table message links to The Lobby even when it includes Foundry's address", () => {
  const target = { kind: "foundry", address: "https://table.test/join" } as const;
  const link = "https://lobby.test/foundry";
  const line = "The table is up. Join from The Lobby: https://lobby.test/foundry";
  assert.equal(tellMessage(target, link, false), line);
  assert.equal(tellMessage(target, link, true), line + "\nAddress: https://table.test/join");
});

test("Web Share needs share and, where available, a successful text probe", () => {
  const share = async () => {};
  assert.equal(supportsWebShare({ canShare: () => true }), false);
  assert.equal(supportsWebShare({ share }), true);
  assert.equal(supportsWebShare({ share, canShare: (data) => data.text === "a" }), true);
  assert.equal(supportsWebShare({ share, canShare: () => false }), false);
  assert.equal(supportsWebShare({ share, canShare: () => { throw new Error(); } }), false);
});

test("only a named AbortError object is a cancellation", () => {
  assert.equal(isShareCancel({ name: "AbortError" }), true);
  for (const err of [null, undefined, "AbortError", new Error("AbortError"), { name: "NotAllowedError" }]) {
    assert.equal(isShareCancel(err), false);
  }
});

test("accessible names start with the visible label and distinguish Worlds", () => {
  assert.deepEqual(tellButtonLabel("share", "Survival"), { text: "Tell someone", ariaLabel: "Tell someone, Survival" });
  assert.deepEqual(tellButtonLabel("copy", "Creative"), { text: "Copy message", ariaLabel: "Copy message, Creative" });
  assert.equal(tellButtonLabel("copy").ariaLabel, undefined);
});

test("sharing sends text alone and cancellation quietly leaves sharing available", async () => {
  for (const cancel of [false, true]) {
    const shared: unknown[] = [];
    const copied: string[] = [];
    const result = await deliverTell(message, "share", {
      share: async (data) => {
        shared.push(data);
        if (cancel) throw { name: "AbortError" };
      },
      writeClipboard: async (text) => { copied.push(text); },
    });
    assert.deepEqual(shared, [{ text: message }]);
    assert.deepEqual(copied, []);
    assert.deepEqual(result, { channel: "share", outcome: { kind: "idle" } });
    assert.equal(tellOutcomeText(result.outcome), "");
  }
});

test("a link goes to the share sheet as a link, and to the clipboard as its address", async () => {
  const link = "https://lobby.test/soccer?team=111111";
  const shared: unknown[] = [];
  const copied: string[] = [];
  const env = {
    share: async (data: ShareData) => { shared.push(data); },
    writeClipboard: async (text: string) => { copied.push(text); },
  };
  await deliverTell(link, "share", env, { url: link });
  await deliverTell(link, "copy", env, { url: link });
  assert.deepEqual(shared, [{ url: link }]);
  assert.deepEqual(copied, [link]);
});

test("Copy message and missing or refused sharing put the same message on the clipboard", async () => {
  const refused = async () => { throw new Error("refused"); };
  for (const [channel, share] of [["copy", undefined], ["share", undefined], ["share", refused]] as const) {
    const copied: string[] = [];
    const result = await deliverTell(message, channel, {
      share,
      writeClipboard: async (text) => { copied.push(text); },
    });
    assert.deepEqual(copied, [message]);
    assert.deepEqual(result, { channel: "copy", outcome: { kind: "copied" } });
    assert.equal(tellOutcomeText(result.outcome), "Message copied.");
  }
});

test("Copy message skips sharing and leaves the exact text for a manual copy if needed", async () => {
  const text = message + "\nAddress: play.test, port 19132";
  const share = async () => {};
  for (const writeClipboard of [undefined, async () => { throw new Error("denied"); }]) {
    const result = await deliverTell(text, "copy", { share, writeClipboard });
    assert.deepEqual(result, { channel: "copy", outcome: { kind: "copy-failed", message: text } });
    assert.equal(
      tellOutcomeText(result.outcome),
      "Copying didn’t work here. The message is selected below, so you can copy it yourself.",
    );
  }
});

test("the control starts with a live region, an unchecked address option and the chosen label", async () => {
  const { module } = await runnerImport(import.meta.dirname + "/TellSomeone.tsx");
  const world = renderToStaticMarkup(createElement(module.TellSomeone, {
    target: { kind: "world", name: "Creative", address: "play.test" },
    pagePath: "/minecraft",
    context: "Creative",
    initialChannel: "share",
  }));
  assert.match(world, /aria-label="Tell someone, Creative"[^>]*>Tell someone<\/button>/);
  assert.match(world, /type="checkbox"[^>]*aria-label="Include the address, Creative"/);
  assert.doesNotMatch(world, /checked|play\.test/);
  assert.match(world, /role="status"><\/p>/);
  const table = renderToStaticMarkup(createElement(module.TellSomeone, {
    target: { kind: "foundry", address: " " },
    pagePath: "/foundry",
  }));
  assert.match(table, />Copy message<\/button>/);
  assert.doesNotMatch(table, /checkbox|Include the address/);
});

test("troubleshooting separates the edition check from the next step", async () => {
  const { module } = await runnerImport(import.meta.dirname + "/minecraft/Join.tsx");
  for (const device of ["java", "bedrock"]) {
    const html = renderToStaticMarkup(createElement(module.JoinSteps, {
      worlds: [{ id: "camp", name: "Camp", state: "ready", connection: {} }],
      device,
      choose: () => {},
      back: null,
    }));
    assert.match(html, device === "java" ? /colon\. If you still/ : /separately\. If you still/);
  }
});

test("Bedrock instructions for a single Java-only server omit the example", async () => {
  const { module } = await runnerImport(import.meta.dirname + "/minecraft/Join.tsx");
  const html = renderToStaticMarkup(createElement(module.JoinSteps, {
    worlds: [{ name: "Hearth", state: "ready", connection: { java: { address: "hearth.example.test" } } }],
    device: "bedrock",
    choose: () => {},
  }));
  assert.match(html, /Give it a name, then enter the address and port/);
  assert.doesNotMatch(html, /such as/);
});

test("only ready Worlds offer a message on each device, with no address option on consoles", async () => {
  const { module } = await runnerImport(import.meta.dirname + "/minecraft/Join.tsx");
  const connection = { java: { address: "play.test" }, bedrock: { address: "play.test", port: 19132 } };
  for (const device of ["java", "bedrock", "console"]) {
    const render = (state: string) => renderToStaticMarkup(createElement(module.WorldValues, {
      world: { id: "creative", name: "Creative", state, connection },
      named: true,
      device,
    }));
    const ready = render("ready");
    assert.match(ready, /<h3>Tell someone Creative is up<\/h3>/);
    assert.match(ready, /aria-label="Copy message, Creative"/);
    assert.equal(ready.includes('href="#join-title"'), device !== "console");
    assert.equal(ready.includes('aria-label="Include the address, Creative"'), device !== "console");
    for (const state of ["stopped", "starting", "stopping", "maintenance", "failed", "unknown"]) {
      assert.doesNotMatch(render(state), /Tell someone|Copy message|Include the address/);
    }
  }
});
