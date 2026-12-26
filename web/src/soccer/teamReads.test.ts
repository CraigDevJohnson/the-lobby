import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { addMyTeams, leagueAnswering, removeMyTeam } from "./api.ts";
import { createTeamReads } from "./teamReads.ts";

const refused = () => Response.json({ message: "Service Unavailable" }, { status: 503 });
const settled = () => new Promise<void>((done) => setImmediate(done));

function site(t: TestContext, reply: (path: string, init: RequestInit) => Response | Promise<Response>) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sent: string[] = [];
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    sent.push(`${init.method ?? "GET"} ${path}`);
    return reply(path, init);
  });
  async function wait(ms: number) {
    t.mock.timers.tick(ms);
    await settled();
  }
  return { reads: createTeamReads(), sent, wait };
}

test("a refusal keeps its turn so ten Teams don't all ask while the site is full", async (t) => {
  let full = true;
  const { reads, sent, wait } = site(t, (path) => {
    if (full) return refused();
    const id = path.split("/").at(-1)?.split("?")[0];
    return Response.json({ teams: [{ id }], games: [] });
  });
  const ids = Array.from({ length: 10 }, (_, i) => String(910100 + i));
  const all = Promise.all(ids.map(reads.read));
  await settled();
  await wait(999);
  assert.equal(sent.length, 4);
  full = false;
  await wait(501);
  assert.deepEqual(await all, ids.map((id) => ({ team: { id }, games: [] })));
  assert.equal(sent.length, 14);
});

test("a second refusal can still recover with dated last known games", async (t) => {
  const lastKnown = {
    teams: [{ id: "910101" }],
    games: [{ id: "g1" }],
    last_known: { checked_at: "2026-12-15T06:30:00Z" },
  };
  const { reads, sent, wait } = site(t, () => (sent.length < 3 ? refused() : Response.json(lastKnown)));
  const result = reads.read("910101");
  await settled();
  await wait(1500);
  assert.equal(sent.length, 2);
  await wait(1500);
  const answer = await result;
  assert.ok(answer && "games" in answer);
  assert.equal(answer.lastKnown?.checkedOn, "Mon 14 Dec");
  assert.deepEqual(sent, Array(3).fill("GET /api/soccer/teams/910101?last_known=true"));
});

test("three refusals leave the Team's usual failure and stop asking", async (t) => {
  const { reads, sent, wait } = site(t, refused);
  const result = reads.read("910101");
  await settled();
  await wait(1500);
  await wait(1500);
  await wait(60_000);
  assert.equal(sent.length, 3);
  assert.deepEqual(await result, { problem: "tool" });
});

test("removing a Team during the pause frees its turn and cancels its retry", async (t) => {
  const { reads, sent, wait } = site(t, refused);
  const all = ["910101", "910102", "910103", "910104", "910105", "910106"].map(reads.read);
  await settled();
  reads.cancel("910102");
  assert.equal(await all[1], undefined);
  await settled();
  assert.equal(sent.length, 5);
  assert.equal(sent.at(-1), "GET /api/soccer/teams/910105?last_known=true");
  reads.stop();
  await wait(60_000);
  assert.deepEqual(await Promise.all(all), Array(6).fill(undefined));
  assert.equal(sent.length, 5);
});

test("choosing a Team again discards the old read even if it answers late", async (t) => {
  const old = Promise.withResolvers<Response>();
  const signals: AbortSignal[] = [];
  const { reads } = site(t, (_, init) => {
    assert.ok(init.signal);
    signals.push(init.signal);
    return signals.length === 1 ? old.promise : Response.json({ teams: [{ id: "910101" }] });
  });
  const first = reads.read("910101");
  reads.cancel("910101");
  const next = reads.read("910101");
  old.resolve(Response.json({ code: "team_not_found" }, { status: 404 }));
  assert.equal(await first, undefined);
  assert.deepEqual(await next, { team: { id: "910101" }, games: [] });
  assert.deepEqual(signals.map((s) => s.aborted), [true, false]);
});

test("a refusal followed by a league outage stops at the league's answer", async (t) => {
  const { reads, sent, wait } = site(t, () => {
    if (sent.length === 1) return new Response("<html>Busy</html>", { status: 503 });
    return Response.json({ code: "league_unavailable" }, { status: 503 });
  });
  const result = reads.read("910101");
  await settled();
  await wait(1500);
  assert.deepEqual(await result, { problem: "league" });
  assert.equal(sent.length, 2);
});

test("the site's own errors, other statuses and a lost connection get one attempt", async (t) => {
  const replies = [
    Response.json({ code: "league_unavailable" }, { status: 503 }),
    Response.json({ code: "tool_unavailable" }, { status: 503 }),
    Response.json({ code: "not_configured" }, { status: 503 }),
    Response.json({ error: "access unavailable" }, { status: 503 }),
    Response.json({ code: "team_not_found" }, { status: 404 }),
    Response.json({ message: "Service Unavailable" }, { status: 502 }),
  ];
  const { reads, sent } = site(t, () => {
    const reply = replies.shift();
    if (!reply) throw new TypeError("offline");
    return reply;
  });
  for (const problem of ["league", "tool", "tool", "tool", "gone", "tool", "tool"]) {
    assert.deepEqual(await reads.read("910101"), { problem });
  }
  assert.equal(sent.length, 7);
});

test("a refused write or league check is never repeated", async (t) => {
  const { sent } = site(t, refused);
  await assert.rejects(addMyTeams(["910101"]), { kind: "tool" });
  await assert.rejects(removeMyTeam("910101"), { kind: "tool" });
  await assert.rejects(leagueAnswering(), { kind: "tool" });
  assert.deepEqual(sent, ["POST /api/soccer/me/teams", "DELETE /api/soccer/me/teams/910101", "GET /api/soccer/league"]);
});
