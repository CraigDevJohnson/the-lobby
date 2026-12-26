import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fetchGlance } from "../glance.ts";
import { ToolError } from "./api.ts";
import { gameWhen, type Game } from "./logic.ts";
import {
  anyGone,
  CHECKING,
  dayText,
  weekChecker,
  weekDates,
  weekOf,
  weekView,
  type SavedTeam,
  type WeekCheck,
  type WeekChecker,
  type WeekReads,
  type WeekTeam,
} from "./week.ts";

// Thu 24 Dec 2026, 6:00 pm in Boise, which is seven hours behind UTC then.
const NOW = new Date("2026-12-24T18:00:00-07:00");

// A 45-minute game. Its end is the same instant however it is written.
function game(id: string, start: string, more: Partial<Game> = {}): Game {
  const at = Date.parse(start);
  const end = Number.isFinite(at) ? new Date(at + 45 * 60_000).toISOString() : "";
  return { id, start, end, field: "3", home: "OTTERS", away: "PIKES", remaining: true, ...more };
}

const team = (id: string, name: string, read: WeekTeam["read"]): WeekTeam => ({ id, name, previous: false, read });
const ready = (id: string, games: Game[], name = `TEAM ${id}`) => team(id, name, { state: "ready", games });
const loading = (id: string, name = `TEAM ${id}`) => team(id, name, { state: "loading" });
const failed = (id: string, name = `TEAM ${id}`) => team(id, name, { state: "failed", problem: "league" });

const shown = (teams: WeekTeam[], now = NOW) => weekOf(teams, now).days.map((d) => [d.date, ...d.games.map((g) => g.id)]);

test("the week is today in Boise and the six dates after it", () => {
  assert.deepEqual(weekDates(NOW), ["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30"]);
});

test("today is Boise's date, not the device's or UTC's", () => {
  // 11:30 pm on Wed 23 Dec in Boise is already Thu 24 Dec in UTC, India and New Zealand.
  const late = new Date("2026-12-24T06:30:00Z");
  assert.equal(weekDates(late)[0], "2026-12-23");
  assert.equal(weekDates(late)[6], "2026-12-29");
  assert.equal(dayText("2026-12-23", late), "Today, Wed 23 Dec");
  assert.equal(dayText("2026-12-24", late), "Tomorrow, Thu 24 Dec");
  assert.equal(dayText("2026-12-25", late), "Fri 25 Dec");
});

test("a game on the seventh date shows and one on the eighth does not", () => {
  const teams = [
    ready("1", [
      game("first", "2026-12-24T19:00:00-07:00"),
      game("seventh", "2026-12-30T23:10:00-07:00"),
      game("eighth", "2026-12-31T00:05:00-07:00"),
      game("before", "2026-12-23T19:00:00-07:00", { remaining: false }),
    ]),
  ];
  assert.deepEqual(shown(teams), [
    ["2026-12-24", "first"],
    ["2026-12-30", "seventh"],
  ]);
});

test("a game belongs to the Boise date of its kickoff, however its time is written", () => {
  // 11:30 pm on Fri 25 Dec in Boise, written in UTC, where it is already Saturday.
  const teams = [ready("1", [game("late", "2026-12-26T06:30:00Z", { end: "2026-12-26T07:15:00Z" })])];
  assert.deepEqual(shown(teams), [["2026-12-25", "late"]]);
  assert.deepEqual(gameWhen("2026-12-26T06:30:00Z"), { date: "Fri 25 Dec", time: "11:30 pm" });
});

test("the games are in kickoff order, grouped by day", () => {
  const teams = [
    ready("1", [game("c", "2026-12-26T18:00:00-07:00"), game("a", "2026-12-24T20:00:00-07:00")]),
    ready("2", [game("b", "2026-12-24T21:00:00-07:00")]),
  ];
  assert.deepEqual(shown(teams), [
    ["2026-12-24", "a", "b"],
    ["2026-12-26", "c"],
  ]);
});

test("a game two Remembered teams share shows once", () => {
  const shared = game("shared", "2026-12-25T19:00:00-07:00");
  const teams = [ready("1", [shared]), ready("2", [{ ...shared }])];
  assert.deepEqual(shown(teams), [["2026-12-25", "shared"]]);
});

