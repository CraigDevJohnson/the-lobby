import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addDays,
  afterRead,
  audienceLine,
  barWidth,
  boardNote,
  boiseDay,
  check,
  clearQuestion,
  closedDraftLine,
  closedProblems,
  counterNote,
  countersFor,
  dueLine,
  expireGoal,
  goalTitle,
  goalAt,
  isDay,
  lastDayLine,
  lastStopLine,
  ledgerLine,
  leftLine,
  litLamps,
  parseGoalAnswer,
  parseSettings,
  restartLine,
  restarts,
  rowLabel,
  saveLabel,
  shortDay,
  startingForm,
  editDraft,
  hasChanges,
  reviewDraft,
  goalDetails,
  GOAL_CHANGED,
  keepPreview,
  keptLine,
  savedNow,
  problemsIn,
  recheck,
  replacementQuestion,
  stopLine,
  stopped,
  unitLine,
  today,
  totalLine,
  unsavedLine,
  type Form,
  type Goal,
  type GoalView,
  type Progress,
  type Reading,
  type Row,
} from "./goals.ts";

// Every name is invented.
const goal = { counter: "diamond_ore", target: 200, end_date: "2027-01-02", ends_at: "2027-01-03T07:00:00Z", started_at: "2026-12-20T03:10:00Z", leaderboard: true, ended: false };
const rows: Row[] = [
  { edition: "java", name: "AlexTest", score: 5, rank: 1 },
  { edition: "bedrock", name: "Bedrock Two", score: 5, rank: 1 },
  { edition: "java", name: "BuilderTest", score: 2, rank: 3 },
];
const answer = (progress: unknown, over: object = {}) => ({ world: "survival", goal: { ...goal, ...over }, progress });
const ok = (players: unknown = rows, total = 12) => ({ status: "ok", total, taken_at: "2026-12-21T04:15:00Z", players });

const parsed = (raw: unknown) => parseGoalAnswer(raw, "survival");

test("a World with no goal reads as none, and only for its own World", () => {
  assert.deepEqual(parsed({ world: "survival", goal: null }), { kind: "none" });
  assert.equal(parseGoalAnswer({ world: "creative", goal: null }, "survival"), null);
  assert.equal(parsed(null), null);
  assert.equal(parsed({ goal: null }), null);
});

test("progress and the board are read as the site sends them, ties sharing a rank", () => {
  const read = parsed(answer(ok()));
  assert.ok(read && read.kind === "goal" && read.progress.kind === "ok");
  assert.equal(read.progress.total, 12);
  assert.deepEqual(
    read.progress.rows?.map((r) => [r.rank, r.name, r.score]),
    [[1, "AlexTest", 5], [1, "Bedrock Two", 5], [3, "BuilderTest", 2]],
  );
});

test("rows are dropped when the goal hides them or has ended, whatever the answer carries", () => {
  for (const over of [{ leaderboard: false }, { ended: true }]) {
    const read = parsed(answer(ok(), over));
    assert.ok(read && read.kind === "goal" && read.progress.kind === "ok");
    assert.equal(read.progress.rows, null, JSON.stringify(over));
    assert.equal(read.progress.total, 12);
  }
});

test("an answer the page can't trust shows no numbers", () => {
  const bad: Record<string, unknown> = {
    "a skipped rank": ok([{ ...rows[0], rank: 2 }]),
    "a wrong tie": ok([rows[0], { ...rows[1], rank: 2 }]),
    "a zero score": ok([{ ...rows[0], score: 0 }]),
    "a fractional score": ok([{ ...rows[0], score: 1.5 }]),
    "a name with markup": ok([{ ...rows[0], name: "<b>Alex</b>" }]),
    "a long name": ok([{ ...rows[0], name: "A".repeat(17) }]),
    "an unknown edition": ok([{ ...rows[0], edition: "console" }]),
    "the same player twice": ok([rows[0], { ...rows[0], name: "alextest" }]),
    "no rows where they are shown": { status: "ok", total: 12, taken_at: "2026-12-21T04:15:00Z" },
    "scores beyond the total": ok(rows, 11),
    "rows that aren't a list": ok({}),
  };
  for (const [name, progress] of Object.entries(bad)) {
    const read = parsed(answer(progress));
    assert.deepEqual(read && read.kind === "goal" ? read.progress : read, { kind: "unavailable" }, name);
  }
  for (const [name, progress] of Object.entries({
    "after the cutoff": { ...ok(), taken_at: goal.ends_at },
    "before the goal": { ...ok(), taken_at: "2026-12-18T07:00:00Z" },
    "a negative total": { ...ok(), total: -1 },
    "a total in text": { ...ok(), total: "12" },
    "a huge total": { ...ok(), total: 2 ** 53 },
    "a bad time": { ...ok(), taken_at: "yesterday" },
    "an unknown status": { status: "fine" },
    "no progress": undefined,
  })) {
    assert.equal(parsed(answer(progress)), null, name);
  }
});

