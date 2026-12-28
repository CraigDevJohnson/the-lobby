import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addedText,
  addsPreviousSession,
  afterTeamIDs,
  allGames,
  checkTeamID,
  dailySupport,
  deliveryFold,
  directScopeLabel,
  divisionLabels,
  downloadChoice,
  earlierHeadingMeta,
  earlierName,
  fieldName,
  gameSpan,
  gameViewNote,
  gameWhen,
  googleAddLink,
  hasActiveDailyUpdate,
  hasNoGamesLeft,
  asksAgain,
  isLastKnown,
  isTeamGamesOpen,
  takesAnswer,
  matchup,
  MAX_TEAMS,
  methodForAnotherCalendar,
  nextSummary,
  NO_PICKS,
  outlookAddLink,
  overlappingGames,
  reduce,
  rememberedFold,
  resultText,
  teamIDs,
  teamLink,
  teamsKey,
  teamsToRead,
  toRemember,
  unchosenRememberedTeams,
  webcal,
  type Action,
  type Game,
  type NextSessionAnswer,
  type Picks,
} from "./logic.ts";
import { addMyTeams } from "./api.ts";

const game = (id: string, remaining: boolean, start = "2026-10-14T19:15:00-06:00"): Game => ({
  id,
  start,
  end: start,
  field: "Field 1",
  home: "Boise Comets",
  away: "River City",
  remaining,
});

const run = (...actions: Action[]): Picks => actions.reduce(reduce, NO_PICKS);

const comets = { id: "111111", name: "Boise Comets" };
const owls = { id: "222222", name: "Evening Owls" };

test("remaining games start checked and played games do not", () => {
  const picks = run(
    { type: "add", team: comets },
    { type: "loaded", id: comets.id, team: comets, games: [game("played", false), game("next", true)] },
  );
  assert.deepEqual([...picks.checked], ["next"]);
  assert.equal(picks.teams[0].state, "ready");
});

test("a Team back from signing in or Google's consent screen keeps the choices made before", () => {
  const picks = run(
    { type: "add", team: comets, keep: { old: true, a: false } },
    { type: "loaded", id: comets.id, team: comets, games: [game("old", false), game("a", true), game("b", true)] },
  );
  // Nothing was chosen for "b", so it starts checked as a remaining game.
  assert.deepEqual([...picks.checked], ["old", "b"]);
});

test("adding another Team keeps the choices already made", () => {
  const picks = run(
    { type: "add", team: comets },
    { type: "loaded", id: comets.id, team: comets, games: [game("a", true), game("b", true), game("old", false)] },
    { type: "toggle", gameId: "a", on: false },
    { type: "toggle", gameId: "old", on: true },
    { type: "add", team: owls },
    // "a" is a game between the two Teams: it stays unchecked.
    { type: "loaded", id: owls.id, team: owls, games: [game("a", true), game("c", true)] },
  );
  assert.deepEqual([...picks.checked].sort(), ["b", "c", "old"]);
});

test("the same Team is never added twice, and no more than a pick holds", () => {
  assert.equal(run({ type: "add", team: comets }, { type: "add", team: comets }).teams.length, 1);
  const many = Array.from({ length: MAX_TEAMS + 2 }, (_, i): Action => ({
    type: "add",
    team: { id: String(100000 + i), name: `Team ${i}` },
  }));
  assert.equal(run(...many).teams.length, MAX_TEAMS);
});

test("removing a Team takes its games out, except one another Team plays in", () => {
  const picks = run(
    { type: "add", team: comets },
    { type: "loaded", id: comets.id, team: comets, games: [game("shared", true), game("comets-only", true)] },
    { type: "add", team: owls },
    { type: "loaded", id: owls.id, team: owls, games: [game("shared", true), game("owls-only", true)] },
    { type: "remove", id: comets.id },
  );
  assert.deepEqual(picks.teams.map((t) => t.id), [owls.id]);
  assert.deepEqual([...picks.checked].sort(), ["owls-only", "shared"]);
});

test("a failed Team stays chosen and can be retried", () => {
  let picks = run({ type: "add", team: comets }, { type: "failed", id: comets.id, problem: "league" });
  assert.equal(picks.teams[0].state, "failed");
  assert.equal(picks.teams[0].problem, "league");
  picks = reduce(picks, { type: "retry", id: comets.id });
  assert.equal(picks.teams[0].state, "loading");
  // Answers for a Team removed meanwhile are dropped.
  picks = reduce(reduce(picks, { type: "remove", id: comets.id }), {
    type: "loaded",
    id: comets.id,
    team: comets,
    games: [game("late", true)],
  });
  assert.deepEqual(picks, { teams: [], checked: new Set() });
});