test("two different games at the same time both show, in field order", () => {
  const teams = [
    ready("1", [game("x", "2026-12-25T19:00:00-07:00", { field: "12" })]),
    ready("2", [game("y", "2026-12-25T19:00:00-07:00", { field: "3" })]),
  ];
  assert.deepEqual(shown(teams), [["2026-12-25", "y", "x"]]);
});

test("a finished game is left out, and one still being played stays", () => {
  const teams = [
    ready("1", [
      // Ended at 5:45 pm, a quarter of an hour ago. The backend's flag is stale on purpose.
      game("over", "2026-12-24T17:00:00-07:00", { remaining: true }),
      // Ends at 6:00 pm exactly: over at that moment.
      game("just-over", "2026-12-24T17:15:00-07:00"),
      // Kicked off at 5:30 pm and ends at 6:15 pm.
      game("playing", "2026-12-24T17:30:00-07:00", { remaining: false }),
    ]),
  ];
  assert.deepEqual(shown(teams), [["2026-12-24", "playing"]]);
});

test("with no usable end, a game is over when the backend no longer counts it as remaining", () => {
  const at = "2026-12-24T17:30:00-07:00";
  const teams = [
    ready("1", [
      game("no-end-left", at, { end: "", remaining: false }),
      game("no-end-remaining", at, { end: "not a time", remaining: true }),
      // An end before its own start is no end.
      game("backwards", at, { end: "2026-12-24T17:00:00-07:00", remaining: true }),
    ]),
  ];
  assert.deepEqual(shown(teams), [["2026-12-24", "backwards", "no-end-remaining"]]);
});

test("a game with no usable kickoff has no date and is left out", () => {
  assert.deepEqual(shown([ready("1", [game("when", "soon")])]), []);
});

test("the week the clocks go forward keeps each game on its own day", () => {
  // Fri 6 Mar 2026, 8:00 pm MST. The clocks go forward on Sun 8 Mar, so the
  // week is an hour short of seven times 24 hours.
  const now = new Date("2026-03-06T20:00:00-07:00");
  assert.deepEqual(weekDates(now), ["2026-03-06", "2026-03-07", "2026-03-08", "2026-03-09", "2026-03-10", "2026-03-11", "2026-03-12"]);
  const teams = [
    ready("1", [
      game("sat-late", "2026-03-07T23:30:00-07:00"),
      game("sun-early", "2026-03-08T00:30:00-07:00"),
      game("sun-evening", "2026-03-08T18:00:00-06:00"),
      game("last-date", "2026-03-12T23:30:00-06:00"),
      // 12:15 am on the eighth date: inside seven times 24 hours from now.
      game("eighth", "2026-03-13T00:15:00-06:00"),
    ]),
  ];
  assert.deepEqual(shown(teams, now), [
    ["2026-03-07", "sat-late"],
    ["2026-03-08", "sun-early", "sun-evening"],
    ["2026-03-12", "last-date"],
  ]);
  assert.deepEqual(gameWhen("2026-03-08T18:00:00-06:00"), { date: "Sun 8 Mar", time: "6:00 pm" });
  assert.deepEqual(gameWhen("2026-03-07T23:30:00-07:00"), { date: "Sat 7 Mar", time: "11:30 pm" });
});

test("the week the clocks go back keeps each game on its own day", () => {
  // Sat 31 Oct 2026, noon MDT. The clocks go back on Sun 1 Nov, so the week
  // is an hour longer than seven times 24 hours.
  const now = new Date("2026-10-31T12:00:00-06:00");
  assert.deepEqual(weekDates(now), ["2026-10-31", "2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06"]);
  const teams = [
    ready("1", [
      // 1:30 am comes twice that night. The second one, in MST, is the later game.
      game("second-130", "2026-11-01T01:30:00-07:00"),
      game("first-130", "2026-11-01T01:30:00-06:00"),
      game("sat-late", "2026-10-31T23:30:00-06:00"),
      game("last-date", "2026-11-06T23:40:00-07:00"),
      game("eighth", "2026-11-07T00:10:00-07:00"),
    ]),
  ];
  assert.deepEqual(shown(teams, now), [
    ["2026-10-31", "sat-late"],
    ["2026-11-01", "first-130", "second-130"],
    ["2026-11-06", "last-date"],
  ]);
  assert.deepEqual(gameWhen("2026-11-01T01:30:00-07:00"), { date: "Sun 1 Nov", time: "1:30 am" });
  assert.deepEqual(gameWhen("2026-11-06T23:40:00-07:00"), { date: "Fri 6 Nov", time: "11:40 pm" });
});