test("the goal itself is read strictly", () => {
  for (const [name, over] of Object.entries({
    "an unknown counter": { counter: "emeralds" },
    "a zero target": { target: 0 },
    "a target beyond the limit": { target: 1_000_001 },
    "a fractional target": { target: 2.5 },
    "a bad day": { end_date: "2027-02-30" },
    "a bad start": { started_at: "2026-12-20" },
    "a leaderboard in text": { leaderboard: "yes" },
    "no cutoff": { ends_at: undefined },
    "cutoff before start": { ends_at: "2026-12-19T07:00:00Z" },
    "no ended": { ended: undefined },
  })) {
    assert.equal(parsed(answer(ok(), over)), null, name);
  }
  assert.equal(parsed({ world: "survival", goal: goal, progress: "ok" }), null);
});

test("the admin's settings carry a revision and no progress", () => {
  assert.deepEqual(parseSettings({ world: "survival", revision: 0, goal: null }, "survival"), { world: "survival", revision: 0, goal: null });
  const read = parseSettings({ world: "survival", revision: 3, goal }, "survival");
  assert.equal(read?.revision, 3);
  assert.equal(read?.goal?.counter, "diamond_ore");
  assert.equal(parseSettings({ world: "survival", revision: -1, goal: null }, "survival"), null);
  assert.equal(parseSettings({ world: "survival", goal: null }, "survival"), null);
  assert.equal(parseSettings({ world: "creative", revision: 0, goal: null }, "survival"), null);
});

test("the words", () => {
  assert.equal(goalTitle("diamond_ore", 200), "Mine 200 diamond ore blocks");
  assert.equal(goalTitle("ender_dragon", 1), "Defeat 1 Ender Dragon");
  assert.equal(goalTitle("crafted", 1500), "Craft 1,500 items");
  assert.equal(shortDay("2027-01-02"), "Sat, Jan 2");
  assert.equal(dueLine({ endDate: "2027-01-02", ended: false }), "Together by Sat, Jan 2");
  assert.equal(dueLine({ endDate: "2027-01-02", ended: true }), "Ended Sat, Jan 2");
  assert.equal(totalLine(12, 200), "12 of 200");
  assert.equal(leftLine(12, 200), "188 to go");
  assert.equal(leftLine(200, 200), "Goal reached!");
  assert.equal(leftLine(260, 200), "Goal reached!");
  assert.equal(rowLabel({ edition: "bedrock", name: "Bedrock Two", score: 1234, rank: 1 }), "Rank 1, Bedrock Two, Bedrock, 1,234");
  assert.equal(stopLine("2026-12-21T04:15:00Z", "Survival", false, "America/Boise"), "Latest stop used: Dec 20, 9:15 PM · Updates when Survival stops");
  assert.equal(stopLine("2027-01-03T05:00:00Z", "Survival", true, "America/Boise"), "Final count from the stop on Jan 2, 10:00 PM");
});

test("a lamp lights only once its share of the target is done", () => {
  assert.equal(litLamps(0, 200), 0);
  assert.equal(litLamps(9, 200), 0);
  assert.equal(litLamps(10, 200), 1);
  assert.equal(litLamps(99, 200), 9);
  assert.equal(litLamps(100, 200), 10);
  assert.equal(litLamps(199, 200), 19);
  assert.equal(litLamps(200, 200), 20);
  assert.equal(litLamps(5000, 200), 20);
  assert.equal(litLamps(1, 1), 20);
  assert.equal(litLamps(0, 1), 0);
});

test("a contributor's bar is a share of the top score", () => {
  assert.equal(barWidth(5, 5), 100);
  assert.equal(barWidth(2, 5), 40);
  assert.ok(barWidth(1, 1000) >= 2);
});

test("the board says why it has no rows", () => {
  const g = (over: Partial<Goal> = {}): Goal => ({ counter: "logs", target: 5, endDate: "2027-01-02", endsAt: "2027-01-03T07:00:00Z", startedAt: "2026-12-20T03:10:00Z", leaderboard: true, ended: false, ...over });
  assert.equal(boardNote(g(), 12, rows), null);
  assert.equal(boardNote(g({ leaderboard: false }), 12, null), "The family total is visible. The leaderboard is off.");
  assert.equal(boardNote(g({ ended: true }), 12, null), "This goal has ended, so there is no leaderboard.");
  assert.equal(boardNote(g(), 0, []), "The first contributions will appear after the World stops.");
  assert.equal(boardNote(g(), 12, []), "No contributors are listed for this goal.");
});

const shown = (rank: number): GoalView => {
  const read = parsed(answer(ok()));
  assert.ok(read && read.kind === "goal");
  return rank ? { kind: "goal", goal: read.goal, progress: read.progress } : { kind: "loading" };
};

test("a failed read drops the numbers and ranks it can't vouch for, and keeps the goal", () => {
  const next = afterRead(shown(1), { kind: "failed" });
  assert.ok(next.kind === "goal");
  assert.deepEqual(next.progress, { kind: "unavailable" });
  assert.equal(next.goal.target, 200);
  assert.deepEqual(afterRead({ kind: "loading" }, { kind: "failed" }), { kind: "failed" });
  assert.deepEqual(afterRead({ kind: "none" }, { kind: "failed" }), { kind: "failed" });
});