const lastKnown = { checkedOn: "Tue 15 Dec", until: 1000 };

test("last known games are never checked, and live ones that replace them start checked", () => {
  let picks = run(
    { type: "add", team: comets },
    { type: "loaded", id: comets.id, team: comets, games: [game("shared", true), game("comets-only", true)], lastKnown },
    { type: "add", team: owls },
    { type: "loaded", id: owls.id, team: owls, games: [game("shared", true)] },
  );
  assert.deepEqual(picks.teams.map(isLastKnown), [true, false]);
  assert.equal(picks.teams[0].lastKnown, lastKnown);
  assert.deepEqual([...picks.checked], ["shared"], "a game the live Team plays in is checked for it");
  assert.equal(reduce(picks, { type: "remove", id: owls.id }).checked.size, 0);

  picks = reduce(picks, { type: "toggle", gameId: "shared", on: false });
  picks = reduce(picks, { type: "loaded", id: comets.id, team: comets, games: [game("shared", true), game("comets-only", true)] });
  assert.deepEqual(picks.teams.map(isLastKnown), [false, false]);
  assert.deepEqual([...picks.checked], ["comets-only"], "the choice made on the live Team stays");
});

test("last known games go once they can no longer be shown", () => {
  const picks = run(
    { type: "add", team: comets },
    { type: "loaded", id: comets.id, team: comets, games: [game("next", true)], lastKnown },
    { type: "failed", id: comets.id, problem: "league" },
  );
  assert.deepEqual([picks.teams[0].state, picks.teams[0].games, isLastKnown(picks.teams[0])], ["failed", [], false]);
});

test("a Retry keeps last known games until there is something better or they are too old", () => {
  const known = { ...comets, state: "ready" as const, games: [game("next", true)], lastKnown };
  const live = { games: [game("next", true)] };
  const down = { problem: "league" as const };
  const failed = { ...comets, state: "failed" as const, problem: "league" as const, games: [] };

  assert.deepEqual([known, failed, { ...failed, problem: "tool" as const }].map(asksAgain), [true, true, true]);
  assert.deepEqual(
    [{ ...known, lastKnown: undefined }, { ...failed, problem: "gone" as const }, { ...failed, state: "loading" as const, problem: undefined }].map(asksAgain),
    [false, false, false],
  );

  assert.equal(takesAnswer(known, live, 0), true);
  assert.equal(takesAnswer(known, { ...live, lastKnown }, 0), true, "a newer copy replaces the older one");
  assert.equal(takesAnswer(known, { problem: "gone" }, 0), true);
  for (const problem of ["league", "tool"] as const) assert.equal(takesAnswer(known, { problem }, 999), false);
  assert.equal(takesAnswer(known, down, 1000), true, "too old to stay");
  assert.equal(takesAnswer(failed, live, 0), true);
  assert.equal(takesAnswer(failed, down, 0), false);
});

test("a download asks for exactly the checked games", () => {
  const picks = run(
    { type: "add", team: comets },
    { type: "loaded", id: comets.id, team: comets, games: [game("old", false), game("a", true), game("b", true)] },
    { type: "add", team: owls },
    { type: "loaded", id: owls.id, team: owls, games: [game("a", true), game("c", true)] },
    { type: "toggle", gameId: "b", on: false },
  );
  const choice = downloadChoice(picks);
  assert.deepEqual(choice.team_ids, [comets.id, owls.id]);
  // Everything not checked is excluded, once, including the played game.
  assert.deepEqual(choice.excluded.sort(), ["b", "old"]);
  assert.ok(new Date(choice.since) < new Date("2001-01-01"));
  assert.equal(allGames(picks.teams).length, 4);
});

test("a Session link's Teams do not depend on the order they were added", () => {
  assert.equal(teamsKey([owls, comets]), teamsKey([comets, owls]));
  assert.notEqual(teamsKey([comets]), teamsKey([comets, owls]));
});

test("a Team ID is six digits, kept as text", () => {
  assert.deepEqual(checkTeamID(" 012345 "), { ok: true, id: "012345" });
  assert.deepEqual(checkTeamID("12a456"), { ok: false, message: "Enter a Team ID using numbers." });
  assert.deepEqual(checkTeamID(""), { ok: false, message: "Enter a Team ID using numbers." });
  assert.deepEqual(checkTeamID("1234"), { ok: false, message: "A Team ID has 6 numbers." });
});

