import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runnerImport } from "vite";
import { afterFailure, failuresLine, NO_FAILURES, retryFailed, sharedRead, type RetryResult } from "./failedReads.ts";

type Update = Parameters<typeof afterFailure>[1];
type Failure = Extract<Update, { type: "failed" }>;
const after = (...events: Update[]) => events.reduce(afterFailure, NO_FAILURES);
const failed = (id: string, source: Failure["read"]["source"], retry = async (): Promise<RetryResult> => "failed", busy = false): Failure =>
  ({ type: "failed", id, read: { source, retry, busy } });
const settled = (id: string): Update => ({ type: "settled", id });
const mods = failed("m", "mods");
const operators = failed("o", "worlds");

test("asking again joins the read on its way, until that one is dropped", async () => {
  const sent: ((answer: string) => void)[] = [];
  const read = () => new Promise<string>((answer) => sent.push(answer));
  let checking = false;
  const { start, drop } = sharedRead<string>((on) => (checking = on));
  const first = start(read);
  assert.equal(start(read), first);
  assert.deepEqual([sent.length, checking], [1, true]);

  drop();
  assert.equal(checking, false);
  const second = start(read);
  assert.deepEqual([sent.length, checking], [2, true]);
  // The dropped read's answer doesn't end the one that took its place.
  sent[0]("before the sign-out");
  assert.equal(await first, "before the sign-out");
  assert.equal(start(read), second);
  assert.deepEqual([sent.length, checking], [2, true]);

  sent[1]("signed in again");
  assert.equal(await second, "signed in again");
  assert.equal(checking, false);
  void start(read);
  assert.equal(sent.length, 3);
});

test("offer a shared Retry for two failed reads and keep it until the remaining one recovers", () => {
  assert.equal(after(mods).offered, false);
  assert.equal(after(mods, operators).offered, true);
  assert.equal(after(mods, operators, settled("m")).offered, true);
  const done = after(mods, operators, settled("m"), settled("o"));
  assert.equal(done.offered, false);
  assert.equal(failuresLine(done), "");
});

test("name each affected section once even when the same read finds worlds for two other sections", () => {
  const state = after(failed("b", "backups"), operators, mods);
  assert.equal(failuresLine(state), "We couldn’t load everything in Mods, Goals, Operators and Backups.");
});

test("show what loaded and what still needs a retry, then clear the result on individual recovery", () => {
  const state = after(mods, operators, { type: "checking" }, settled("m"), failed("o", "operators"), { type: "checked", loaded: after(mods).reads });
  assert.equal(failuresLine(state), "Mods loaded. We still can’t load everything in Operators.");
  assert.equal(state.offered, true);
  assert.equal(failuresLine(afterFailure(state, settled("o"))), "");
});

test("the focused Retry stays while answers arrive, then the result lasts until a new failure or return", () => {
  const state = after(mods, operators, { type: "checking" }, settled("m"), settled("o"));
  assert.equal(state.offered, true);
  const done = afterFailure(state, { type: "checked", loaded: after(mods, operators).reads });
  assert.equal(done.offered, false);
  assert.equal(failuresLine(done), "Mods and Operators loaded.");
  assert.equal(failuresLine(afterFailure(done, { type: "clear" })), "");
  assert.equal(afterFailure(done, mods).loaded, null);
});

test("late settlement of the same reads leaves the outcome available for focus", () => {
  const state = after(mods, operators, { type: "checking" }, { type: "checked", loaded: after(mods, operators).reads }, settled("m"), settled("o"));
  assert.equal(failuresLine(state), "Mods and Operators loaded.");
});

test("Operators may stop supplying world names before the shared read finishes", () => {
  const original = after(mods, operators);
  const listed = failed("o", "operators", operators.read.retry);
  const state = after(mods, operators, { type: "checking" }, settled("m"), listed, { type: "checked", loaded: original.reads }, settled("o"));
  assert.equal(failuresLine(state), "Mods and Operators loaded.");
});

test("a later failure survives a previous batch finishing", () => {
  const state = after(mods, operators, { type: "checking" }, settled("m"), failed("m", "mods"), settled("o"), {
    type: "checked",
    loaded: after(mods, operators).reads,
  });
  assert.ok(state.reads.has("m"));
  assert.equal(failuresLine(state), "Operators loaded. We still can’t load everything in Mods.");
});

test("two failed goals count separately and one successful read cannot clear both", async () => {
  const survival = failed("s", "goals", async () => "loaded");
  const creative = failed("c", "goals");
  const state = after(survival, creative, { type: "checking" });
  assert.equal(state.offered, true);
  const loaded = await retryFailed(state.reads);
  const result = afterFailure(afterFailure(state, settled("s")), { type: "checked", loaded });
  assert.equal(failuresLine(result), "Checked just now. We still can’t load everything in Goals.");
});

test("each eligible failure gets one read and a closed list or pending change gets none", async () => {
  const sent: string[] = [];
  const read = (id: string) => async (): Promise<RetryResult> => {
    sent.push(id);
    return "loaded";
  };
  const state = after(
    failed("m", "mods", read("mods")),
    failed("b", "backups", read("backups")),
    failed("p", "players", read("players"), true),
    failed("o", "worlds", read("operators")),
    settled("b"),
  );
  assert.deepEqual([...(await retryFailed(state.reads)).keys()], ["m", "o"]);
  assert.deepEqual(sent, ["mods", "operators"]);
});

test("Goals distinguishes unreadable, old and empty lists and links to the shared action", async () => {
  const [{ module: { AdminGoals } }, { module: { RetryNotice, WorldsUnread } }] = await Promise.all([
    runnerImport(import.meta.dirname + "/AdminGoals.tsx"),
    runnerImport(import.meta.dirname + "/FailedSections.tsx"),
  ]);
  const goals = (found: string) => renderToStaticMarkup(createElement(AdminGoals, { worlds: [], found, ledger: { nextStart: "unknown" } }));
  assert.match(goals("empty"), /No worlds are listed yet\./);
  assert.match(goals("was-empty"), /when we last checked/);
  assert.match(goals("stale"), /may be out of date/);
  assert.doesNotMatch(goals("unavailable"), /No worlds|listed no worlds/);
  const [, target] = /We can’t load the worlds right now\.<a[^>]*href="#([^"]+)"/.exec(goals("unavailable"))!;
  const notice = renderToStaticMarkup(createElement(RetryNotice, { failures: after(mods, operators) }));
  assert.match(notice, new RegExp(`<button id="${target}"[^>]*>Retry failed sections</button>`));
  for (const found of ["unavailable", "was-empty"]) {
    const backups = renderToStaticMarkup(createElement(WorldsUnread, { section: "backups", found }));
    assert.match(backups, new RegExp(`href="#${target}"[^>]*>Go to Retry failed sections</a>`));
    assert.ok(goals(found).includes(backups), `Goals and Backups say the same when the list is ${found}`);
  }
  for (const found of ["loading", "listed", "stale", "empty"]) {
    assert.equal(renderToStaticMarkup(createElement(WorldsUnread, { section: "backups", found })), "");
  }
});

test("each local Retry shows the list it reads, before and during the check", async () => {
  const { module: { RetryButton } } = await runnerImport(import.meta.dirname + "/FailedSections.tsx");
  const button = (checking: boolean) => renderToStaticMarkup(createElement(RetryButton, { what: "Survival’s backups", checking }));
  assert.match(button(false), /^<button[^>]*>Retry Survival’s backups<\/button>$/);
  assert.match(button(true), /^<button[^>]*aria-disabled="true"[^>]*>Checking Survival’s backups…<\/button>$/);
});