test("losing access clears the goal and a read that was on its way can't bring it back", () => {
  const cleared = afterRead(shown(1), { kind: "lost", why: "denied" });
  assert.deepEqual(cleared, { kind: "lost" });
  const late = parsed(answer(ok()));
  assert.ok(late);
  assert.deepEqual(afterRead(cleared, { kind: "answer", answer: late }), { kind: "lost" });
  assert.deepEqual(afterRead(cleared, { kind: "failed" }), { kind: "lost" });
});

test("a later answer replaces the goal: changed, cleared or a different activity", () => {
  const changed = parsed(answer(ok(rows.slice(0, 1), 5), { target: 300 }));
  assert.ok(changed);
  const next = afterRead(shown(1), { kind: "answer", answer: changed });
  assert.ok(next.kind === "goal" && next.goal.target === 300 && next.progress.kind === "ok" && next.progress.total === 5);
  assert.deepEqual(afterRead(shown(1), { kind: "answer", answer: { kind: "none" } }), { kind: "none" });
});

test("a stop finishing is when the numbers are read again", () => {
  assert.equal(stopped("stopping", "stopped"), true);
  assert.equal(stopped("ready", "stopped"), true);
  assert.equal(stopped("stopped", "stopped"), false);
  assert.equal(stopped(undefined, "stopped"), false);
  assert.equal(stopped("unknown", "stopped"), true);
  assert.equal(stopped("ready", "stopping"), false);
});

test("a lost status check during shutdown still refreshes the totals once", () => {
  const states = ["ready", "stopping", "unknown", "unknown", "stopped", "stopped"];
  assert.deepEqual(states.filter((state, index) => stopped(states[index - 1], state)), ["stopped"]);
});

test("days are Boise's and are added across the days the clocks change", () => {
  assert.equal(today(new Date("2026-12-20T20:00:00Z")), "2026-12-20");
  assert.equal(today(new Date("2026-12-21T06:59:00Z")), "2026-12-20");
  assert.equal(today(new Date("2026-12-21T07:00:00Z")), "2026-12-21");
  assert.equal(boiseDay("2026-12-20T03:10:00Z"), "2026-12-19");
  assert.equal(addDays("2027-03-13", 1), "2027-03-14");
  assert.equal(addDays("2026-12-20", 60), "2027-02-18");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(isDay("2027-02-30"), false);
  assert.equal(isDay("2027-2-3"), false);
  assert.equal(isDay("2027-02-28"), true);
});

const NOW = new Date("2026-12-20T20:00:00Z");
const set = (over: Partial<Goal> = {}): Goal => ({ counter: "diamond_ore", target: 200, endDate: "2027-01-02", endsAt: "2027-01-03T07:00:00Z", startedAt: "2026-12-20T03:10:00Z", leaderboard: true, ended: false, ...over });

test("the form starts from the goal, or from a suggestion", () => {
  assert.deepEqual(startingForm(set(), NOW), { counter: "diamond_ore", target: "200", endDate: "2027-01-02", leaderboard: true });
  assert.deepEqual(startingForm(null, NOW), { counter: "diamond_ore", target: "200", endDate: "2027-01-03", leaderboard: null });
});

test("suggestions follow the activity until the admin types a target, even an empty one", () => {
  const fresh = { world: "creative", revision: 0, goal: null };
  const dragons = editDraft(null, fresh, { counter: "ender_dragon" }, NOW);
  assert.equal(dragons.form.target, "1");
  assert.equal(editDraft(dragons, fresh, { counter: "blocks_placed" }).form.target, "1000");
  assert.equal(hasChanges(editDraft(dragons, fresh, { counter: "diamond_ore" })), false);
  for (const target of ["", "200", "5"]) {
    const typed = editDraft(null, fresh, { target }, NOW);
    assert.equal(editDraft(typed, fresh, { counter: "ender_dragon" }).form.target, target);
  }
});

test("returning to the saved activity restores its own target unless the admin entered another", () => {
  const current = { world: "creative", revision: 2, goal: set({ counter: "crafted", target: 321 }) };
  const changed = editDraft(null, current, { counter: "ender_dragon" }, NOW);
  assert.equal(changed.form.target, "1");
  const back = editDraft(changed, current, { counter: "crafted" });
  assert.equal(back.form.target, "321");
  assert.equal(hasChanges(back), false);
  const custom = editDraft(changed, current, { target: "20" });
  assert.equal(editDraft(custom, current, { counter: "crafted" }).form.target, "20");
  assert.deepEqual(replacementQuestion(current.goal, changed.form, "Creative"), {
    ask: "Replace “Craft 321 items” with “Defeat 1 Ender Dragon” in Creative?",
    consequence: "Progress starts over.",
  });
});