test("game times read in Boise time on any device", () => {
  // Daylight time (UTC-6), then standard time (UTC-7) after 1 November 2026.
  assert.deepEqual(gameWhen("2026-10-14T19:15:00-06:00"), { date: "Wed 14 Oct", time: "7:15 pm" });
  assert.deepEqual(gameWhen("2026-11-04T20:00:00-07:00"), { date: "Wed 4 Nov", time: "8:00 pm" });
  // The same instant written in another zone is still shown as Boise has it.
  assert.deepEqual(gameWhen("2026-11-05T03:00:00Z"), { date: "Wed 4 Nov", time: "8:00 pm" });
  assert.equal(gameWhen("not a time"), null);
});

test("a game names the other side", () => {
  const g = game("a", true);
  assert.equal(matchup(g, "boise comets"), "vs River City");
  assert.equal(matchup(g, "River City"), "vs Boise Comets");
  assert.equal(matchup(g, "Someone Else"), "Boise Comets vs River City");
  assert.equal(matchup({ ...g, home: "", away: "" }, "Boise Comets"), "Opponent not posted");
});

test("an earlier game with a result says won, lost or drew, the Team's goals first", () => {
  const played = game("a", false);
  assert.equal(resultText({ ...played, result: { for: 7, against: 5, outcome: "won" } }), "Won 7-5");
  assert.equal(resultText({ ...played, result: { for: 5, against: 7, outcome: "lost" } }), "Lost 5-7");
  assert.equal(resultText({ ...played, result: { for: 3, against: 3, outcome: "drew" } }), "Drew 3-3");
  assert.equal(resultText({ ...played, result: { for: 0, against: 0, outcome: "drew" } }), "Drew 0-0");
});

test("a game without a result, or with one the page cannot read, says nothing", () => {
  const played = game("a", false);
  assert.equal(resultText(played), null);
  const unreadable: unknown[] = [
    null,
    "7-5",
    [7, 5],
    {},
    { for: 7, against: 5 },
    { for: 7, against: 5, outcome: "forfeit" },
    { for: "7", against: 5, outcome: "won" },
    { for: 7, against: null, outcome: "won" },
    { for: -1, against: 5, outcome: "lost" },
    { for: 7.5, against: 5, outcome: "won" },
    { for: 7, against: 5, outcome: "lost" },
    { for: 5, against: 5, outcome: "won" },
  ];
  for (const result of unreadable) {
    assert.equal(resultText({ ...played, result } as unknown as Game), null, JSON.stringify(result));
  }
});

test("an upcoming game never shows a result", () => {
  const result = { for: 7, against: 5, outcome: "won" as const };
  assert.equal(resultText({ ...game("a", true), result }), null);
});

test("Apple Calendar opens a webcal address", () => {
  assert.equal(webcal("https://lobby.example/soccer/link/abc.ics"), "webcal://lobby.example/soccer/link/abc.ics");
  assert.equal(webcal("http://127.0.0.1:8080/soccer/link/abc.ics"), "webcal://127.0.0.1:8080/soccer/link/abc.ics");
});

test("Google Calendar's add page gets the link's webcal address whole", () => {
  const add = new URL(googleAddLink("https://lobby.example/soccer/link/a!b%21.ics?x=1&y=2#top"));
  assert.equal(add.origin + add.pathname, "https://calendar.google.com/calendar/r");
  assert.deepEqual([...add.searchParams], [["cid", "webcal://lobby.example/soccer/link/a!b%21.ics?x=1&y=2#top"]]);
  assert.equal(add.hash, "");
  assert.match(add.search, /^\?cid=webcal%3A%2F%2Flobby\.example%2Fsoccer%2Flink%2F/);
});

test("Outlook.com's add page gets the link and the Teams' names whole", () => {
  const link = "https://lobby.example/soccer/link/a!b%21.ics?x=1&y=2#top";
  const add = new URL(outlookAddLink(link, "Red & Blue, Río #2 and A+B"));
  assert.equal(add.origin + add.pathname, "https://outlook.live.com/calendar/0/addfromweb");
  assert.deepEqual([...add.searchParams], [["url", link], ["name", "Red & Blue, Río #2 and A+B"]]);
  assert.equal(add.hash, "");
  // Spaces are %20: a page that decodes with decodeURIComponent keeps a "+".
  assert.match(add.search, /&name=Red%20%26%20Blue/);
});

