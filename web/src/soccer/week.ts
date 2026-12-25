// Next games on The VIP Lobby: the games of a Member's Remembered teams on
// the next seven Boise dates. Nothing here touches the page or sends a
// request. The reads are handed in, so the tests run it whole.

import { addDays, today } from "../boiseDay.ts";
import { problemOf, ToolError } from "./api.ts";
import { allGames, listNames, plural, teamsToRead, type Game, type Problem, type SessionTeam } from "./logic.ts";

export type SavedTeam = { name: string; team_ids: readonly string[] };

export type TeamRead =
  | { state: "loading" }
  | { state: "ready"; games: readonly Game[] }
  | { state: "failed"; problem: Problem };

export type WeekTeam = SessionTeam & { read: TeamRead };

export type WeekCheck =
  | { kind: "idle" }
  | { kind: "teams"; state: "loading" | "failed" } // the Remembered teams read
  | { kind: "games"; teams: readonly WeekTeam[] }; // [] when none is remembered

export type WeekAction =
  | { type: "check" }
  | { type: "saved"; teams: readonly SavedTeam[] }
  | { type: "saved-failed" }
  | { type: "games"; id: string; games: readonly Game[] }
  | { type: "games-failed"; id: string; problem: Problem }
  | { type: "retry" }
  | { type: "clear" };

export const IDLE: WeekCheck = { kind: "idle" };

const LOADING: TeamRead = { state: "loading" };

// An answer counts only while its read is on its way, and Retry sets going
// only what failed. An action that changes nothing returns the same check.
export function reduce(check: WeekCheck, action: WeekAction): WeekCheck {
  switch (action.type) {
    case "check":
      return { kind: "teams", state: "loading" };
    case "clear":
      return IDLE;
    case "saved":
      if (check.kind !== "teams" || check.state !== "loading") return check;
      return { kind: "games", teams: teamsToRead(action.teams).map((team) => ({ ...team, read: LOADING })) };
    case "saved-failed":
      return check.kind === "teams" && check.state === "loading" ? { kind: "teams", state: "failed" } : check;
    case "games":
      return answered(check, action.id, { state: "ready", games: action.games });
    case "games-failed": {
      // The league drops an old Session's Teams, so one that is gone has no games left.
      const over = action.problem === "gone" && check.kind === "games" && check.teams.some((t) => t.id === action.id && t.previous);
      return answered(check, action.id, over ? { state: "ready", games: [] } : { state: "failed", problem: action.problem });
    }
    case "retry":
      if (check.kind === "teams" && check.state === "failed") return { kind: "teams", state: "loading" };
      if (check.kind !== "games" || !check.teams.some((t) => t.read.state === "failed")) return check;
      return { kind: "games", teams: check.teams.map((t) => (t.read.state === "failed" ? { ...t, read: LOADING } : t)) };
  }
}

function answered(check: WeekCheck, id: string, read: TeamRead): WeekCheck {
  if (check.kind !== "games" || !check.teams.some((t) => t.id === id && t.read.state === "loading")) return check;
  return { kind: "games", teams: check.teams.map((t) => (t.id === id ? { ...t, read } : t)) };
}

export type WeekDay = { date: string; games: readonly Game[] }; // date as 2026-12-24, Boise's

export type Week = {
  days: readonly WeekDay[]; // the Boise dates that have a game, in order
  pending: readonly WeekTeam[];
  failed: readonly WeekTeam[];
};

export const WEEK_DATES = 7;

// Today in Boise and the six dates after it. They are counted on the
// calendar, not in hours, so a day that is 23 or 25 hours long is one day.
export function weekDates(now: Date): string[] {
  const first = today(now);
  return Array.from({ length: WEEK_DATES }, (_, i) => addDays(first, i));
}

// A game is over once its end has passed. One with no usable end is over
// when the backend no longer counts it as remaining.
function isOver(game: Game, now: number): boolean {
  const end = Date.parse(game.end);
  return end > Date.parse(game.start) ? end <= now : !game.remaining;
}

const byField = (a: Game, b: Game) => a.field.localeCompare(b.field, "en", { numeric: true });