const view = (check: Exclude<WeekCheck, { kind: "idle" }>) => weekView(check, NOW);
const SPAN = "from Thu 24 Dec to Wed 30 Dec";
const soon = game("soon", "2026-12-25T19:00:00-07:00");

test("each state has its own outcome and its own words", () => {
  const says = {
    checking: view({ kind: "teams", state: "loading" }),
    unread: view({ kind: "teams", state: "failed" }),
    "no-teams": view({ kind: "games", teams: [] }),
    clear: view({ kind: "games", teams: [ready("1", [])] }),
    games: view({ kind: "games", teams: [ready("1", [soon])] }),
    partial: view({ kind: "games", teams: [ready("1", [soon]), failed("2", "COMETS")] }),
  };
  for (const [outcome, v] of Object.entries(says)) assert.equal(v.outcome, outcome);
  assert.equal(says.checking.says, CHECKING);
  assert.equal(says.unread.says, "Your Remembered teams couldn’t be read just now.");
  assert.equal(says["no-teams"].says, "You have no Remembered teams yet.");
  assert.equal(says.clear.says, `No games listed ${SPAN}.`);
  assert.equal(says.games.says, `1 game ${SPAN}.`);
  assert.equal(says.partial.says, `COMETS couldn’t be read, so games may be missing. 1 game found so far ${SPAN}.`);
  assert.equal(new Set(Object.values(says).map((v) => v.says)).size, 6);
});

test("a schedule on its way is a check on its way, with what has loaded", () => {
  const v = view({ kind: "games", teams: [ready("1", [soon]), loading("2"), failed("3")] });
  assert.equal(v.outcome, "checking");
  assert.equal(v.says, CHECKING);
  assert.deepEqual(v.week.days.map((d) => d.games.map((g) => g.id)), [["soon"]]);
  assert.deepEqual(v.week.pending.map((t) => t.id), ["2"]);
  assert.deepEqual(v.week.failed.map((t) => t.id), ["3"]);
});

test("the week is called clear only when every Team was read", () => {
  const none: Game[] = [];
  const beyond = [game("eighth", "2026-12-31T19:00:00-07:00")];
  const states: [WeekTeam[], string][] = [
    [[ready("1", none), ready("2", beyond)], "clear"],
    [[ready("1", none), loading("2")], "checking"],
    [[ready("1", none), failed("2")], "partial"],
    [[failed("1"), failed("2")], "partial"],
    [[ready("1", none), loading("2"), failed("3")], "checking"],
  ];
  for (const [teams, outcome] of states) {
    const v = view({ kind: "games", teams });
    assert.equal(v.outcome, outcome);
    assert.equal(v.says.includes("No games listed"), outcome === "clear", v.says);
  }
});

test("only a Team the league dropped sends the Member to Let’s Plan Soccer", () => {
  const dropped = team("2", "COMETS", { state: "failed", problem: "gone" });
  assert.equal(anyGone([failed("1"), dropped]), true);
  assert.equal(anyGone([failed("1")]), false);
  assert.equal(anyGone([]), false);
});

test("a partial check names the Teams that could not be read", () => {
  const some = view({ kind: "games", teams: [ready("1", []), failed("2", "COMETS"), failed("3", "ROVERS")] });
  assert.equal(some.says, `COMETS and ROVERS couldn’t be read, so games may be missing. None found so far ${SPAN}.`);
  const all = view({ kind: "games", teams: [failed("2", "COMETS")] });
  assert.equal(all.says, `COMETS couldn’t be read, so your games ${SPAN} aren’t known yet.`);
});