test("a field given as a bare number is named", () => {
  assert.equal(fieldName("3"), "Field 3");
  assert.equal(fieldName("Field 2"), "Field 2");
  assert.equal(fieldName("North Court"), "North Court");
  assert.equal(fieldName(" "), "Field not posted");
});

test("an ended Session's Teams come from repeated after parameters", () => {
  assert.deepEqual(afterTeamIDs("?after=111111&after=222222"), ["111111", "222222"]);
  // Each once, in the link's order; anything not a six-digit Team ID is dropped.
  assert.deepEqual(afterTeamIDs("?after=222222&after=111111&after=222222"), ["222222", "111111"]);
  assert.deepEqual(afterTeamIDs("?after=12345&after=1234567&after=12ab56&after=&after=%20333333%20"), ["333333"]);
  assert.deepEqual(afterTeamIDs("?q=111111&after"), []);
  assert.deepEqual(afterTeamIDs(""), []);
  // No more than one calendar combines.
  const many = Array.from({ length: MAX_TEAMS + 3 }, (_, i) => `after=${100000 + i}`).join("&");
  assert.equal(afterTeamIDs(`?${many}`).length, MAX_TEAMS);
  assert.equal(afterTeamIDs(`?${many}`)[0], "100000");
});

test("a Team link's Teams come from repeated team parameters", () => {
  assert.deepEqual(teamIDs("?team=222222&after=333333&team=012345"), ["222222", "012345"]);
  // Repeats and anything not a six-digit Team ID are ignored, and don't use up a place.
  const ids = Array.from({ length: MAX_TEAMS + 3 }, (_, i) => String(100000 + i));
  const messy = ["12345", "1234567", "12ab56", "", ids[0], ...ids].map((id) => `team=${id}`).join("&");
  assert.deepEqual(teamIDs(`?${messy}`), ids.slice(0, MAX_TEAMS));
  assert.deepEqual(teamIDs("?after=111111"), []);
  assert.deepEqual(teamIDs(""), []);
});

test("a Team link opens this site's page with the same Teams, in the same order", () => {
  const ids = ["222222", "012345", "111111"];
  const link = teamLink("https://lobby.test", ids);
  assert.equal(link, "https://lobby.test/soccer?team=222222&team=012345&team=111111");
  assert.deepEqual(teamIDs(new URL(link).search), ids);
});

test("what was found for an ended Session's Team is said in one line", () => {
  const old = { id: "111111", name: "Boise Comets", season: "172" };
  const next = (id: string, same_coach: boolean) => ({ id, name: "Boise Comets", season: "173", same_coach });
  const answer = (match: NextSessionAnswer["match"], teams: NextSessionAnswer["teams"]): NextSessionAnswer => ({
    team: old,
    match,
    teams,
    similar: [],
  });
  assert.equal(nextSummary(answer("follow", [next("222222", true)])), "Same name and coach as last Session");
  assert.equal(nextSummary(answer("ask", [next("222222", false)])), "Same name, different coach");
  assert.equal(nextSummary(answer("ask", [next("222222", true), next("333333", false)])), "More than one possible match");
  assert.equal(
    nextSummary(answer("none", [])),
    "Not signed up for next Session yet. Teams show up here once they sign up.",
  );
  // A suggestion with no Team in it is nothing to add.
  assert.equal(nextSummary(answer("follow", [])), nextSummary(answer("none", [])));
});

test("an ended Session's Team is called by its name once read, by its Team ID until then", () => {
  assert.equal(earlierName("111111"), "Team ID 111111");
  assert.equal(earlierName("111111", null), "Team ID 111111");
  assert.equal(earlierName("111111", { id: "111111", name: " Boise Comets " }), "Boise Comets");
  // A blank name says nothing, so the Team ID stands in.
  assert.equal(earlierName("111111", { id: "111111", name: "  " }), "Team ID 111111");
});

test("division names carry their Session only when the list holds more than one", () => {
  const thisSession = [
    { id: "1", name: "Coed Friday", season: "173" },
    { id: "2", name: "Open Sunday", season: "173" },
  ];
  assert.deepEqual(divisionLabels(thisSession), ["Coed Friday", "Open Sunday"]);
  assert.deepEqual(divisionLabels([...thisSession, { id: "3", name: "Coed Friday", season: "175" }]), [
    "Coed Friday · Session 173",
    "Open Sunday · Session 173",
    "Coed Friday · Session 175",
  ]);
  // A backend that gives no Sessions lists plain names.
  assert.deepEqual(divisionLabels([{ id: "1", name: "Coed Friday" }]), ["Coed Friday"]);
});