// The games still to finish on the seven dates, each once, in kickoff order.
// A game belongs to the Boise date of its kickoff. Two games at one time are
// two games, in field order. One with no usable kickoff has no date, and is
// left out.
export function weekOf(teams: readonly WeekTeam[], now: Date): Week {
  const dates = weekDates(now);
  const read = teams.flatMap((t) => (t.read.state === "ready" ? [t.read] : []));
  const timed = allGames(read)
    .map((game) => ({ game, at: Date.parse(game.start) }))
    .filter(({ game, at }) => Number.isFinite(at) && !isOver(game, now.getTime()))
    .map(({ game, at }) => ({ game, at, date: today(new Date(at)) }))
    .filter(({ date }) => dates.includes(date))
    .sort((a, b) => a.at - b.at || byField(a.game, b.game) || a.game.id.localeCompare(b.game.id));
  const days: { date: string; games: Game[] }[] = [];
  for (const { game, date } of timed) {
    if (days.at(-1)?.date !== date) days.push({ date, games: [] });
    days.at(-1)!.games.push(game);
  }
  return {
    days,
    pending: teams.filter((t) => t.read.state === "loading"),
    failed: teams.filter((t) => t.read.state === "failed"),
  };
}

const DATE_TEXT = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });

// A date as the games' own times are written, such as "Thu 24 Dec".
export function dateText(date: string): string {
  const part: Record<string, string> = {};
  for (const p of DATE_TEXT.formatToParts(new Date(`${date}T12:00:00Z`))) part[p.type] = p.value;
  return `${part.weekday} ${part.day} ${part.month}`;
}

// A day's heading: "Today, Thu 24 Dec", "Tomorrow, Fri 25 Dec", "Sat 26 Dec".
export function dayText(date: string, now: Date): string {
  const [today, tomorrow] = weekDates(now);
  const near = date === today ? "Today, " : date === tomorrow ? "Tomorrow, " : "";
  return near + dateText(date);
}

// Whether the league has dropped one of the Teams that could not be read.
// Its new Team ID is found on Let's Plan Soccer, and a Retry here won't find it.
export const anyGone = (failed: readonly WeekTeam[]): boolean =>
  failed.some(({ read }) => read.state === "failed" && read.problem === "gone");

export function whyNot(problem: Problem): string {
  if (problem === "gone") return "The league no longer lists this Team. Find its current Team ID in Let’s Plan Soccer.";
  if (problem === "league") return "The league’s schedule service isn’t answering.";
  return "Let’s Plan Soccer isn’t answering right now.";
}

// Each outcome a check can have. Only "clear" says the week has no games: it
// needs every Team read, so nothing is on its way and nothing failed.
export type WeekOutcome = "checking" | "unread" | "no-teams" | "clear" | "games" | "partial";

export type WeekView = {
  outcome: WeekOutcome;
  says: string;
  week: Week;
};

const NO_WEEK: Week = { days: [], pending: [], failed: [] };

export const CHECKING = "Checking your Teams’ games…";

export function weekView(check: Exclude<WeekCheck, { kind: "idle" }>, now: Date): WeekView {
  if (check.kind === "teams") {
    return check.state === "loading"
      ? { outcome: "checking", says: CHECKING, week: NO_WEEK }
      : { outcome: "unread", says: "Your Remembered teams couldn’t be read just now.", week: NO_WEEK };
  }
  const week = weekOf(check.teams, now);
  if (check.teams.length === 0) return { outcome: "no-teams", says: "You have no Remembered teams yet.", week };
  if (week.pending.length > 0) return { outcome: "checking", says: CHECKING, week };

  const dates = weekDates(now);
  const span = `from ${dateText(dates[0])} to ${dateText(dates[dates.length - 1])}`;
  const count = week.days.reduce((n, day) => n + day.games.length, 0);
  if (week.failed.length === 0) {
    return count === 0
      ? { outcome: "clear", says: `No games listed ${span}.`, week }
      : { outcome: "games", says: `${plural(count, "game")} ${span}.`, week };
  }
  const unread = listNames(week.failed.map((t) => t.name));
  if (week.failed.length === check.teams.length) {
    return { outcome: "partial", says: `${unread} couldn’t be read, so your games ${span} aren’t known yet.`, week };
  }
  const found = count === 0 ? "None found so far" : `${plural(count, "game")} found so far`;
  return { outcome: "partial", says: `${unread} couldn’t be read, so games may be missing. ${found} ${span}.`, week };
}