test("a draft keeps its original revision until reviewed and requires a fresh audience if the goal disappeared", () => {
  const original = { world: "creative", revision: 2, goal: set() };
  const later = { ...original, revision: 3, goal: set({ target: 33 }) };
  const draft = editDraft(null, original, { target: "77" }, NOW);
  const kept = editDraft(draft, later, { endDate: "2027-01-04" });
  assert.equal(kept.revision, 2);
  assert.equal(kept.form.target, "77");
  const reviewed = reviewDraft(kept, later);
  assert.equal(reviewed.revision, 3);
  assert.equal(reviewed.form.target, "77");
  assert.equal(reviewed.form.leaderboard, true);
  const cleared = reviewDraft(kept, { ...later, goal: null });
  assert.equal(cleared.form.leaderboard, null);
  assert.equal(cleared.form.target, "77");
});

test("keeping a draft picks up changes to the deadline and audience the admin never edited", () => {
  const original = { world: "survival", revision: 1, goal: set() };
  const later = { ...original, revision: 2, goal: set({ endDate: "2027-01-08", leaderboard: false }) };
  const draft = editDraft(null, original, { target: "600" });
  const reviewed = reviewDraft(draft, later);
  assert.deepEqual(reviewed.form, { ...startingForm(later.goal), target: "600" });
  assert.equal(reviewed.initial.leaderboard, false);
  assert.equal(reviewed.revision, 2);
});

test("the activity and its target stay together when another admin replaces the goal", () => {
  const original = { world: "survival", revision: 1, goal: set() };
  const later = { ...original, revision: 2, goal: set({ counter: "ender_dragon", target: 1 }) };
  const deadline = editDraft(null, original, { endDate: "2027-01-06" });
  assert.deepEqual(reviewDraft(deadline, later).form, { ...startingForm(later.goal), endDate: "2027-01-06" });
  const target = editDraft(null, original, { target: "600" });
  const reviewed = reviewDraft(target, later);
  assert.deepEqual(reviewed.form, target.form);
  assert.equal(restarts(later.goal, reviewed.form), true);
});

test("starting a goal requires an audience choice and editing keeps either saved preference", () => {
  const first = startingForm(null, NOW);
  const result = check(first, null, NOW);
  assert.deepEqual(result, { ok: false, first: "leaderboard", problems: { leaderboard: "Choose “Family total only” or “Family total, usernames and scores”." } });
  for (const leaderboard of [true, false]) {
    assert.deepEqual(check({ ...first, leaderboard }, null, NOW), { ok: true, target: 200, leaderboard });
    assert.equal(startingForm(set({ leaderboard }), NOW).leaderboard, leaderboard);
  }
});

test("saving says, before it does, whether progress starts again", () => {
  assert.equal(restarts(null, { counter: "logs" }), true);
  assert.equal(restarts(set(), { counter: "diamond_ore" }), false);
  assert.equal(restarts(set(), { counter: "logs" }), true);
  assert.equal(restarts(set({ ended: true }), { counter: "diamond_ore" }), true);
  assert.equal(saveLabel(null, { counter: "logs" }), "Start new goal");
  assert.equal(saveLabel(set(), { counter: "diamond_ore" }), "Save goal");
  assert.equal(
    restartLine(set(), { counter: "diamond_ore" }, "Survival"),
    "You keep your progress if you change the target, last day or what Members see.",
  );
  assert.equal(restartLine(null, { counter: "logs" }, "Survival"), "A new goal starts at zero, counting from the last time Survival stopped.");
  assert.equal(
    restartLine(set({ ended: true }), { counter: "logs" }, "Survival"),
    "This goal has ended. Saving starts a new goal at zero, counting from the last time Survival stopped.",
  );
});

test("clearing says what Members lose, that a later goal starts over, and when a draft goes too", () => {
  const board = set({ leaderboard: true });
  assert.deepEqual(clearQuestion(board, "Survival", false), {
    ask: `Clear “${goalTitle(board.counter, board.target)}” in Survival?`,
    consequence: "This removes the goal and its leaderboard for Members. A later goal starts at zero.",
  });
  assert.match(clearQuestion(board, "Survival", true).consequence, /starts at zero\. This also discards your draft\.$/);
  // A goal that shows no leaderboard has none to lose.
  for (const without of [set({ leaderboard: false }), set({ leaderboard: true, ended: true })]) {
    assert.equal(clearQuestion(without, "Survival", false).consequence, "This removes the goal for Members. A later goal starts at zero.");
  }
});