type Deferred<T> = { promise: Promise<T>; resolve(value: T): void; reject(err: unknown): void };

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function fakeReads() {
  const sent: string[] = [];
  const waiting = new Map<string, Deferred<unknown>[]>();
  const read = <T>(what: string): Promise<T> => {
    sent.push(what);
    const d = deferred<unknown>();
    waiting.set(what, [...(waiting.get(what) ?? []), d]);
    return d.promise as Promise<T>;
  };
  const reads: WeekReads = { saved: () => read("saved"), games: (id) => read(id) };
  const next = (what: string) => {
    const d = waiting.get(what)?.shift();
    assert.ok(d, `no read of ${what} is waiting`);
    return d;
  };
  // Lets the answer's own promise chain run before the test looks.
  const settle = () => sleep(0);
  return {
    reads,
    sent,
    async answer(what: string, value: unknown) {
      next(what).resolve(value);
      await settle();
    },
    async fail(what: string, err: unknown = new ToolError("league")) {
      next(what).reject(err);
      await settle();
    },
  };
}

const SAVED: SavedTeam[] = [
  { name: "OTTERS", team_ids: ["910401"] },
  { name: "PIKES", team_ids: ["910402"] },
  // Remembered twice under two names: one Team ID, one read.
  { name: "PIKES AGAIN", team_ids: ["910402"] },
  { name: "QUAILS", team_ids: ["910403"] },
];

const states = (check: WeekCheck) => (check.kind === "games" ? check.teams.map((t) => `${t.id} ${t.read.state}`) : [check.kind]);

test("nothing is read until a check is asked for", () => {
  const io = fakeReads();
  const checker = weekChecker(io.reads);
  assert.deepEqual(checker.get(), { kind: "idle" });
  assert.deepEqual(io.sent, []);
});

test("one check reads the Remembered teams once, then each Team ID once", async () => {
  const io = fakeReads();
  const checker = weekChecker(io.reads);
  checker.check();
  assert.deepEqual(checker.get(), { kind: "teams", state: "loading" });
  assert.deepEqual(io.sent, ["saved"]);

  await io.answer("saved", SAVED);
  assert.deepEqual(io.sent, ["saved", "910401", "910402", "910403"]);
  assert.deepEqual(states(checker.get()), ["910401 loading", "910402 loading", "910403 loading"]);

  await io.answer("910402", [soon]);
  await io.answer("910401", [soon]);
  await io.answer("910403", []);
  assert.deepEqual(states(checker.get()), ["910401 ready", "910402 ready", "910403 ready"]);
  assert.deepEqual(io.sent, ["saved", "910401", "910402", "910403"]);
  assert.equal(weekView(checker.get() as Exclude<WeekCheck, { kind: "idle" }>, NOW).says, `1 game ${SPAN}.`);
});

// Otters are in the next Session already, and Pikes are not.
const MOVED: SavedTeam[] = [
  { name: "OTTERS", team_ids: ["920401", "910401"] },
  { name: "PIKES", team_ids: ["910402"] },
];

// What the sheet says, and the games, the Teams not read and the way out it shows.
const sheet = (checker: WeekChecker) => {
  const { says, week } = weekView(checker.get() as Exclude<WeekCheck, { kind: "idle" }>, NOW);
  return {
    says,
    games: week.days.flatMap((d) => d.games.map((g) => g.id)),
    unread: week.failed.map((t) => t.name),
    findTeam: anyGone(week.failed),
  };
};

test("a game left in the Session before shows after the team has moved to its next Session", async () => {
  const io = fakeReads();
  const checker = weekChecker(io.reads);
  checker.check();
  await io.answer("saved", MOVED);
  await io.answer("920401", []);
  await io.answer("910402", []);
  assert.equal(sheet(checker).says, CHECKING);
  await io.answer("910401", [soon]);
  assert.deepEqual(sheet(checker), { says: `1 game ${SPAN}.`, games: ["soon"], unread: [], findTeam: false });
  assert.deepEqual(io.sent, ["saved", "920401", "910402", "910401"]);
});