test("an Add to Google Calendar press says what it added and updated", () => {
  assert.equal(addedText({ added: 8, updated: 2, failed: 0 }, "Family"), "Added 8 games to Family. Updated 2.");
  assert.equal(addedText({ added: 1, updated: 0, failed: 0 }, "Family"), "Added 1 game to Family.");
  assert.equal(
    addedText({ added: 0, updated: 3, failed: 1 }, "Family"),
    "No new games for Family. Updated 3. 1 game didn’t go in; press Add again to retry.",
  );
});

test("daily updates are offered only to a Member whose calendars allow them", () => {
  const off = { available: false, connected: false };
  const offered = { available: true, connected: false };
  const on = { available: true, connected: true };
  // A Visitor, or a Member without Let's Plan Soccer access, never gets them.
  assert.equal(dailySupport("", on, on), "unavailable");
  // Either calendar being connected is enough, even while the other is still asked.
  assert.equal(dailySupport("member", on, null), "connected");
  assert.equal(dailySupport("member", off, on), "connected");
  assert.equal(dailySupport("member", null, offered), "available");
  // Nothing promised while a calendar is still being asked.
  assert.equal(dailySupport("member", off, null), "checking");
  assert.equal(dailySupport("member", null, null), "checking");
  assert.equal(dailySupport("member", off, off), "unavailable");
});

test("the daily update is active only on a connected calendar that has it on", () => {
  assert.equal(hasActiveDailyUpdate(null, null), false);
  assert.equal(hasActiveDailyUpdate({ connected: true, daily: true }, null), true);
  assert.equal(hasActiveDailyUpdate(null, { connected: true, daily: true }), true);
  assert.equal(hasActiveDailyUpdate({ connected: true, daily: false }, { connected: true }), false);
  // A calendar that was disconnected keeps no daily update.
  assert.equal(hasActiveDailyUpdate({ connected: false, daily: true }, null), false);
});

test("a Team has no games left once it has games and none remain", () => {
  assert.equal(hasNoGamesLeft([game("a", false), game("b", false)]), true);
  assert.equal(hasNoGamesLeft([game("a", false), game("b", true)]), false);
  // No games posted yet is a Session not started.
  assert.equal(hasNoGamesLeft([]), false);
});

test("ended Session Teams with the same name are told apart by division, Session and Team ID", () => {
  const comets = (id: string, division: string) => ({ id, name: "Boise Comets", season: "172", division: { id: "9", name: division } });
  const a = earlierHeadingMeta("111111", comets("111111", "Coed Friday"));
  const b = earlierHeadingMeta("222222", comets("222222", "Open Sunday"));
  assert.equal(a, "Coed Friday · Session 172 · Team ID 111111");
  assert.notEqual(a, b);
  assert.equal(earlierHeadingMeta("111111", { id: "111111", name: "Boise Comets" }), "Team ID 111111");
  // Until the Team is read its heading is already its Team ID, so nothing repeats it.
  assert.equal(earlierHeadingMeta("111111"), "");
  assert.equal(earlierHeadingMeta("111111", null), "");
});

test("adding straight into a calendar says to connect it first until it is connected", () => {
  assert.equal(directScopeLabel("google", 8, true), "8 games · straight into Google Calendar");
  assert.equal(directScopeLabel("icloud", 1, true), "1 game · straight into iCloud Calendar");
  assert.equal(directScopeLabel("icloud", 3, false), "3 games · connect iCloud Calendar first");
  assert.equal(directScopeLabel("google", 0, false), "0 games · connect Google Calendar first");
});

test("Remembered teams not yet chosen are offered by their newest Team ID, each once", () => {
  const remembered = [
    { name: "Boise Comets", team_ids: ["333333", "111111"] },
    { name: "Evening Owls", team_ids: ["222222"] },
    { name: "Boise Comets again", team_ids: ["333333"] },
    { name: "Nothing yet", team_ids: [] },
  ];
  assert.deepEqual(unchosenRememberedTeams(remembered, new Set()), [
    { id: "333333", name: "Boise Comets" },
    { id: "222222", name: "Evening Owls" },
  ]);
  assert.deepEqual(unchosenRememberedTeams(remembered, new Set(["333333"])), [{ id: "222222", name: "Evening Owls" }]);
  // Choosing by an older Team ID does not count as choosing the Team now.
  assert.deepEqual(unchosenRememberedTeams(remembered, new Set(["111111", "222222"])), [
    { id: "333333", name: "Boise Comets" },
  ]);
  assert.deepEqual(unchosenRememberedTeams([], new Set()), []);
});

