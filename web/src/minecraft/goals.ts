// Family goals on the Minecraft Launcher and in Minecraft Admin
// (docs/minecraft-backend.md, "Family goals"). Everything the page shows
// about a goal comes from the site's answers, read strictly: an answer that
// isn't exactly what the site sends is treated as no answer, so a number or
// a name is never guessed.

import type { LedgerSetting } from "./mods";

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

export const ledgerLine: Record<LedgerSetting, string> = {
  on: "Ledger is on for Creative’s next start.",
  off: "Ledger is off for Creative’s next start.",
  switching: "Ledger is being switched for Creative’s next start.",
  unknown: "We can’t tell whether Ledger is on for Creative’s next start.",
};

export function lastStopLine(goal: Goal | null, form: Pick<Form, "counter">): string | null {
  if (form.counter !== "blocks_placed" || !restarts(goal, form)) return null;
  const missing = goal ? "the saved goal stays in place" : "the goal won’t start";
  return `A new goal needs Ledger’s count from Creative’s last stop. If it’s missing, ${missing}. Start Creative with Ledger on, let it stop, then try again.`;
}

export const MAX_TARGET = 1_000_000;
export const MAX_DAYS_AHEAD = 60;
export const MAX_DAYS_FROM_START = 90;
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
  return ended ? `Final count from the stop on ${when}` : `Latest stop used: ${when} · Updates when ${world} stops`;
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

export const GOAL_LABELS = { counter: "Activity", target: "Target", endDate: "Last day", leaderboard: "What Members see" } as const;

export const AUDIENCE = { total: "Family total only", scores: "Family total, usernames and scores" };

export type Form = { counter: CounterId; target: string; endDate: string; leaderboard: boolean | null };

export const DEFAULT_TARGETS: Record<CounterId, number> = { diamond_ore: 200, logs: 500, mob_kills: 100, crafted: 300, ender_dragon: 1, blocks_placed: 1000 };

// today is the day it is in Boise, whatever the viewer's time zone.
export function today(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Boise", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  return ["year", "month", "day"].map((field) => parts.find((p) => p.type === field)?.value).join("-");
}

export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// boiseDay is the day a moment falls on in Boise.
export const boiseDay = (iso: string) => today(new Date(iso));

// startingForm is what the form holds before the admin changes anything: the
// goal as set, or a suggestion for a World with none.
export function startingForm(goal: Goal | null, now = new Date()): Form {
  if (goal) return { counter: goal.counter, target: String(goal.target), endDate: goal.endDate, leaderboard: goal.leaderboard };
  return { counter: "diamond_ore", target: String(DEFAULT_TARGETS.diamond_ore), endDate: addDays(today(now), 14), leaderboard: null };
}

type Typed = "target" | "endDate";
export type Draft = { form: Form; initial: Form; revision: number; edited: readonly Typed[]; keptAfterConflict?: boolean };

export function editDraft(draft: Draft | null, settings: Settings, change: Partial<Form>, now = new Date()): Draft {
  const initial = draft?.initial ?? startingForm(settings.goal, now);
  const form = { ...(draft?.form ?? initial), ...change };
  const edited = (["target", "endDate"] as const).filter((field) => change[field] !== undefined || draft?.edited.includes(field));
  if (change.counter !== undefined && !edited.includes("target")) {
    form.target = form.counter === initial.counter ? initial.target : String(DEFAULT_TARGETS[form.counter]);
  }
  return { form, initial, edited, revision: draft?.revision ?? settings.revision };
}

export function hasChanges({ form, initial }: Draft): boolean {
  return form.counter !== initial.counter || form.target !== initial.target ||
    form.endDate !== initial.endDate || form.leaderboard !== initial.leaderboard;
}

export function reviewDraft(draft: Draft, settings: Settings): Draft {
  const initial = startingForm(settings.goal);
  const form = { ...draft.form };
  if (settings.goal) {
    // Keep a typed target with its activity. A different activity needs confirmation.
    if (form.counter === draft.initial.counter && form.target === draft.initial.target) {
      form.counter = initial.counter;
      form.target = initial.target;
    }
    if (form.endDate === draft.initial.endDate) form.endDate = initial.endDate;
    if (form.leaderboard === draft.initial.leaderboard) form.leaderboard = initial.leaderboard;
  } else {
    form.leaderboard = null;
  }
  return { ...draft, form, initial, revision: settings.revision };
}