test("the week is clear once neither Session of any team has a game", async () => {
  const io = fakeReads();
  const checker = weekChecker(io.reads);
  checker.check();
  await io.answer("saved", MOVED);
  await io.answer("920401", []);
  await io.answer("910402", []);
  await io.answer("910401", [game("played", "2026-12-20T19:00:00-07:00", { remaining: false })]);
  assert.deepEqual(sheet(checker), { says: `No games listed ${SPAN}.`, games: [], unread: [], findTeam: false });
});

test("a Session before that the league has dropped has no games, and is no failure", async () => {
  const io = fakeReads();
  const checker = weekChecker(io.reads);
  checker.check();
  await io.answer("saved", MOVED);
  await io.answer("920401", []);
  await io.answer("910402", []);
  await io.fail("910401", new ToolError("gone"));
  assert.deepEqual(sheet(checker), { says: `No games listed ${SPAN}.`, games: [], unread: [], findTeam: false });
  const before = io.sent.length;
  checker.retry();
  assert.equal(io.sent.length, before);
});

test("a newest Team the league has dropped is still a failure, with the way to its current Team ID", async () => {
  const io = fakeReads();
  const checker = weekChecker(io.reads);
  checker.check();
  await io.answer("saved", MOVED);
  await io.fail("920401", new ToolError("gone"));
  await io.answer("910402", []);
  await io.answer("910401", [soon]);
  assert.deepEqual(sheet(checker), {
    says: `OTTERS couldn’t be read, so games may be missing. 1 game found so far ${SPAN}.`,
    games: ["soon"],
    unread: ["OTTERS"],
    findTeam: true,
  });
});

test("when only the Session before can't be read, the sheet names it and Retry reads it alone", async () => {
  const io = fakeReads();
  const checker = weekChecker(io.reads);
  checker.check();
  await io.answer("saved", MOVED);
  await io.answer("920401", []);
  await io.answer("910402", []);
  await io.fail("910401", new ToolError("league"));
  assert.deepEqual(sheet(checker), {
    says: `OTTERS (previous Session) couldn’t be read, so games may be missing. None found so far ${SPAN}.`,
    games: [],
    unread: ["OTTERS (previous Session)"],
    findTeam: false,
  });

  const before = io.sent.length;
  checker.retry();
  assert.deepEqual(io.sent.slice(before), ["910401"]);
  await io.answer("910401", [soon]);
  assert.deepEqual(sheet(checker), { says: `1 game ${SPAN}.`, games: ["soon"], unread: [], findTeam: false });
});

test("when neither Session can be read, both are named and Retry reads both", async () => {
  const io = fakeReads();
  const checker = weekChecker(io.reads);
  checker.check();
  await io.answer("saved", MOVED.slice(0, 1));
  await io.fail("920401");
  await io.fail("910401");
  assert.deepEqual(sheet(checker), {
    says: `OTTERS and OTTERS (previous Session) couldn’t be read, so your games ${SPAN} aren’t known yet.`,
    games: [],
    unread: ["OTTERS", "OTTERS (previous Session)"],
    findTeam: false,
  });
  checker.retry();
  assert.deepEqual(io.sent, ["saved", "920401", "910401", "920401", "910401"]);
});

test("a Team ID that is one team's newest and another's Session before is read once, as the newest", async () => {
  const io = fakeReads();
  const checker = weekChecker(io.reads);
  checker.check();
  await io.answer("saved", [MOVED[0], { name: "OLD OTTERS", team_ids: ["910401"] }]);
  assert.deepEqual(io.sent, ["saved", "920401", "910401"]);
  await io.answer("920401", []);
  await io.fail("910401", new ToolError("gone"));
  assert.deepEqual(sheet(checker).unread, ["OLD OTTERS"]);
  assert.equal(sheet(checker).findTeam, true);
});