test("the form is held to the site's rules", () => {
  const form = (over: object = {}) => ({ counter: "diamond_ore" as const, target: "200", endDate: "2027-01-02", leaderboard: true, ...over });
  assert.deepEqual(check(form(), set(), NOW), { ok: true, target: 200, leaderboard: true });
  for (const target of ["", "0", "-4", "1.5", "1e3", "abc", "1000001", "12345678"]) {
    const got = check(form({ target }), null, NOW);
    assert.ok(!got.ok && got.first === "target", target);
  }
  assert.deepEqual(check(form({ target: "1000000" }), null, NOW), { ok: true, target: 1_000_000, leaderboard: true });
  assert.ok(!check(form({ endDate: "" }), null, NOW).ok);
  assert.ok(!check(form({ endDate: "2026-12-19" }), null, NOW).ok);
  assert.ok(check(form({ endDate: "2026-12-20" }), null, NOW).ok);
  assert.ok(check(form({ endDate: "2027-02-18" }), null, NOW).ok);
  const far = check(form({ endDate: "2027-02-19" }), null, NOW);
  assert.ok(!far.ok && far.first === "endDate" && /60 days/.test(far.problems.endDate ?? ""));
  // A kept starting stop that is too old for the day asked: ninety days on from 30 September.
  const old = set({ startedAt: "2026-10-01T03:00:00Z", endDate: "2026-12-25" });
  const late = check(form({ endDate: "2027-01-02" }), old, NOW);
  assert.ok(!late.ok && late.first === "endDate" && /90 days/.test(late.problems.endDate ?? ""));
  // Starting again takes a new stop, so the old one is no limit.
  assert.ok(check(form({ endDate: "2027-01-02", counter: "logs" }), old, NOW).ok);
});

const WHOLE = "Enter a whole number from 1 to 1,000,000.";
const LATER = "Choose a last day that is today or later, in Boise.";
const CHOOSE = "Choose “Family total only” or “Family total, usernames and scores”.";

test("submitting names every field that is wrong and the first to go to", () => {
  const form = startingForm(null, NOW);
  assert.deepEqual(check({ ...form, target: "0", endDate: "" }, null, NOW), {
    ok: false, first: "target", problems: { target: WHOLE, endDate: LATER, leaderboard: CHOOSE },
  });
  assert.deepEqual(check({ ...form, endDate: "" }, null, NOW), { ok: false, first: "endDate", problems: { endDate: LATER, leaderboard: CHOOSE } });
});

test("a draft lists only the fields to check once left", () => {
  const fresh = { world: "survival", revision: 0, goal: null };
  const audience = editDraft(null, fresh, { leaderboard: true }, NOW);
  assert.deepEqual(audience.edited, []);
  assert.deepEqual(editDraft(audience, fresh, { counter: "logs" }).edited, []);
  const both = editDraft(editDraft(audience, fresh, { endDate: "" }), fresh, { target: "0" });
  assert.deepEqual(both.edited, ["target", "endDate"]);
  assert.deepEqual(problemsIn(["endDate"], both.form, null, NOW), { endDate: LATER });
  assert.deepEqual(problemsIn(both.edited, both.form, null, NOW), { target: WHOLE, endDate: LATER });
});

test("correcting a value clears its own message, and a new mistake waits until the field is left", () => {
  const fresh = { world: "survival", revision: 0, goal: null };
  const wrong = editDraft(editDraft(null, fresh, { target: "0" }, NOW), fresh, { endDate: "" });
  const shown = { target: WHOLE, endDate: LATER, form: "The goal changed." };
  const type = (target: string, said: object) => recheck(said, { target }, editDraft(wrong, fresh, { target }), null, NOW);
  assert.deepEqual(type("", shown), { target: WHOLE, endDate: LATER });
  const right = type("2", shown);
  assert.deepEqual(right, { endDate: LATER });
  assert.deepEqual(type("2x", right), { endDate: LATER });
  assert.deepEqual({ ...problemsIn(["target"], { ...wrong.form, target: "2x" }, null, NOW), ...right }, { target: WHOLE, endDate: LATER });
  const refused = { endDate: "This goal can't end after 2027-01-01." };
  assert.deepEqual(type("5", refused), refused);
});

test("changing what counts checks again an edited last day it makes too late", () => {
  const old = { world: "survival", revision: 1, goal: set({ startedAt: "2026-10-01T03:00:00Z", endDate: "2026-12-25" }) };
  const logs = editDraft(editDraft(null, old, { counter: "logs" }, NOW), old, { endDate: "2027-01-02" });
  assert.deepEqual(problemsIn(logs.edited, logs.form, old.goal, NOW), {});
  const back = editDraft(logs, old, { counter: "diamond_ore" });
  const late = recheck({}, { counter: "diamond_ore" }, back, old.goal, NOW);
  assert.match(late.endDate ?? "", /90 days/);
  assert.deepEqual(recheck(late, { counter: "logs" }, logs, old.goal, NOW), {});
  const untouched = editDraft(null, { ...old, goal: set({ endDate: "2026-12-01", ended: true }) }, { counter: "logs" }, NOW);
  assert.deepEqual(recheck({}, { counter: "logs" }, untouched, old.goal, NOW), {});
});

