import { addDays, boiseDay, today } from "../boiseDay.ts";
import { counterLabel, goalTitle, isDay, MAX_TARGET, n, shortDay, type CounterId, type Goal, type Settings } from "./goals.ts";
import type { LedgerSetting } from "./mods";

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

export const MAX_DAYS_AHEAD = 60;
export const MAX_DAYS_FROM_START = 90;

export const GOAL_LABELS = { counter: "Activity", target: "Target", endDate: "Last day", leaderboard: "What Members see" } as const;

export const AUDIENCE = { total: "Family total only", scores: "Family total, usernames and scores" };

export type Form = { counter: CounterId; target: string; endDate: string; leaderboard: boolean | null };

export const DEFAULT_TARGETS: Record<CounterId, number> = { diamond_ore: 200, logs: 500, mob_kills: 100, crafted: 300, ender_dragon: 1, blocks_placed: 1000 };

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