test("ten teams that have all moved on are 20 reads, four at once, the newest first", async () => {
  const newest = Array.from({ length: 10 }, (_, i) => String(910401 + i));
  const before = (id: string) => id.replace("91", "90");
  const io = fakeReads();
  const checker = weekChecker(io.reads);
  checker.check();
  await io.answer("saved", newest.map((id) => ({ name: `TEAM ${id}`, team_ids: [id, before(id)] })));
  const all = [...newest, ...newest.map(before)];
  for (const [answered, id] of all.entries()) {
    assert.deepEqual(io.sent.slice(1), all.slice(0, answered + 4));
    await io.answer(id, []);
  }
  assert.equal(sheet(checker).says, `No games listed ${SPAN}.`);
});

test("four schedules are read at once, and the fifth waits its turn", async () => {
  const five = ["1", "2", "3", "4", "5"];
  const io = fakeReads();
  const checker = weekChecker(io.reads);
  checker.check();
  await io.answer("saved", five.map((id) => ({ name: `TEAM ${id}`, team_ids: [id] })));
  assert.deepEqual(io.sent, ["saved", "1", "2", "3", "4"]);

  await io.fail("2");
  assert.deepEqual(io.sent, ["saved", "1", "2", "3", "4", "5"]);
  assert.deepEqual(states(checker.get()), ["1 loading", "2 failed", "3 loading", "4 loading", "5 loading"]);

  // A Retry takes its turn too: four are out again, so it waits for one to end.
  checker.retry();
  assert.deepEqual(io.sent.slice(6), []);
  await io.answer("4", []);
  assert.deepEqual(io.sent.slice(6), ["2"]);
});

test("a read still waiting its turn is never sent once the check is cleared", async () => {
  const io = fakeReads();
  const checker = weekChecker(io.reads);
  checker.check();
  await io.answer("saved", ["1", "2", "3", "4", "5"].map((id) => ({ name: `TEAM ${id}`, team_ids: [id] })));
  checker.clear();
  await io.answer("1", []);
  assert.deepEqual(io.sent, ["saved", "1", "2", "3", "4"]);
  assert.deepEqual(checker.get(), { kind: "idle" });
});

test("Retry reads only the Team that failed", async () => {
  const io = fakeReads();
  const checker = weekChecker(io.reads);
  checker.check();
  await io.answer("saved", SAVED);
  await io.answer("910401", [soon]);
  await io.answer("910402", []);
  await io.fail("910403", new ToolError("league"));
  assert.deepEqual(states(checker.get()), ["910401 ready", "910402 ready", "910403 failed"]);
  const before = io.sent.length;

  checker.retry();
  checker.retry(); // a second press while it is on its way sends nothing
  assert.deepEqual(io.sent.slice(before), ["910403"]);
  assert.deepEqual(states(checker.get()), ["910401 ready", "910402 ready", "910403 loading"]);

  await io.answer("910403", []);
  assert.deepEqual(states(checker.get()), ["910401 ready", "910402 ready", "910403 ready"]);
  checker.retry(); // nothing failed, nothing to read
  assert.deepEqual(io.sent.slice(before), ["910403"]);
});

test("Retry after the Remembered teams read failed reads them again, and nothing else", async () => {
  const io = fakeReads();
  const checker = weekChecker(io.reads);
  checker.check();
  await io.fail("saved");
  assert.deepEqual(checker.get(), { kind: "teams", state: "failed" });
  checker.retry();
  assert.deepEqual(io.sent, ["saved", "saved"]);
  await io.answer("saved", []);
  assert.deepEqual(checker.get(), { kind: "games", teams: [] });
  assert.deepEqual(io.sent, ["saved", "saved"]);
});

test("a failed read says why, in the page's terms", async () => {
  const io = fakeReads();
  const checker = weekChecker(io.reads);
  checker.check();
  await io.answer("saved", SAVED);
  await io.fail("910401", new ToolError("league"));
  await io.fail("910402", new ToolError("gone"));
  await io.fail("910403", new Error("anything else"));
  const check = checker.get();
  assert.deepEqual(check.kind === "games" && check.teams.map((t) => t.read), [
    { state: "failed", problem: "league" },
    { state: "failed", problem: "gone" },
    { state: "failed", problem: "tool" },
  ]);
});

function clock(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(AbortSignal, "timeout", (ms: number) => {
    const timer = new AbortController();
    setTimeout(() => timer.abort(new DOMException("Timed out", "TimeoutError")), ms);
    return timer.signal;
  });
  return async (ms: number) => {
    t.mock.timers.tick(ms);
    await new Promise<void>((resolve) => setImmediate(resolve));
  };
}