test("My calendar has room for ten Teams, and an eleventh is too many, alone or with the rest", () => {
  const teams = Array.from({ length: 11 }, (_, i) => ({ id: String(100001 + i), name: `Team ${i + 1}` }));
  const remembered = teams.map((t) => ({ name: t.name, team_ids: [t.id] }));

  assert.deepEqual(toRemember(teams.slice(0, 10), []), { teams: teams.slice(0, 10), over: false });
  assert.equal(toRemember(teams, []).over, true);
  assert.deepEqual(toRemember(teams.slice(9), remembered.slice(0, 9)), { teams: teams.slice(9), over: true });
  assert.deepEqual(toRemember(teams.slice(9, 10), remembered.slice(0, 9)), { teams: teams.slice(9, 10), over: false });
  assert.deepEqual(toRemember(teams.slice(10), remembered.slice(0, 10)), { teams: teams.slice(10), over: true });
  // A Team already remembered takes no room, by its Session before either.
  const moved = remembered.slice(0, 10).map((r, i) => ({ ...r, team_ids: [...r.team_ids, String(200001 + i)] }));
  assert.deepEqual(toRemember([teams[0], { id: "200001", name: "Team 1" }], moved), { teams: [], over: false });
});

test("the site's refusal of an eleventh Remembered team is told apart from a failure", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ code: "too_many_teams" }), { status: 409 }));
  await assert.rejects(addMyTeams(["100011"]), { kind: "full" });
});

test("Remembered teams are read by each Team ID once, every newest one before any Session before", () => {
  const remembered = [
    { name: "Boise Comets", team_ids: ["333333", "111111"] },
    { name: "Evening Owls", team_ids: ["222222"] },
    // The Comets' Session before, remembered as a team of its own.
    { name: "Old Comets", team_ids: ["111111"] },
    { name: "Boise Comets again", team_ids: ["333333", "444444"] },
    { name: "Nothing yet", team_ids: [] },
  ];
  assert.deepEqual(teamsToRead(remembered), [
    { id: "333333", name: "Boise Comets", previous: false },
    { id: "222222", name: "Evening Owls", previous: false },
    { id: "111111", name: "Old Comets", previous: false },
    { id: "444444", name: "Boise Comets again (previous Session)", previous: true },
  ]);
  assert.deepEqual(teamsToRead([]), []);
});

test("choosing a Remembered team adds its Session before only for a game still to play, or when that can't be told", () => {
  assert.equal(addsPreviousSession({ games: [game("played", false), game("last", true)] }), true);
  assert.equal(addsPreviousSession({ games: [game("played", false)] }), false);
  assert.equal(addsPreviousSession({ games: [] }), false);
  // The league has dropped it, so there is nothing left to play.
  assert.equal(addsPreviousSession({ problem: "gone" }), false);
  // Added, so the page says it didn't load and offers Retry.
  assert.equal(addsPreviousSession({ problem: "league" }), true);
  assert.equal(addsPreviousSession({ problem: "tool" }), true);
});

// Games at the same Facility on one evening, written the way the league does,
// with Boise's offset.
const slot = (id: string, from: string, to: string, remaining = true): Game => ({
  ...game(id, remaining, `2026-12-20T${from}:00-07:00`),
  end: `2026-12-20T${to}:00-07:00`,
});

const picked = (teams: { id: string; name: string; games: Game[] }[], checkedIds: string[]): Parameters<typeof overlappingGames> => [
  teams.map((t) => ({ ...t, state: "ready" as const })),
  new Set(checkedIds),
];

const ids = (pairs: { first: Game; second: Game }[]) => pairs.map((p) => `${p.first.id}+${p.second.id}`);

test("two games on different Teams that overlap in time are one overlap", () => {
  const args = picked(
    [
      { ...comets, games: [slot("a", "18:00", "18:45")] },
      { ...owls, games: [slot("b", "18:30", "19:15")] },
    ],
    ["a", "b"],
  );
  assert.deepEqual(ids(overlappingGames(...args)), ["a+b"]);
});

test("a game that starts as the other ends is compatible, and unchecking one ends the overlap", () => {
  const teams = (second: string) => [
    { ...comets, games: [slot("a", "18:00", "18:45")] },
    { ...owls, games: [slot("b", second, "19:30")] },
  ];
  assert.deepEqual(overlappingGames(...picked(teams("18:45"), ["a", "b"])), []);
  assert.equal(overlappingGames(...picked(teams("18:44"), ["a", "b"])).length, 1);
  assert.deepEqual(overlappingGames(...picked(teams("18:30"), ["a"])), []);
});

