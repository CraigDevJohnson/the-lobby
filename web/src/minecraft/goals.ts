// Family goals on the Minecraft Launcher and in Minecraft Admin
// (docs/minecraft-backend.md, "Family goals"). Everything the page shows
// about a goal comes from the site's answers, read strictly: an answer that
// isn't exactly what the site sends is treated as no answer, so a number or
// a name is never guessed.

export type CounterId = "diamond_ore" | "logs" | "mob_kills" | "crafted" | "ender_dragon" | "blocks_placed";

type Counter = {
  id: CounterId;
  label: string;
  // "Mine 200 diamond ore blocks".
  verb: string;
  noun: string;
  unit: string;
  only?: string;
  note?: string;
};

const BLOCKS_NOTE = "Only blocks placed by hand count. Commands don’t count.";

const COUNTERS: readonly Counter[] = [
  { id: "diamond_ore", label: "Diamond ore mined", verb: "Mine", noun: "diamond ore block", unit: "Diamond ore blocks mined" },
  { id: "logs", label: "Logs mined", verb: "Mine", noun: "log", unit: "Logs mined" },
  { id: "mob_kills", label: "Mobs defeated", verb: "Defeat", noun: "mob", unit: "Mobs defeated" },
  { id: "crafted", label: "Items crafted", verb: "Craft", noun: "item", unit: "Items crafted" },
  { id: "ender_dragon", label: "Ender Dragons defeated", verb: "Defeat", noun: "Ender Dragon", unit: "Ender Dragons defeated" },
  { id: "blocks_placed", label: "Blocks placed", verb: "Place", noun: "block", unit: "Blocks placed", only: "creative", note: BLOCKS_NOTE },
];

const counterOf = (id: string) => COUNTERS.find((c) => c.id === id);

export const countersFor = (world: string) => COUNTERS.filter((c) => !c.only || c.only === world);
export const counterNote = (counter: CounterId) => counterOf(counter)?.note;

export const MAX_TARGET = 1_000_000;
export const LAMPS = 20;

export type Goal = {
  counter: CounterId;
  target: number;
  // The goal's last day in Boise, YYYY-MM-DD.
  endDate: string;
  endsAt: string;
  // When the confirmed stop the goal counts from was taken, as the site gave it.
  startedAt: string;
  leaderboard: boolean;
  ended: boolean;
};

export type Row = { edition: "java" | "bedrock"; name: string; score: number; rank: number };

export type Progress =
  | { kind: "ok"; total: number; takenAt: string; rows: Row[] | null }
  | { kind: "unavailable" };

export type GoalAnswer = { kind: "none" } | { kind: "goal"; goal: Goal; progress: Progress };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const PLAYER = /^[\p{L}\p{N} _]{1,16}$/u;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const whole = (v: unknown, min: number, max = Number.MAX_SAFE_INTEGER): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const moment = (v: unknown): v is string => typeof v === "string" && STAMP.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString() === v.slice(0, -1) + ".000Z";