test("waiting for the Lobby's live lines does not shorten the fourth Team's deadline", async (t) => {
  const tick = clock(t);
  const ids = ["910401", "910402", "910301", "910302"];
  const sent: string[] = [];
  t.mock.method(globalThis, "fetch", async (path: string) => {
    if (path === "/api/lobby/glance") {
      await new Promise((done) => setTimeout(done, 6000));
      return Response.json({ lines: {} });
    }
    if (path === "/api/soccer/me") return Response.json({ teams: ids.map((id) => ({ name: id, team_ids: [id] })) });
    const id = path.split("/").at(-1)!;
    sent.push(id);
    await new Promise((done) => setTimeout(done, 7000));
    return Response.json({ teams: [{ id }], games: [] });
  });
  const glance = fetchGlance();
  const checker = weekChecker();
  checker.check();
  await tick(0);
  assert.deepEqual(sent, ids.slice(0, 3));
  await tick(6000);
  await glance;
  assert.deepEqual(sent, ids);
  await tick(1000);
  assert.deepEqual(states(checker.get()), ["910401 ready", "910402 ready", "910301 ready", "910302 loading"]);
  await tick(6000);
  assert.deepEqual(states(checker.get()), ids.map((id) => `${id} ready`));
});

test("a read that hangs ends as a failure, whether or not it listens", async (t) => {
  const tick = clock(t);
  const stopped: string[] = [];
  let first = true;
  t.mock.method(globalThis, "fetch", (path: string, { signal }: RequestInit) => {
    if (first) {
      first = false;
      return new Promise(() => {});
    }
    if (path === "/api/soccer/me") return Promise.resolve(Response.json({ teams: SAVED.slice(0, 1) }));
    return new Promise((_, reject) => {
      signal!.addEventListener("abort", () => {
        stopped.push(path);
        reject(new Error("stopped"));
      });
    });
  });
  const checker = weekChecker();
  checker.check();
  await tick(12_000);
  assert.deepEqual(checker.get(), { kind: "teams", state: "failed" });

  checker.retry();
  await tick(0);
  await tick(12_000);
  assert.deepEqual(stopped, ["/api/soccer/teams/910401"]);
  const check = checker.get();
  assert.deepEqual(check.kind === "games" && check.teams.map((t) => t.read), [{ state: "failed", problem: "tool" }]);
});

test("after clear, an answer still on its way puts nothing back", async () => {
  const io = fakeReads();
  const checker = weekChecker(io.reads);
  let told = 0;
  checker.subscribe(() => told++);

  checker.check();
  checker.clear();
  await io.answer("saved", SAVED);
  assert.deepEqual(checker.get(), { kind: "idle" });
  assert.deepEqual(io.sent, ["saved"]);

  checker.check();
  await io.answer("saved", SAVED);
  checker.clear();
  const quiet = told;
  await io.answer("910401", [soon]);
  await io.fail("910402");
  assert.deepEqual(checker.get(), { kind: "idle" });
  assert.equal(told, quiet);
});

test("a new check takes nothing from the one before", async () => {
  const io = fakeReads();
  const checker = weekChecker(io.reads);
  checker.check();
  checker.check();
  assert.deepEqual(io.sent, ["saved", "saved"]);
  await io.answer("saved", SAVED);
  assert.deepEqual(checker.get(), { kind: "teams", state: "loading" });
  await io.answer("saved", SAVED.slice(0, 1));
  assert.deepEqual(states(checker.get()), ["910401 loading"]);
  assert.deepEqual(io.sent, ["saved", "saved", "910401"]);
});

test("a check stops the reads it no longer wants", async () => {
  const signals: AbortSignal[] = [];
  const checker = weekChecker({
    saved: (signal) => {
      signals.push(signal);
      return new Promise(() => {});
    },
    games: () => Promise.resolve([]),
  });
  checker.check();
  assert.equal(signals[0].aborted, false);
  checker.clear();
  assert.equal(signals[0].aborted, true);
});
