import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type RequestListener } from "node:http";
import test, { type TestContext } from "node:test";
import * as foundry from "./foundry/api.ts";
import * as minecraft from "./minecraft/api.ts";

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
  const responses: Promise<Response>[] = [];
  t.mock.method(globalThis, "fetch", (path: string, init?: RequestInit) => {
    const response = fetch(origin + path, init);
    responses.push(response);
    return response;
  });

  const deadlines: { ms: number; controller: AbortController }[] = [];
  t.mock.method(AbortSignal, "timeout", (ms: number) => {
    const controller = new AbortController();
    deadlines.push({ ms, controller });
    return controller.signal;
  });
  return { sent, responses, deadlines };
}

const stopped = { state: "stopped" };
const foundryStatus = { kind: "status", status: stopped };
const routes = [
  {
    name: "Minecraft",
    path: "/api/minecraft/server",
    read: minecraft.getStatus,
    body: { worlds: [{ id: "survival", name: "Survival", state: "ready" }] },
    expected: { kind: "worlds", worlds: [{ id: "survival", name: "Survival", state: "ready", connection: {} }] },
  },
  { name: "Foundry as a player", path: "/api/foundry/server", read: () => foundry.getStatus(), body: stopped, expected: foundryStatus },
  { name: "Foundry with admin access", path: "/api/foundry/admin/server", read: () => foundry.getStatus(true), body: stopped, expected: foundryStatus },
];

for (const route of routes) {
  for (const stall of ["headers", "body"]) {
    test(`${route.name} times out on stalled ${stall} and gives each retry its own deadline`, { timeout: 5000 }, async (t) => {
      const stalled = Promise.withResolvers<void>();
      let first = true;
      const { sent, responses, deadlines } = await localSite(t, (_req, res) => {
        res.setHeader("Content-Type", "application/json");
        if (first) {
          first = false;
          if (stall === "body") res.write("{");
          stalled.resolve();
        } else {
          res.end(JSON.stringify(route.body));
        }
      });

      const initial = route.read();
      await stalled.promise;
      if (stall === "body") assert.equal((await responses[0]).bodyUsed, true);
      const retry = route.read();
      assert.deepEqual(deadlines.map(({ ms }) => ms), [12_000, 12_000]);
      deadlines[0].controller.abort(new DOMException("Timed out", "TimeoutError"));
      assert.deepEqual(await initial, { kind: "unavailable" });
      assert.deepEqual(await retry, route.expected);
      assert.deepEqual(sent, [`GET ${route.path}`, `GET ${route.path}`]);
    });
  }
}

test("an interrupted connection and a gateway error leave the status unconfirmed", { timeout: 5000 }, async (t) => {
  await localSite(t, (req, res) => {
    if (req.url === "/api/minecraft/server") return req.socket.destroy();
    res.writeHead(504).end("Gateway Timeout");
  });
  assert.deepEqual(await minecraft.getStatus(), { kind: "unavailable" });
  assert.deepEqual(await foundry.getStatus(), { kind: "unavailable" });
});

test("starts and stops are sent once without a status deadline and preserve a refusal", { timeout: 5000 }, async (t) => {
  const { sent, deadlines } = await localSite(t, (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/api/foundry/server/start") res.writeHead(409).end(JSON.stringify({ code: "stopping" }));
    else res.end(JSON.stringify({ name: "Survival", state: req.url?.endsWith("/start") ? "starting" : "stopped" }));
  });
  assert.deepEqual(await minecraft.startWorld("survival"), { kind: "status", status: { name: "Survival", state: "starting", connection: {} } });
  assert.deepEqual(await minecraft.stopWorld("survival"), { kind: "status", status: { name: "Survival", state: "stopped", connection: {} } });
  assert.deepEqual(await foundry.startServer(), { kind: "refused", of: "start", code: "stopping" });
  assert.deepEqual(await foundry.stopServer(), foundryStatus);
  assert.deepEqual(deadlines, []);
  assert.deepEqual(sent, [
    "POST /api/minecraft/server/start",
    "POST /api/minecraft/server/stop",
    "POST /api/foundry/server/start",
    "POST /api/foundry/server/stop",
  ]);
});

test("a keep-on is one POST with no body, given up on after 12 seconds", { timeout: 5000 }, async (t) => {
  const asked = Promise.withResolvers<void>();
  const bodies: string[] = [];
  let silent = false;
  const { sent, deadlines } = await localSite(t, (req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      bodies.push(body);
      if (silent) return asked.resolve();
      res.end(JSON.stringify({ state: "ready", idle_stop_at: "2026-10-14T02:00:00Z" }));
    });
  });
  assert.deepEqual(await foundry.keepServerOn(), {
    kind: "status",
    status: { state: "ready", idleStopAt: Date.parse("2026-10-14T02:00:00Z") },
  });
  silent = true;
  const unanswered = foundry.keepServerOn();
  await asked.promise;
  assert.deepEqual(deadlines.map(({ ms }) => ms), [12_000, 12_000]);
  deadlines[1].controller.abort(new DOMException("Timed out", "TimeoutError"));
  assert.deepEqual(await unanswered, { kind: "unavailable" });
  assert.deepEqual(bodies, ["", ""]);
  assert.deepEqual(sent, ["POST /api/foundry/server/keep-on", "POST /api/foundry/server/keep-on"]);
});

test("only an admin refusal leaves player access to check", { timeout: 5000 }, async (t) => {
  const { sent } = await localSite(t, (_req, res) => {
    res.writeHead(403).end(JSON.stringify({ code: "no_access" }));
  });
  assert.deepEqual(await foundry.getStatus(true), { kind: "admin-lost" });
  assert.deepEqual(await foundry.startServer(), { kind: "admin-lost" });
  assert.deepEqual(await foundry.stopServer(), { kind: "admin-lost" });
  assert.deepEqual(await foundry.keepServerOn(), { kind: "admin-lost" });
  assert.deepEqual(await foundry.getStatus(false), { kind: "denied" });
  assert.deepEqual(sent, [
    "GET /api/foundry/admin/server",
    "POST /api/foundry/server/start",
    "POST /api/foundry/server/stop",
    "POST /api/foundry/server/keep-on",
    "GET /api/foundry/server",
  ]);
});

test("a late identity answer cannot restore controls after the site refused an admin request", { timeout: 5000 }, async (t) => {
  const host = { role: "member", email: "host@example.test", tools: ["foundry", "foundry-admin"] };
  const returning = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let reads = 0;
  const { sent } = await localSite(t, async (_req, res) => {
    if (++reads === 2) {
      returning.resolve();
      await release.promise;
    }
    res.end(JSON.stringify(host));
  });
  const controls: boolean[] = [];
  const access = foundry.foundryAccess((held) => controls.push(held?.admin === true));
  await access.check();
  const back = access.check(true);
  await returning.promise;
  access.lost();
  release.resolve();
  await back;
  assert.deepEqual(controls, [true, false]);
  await access.check(true);
  assert.deepEqual(controls, [true, false, true]);
  assert.deepEqual(sent, ["GET /api/me", "GET /api/me", "GET /api/me"]);
});