test("the chosen last day is repeated in the summary's words, or not at all", () => {
  const line = (endDate: string, goal: Goal | null = null, now = NOW) => lastDayLine({ ...startingForm(goal, now), endDate }, goal, now);
  assert.equal(line("2027-01-02"), "Ends Sat, Jan 2.");
  assert.ok(goalDetails(set()).startsWith("Ends Sat, Jan 2."));
  assert.equal(line("2026-12-20"), "Ends Sun, Dec 20.");
  assert.equal(line("2027-02-18"), "Ends Thu, Feb 18.");
  for (const day of ["", "2026-12-19", "2027-02-19", "2027-02-30", "0002-01-05", "soon"]) assert.equal(line(day), "", day);
  assert.equal(line("2026-12-20", null, new Date("2026-12-21T06:59:00Z")), "Ends Sun, Dec 20.");
  assert.equal(line("2026-12-20", null, new Date("2026-12-21T07:00:00Z")), "");
  assert.equal(line("2027-01-02", set({ startedAt: "2026-10-01T03:00:00Z", endDate: "2026-12-25" })), "");
});

test("problems shown under a closed editor name their fields", () => {
  assert.deepEqual(closedProblems({ leaderboard: CHOOSE, endDate: LATER, target: WHOLE }), [
    `Target: ${WHOLE}`, `Last day: ${LATER}`, `What Members see: ${CHOOSE}`,
  ]);
  assert.deepEqual(closedProblems({ form: GOAL_CHANGED }), [GOAL_CHANGED]);
  assert.deepEqual(closedProblems({}), []);
});

test("a conflict shows the whole saved goal in the summary's words, or that there is none", () => {
  const later = set({ counter: "logs", target: 1500, leaderboard: false });
  assert.deepEqual(savedNow("ready", later), {
    title: "Mine 1,500 logs",
    details: "Ends Sat, Jan 2. Family total only. Counting from Sat, Dec 19.",
  });
  assert.equal(savedNow("ready", later)?.details, goalDetails(later));
  assert.match(savedNow("ready", goalAt(later, Date.parse(later.endsAt)))?.details ?? "", /^Ended Sat, Jan 2\./);
  assert.deepEqual(savedNow("ready", null), { title: "The goal was cleared.", details: "" });
});

test("settings from before a check under way, or one that failed, are never what is saved now", () => {
  for (const read of ["loading", "retrying", "failed"] satisfies Reading[]) {
    assert.equal(savedNow(read, set()), null, read);
    assert.equal(savedNow(read, null), null, read);
  }
});

test("the preview groups the values that stay in the draft and those that update", () => {
  const original = { world: "survival", revision: 1, goal: set() };
  const later = set({ counter: "logs", target: 900, endDate: "2027-01-08", leaderboard: false });
  const preview = (change: Partial<Form>, goal: Goal | null = later) => {
    const draft = editDraft(null, original, change, NOW);
    const reviewed = reviewDraft(draft, { ...original, revision: 2, goal });
    return keepPreview(draft.form, reviewed, goal, NOW);
  };

  assert.deepEqual(preview({ target: "600" }), [
    { heading: "Stays in your draft", lines: ["Activity and target: Mine 600 diamond ore blocks."] },
    { heading: "Updates from the saved goal", lines: ["Last day: Fri, Jan 8.", "What Members see: Family total only."] },
  ]);
  assert.deepEqual(preview({ endDate: "2027-01-05" }), [
    { heading: "Stays in your draft", lines: ["Last day: Tue, Jan 5."] },
    { heading: "Updates from the saved goal", lines: ["Activity and target: Mine 900 logs.", "What Members see: Family total only."] },
  ]);
  assert.deepEqual(preview({ counter: "mob_kills" })[0].lines, ["Activity and target: Defeat 100 mobs."]);
  assert.deepEqual(preview({ leaderboard: false }, set({ target: 600 }))[0].lines, ["What Members see: Family total only."]);
  assert.deepEqual(preview({ target: "600" }, set({ target: 600 })), []);
  assert.deepEqual(preview({ target: "200" }, set({ target: 600 })), [
    { heading: "Updates from the saved goal", lines: ["Activity and target: Mine 600 diamond ore blocks."] },
  ]);
  assert.deepEqual(preview({ target: "0", endDate: "" })[0].lines, [
    "Activity and target: Diamond ore mined. Check Target.", "Last day: No date (needs fixing).",
  ]);
  assert.match(preview({ target: "600" }, set({ endDate: "2026-12-19", ended: true }))[1].lines[0], /Sat, Dec 19 .*needs fixing/);
});

test("the preview warns when a saved change will show usernames and scores", () => {
  const original = { world: "survival", revision: 1, goal: set({ leaderboard: false }) };
  const draft = editDraft(null, original, { target: "600" }, NOW);
  const reviewed = reviewDraft(draft, { ...original, revision: 2, goal: set() });
  assert.deepEqual(keepPreview(draft.form, reviewed, set(), NOW)[1], {
    heading: "Updates from the saved goal", lines: ["What Members see: Family total, usernames and scores."],
  });
  assert.equal(reviewed.form.leaderboard, true);
  assert.equal(draft.form.leaderboard, false);
});