export function audienceLine({ leaderboard }: Pick<Form, "leaderboard">): string {
  const choice = leaderboard === null ? "Not chosen yet" : leaderboard ? AUDIENCE.scores : AUDIENCE.total;
  return `${GOAL_LABELS.leaderboard}: ${choice}.`;
}

export function keepPreview(before: Form, reviewed: Draft, goal: Goal | null, now = new Date()) {
  const { form, initial } = reviewed;
  const kept: string[] = [];
  const updated: string[] = [];
  const describe = (fields: (keyof Form)[], line: string) => {
    if (fields.some((key) => form[key] !== before[key])) updated.push(line);
    else if (!goal || fields.some((key) => form[key] !== initial[key])) kept.push(line);
  };
  const problems = problemsIn(["target", "endDate"], form, goal, now);
  const title = problems.target ? `${counterLabel(form.counter)}. Check Target` : goalTitle(form.counter, Number(form.target));
  describe(["counter", "target"], `${GOAL_LABELS.counter} and target: ${title}.`);
  const day = isDay(form.endDate) ? shortDay(form.endDate) : "No date";
  describe(["endDate"], `${GOAL_LABELS.endDate}: ${day}${problems.endDate ? " (needs fixing)" : ""}.`);
  if (form.leaderboard !== null) {
    describe(["leaderboard"], audienceLine(form));
  }
  const groups = [];
  if (kept.length) groups.push({ heading: "Stays in your draft", lines: kept });
  if (updated.length) groups.push({ heading: "Updates from the saved goal", lines: updated });
  if (form.leaderboard === null) groups.push({ heading: "Choose again before saving", lines: [GOAL_LABELS.leaderboard] });
  return groups;
}

export function replacementQuestion(goal: Goal, form: Form, world: string) {
  const from = goalTitle(goal.counter, goal.target);
  const to = goalTitle(form.counter, Number(form.target));
  return { ask: `Replace “${from}” with “${to}” in ${world}?`, consequence: "Progress starts over." };
}

export function clearQuestion(goal: Goal, world: string, drafted: boolean) {
  const removed = goal.leaderboard && !goal.ended ? "the goal and its leaderboard" : "the goal";
  return {
    ask: `Clear “${goalTitle(goal.counter, goal.target)}” in ${world}?`,
    consequence: `This removes ${removed} for Members. A later goal starts at zero.${drafted ? " This also discards your draft." : ""}`,
  };
}

// restarts says whether saving the form starts the goal again at zero from
// the World's latest stop: there is no goal, the activity changed, or the goal
// has ended. A change of target, last day or audience keeps the progress.
export function restarts(goal: Goal | null, form: Pick<Form, "counter">): boolean {
  return !goal || goal.ended || goal.counter !== form.counter;
}

export function restartLine(goal: Goal | null, form: Pick<Form, "counter">, world: string): string {
  if (!goal) return `A new goal starts at zero, counting from the last time ${world} stopped.`;
  if (goal.ended) return `This goal has ended. Saving starts a new goal at zero, counting from the last time ${world} stopped.`;
  if (goal.counter !== form.counter) return `Changing the activity starts a new goal at zero, counting from the last time ${world} stopped.`;
  return "You keep your progress if you change the target, last day or what Members see.";
}

export const saveLabel = (goal: Goal | null, form: Pick<Form, "counter">) => (restarts(goal, form) ? "Start new goal" : "Save goal");

const FIELDS = ["target", "endDate", "leaderboard"] as const;
export type Field = (typeof FIELDS)[number];
export type Problems = Partial<Record<Field | "form", string>>;

function fieldProblem(field: Field, form: Form, goal: Goal | null, now = new Date()): string | undefined {
  if (field === "target") {
    const text = form.target.trim();
    if (!/^\d{1,7}$/.test(text) || Number(text) < 1 || Number(text) > MAX_TARGET) return `Enter a whole number from 1 to ${n(MAX_TARGET)}.`;
    return;
  }
  if (field === "leaderboard") return form.leaderboard === null ? `Choose “${AUDIENCE.total}” or “${AUDIENCE.scores}”.` : undefined;
  const first = today(now);
  const last = addDays(first, MAX_DAYS_AHEAD);
  if (!isDay(form.endDate) || form.endDate < first) return "Choose a last day that is today or later, in Boise.";
  if (form.endDate > last) return `A goal can end at most ${MAX_DAYS_AHEAD} days from today, on ${shortDay(last)}.`;
  if (goal && !restarts(goal, form)) {
    const latest = addDays(boiseDay(goal.startedAt), MAX_DAYS_FROM_START);
    if (form.endDate > latest)
      return `This goal can’t end after ${shortDay(latest)}, ${MAX_DAYS_FROM_START} days after it started counting. Choose an earlier day, or clear it and start a new goal.`;
  }
}