test("three games that overlap one another give each pair once, in start order", () => {
  const teams = [
    { ...comets, games: [slot("a", "18:00", "19:00"), slot("c", "18:30", "19:30")] },
    { ...owls, games: [slot("b", "18:15", "18:45")] },
  ];
  assert.deepEqual(ids(overlappingGames(...picked(teams, ["a", "b", "c"]))), ["a+b", "a+c", "b+c"]);
});

test("a chain of games overlaps only where two of them do", () => {
  const teams = [
    { ...comets, games: [slot("a", "18:00", "18:45"), slot("c", "19:00", "19:45")] },
    { ...owls, games: [slot("b", "18:30", "19:15")] },
  ];
  assert.deepEqual(ids(overlappingGames(...picked(teams, ["a", "b", "c"]))), ["a+b", "b+c"]);
});

test("a game two chosen Teams share never overlaps itself", () => {
  const shared = slot("shared", "18:00", "18:45");
  const teams = [
    { ...comets, games: [shared] },
    { ...owls, games: [{ ...shared }] },
  ];
  assert.deepEqual(overlappingGames(...picked(teams, ["shared"])), []);
  const withOther = [
    { ...comets, games: [shared, slot("x", "18:30", "19:15")] },
    { ...owls, games: [{ ...shared }] },
  ];
  assert.deepEqual(ids(overlappingGames(...picked(withOther, ["shared", "x"]))), ["shared+x"]);
});

test("only checked games still to play are compared", () => {
  const teams = [
    { ...comets, games: [slot("played", "18:00", "18:45", false), slot("a", "18:00", "18:45")] },
    { ...owls, games: [slot("b", "18:30", "19:15", false), slot("c", "18:30", "19:15")] },
  ];
  assert.deepEqual(ids(overlappingGames(...picked(teams, ["played", "a", "b"]))), []);
  assert.deepEqual(ids(overlappingGames(...picked(teams, ["played", "a", "b", "c"]))), ["a+c"]);
});

test("a game with no usable start or end is left out, not guessed at", () => {
  const unusable = (id: string, start: string, end: string): Game => ({ ...slot(id, "18:00", "18:45"), start, end });
  const teams = [
    { ...comets, games: [slot("a", "18:00", "18:45")] },
    {
      ...owls,
      games: [
        unusable("noEnd", "2026-12-20T18:10:00-07:00", ""),
        unusable("junkEnd", "2026-12-20T18:10:00-07:00", "later"),
        unusable("backwards", "2026-12-20T18:40:00-07:00", "2026-12-20T18:10:00-07:00"),
        unusable("empty", "2026-12-20T18:10:00-07:00", "2026-12-20T18:10:00-07:00"),
        unusable("noStart", "", "2026-12-20T18:30:00-07:00"),
      ],
    },
  ];
  assert.deepEqual(overlappingGames(...picked(teams, ["a", "noEnd", "junkEnd", "backwards", "empty", "noStart"])), []);
});

test("times are compared as instants, whatever offset they are written with", () => {
  const a = { ...slot("a", "18:00", "18:45"), start: "2026-12-20T18:00:00-07:00", end: "2026-12-20T18:45:00-07:00" };
  const b = { ...slot("b", "18:00", "18:45"), start: "2026-12-21T01:30:00Z", end: "2026-12-21T02:15:00Z" };
  const c = { ...slot("c", "18:00", "18:45"), start: "2026-12-21T01:45:00Z", end: "2026-12-21T02:30:00Z" };
  const teams = [
    { ...comets, games: [a] },
    { ...owls, games: [b, c] },
  ];
  assert.deepEqual(ids(overlappingGames(...picked(teams, ["a", "b", "c"]))), ["a+b", "b+c"]);

  // Reads later as text, yet starts first.
  const early = { ...slot("early", "18:00", "18:45"), start: "2026-12-21T00:30:00Z", end: "2026-12-21T01:15:00Z" };
  const mixed = [
    { ...comets, games: [a] },
    { ...owls, games: [early] },
  ];
  assert.deepEqual(ids(overlappingGames(...picked(mixed, ["a", "early"]))), ["early+a"]);
});

