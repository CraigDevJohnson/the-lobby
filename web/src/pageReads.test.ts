import assert from "node:assert/strict";
import test from "node:test";
import { createPageReads } from "./pageReads.ts";
import { fetchMe } from "./me.ts";
import { getGoogle, getICloud, getMyCalendar, leagueAnswering, nextSession } from "./soccer/api.ts";
import { createTeamReads } from "./soccer/teamReads.ts";
import { loadShared, setSharedPurchase } from "./wish/api.ts";

const refused = () => Response.json({ message: "Service Unavailable" }, { status: 503 });
const settled = () => new Promise<void>((done) => setImmediate(done));

test("a Team link shares four reads with identity, league, Next Session and the Member's calendars", async (t) => {
  const release = Promise.withResolvers<void>();
  const sent: string[] = [];
  let active = 0;
  let peak = 0;
  t.mock.method(globalThis, "fetch", async (path: string) => {
    sent.push(path);
    peak = Math.max(peak, ++active);
    await release.promise;
    active--;
    if (path === "/api/me") return Response.json({ role: "member", email: "player@example.test", tools: ["soccer"] });
    if (path.endsWith("/league")) return Response.json({ answering: true });
    if (path.endsWith("/next")) return Response.json({ team: { id: "900101" }, match: "none" });
    if (path.includes("/teams/")) return Response.json({ teams: [{ id: path.split("/").at(-1)?.split("?")[0] }] });
    if (path.endsWith("/me")) return Response.json({ teams: [] });
    return Response.json({ available: false, connected: false });
  });
  const teams = createTeamReads();
  const opening = Promise.all([
    fetchMe().then(() => Promise.all([getMyCalendar(), getGoogle(), getICloud()])),
    leagueAnswering(),
    ...Array.from({ length: 10 }, (_, i) => teams.read(String(910100 + i))),
    nextSession("900101"),
  ]);
  await settled();
  const first = sent.length;
  release.resolve();
  await opening;
  assert.equal(first, 4);
  assert.equal(peak, 4);
  assert.equal(new Set(sent).size, 16);
  assert.equal(sent.length, 16);
});

test("the shared list lookup can recover from two gateway refusals, a purchase is sent once", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sent: string[] = [];
  const token = "ab".repeat(32);
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    sent.push(`${init.method} ${path}`);
    if (path === "/api/wish/shared") {
      assert.deepEqual(JSON.parse(String(init.body)), { token });
      if (sent.length === 3) return Response.json({ name: "Robin", wishes: [] });
    }
    return refused();
  });
  const read = loadShared(token);
  await settled();
  for (let i = 0; i < 2; i++) {
    t.mock.timers.tick(1500);
    await settled();
  }
  assert.equal((await read).kind, "ok");
  const purchase = setSharedPurchase(token, "1".repeat(32), { purchased: true });
  await settled();
  t.mock.timers.tick(60_000);
  assert.equal((await purchase).kind, "problem");
  assert.deepEqual(sent, [...Array(3).fill("POST /api/wish/shared"), "POST /api/wish/shared/purchase"]);
});

test("a relay that matches the gateway body, ambiguous content and a coded 503 all stop immediately", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const responses = [
    Response.json({ message: "Service Unavailable" }, { status: 503, headers: { "X-Lobby-Response": "1" } }),
    new Response('{"message":"Service Unavailable"}', { status: 503 }),
    new Response("not JSON", { status: 503, headers: { "Content-Type": "application/json" } }),
    Response.json({ code: "access_unavailable", message: "Service Unavailable" }, { status: 503 }),
    Response.json({ error: "access could not be checked" }, { status: 503 }),
  ];
  const asked = t.mock.method(globalThis, "fetch", async () => responses.shift());
  const count = responses.length;
  for (let i = 0; i < count; i++) {
    const read = assert.rejects(leagueAnswering(), { kind: "tool" });
    await settled();
    t.mock.timers.tick(60_000);
    await read;
    assert.equal(asked.mock.calls.length, i + 1);
  }
});

test("cancelling a page stops active requests, queued reads and a retry pause, then releases all slots", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const page = createPageReads();
  const calls: string[] = [];
  const active: AbortSignal[] = [];
  t.mock.method(globalThis, "fetch", async (path: string, { signal }: RequestInit) => {
    calls.push(path);
    if (path === "/refused") return refused();
    if (path === "/fresh") return Response.json({ role: "visitor" });
    active.push(signal!);
    return new Promise<Response>((_, reject) => signal!.addEventListener("abort", () => reject(signal!.reason)));
  });
  const reads = ["/refused", "/one", "/two", "/three", "/queued"].map((path) => page.read(path));
  await settled();
  page.cancel();
  assert.deepEqual(await Promise.all(reads), Array(5).fill(null));
  assert.ok(active.every((signal) => signal.aborted));
  t.mock.timers.tick(60_000);
  await settled();
  assert.deepEqual(calls, ["/refused", "/one", "/two", "/three"]);
  const fresh = Array.from({ length: 4 }, () => page.read("/fresh"));
  assert.equal(calls.length, 8);
  assert.ok((await Promise.all(fresh)).every((reply) => reply?.status === 200));
});

test("aborting a queued calendar lookup removes it without starting an attempt", async (t) => {
  const blocker = Promise.withResolvers<void>();
  const sent: string[] = [];
  t.mock.method(globalThis, "fetch", async (path: string) => {
    sent.push(path);
    await blocker.promise;
    return Response.json({ answering: true });
  });
  const full = Array.from({ length: 4 }, () => leagueAnswering());
  const controller = new AbortController();
  const queued = getGoogle(controller.signal);
  controller.abort();
  await assert.rejects(queued, { kind: "tool" });
  blocker.resolve();
  await Promise.all(full);
  assert.deepEqual(sent, Array(4).fill("/api/soccer/league"));
});

test("JSON and JPEG portrait reads share the four-slot queue and refusal retry rules", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const page = createPageReads();
  const blocker = Promise.withResolvers<void>();
  let active = 0;
  let peak = 0;
  const sent: string[] = [];
  let portraitTries = 0;
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    sent.push(`${init.method} ${path}`);
    peak = Math.max(peak, ++active);
    try {
      if (path.startsWith("/api/foundry/party/portraits/")) {
        portraitTries++;
        if (portraitTries === 1) return refused();
        return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), {
          status: 200,
          headers: { "Content-Type": "image/jpeg", "X-Lobby-Response": "1" },
        });
      }
      await blocker.promise;
      return Response.json({ ok: true });
    } finally {
      active--;
    }
  });

  const jsonReads = ["/api/foundry/admin/server", "/api/foundry/party", "/api/foundry/recap", "/api/foundry/recap/draft"].map(
    (path) => page.read(path),
  );
  const portrait = page.image("/api/foundry/party/portraits/exp-1/m1");
  await settled();
  assert.equal(sent.length, 4);
  assert.equal(peak, 4);

  blocker.resolve();
  await Promise.all(jsonReads);
  await settled();
  assert.equal(sent.length, 5);
  assert.equal(peak, 4);

  t.mock.timers.tick(1500);
  const img = await portrait;
  assert.equal(img?.status, 200);
  assert.equal(img?.blob?.size, 4);
  assert.equal(portraitTries, 2);
});