export type WeekReads = {
  saved(signal: AbortSignal): Promise<readonly SavedTeam[]>;
  games(teamID: string, signal: AbortSignal): Promise<readonly Game[]>;
};

// A read with no answer by now has failed. The site ends a request at eight
// seconds, so an answer that takes longer than this isn't coming.
export const READ_DEADLINE_MS = 12_000;

// Runs a read under a deadline. The read is told to stop, and whether or not
// it listens, the wait for it ends as a failure.
async function within<T>(ms: number, stop: AbortSignal, read: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const deadline = AbortSignal.timeout(ms);
  const late = new Promise<never>((_, reject) => {
    deadline.addEventListener("abort", () => reject(new ToolError("tool")), { once: true });
  });
  return Promise.race([read(AbortSignal.any([stop, deadline])), late]);
}

// The site's Lambda runs five requests at a time for everyone and refuses the
// rest, and a Member's ten Remembered teams can have 20 Team IDs. So a check
// reads four schedules at once and leaves one free.
export const READS_AT_ONCE = 4;

// Lets limit reads run at once. The rest wait their turn, in order.
export function turns(limit: number) {
  let free = limit;
  const waiting: (() => void)[] = [];
  return async <T>(read: () => Promise<T>): Promise<T> => {
    if (free > 0) free--;
    else await new Promise<void>((go) => waiting.push(go));
    try {
      return await read();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else free++;
    }
  };
}

export type WeekChecker = {
  get(): WeekCheck;
  subscribe(heard: () => void): () => void;
  check(): void;
  retry(): void;
  clear(): void;
};

// Holds the one check and sends its reads: the Remembered teams once, then
// each Team ID once, four at a time, and on Retry only what failed. Every
// read belongs to the check that sent it. After clear(), or a new check(), an
// older read's answer changes nothing, and one still waiting its turn is
// never sent.
export function weekChecker(reads: WeekReads, deadlineMs = READ_DEADLINE_MS): WeekChecker {
  let check = IDLE;
  let run = new AbortController();
  let inTurn = turns(READS_AT_ONCE);
  const listeners = new Set<() => void>();

  function apply(action: WeekAction) {
    const before = check;
    check = reduce(before, action);
    if (check === before) return;
    for (const heard of listeners) heard();
    send(before, check, run.signal);
  }

  // Sends the reads this change set going: what is loading now and was not.
  function send(before: WeekCheck, after: WeekCheck, signal: AbortSignal) {
    const settle = (action: WeekAction) => {
      if (!signal.aborted) apply(action);
    };
    if (after.kind === "teams" && after.state === "loading" && !(before.kind === "teams" && before.state === "loading")) {
      within(deadlineMs, signal, reads.saved).then(
        (teams) => settle({ type: "saved", teams }),
        () => settle({ type: "saved-failed" }),
      );
    }
    if (after.kind !== "games") return;
    const was = before.kind === "games" ? before.teams : [];
    for (const { id, read } of after.teams) {
      if (read.state !== "loading" || was.some((t) => t.id === id && t.read.state === "loading")) continue;
      // The deadline starts when the read is sent, not while it waits its turn.
      inTurn(() => (signal.aborted ? Promise.reject(signal.reason) : within(deadlineMs, signal, (s) => reads.games(id, s)))).then(
        (games) => settle({ type: "games", id, games }),
        (err) => settle({ type: "games-failed", id, problem: problemOf(err) }),
      );
    }
  }

  function restart() {
    run.abort();
    run = new AbortController();
    inTurn = turns(READS_AT_ONCE);
  }

  return {
    get: () => check,
    subscribe(heard) {
      listeners.add(heard);
      return () => {
        listeners.delete(heard);
      };
    },
    check() {
      restart();
      check = IDLE;
      apply({ type: "check" });
    },
    retry() {
      apply({ type: "retry" });
    },
    clear() {
      restart();
      apply({ type: "clear" });
    },
  };
}