test("a cleared goal requires a fresh audience choice in the preview and in the reviewed draft", () => {
  const original = { world: "survival", revision: 1, goal: set() };
  for (const leaderboard of [true, false]) {
    const draft = editDraft(null, original, { target: "600", leaderboard }, NOW);
    const reviewed = reviewDraft(draft, { ...original, revision: 2, goal: null });
    assert.deepEqual(keepPreview(draft.form, reviewed, null, NOW), [
      { heading: "Stays in your draft", lines: ["Activity and target: Mine 600 diamond ore blocks.", "Last day: Sat, Jan 2."] },
      { heading: "Choose again before saving", lines: ["What Members see"] },
    ]);
    assert.equal(reviewed.form.leaderboard, null);
  }
  assert.match(keptLine(null), /Choose what Members see/);
  assert.match(keptLine(set()), /Kept your edits/);
});

test("a kept draft says what Members see, or that it needs choosing, until the next edit", () => {
  const original = { world: "survival", revision: 1, goal: set({ leaderboard: false }) };
  const draft = editDraft(null, original, { target: "600" }, NOW);
  const later = { ...original, revision: 2, goal: set({ leaderboard: true }) };
  const cleared = { ...original, revision: 2, goal: null };
  assert.equal(audienceLine(reviewDraft(draft, later).form), "What Members see: Family total, usernames and scores.");
  assert.equal(audienceLine(reviewDraft(draft, original).form), "What Members see: Family total only.");
  assert.equal(audienceLine(reviewDraft(draft, cleared).form), "What Members see: Not chosen yet.");
  const kept = { ...reviewDraft(draft, later), keptAfterConflict: true };
  for (const change of [{ target: "601" }, { endDate: "2027-01-04" }, { leaderboard: false }, { counter: "logs" as const }]) {
    assert.equal(editDraft(kept, later, change).keptAfterConflict, undefined);
  }
});

test("a closed draft names the goal and the first field that needs attention", () => {
  const form = startingForm(set(), NOW);
  const closed = (change: Partial<Form>) => closedDraftLine({ ...form, ...change }, set(), NOW);
  assert.equal(closed({ target: "1600" }), "Unsaved draft: Mine 1,600 diamond ore blocks. Resume to finish or discard it.");
  for (const target of ["", "0", "1e3", "many", "1000001"]) {
    assert.equal(closed({ target, endDate: "" }), "Unsaved draft: Diamond ore mined. Resume to fix Target.");
  }
  assert.match(closed({ endDate: "2026-12-18" }), /Mine 200 diamond ore blocks.*Resume to fix Last day/);
  assert.match(closed({ leaderboard: null }), /Resume to choose what Members see/);
});

test("a draft names the available action and never points to a blocked save", () => {
  assert.equal(unsavedLine(saveLabel(set(), { counter: "diamond_ore" })), "Unsaved changes. Choose “Save goal” before leaving this page.");
  assert.equal(unsavedLine(saveLabel(set(), { counter: "logs" })), "Unsaved changes. Choose “Start new goal” before leaving this page.");
  assert.match(unsavedLine(saveLabel(null, { counter: "logs" })), /“Start new goal”/);
  assert.equal(unsavedLine(null), "Unsaved changes.");
});

test("the admin's summary names the goal and says nothing a player did", () => {
  assert.equal(goalDetails(set()), "Ends Sat, Jan 2. Family total, usernames and scores. Counting from Sat, Dec 19.");
  assert.match(goalDetails(set({ ended: true, leaderboard: false })), /^Ended Sat, Jan 2\. Family total only\./);
});

test("the progress type has no player data beyond what the board shows", () => {
  const p: Progress = { kind: "unavailable" };
  assert.deepEqual(Object.keys(p), ["kind"]);
});

test("an open page drops names at Boise midnight and waits for the final stop reading", () => {
  const active = shown(1);
  const end = Date.parse(goal.ends_at);
  assert.equal(expireGoal(active, end - 1), active);
  const expired = expireGoal(active, end);
  assert.ok(expired.kind === "goal" && expired.goal.ended);
  assert.deepEqual(expired.progress, { kind: "unavailable" });
  assert.equal(JSON.stringify(expired).includes("AlexTest"), false);
  const final = parsed(answer(ok(), { ended: true }));
  assert.ok(final && final.kind === "goal" && final.progress.kind === "ok");
  assert.equal(expireGoal(final, end + 1), final);
  assert.equal(final.progress.rows, null);
  assert.equal(leftLine(12, 200, true), "188 short of the goal");
  assert.equal(leftLine(200, 200, true), "Goal reached!");
});

test("an open admin draft stops promising to keep progress at the end of the Boise day", () => {
  const settings = set();
  const draft = { ...startingForm(settings, NOW), endDate: "2027-01-15", target: "300" };
  const midnight = Date.parse(settings.endsAt);
  const before = goalAt(settings, midnight - 1);
  assert.equal(before, settings);
  assert.equal(saveLabel(before, draft), "Save goal");
  assert.match(restartLine(before, draft, "Survival"), /keep your progress/);
  const ended = goalAt(settings, midnight);
  assert.ok(ended?.ended);
  assert.equal(saveLabel(ended, draft), "Start new goal");
  assert.match(restartLine(ended, draft, "Survival"), /ended.*starts a new goal at zero/);
  assert.equal(goalAt(ended, midnight - 1), ended);
  assert.equal(goalAt(null, midnight), null);
  assert.equal(check(draft, ended, new Date(midnight)).ok, true);
});