test("a game's span reads in Boise time, with its end only when it is usable", () => {
  assert.equal(gameSpan(slot("a", "18:00", "18:45")), "Sun 20 Dec 6:00 pm to 6:45 pm");
  assert.equal(gameSpan({ ...slot("a", "23:30", "23:59"), end: "2026-12-21T00:15:00-07:00" }), "Sun 20 Dec 11:30 pm to Mon 21 Dec 12:15 am");
  assert.equal(gameSpan({ ...slot("a", "18:00", "18:45"), end: "" }), "Sun 20 Dec 6:00 pm");
  assert.equal(gameSpan({ ...slot("a", "18:00", "18:45"), start: "" }), "Time not posted");
});

test("last known times never decide an overlap between live games", () => {
  // The league has moved the game both Teams play in since the archive saw it.
  const slot = (id: string, from: string, to: string): Game => ({ ...game(id, true), start: `2026-12-27T${from}:00-07:00`, end: `2026-12-27T${to}:00-07:00` });
  const pairs = (other: Game) => {
    const picks = run(
      { type: "add", team: comets },
      { type: "loaded", id: comets.id, team: comets, games: [slot("shared", "18:00", "18:45")], lastKnown },
      { type: "add", team: owls },
      { type: "loaded", id: owls.id, team: owls, games: [slot("shared", "20:00", "20:45"), other] },
    );
    return overlappingGames(picks.teams, picks.checked).length;
  };
  assert.equal(pairs(slot("other", "18:15", "19:00")), 0);
  assert.equal(pairs(slot("other", "20:15", "21:00")), 1);
});

test("Team lists follow the selection size until the person opens or closes them", () => {
  assert.equal(isTeamGamesOpen(comets.id, 1, {}), true);
  assert.equal(isTeamGamesOpen(comets.id, 2, {}), false);

  const opened = { [comets.id]: true, [owls.id]: false };
  assert.equal(isTeamGamesOpen(comets.id, 3, opened), true);
  assert.equal(isTeamGamesOpen(owls.id, 1, opened), false);
  assert.equal(isTeamGamesOpen("333333", 3, opened), false);
});

test("the game view explains shared totals and earlier games even with every list closed", () => {
  const past = game("past", false);
  const future = game("future", true);
  const games = allGames([{ games: [past, future] }, { games: [past] }]);
  assert.equal(gameViewNote(games, true, "remaining"), "Shared games count once in the total. 1 earlier game hidden.");
  assert.equal(gameViewNote(games, true, "all"), "Shared games count once in the total. 1 earlier game included.");
  assert.equal(gameViewNote([future], false, "remaining"), "");
  assert.equal(gameViewNote([future], false, "all"), "No earlier games.");
  assert.equal(gameViewNote([], false, "all"), "");
});

test("Remembered teams folds with a selection but exposes notices and confirmations", () => {
  const saved = { rememberedCount: 4, selectedCount: 1, needsAttention: false, userOpen: false };
  assert.deepEqual(rememberedFold(saved), { foldable: true, open: false });
  assert.deepEqual(rememberedFold({ ...saved, userOpen: true }), { foldable: true, open: true });
  assert.deepEqual(rememberedFold({ ...saved, selectedCount: 0 }), { foldable: false, open: true });
  assert.deepEqual(rememberedFold({ ...saved, rememberedCount: 0 }), { foldable: false, open: true });
  assert.deepEqual(rememberedFold({ ...saved, needsAttention: true }), { foldable: false, open: true });
});

test("a Session link or download stays chosen when changing calendars, but a direct add belongs to its provider", () => {
  assert.equal(methodForAnotherCalendar("link"), "link");
  assert.equal(methodForAnotherCalendar("file"), "file");
  assert.equal(methodForAnotherCalendar("google"), null);
  assert.equal(methodForAnotherCalendar("icloud"), null);
  assert.equal(methodForAnotherCalendar(null), null);
});

test("Get your calendar folds only when both choices are resolved, not while editing or in manage-only mode", () => {
  assert.deepEqual(deliveryFold({ calendar: null, method: null, editing: false }), { canFold: false, folded: false });
  assert.deepEqual(deliveryFold({ calendar: "apple", method: null, editing: false }), { canFold: false, folded: false });
  assert.deepEqual(deliveryFold({ calendar: null, method: "link", editing: false }), { canFold: false, folded: false });
  assert.deepEqual(deliveryFold({ calendar: "apple", method: "link", editing: false }), { canFold: true, folded: true });
  assert.deepEqual(deliveryFold({ calendar: "apple", method: "link", editing: true }), { canFold: true, folded: false });
  assert.deepEqual(deliveryFold({ manageOnly: true, calendar: "google", method: "google", editing: false }), { canFold: false, folded: false });
});
