import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type RequestListener } from "node:http";
import test, { type TestContext } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runnerImport } from "vite";
import { fetchGlance, NO_LINES, spokenLines, type Lines } from "./glance.ts";
import { collectionFor } from "./tools.ts";

async function localSite(t: TestContext, respond: RequestListener) {
  const sent: string[] = [];
  const server = createServer((req, res) => {
    sent.push(`${req.method} ${req.url}`);
    respond(req, res);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const fetch = globalThis.fetch;
  const asked = t.mock.method(globalThis, "fetch", (path: string, init?: RequestInit) => fetch(origin + path, init));
  return { sent, asked };
}

test("the glance is one GET, and its lines are the answer's", { timeout: 5000 }, async (t) => {
  const lines = { foundry: "Up", minecraft: "All Worlds off" };
  const { sent, asked } = await localSite(t, (_req, res) => res.end(JSON.stringify({ lines })));
  assert.deepEqual(await fetchGlance(), lines);
  assert.deepEqual(sent, ["GET /api/lobby/glance"]);
  assert.equal(asked.mock.calls[0].arguments[1]?.cache, "no-store", "Chrome queues a second GET behind a slow first one");
});

const trouble: Record<string, RequestListener> = {
  "a signed-out answer": (_req, res) => res.writeHead(401).end('{"code":"signed_out"}'),
  "a failed access check": (_req, res) => res.writeHead(503).end('{"code":"access_unavailable","lines":{"foundry":"Up"}}'),
  "a page in place of the answer": (_req, res) => res.end("<!doctype html>"),
  "an answer without lines": (_req, res) => res.end("{}"),
  "a null answer": (_req, res) => res.end("null"),
  "a dropped connection": (req) => req.socket.destroy(),
};
for (const [name, respond] of Object.entries(trouble)) {
  test(`${name} is no lines`, { timeout: 5000 }, async (t) => {
    await localSite(t, respond);
    assert.deepEqual(await fetchGlance(), NO_LINES);
  });
}

test("a glance that stalls is no lines after eight seconds", { timeout: 5000 }, async (t) => {
  const asked = Promise.withResolvers<void>();
  await localSite(t, () => asked.resolve());
  const deadline = new AbortController();
  const timeout = t.mock.method(AbortSignal, "timeout", () => deadline.signal);
  const lines = fetchGlance();
  await asked.promise;
  assert.deepEqual(timeout.mock.calls.map((c) => c.arguments), [[8_000]]);
  deadline.abort(new DOMException("Timed out", "TimeoutError"));
  assert.deepEqual(await lines, NO_LINES);
});

const EVERY_TOOL = ["minecraft", "foundry", "wish", "minecraft-admin", "foundry-admin", "lobby-admin"];

async function lobby(grants: string[], lines: Lines) {
  const { module } = await runnerImport(import.meta.dirname + "/VipLobby.tsx");
  const collection = collectionFor(grants);
  const state = { kind: "ready", email: "member@example.test", collection, lines };
  const html = renderToStaticMarkup(createElement(module.VipLobby, { state }));
  const tiles = [...html.matchAll(/<li class="tool-card" data-tool="([^"]+)".*?<\/li>/gs)].map(([tile, id]) => ({
    id,
    under: tile.match(/<p class="tool-card-tagline">([^<]*)<\/p>/)?.[1],
    open: tile
      .match(/<a [^>]*href="([^"]+)"[^>]*>Open<span class="visually-hidden"> ([^<]*)<\/span><\/a>/)
      ?.slice(1)
      .join(" Open "),
    live: /role=|aria-live/.test(tile),
  }));
  const statuses = [...html.matchAll(/<p class="visually-hidden" role="status">([^<]*)<\/p>/g)].map((m) => m[1]);
  return { tiles, statuses };
}

const OPEN = [
  "/foundry Open Foundry",
  "/soccer Open Let’s Plan Soccer",
  "/minecraft Open Minecraft Launcher",
  "/wish Open Wish Lists",
  "/foundry/admin Open Foundry Admin",
  "/lobby/admin Open Lobby Admin",
  "/minecraft/admin Open Minecraft Admin",
];

test("the tiles are whole before any line, and stay so when none comes", async () => {
  const { tiles, statuses } = await lobby(EVERY_TOOL, NO_LINES);
  assert.deepEqual(tiles.map((t) => t.open), OPEN);
  assert.deepEqual(tiles.map((t) => t.under), ["", "Link. Plan. Score", "", "", undefined, undefined, undefined]);
  assert.deepEqual(statuses, ["Your Tools are ready.", ""]);
});

test("a line takes the tagline's place, and changes no other tile and no Open", async () => {
  const { tiles, statuses } = await lobby(EVERY_TOOL, { soccer: "Next game Tue 7:15, Field 3", foundry: "Up" });
  assert.deepEqual(tiles.map((t) => t.under), ["Up", "Next game Tue 7:15, Field 3", "", "", undefined, undefined, undefined]);
  assert.deepEqual(tiles.map((t) => t.open), OPEN);
  assert.ok(tiles.every((t) => !t.live), "a visible line is read out by the status, not by itself");
  assert.deepEqual(statuses, ["Your Tools are ready.", "Foundry: Up. Let’s Plan Soccer: Next game Tue 7:15, Field 3."]);
});

test("a line adds no tile, and none is said for a Tool the Member doesn't have", async () => {
  const { tiles, statuses } = await lobby(["foundry"], { foundry: "Off", minecraft: "All Worlds off", other: "Up" });
  assert.deepEqual(tiles.map((t) => t.id), ["foundry", "soccer"]);
  assert.deepEqual(tiles.map((t) => t.under), ["Off", "Link. Plan. Score"]);
  assert.deepEqual(statuses, ["Your Tools are ready.", "Foundry: Off."]);
});

test("the lines are said in the lobby's order, whatever the answer's", () => {
  const { yours } = collectionFor(EVERY_TOOL);
  assert.equal(
    spokenLines(yours, { minecraft: "All Worlds off", foundry: "Up" }),
    "Foundry: Up. Minecraft Launcher: All Worlds off.",
  );
  assert.equal(spokenLines(yours, NO_LINES), "");
});