// isDay says whether s is a real calendar day, YYYY-MM-DD.
export function isDay(s: unknown): s is string {
  if (typeof s !== "string" || !DAY.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function parseGoal(raw: unknown, world: string): Goal | null {
  if (!isObject(raw)) return null;
  const { target, end_date: endDate, ends_at: endsAt, started_at: startedAt, leaderboard, ended } = raw;
  const counter = typeof raw.counter === "string" && countersFor(world).find((c) => c.id === raw.counter);
  if (!counter || !whole(target, 1, MAX_TARGET) || !isDay(endDate)) return null;
  if (!moment(startedAt) || !moment(endsAt) || startedAt >= endsAt) return null;
  if (typeof leaderboard !== "boolean" || typeof ended !== "boolean") return null;
  return { counter: counter.id, target, endDate, endsAt, startedAt, leaderboard, ended };
}

// A bad contributor or an inconsistent rank invalidates the entire score.
function parseRows(raw: unknown): Row[] | null {
  if (!Array.isArray(raw) || raw.length > 200) return null;
  const rows: Row[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!isObject(entry)) return null;
    const { edition, name, score, rank } = entry;
    if ((edition !== "java" && edition !== "bedrock") || typeof name !== "string" || !PLAYER.test(name) || !whole(score, 1) || !whole(rank, 1)) return null;
    const key = `${edition}:${name.toLowerCase()}`;
    if (seen.has(key)) return null;
    seen.add(key);
    const previous = rows.at(-1);
    if (previous && previous.score < score) return null;
    if (rank !== (previous?.score === score ? previous.rank : rows.length + 1)) return null;
    rows.push({ edition, name, score, rank });
  }
  return rows;
}

// Reject an unrecognized response. If a valid goal has an invalid
// leaderboard, keep the settings visible and hide the progress.
export function parseGoalAnswer(raw: unknown, world: string): GoalAnswer | null {
  if (!isObject(raw) || raw.world !== world) return null;
  if (raw.goal === null) return { kind: "none" };
  const goal = parseGoal(raw.goal, world);
  if (!goal || !isObject(raw.progress)) return null;
  const p = raw.progress;
  if (p.status === "unavailable") return { kind: "goal", goal, progress: { kind: "unavailable" } };
  if (p.status !== "ok" || !whole(p.total, 0) || !moment(p.taken_at)) return null;
  if (p.taken_at < goal.startedAt || p.taken_at >= goal.endsAt) return null;
  let rows: Row[] | null = null;
  if (goal.leaderboard && !goal.ended) {
    rows = parseRows(p.players);
    if (rows === null) return { kind: "goal", goal, progress: { kind: "unavailable" } };
    if (rows.reduce((sum, r) => sum + r.score, 0) > p.total) return { kind: "goal", goal, progress: { kind: "unavailable" } };
  }
  return { kind: "goal", goal, progress: { kind: "ok", total: p.total, takenAt: p.taken_at, rows } };
}

// What Minecraft Admin reads: the settings, never what a player did, and the
// revision a write must name.
export type Settings = { world: string; revision: number; goal: Goal | null };

export function parseSettings(raw: unknown, world: string): Settings | null {
  if (!isObject(raw) || raw.world !== world || !whole(raw.revision, 0)) return null;
  if (raw.goal === null) return { world, revision: raw.revision, goal: null };
  const goal = parseGoal(raw.goal, world);
  return goal ? { world, revision: raw.revision, goal } : null;
}

const number = new Intl.NumberFormat("en-US");
export const n = (v: number) => number.format(v);

export function goalTitle(counter: CounterId, target: number): string {
  const c = counterOf(counter)!;
  return `${c.verb} ${n(target)} ${c.noun}${target === 1 ? "" : "s"}`;
}

export const unitLine = (counter: CounterId) => `${counterOf(counter)!.unit} since this goal began`;
export const counterLabel = (counter: CounterId) => counterOf(counter)!.label;

// shortDay writes a calendar day the way the page does: "Fri, Jan 2".
export function shortDay(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

export const dueLine = (g: Pick<Goal, "endDate" | "ended">) => (g.ended ? `Ended ${shortDay(g.endDate)}` : `Together by ${shortDay(g.endDate)}`);

export const reached = (total: number, target: number) => total >= target;

export const leftLine = (total: number, target: number, ended = false) =>
  reached(total, target) ? "Goal reached!" : `${n(target - total)} ${ended ? "short of the goal" : "to go"}`;

export const totalLine = (total: number, target: number) => `${n(total)} of ${n(target)}`;

// litLamps is how many of the progress bar's lamps are lit: a lamp lights
// only once its whole share of the target is done.
export function litLamps(total: number, target: number, lamps = LAMPS): number {
  let lit = 0;
  for (let i = 1; i <= lamps; i++) if (i * target <= total * lamps) lit = i;
  return lit;
}

export const rowLabel = (r: Row) => `Rank ${r.rank}, ${r.name}, ${r.edition === "java" ? "Java" : "Bedrock"}, ${n(r.score)}`;

// barWidth is a contributor's bar as a share of the top score, in percent.
export const barWidth = (score: number, top: number) => (top > 0 ? Math.max(2, Math.min(100, (score * 100) / top)) : 0);

// stopLine says which stop the numbers come from, in the viewer's own time.
export function stopLine(takenAt: string, world: string, ended: boolean, timeZone?: string): string {
  const when = new Date(takenAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone });
  return ended ? `Final count from the stop on ${when}` : `Counted when ${world} stopped on ${when}. Updates after each stop.`;
}

export const BOARD_OFF = "The family total is visible. The leaderboard is off.";
export const BOARD_ENDED = "This goal has ended, so there is no leaderboard.";
export const BOARD_WAITING = "The first contributions will appear after the World stops.";
export const BOARD_NONE = "No contributors are listed for this goal.";
export const PROGRESS_UNAVAILABLE = "We can’t confirm the family’s progress right now.";
export const GOAL_UNREADABLE = "We can’t load this World’s goal right now.";

export const boardNote = (g: Goal, total: number, rows: Row[] | null): string | null => {
  if (g.ended) return BOARD_ENDED;
  if (!g.leaderboard) return BOARD_OFF;
  if (rows && rows.length === 0) return total === 0 ? BOARD_WAITING : BOARD_NONE;
  return null;
};

// announcement is what is said when a goal's numbers arrive or change.
export function announcement(world: string, g: Goal, p: Progress): string {
  const title = `${world}. ${goalTitle(g.counter, g.target)}.`;
  if (p.kind === "unavailable") return `${title} ${PROGRESS_UNAVAILABLE}`;
  return `${title} ${totalLine(p.total, g.target)}. ${leftLine(p.total, g.target, g.ended)}`;
}

export type GoalView =
  | { kind: "loading" }
  | { kind: "none" }
  | { kind: "goal"; goal: Goal; progress: Progress }
  // The site answered that the Member is signed out or has lost the grant:
  // nothing of the goal is kept.
  | { kind: "lost" }
  | { kind: "failed" };

export type GoalRead = { kind: "answer"; answer: GoalAnswer } | { kind: "lost"; why: "signed-out" | "denied" } | { kind: "failed" };

export function goalAt(goal: Goal | null, now: number): Goal | null {
  if (!goal || goal.ended || now < Date.parse(goal.endsAt)) return goal;
  return { ...goal, ended: true };
}

// Both pages use the site's Boise cutoff. A browser may suspend its timers
// while hidden, and long goals exceed the maximum delay of a single timer.
export function watchGoalDeadline(cutoff: string | null, onEnd: (now: number) => void) {
  if (!cutoff) return;
  let timer = 0;
  const check = () => {
    window.clearTimeout(timer);
    const now = Date.now();
    const remaining = Date.parse(cutoff) - now;
    if (remaining > 0) timer = window.setTimeout(check, Math.min(remaining, 2_147_483_647));
    else onEnd(now);
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") check();
  };
  document.addEventListener("visibilitychange", onVisible);
  check();
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

// The last displayed reading may predate the final stop. Drop it and the
// names together until the site confirms the final total.
export function expireGoal(view: GoalView, now: number): GoalView {
  if (view.kind !== "goal") return view;
  const goal = goalAt(view.goal, now);
  if (!goal || goal === view.goal) return view;
  return { kind: "goal", goal, progress: { kind: "unavailable" } };
}

// afterRead is what the Launcher shows once a read has answered, over what it
// showed before. An answer that says access is gone clears the goal and stays
// cleared, so a read that was on its way can't put it back. A read that fails
// keeps the goal that was shown but drops its numbers and ranks: they may be
// stale, and the page guesses none.
export function afterRead(prev: GoalView, read: GoalRead): GoalView {
  if (prev.kind === "lost") return prev;
  switch (read.kind) {
    case "lost":
      return { kind: "lost" };
    case "answer":
      return read.answer.kind === "none" ? { kind: "none" } : read.answer;
    case "failed":
      return prev.kind === "goal" ? { kind: "goal", goal: prev.goal, progress: { kind: "unavailable" } } : { kind: "failed" };
  }
}

// A failed status check can hide a stop. Refresh once when "unknown"
// resolves to "stopped", just as when we saw the shutdown.
export const stopped = (before: string | undefined, now: string) => now === "stopped" && before !== undefined && before !== "stopped";
