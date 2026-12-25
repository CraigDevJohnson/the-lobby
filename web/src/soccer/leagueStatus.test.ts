import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { loadTeam, loadTeamOrLastKnown, nextSession, searchTeams } from "./api.ts";
import { watchLeague } from "./leagueStatus.ts";

const settle = () => new Promise((done) => setImmediate(done));

// A page watching the league. answers[i] settles its question number i.
function page(t: TestContext) {
  const answers: { resolve: (answering: boolean) => void; reject: () => void }[] = [];
  const shown: boolean[] = [];
  const answering: string[] = [];
  const watch = watchLeague(
    () => new Promise((resolve, reject) => answers.push({ resolve, reject })),
    (down) => shown.push(down),
    (heard) => answering.push(heard),
  );
  t.after(watch.stop);
  return { answers, shown, answering, watch };
}

// The site's answer to the page's next lookups.
function site(t: TestContext, status: number, body: unknown) {
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(body), { status }));
}

async function openedDown(t: TestContext) {
  const p = page(t);
  p.answers[0].resolve(false);
  await settle();
  assert.deepEqual(p.shown, [true]);
  return p;
}

const team = { teams: [{ id: "123456", name: "Rovers" }], games: [] };

test("the page warns only when it hears the league is down", async (t) => {
  await openedDown(t);
  const up = page(t);
  up.answers[0].resolve(true);
  const unknown = page(t);
  unknown.answers[0].reject();
  await settle();
  assert.deepEqual([up.shown, unknown.shown], [[], []]);
});

test("the warning goes once the league answers for a Team, with no games posted too", async (t) => {
  const p = await openedDown(t);
  site(t, 200, team);
  await loadTeam("123456");
  assert.deepEqual(p.shown, [true, false]);
});

test("no such Team is the league answering", async (t) => {
  const p = await openedDown(t);
  site(t, 404, { code: "team_not_found" });
  await assert.rejects(nextSession("123456"));
  assert.deepEqual(p.shown, [true, false]);
});

test("every sign that the league answers is passed on, with a warning or without", async (t) => {
  const p = await openedDown(t);
  assert.deepEqual(p.answering, []);
  p.watch.again();
  p.answers[1].resolve(true);
  await settle();
  assert.deepEqual(p.answering, ["list"]);
  site(t, 200, team);
  await loadTeam("123456");
  assert.deepEqual(p.answering, ["list", "team"], "no warning showed");
  site(t, 200, { ...team, games, last_known: { checked_at }, as_of: checked_at });
  await loadTeamOrLastKnown("123456");
  site(t, 503, { code: "league_unavailable" });
  await assert.rejects(loadTeam("123456"));
  assert.equal(p.answering.length, 2, "the league answered neither");
});

test("coming back asks again for a Team that waits, with no warning showing", async (t) => {
  const p = page(t);
  p.answers[0].resolve(true);
  await settle();
  p.watch.again(true);
  assert.equal(p.answers.length, 2);
  p.answers[1].resolve(true);
  await settle();
  assert.deepEqual([p.shown, p.answering], [[], ["list", "list"]]);
});

test("a failed lookup keeps the warning", async (t) => {
  const p = await openedDown(t);
  for (const code of ["league_unavailable", "tool_unavailable", "invalid_team_id"]) {
    site(t, 503, { code });
    await assert.rejects(loadTeam("123456"));
    await assert.rejects(searchTeams("rovers"));
  }
  assert.deepEqual(p.shown, [true]);
  assert.equal(p.answers.length, 1);
});

test("a search may come from the kept Team list, so the page asks again", async (t) => {
  const p = await openedDown(t);
  site(t, 200, { teams: [] });
  await searchTeams("rovers");
  p.answers[1].resolve(false);
  await settle();
  assert.deepEqual(p.shown, [true]);
  await searchTeams("rovers");
  p.answers[2].resolve(true);
  await settle();
  assert.deepEqual(p.shown, [true, false]);
  await searchTeams("rovers");
  assert.equal(p.answers.length, 3, "with no warning, a search asks nothing more");
});

test("an answer older than a Team that loaded is not shown", async (t) => {
  const p = page(t);
  site(t, 200, team);
  await loadTeam("123456");
  p.answers[0].resolve(false);
  await settle();
  assert.deepEqual(p.shown, []);
});

test("coming back to the page asks again only under the warning", async (t) => {
  const p = await openedDown(t);
  p.watch.again();
  p.answers[1].resolve(true);
  await settle();
  p.watch.again();
  assert.deepEqual(p.shown, [true, false]);
  assert.equal(p.answers.length, 2);
});

const games = [{ id: "g1" }];
const checked_at = "2026-12-15T06:30:00Z";

test("last known games carry their Boise date and are not the league answering", async (t) => {
  const p = await openedDown(t);
  site(t, 200, { ...team, games, last_known: { checked_at } });
  assert.equal((await loadTeamOrLastKnown("123456")).lastKnown?.checkedOn, "Mon 14 Dec");
  assert.deepEqual(p.shown, [true]);
  site(t, 200, { ...team, games });
  assert.equal((await loadTeamOrLastKnown("123456")).lastKnown, undefined);
  assert.deepEqual(p.shown, [true, false]);
});

test("last known games without a date, or none of them, are the outage", async (t) => {
  const p = await openedDown(t);
  for (const answer of [
    { ...team, games, last_known: null },
    { ...team, games, last_known: {} },
    { ...team, games, last_known: { checked_at: "soon" } },
    { ...team, games: [], last_known: { checked_at } },
  ]) {
    site(t, 200, answer);
    await assert.rejects(loadTeamOrLastKnown("123456"), { kind: "league" });
  }
  assert.deepEqual(p.shown, [true]);
});

test("last known games may stay for what is left of their seven days, by the backend's clock", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2030-01-01T00:00:00Z") });
  const until = async (as_of?: string) => {
    site(t, 200, { ...team, games, as_of, last_known: { checked_at } });
    return ((await loadTeamOrLastKnown("123456")).lastKnown?.until ?? NaN) - Date.now();
  };
  assert.equal(await until("2026-12-21T06:30:00Z"), 86_400_000);
  t.mock.timers.setTime(Date.parse("2026-12-20T06:30:00Z"));
  assert.equal(await until(), 2 * 86_400_000, "this device's clock, when the answer has none");
});

test("only the page's own read asks for last known games", async (t) => {
  site(t, 200, team);
  await loadTeam("123456");
  await loadTeamOrLastKnown("123456");
  const asked = (globalThis.fetch as unknown as { mock: { calls: { arguments: unknown[] }[] } }).mock.calls.map((c) => c.arguments[0]);
  assert.deepEqual(asked, ["/api/soccer/teams/123456", "/api/soccer/teams/123456?last_known=true"]);
});