export function problemsIn(fields: readonly Field[], form: Form, goal: Goal | null, now = new Date()): Problems {
  const problems: Problems = {};
  for (const field of fields) {
    const message = fieldProblem(field, form, goal, now);
    if (message) problems[field] = message;
  }
  return problems;
}

export type Checked =
  | { ok: true; target: number; leaderboard: boolean }
  | { ok: false; first: Field; problems: Problems };

export function check(form: Form, goal: Goal | null, now = new Date()): Checked {
  const problems = problemsIn(FIELDS, form, goal, now);
  const first = FIELDS.find((field) => problems[field]);
  if (first) return { ok: false, first, problems };
  return { ok: true, target: Number(form.target), leaderboard: form.leaderboard === true };
}

export function recheck(shown: Problems, change: Partial<Form>, draft: Draft, goal: Goal | null, now = new Date()): Problems {
  const activityChanged = change.counter !== undefined;
  const again = FIELDS.filter((field) => {
    if (shown[field]) return activityChanged || change[field] !== undefined;
    return activityChanged && field !== "leaderboard" && draft.edited.includes(field);
  });
  const kept: Problems = { ...shown };
  for (const field of [...again, "form"] as const) delete kept[field];
  return { ...kept, ...problemsIn(again, draft.form, goal, now) };
}

export function lastDayLine(form: Form, goal: Goal | null, now = new Date()): string {
  return fieldProblem("endDate", form, goal, now) ? "" : `${endsOn(form.endDate)}.`;
}

export function closedProblems(problems: Problems): string[] {
  return [
    ...FIELDS.flatMap((field) => (problems[field] ? [`${GOAL_LABELS[field]}: ${problems[field]}`] : [])),
    ...(problems.form ? [problems.form] : []),
  ];
}

export const GOAL_CHANGED = "The saved goal changed. Review it before continuing.";

export type Reading = "loading" | "ready" | "failed" | "retrying";

export function unreadLine(world: string, read: "failed" | "retrying", retriedHere: boolean): string {
  if (!retriedHere) return `We couldn’t load the goal in ${world}.`;
  return read === "retrying" ? `Checking the goal in ${world}…` : `Checked just now. We still can’t load the goal in ${world}.`;
}

export function savedNow(read: Reading, goal: Goal | null): { title: string; details: string } | null {
  if (read !== "ready") return null;
  if (!goal) return { title: "The goal was cleared.", details: "" };
  return { title: goalTitle(goal.counter, goal.target), details: goalDetails(goal) };
}

export const keptLine = (goal: Goal | null) =>
  goal
    ? "Kept your edits. Everything else matches the saved goal. Review your draft before saving."
    : "Kept your activity, target and last day. Choose what Members see before starting a new goal.";

export const unsavedLine = (action: ReturnType<typeof saveLabel> | null) =>
  action ? `Unsaved changes. Choose “${action}” before leaving this page.` : "Unsaved changes.";

export function closedDraftLine(form: Form, goal: Goal | null, now = new Date()): string {
  const result = check(form, goal, now);
  const title = !result.ok && result.first === "target" ? counterLabel(form.counter) : goalTitle(form.counter, Number(form.target));
  if (result.ok) return `Unsaved draft: ${title}. Resume to finish or discard it.`;
  const action = result.first === "leaderboard" ? "choose what Members see" : `fix ${GOAL_LABELS[result.first]}`;
  return `Unsaved draft: ${title}. Resume to ${action}.`;
}

const endsOn = (day: string) => `Ends ${shortDay(day)}`;

export function goalDetails(goal: Goal): string {
  const audience = goal.leaderboard ? AUDIENCE.scores : AUDIENCE.total;
  const when = goal.ended ? `Ended ${shortDay(goal.endDate)}` : endsOn(goal.endDate);
  return `${when}. ${audience}. Counting from ${shortDay(boiseDay(goal.startedAt))}.`;
}
