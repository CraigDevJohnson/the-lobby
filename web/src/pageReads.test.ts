import assert from "node:assert/strict";
import test from "node:test";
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