const placed = { ...goal, counter: "blocks_placed", target: 300 };

test("Blocks placed is offered in Creative alone, with the original five kept in every World", () => {
  const five = ["diamond_ore", "logs", "mob_kills", "crafted", "ender_dragon"];
  assert.deepEqual(countersFor("survival").map((c) => c.id), five);
  assert.deepEqual(countersFor("adventure").map((c) => c.id), five);
  assert.deepEqual(countersFor("creative-two").map((c) => c.id), five);
  assert.deepEqual(countersFor("creative").map((c) => c.id), [...five, "blocks_placed"]);
  assert.deepEqual(
    countersFor("creative").map((c) => c.label),
    ["Diamond ore mined", "Logs mined", "Mobs defeated", "Items crafted", "Ender Dragons defeated", "Blocks placed"],
  );
});

test("Blocks placed says it counts hand placements, not commands", () => {
  assert.equal(counterNote("blocks_placed"), "Only blocks placed by hand count. Commands don’t count.");
  assert.equal(counterNote("crafted"), undefined);
});

test("a new Blocks placed goal says what a missing count does and how to record one", () => {
  const blocks = { counter: "blocks_placed" } as const;
  const replacing = lastStopLine(set({ counter: "crafted" }), blocks) ?? "";
  assert.match(replacing, /Ledger’s count from Creative’s last stop/);
  assert.match(replacing, /If it’s missing, the saved goal stays in place\./);
  assert.match(replacing, /Start Creative with Ledger on, let it stop, then try again\.$/);
  assert.match(lastStopLine(null, blocks) ?? "", /If it’s missing, the goal won’t start\./);
  assert.ok(lastStopLine(set({ ...blocks, ended: true }), blocks));
  assert.equal(lastStopLine(set(blocks), blocks), null);
  assert.equal(lastStopLine(null, { counter: "crafted" }), null);
});

test("Ledger's setting is said for Creative's next start, and never as proof of a count", () => {
  assert.match(ledgerLine.on, /^Ledger is on for Creative’s next start\./);
  assert.match(ledgerLine.off, /^Ledger is off for Creative’s next start\./);
  assert.equal(ledgerLine.switching, "Ledger is being switched for Creative’s next start.");
  assert.equal(ledgerLine.unknown, "We can’t tell whether Ledger is on for Creative’s next start.");
  for (const line of Object.values(ledgerLine)) assert.doesNotMatch(line, /can(’t|not)? start|ready|must/i);
});

test("a Blocks placed goal reads and is worded like the others, and only in Creative", () => {
  const read = parseGoalAnswer({ world: "creative", goal: placed, progress: ok() }, "creative");
  assert.ok(read && read.kind === "goal" && read.progress.kind === "ok");
  assert.equal(read.goal.counter, "blocks_placed");
  assert.equal(parseSettings({ world: "creative", revision: 2, goal: placed }, "creative")?.goal?.counter, "blocks_placed");
  assert.equal(goalTitle("blocks_placed", 300), "Place 300 blocks");
  assert.equal(goalTitle("blocks_placed", 1), "Place 1 block");
  assert.equal(unitLine("blocks_placed"), "Blocks placed since this goal began");
  assert.equal(goalDetails(read.goal), "Ends Sat, Jan 2. Family total, usernames and scores. Counting from Sat, Dec 19.");
  for (const world of ["survival", "adventure", "creative-two"]) {
    assert.equal(parseGoalAnswer({ world, goal: placed, progress: ok() }, world), null, world);
    assert.equal(parseSettings({ world, revision: 2, goal: placed }, world), null, world);
  }
  assert.equal(parseSettings({ world: "creative", revision: 2, goal: { ...placed, counter: "placed" } }, "creative"), null);
});

test("choosing Blocks placed in a World with a running goal starts a new one and asks first", () => {
  const running = parseSettings({ world: "creative", revision: 1, goal: { ...goal, counter: "crafted", target: 300 } }, "creative")!.goal!;
  const form = { ...startingForm(running), counter: "blocks_placed" as const };
  assert.equal(restarts(running, form), true);
  assert.equal(saveLabel(running, form), "Start new goal");
  assert.equal(restartLine(running, form, "Creative"), "Changing the activity starts a new goal at zero, counting from the last time Creative stopped.");
  assert.deepEqual(check(form, running, new Date("2026-12-20T20:00:00Z")), { ok: true, target: 300, leaderboard: true });
  const mine = parseSettings({ world: "creative", revision: 1, goal: placed }, "creative")!.goal!;
  assert.equal(restarts(mine, { counter: "blocks_placed" }), false);
});
