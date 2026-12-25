import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { leaveForSignIn, signInHref, takeGoogleTeams, takeSignInTeams, type Handoff } from "./handoff.ts";
import { allGames, NO_PICKS, reduce, type Action, type Game, type Picks } from "./logic.ts";

const game = (id: string, remaining = true): Game => ({
  id,
  start: "2026-10-14T19:15:00-06:00",
  end: "2026-10-14T20:00:00-06:00",
  field: "1",
  home: "Boise Comets",
  away: "Evening Owls",
  remaining,
});
const comets = { id: "111111", name: "Boise Comets" };
const owls = { id: "222222", name: "Evening Owls" };
const cometsGames = [game("played", false), game("shared"), game("a"), game("b")];
const owlsGames = [game("shared"), game("c")];

const run = (picks: Picks, ...actions: Action[]): Picks => actions.reduce(reduce, picks);
const add = (team: typeof comets): Action => ({ type: "add", team });
const loaded = (team: typeof comets, games: Game[]): Action => ({ type: "loaded", id: team.id, team, games });
const uncheck = (gameId: string): Action => ({ type: "toggle", gameId, on: false });
const back = ({ teams, games }: Handoff): Picks => run(NO_PICKS, ...teams.map((team): Action => ({ type: "add", team, keep: games })));

function tab(t: TestContext) {
  const data = new Map<string, string>();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "sessionStorage", previous);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  });
  return data;
}

test("signing in brings back the chosen Teams with the same games checked, once", (t) => {
  tab(t);
  const before = run(NO_PICKS, add(comets), loaded(comets, cometsGames), add(owls), loaded(owls, owlsGames), uncheck("shared"), uncheck("a"));
  leaveForSignIn("1", before);
  const after = run(back(takeSignInTeams("1")), loaded(owls, owlsGames), loaded(comets, cometsGames));
  assert.deepEqual(after.teams.map((team) => team.id), [comets.id, owls.id]);
  assert.deepEqual([...after.checked].sort(), ["b", "c"]);
  assert.equal(allGames(after.teams).filter((g) => g.id === "shared").length, 1);
  assert.deepEqual(takeSignInTeams("1").teams, []);
});

test("signing in with every game unchecked brings back none checked", (t) => {
  tab(t);
  leaveForSignIn("1", run(NO_PICKS, add(owls), loaded(owls, owlsGames), uncheck("shared"), uncheck("c")));
  const after = run(back(takeSignInTeams("1")), loaded(owls, owlsGames));
  assert.equal(after.teams.length, 1);
  assert.equal(after.checked.size, 0);
});

test("a Team that fails to load on the way back gets its checked games on a retry", (t) => {
  tab(t);
  leaveForSignIn("1", run(NO_PICKS, add(comets), loaded(comets, cometsGames), uncheck("a")));
  const failed = run(back(takeSignInTeams("1")), { type: "failed", id: comets.id, problem: "league" });
  assert.equal(failed.teams[0].state, "failed");
  // Leaving again before the retry keeps the choices too.
  leaveForSignIn("2", failed);
  for (const picks of [failed, back(takeSignInTeams("2"))]) {
    const after = run(picks, { type: "retry", id: comets.id }, loaded(comets, cometsGames));
    assert.deepEqual([...after.checked].sort(), ["b", "shared"]);
  }
});

test("a Team still without games when the person left starts with its remaining games checked", (t) => {
  tab(t);
  leaveForSignIn("1", run(NO_PICKS, add(comets), loaded(comets, cometsGames), uncheck("shared"), add(owls)));
  // Owls answers first: the game it shares with Comets was already unchecked there.
  const after = run(back(takeSignInTeams("1")), loaded(owls, owlsGames), loaded(comets, cometsGames));
  assert.deepEqual([...after.checked].sort(), ["a", "b", "c"]);
});

test("only the sign-in that kept the Teams brings them back, within the hour", (t) => {
  const data = tab(t);
  const picks = run(NO_PICKS, add(comets), loaded(comets, cometsGames));
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  leaveForSignIn("1", picks);
  assert.deepEqual(takeSignInTeams("2").teams, []);
  assert.equal(data.size, 0);
  leaveForSignIn("1", picks);
  t.mock.timers.tick(3_599_999);
  assert.equal(takeSignInTeams("1").teams.length, 1);
  leaveForSignIn("1", picks);
  t.mock.timers.tick(3_600_000);
  assert.deepEqual(takeSignInTeams("1").teams, []);
});

test("signing in and connecting Google Calendar never take each other's Teams", (t) => {
  tab(t);
  leaveForSignIn("1", run(NO_PICKS, add(comets), loaded(comets, cometsGames)));
  assert.deepEqual(takeGoogleTeams().teams, []);
  assert.equal(takeSignInTeams("1").teams.length, 1);
});

test("malformed or blocked storage brings back nothing and never throws", (t) => {
  const data = tab(t);
  const picks = run(NO_PICKS, add(comets), loaded(comets, cometsGames));
  leaveForSignIn("1", picks);
  const [[key, value]] = [...data];
  const good = JSON.parse(value);
  for (const bad of [
    "{",
    "null",
    "[]",
    "{}",
    JSON.stringify({ ...good, teams: "111111" }),
    JSON.stringify({ ...good, teams: [null] }),
    JSON.stringify({ ...good, teams: [{ id: 111111, name: "Boise Comets" }] }),
    JSON.stringify({ ...good, games: undefined }),
    JSON.stringify({ ...good, games: { a: "yes" } }),
    JSON.stringify({ ...good, left: undefined }),
  ]) {
    data.set(key, bad);
    assert.deepEqual(takeSignInTeams("1").teams, [], bad);
    assert.equal(data.size, 0, bad);
  }
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, get() { throw new Error("denied"); } });
  leaveForSignIn("1", picks);
  assert.deepEqual(takeSignInTeams("1").teams, []);
});

test("Sign in returns to the same address, with a marker and no Teams in it", () => {
  const next = (href: string) => new URL(href, "https://lobby.example").searchParams.get("next");
  assert.equal(signInHref(""), "/signin?next=%2Fsoccer");
  assert.equal(next(signInHref("?after=111111&after=222222")), "/soccer?after=111111&after=222222");
  assert.equal(next(signInHref("", "1")), "/soccer?signin=1");
  assert.equal(next(signInHref("?after=111111", "1")), "/soccer?after=111111&signin=1");
});

test("last known games come back as no choice, so live ones start checked", (t) => {
  tab(t);
  const lastKnown: Action = { ...loaded(comets, cometsGames), lastKnown: { checkedOn: "Tue 15 Dec", until: 0 } } as Action;
  leaveForSignIn("1", run(NO_PICKS, add(comets), lastKnown));
  const after = run(back(takeSignInTeams("1")), loaded(comets, cometsGames));
  assert.deepEqual([...after.checked].sort(), ["a", "b", "shared"]);
});
