import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runnerImport } from "vite";
import {
  address,
  afterAnswer,
  announcement,
  askingMessage,
  availability,
  BARE_TABLE,
  canTellFoundry,
  caveat,
  control,
  describe,
  EMPTY,
  forget,
  hostTimes,
  idleStopTime,
  joinLink,
  keepOnFailedMessage,
  keptOnMessage,
  key,
  noGameOpen,
  noLink,
  openIsPrimary,
  pageTitle,
  parseStatus,
  playerPicture,
  pollDelay,
  readAnswer,
  readChange,
  rechecked,
  refusalNotice,
  refusalSaid,
  sceneMoves,
  segments,
  STALE_MS,
  stopQuestion,
  take,
  unsureMessage,
  when,
  type Availability,
  type Picture,
  type Refusal,
  type Request,
  type Scene,
} from "./logic.ts";

const JOIN = "https://foundry.example.net:30000/join";
const T0 = Date.parse("2026-10-14T01:00:00Z");
const clock = (at: number) => when(at, T0, "en-US", "UTC");

test("parseStatus keeps the state, the join link, when it was checked, when the host came on and the agent's state", () => {
  assert.deepEqual(
    parseStatus({
      state: "ready",
      join_url: JOIN,
      started_at: "2026-10-14T00:50:00Z",
      checked_at: "2026-10-14T01:00:00Z",
      checks: { host: "running", agent: "online", foundry: "responding" },
    }),
    { state: "ready", joinUrl: JOIN, checkedAt: T0, startedAt: T0 - 10 * 60_000, agent: "online" },
  );
  assert.deepEqual(parseStatus({ state: "stopping" }), { state: "stopping" });
});

test("parseStatus accepts only safe non-negative integer counts from checks.users", () => {
  for (const users of [0, 2, Number.MAX_SAFE_INTEGER]) {
    assert.deepEqual(parseStatus({ state: "ready", checks: { users } }), { state: "ready", users });
  }
  for (const users of [-1, -0, 1.5, Number.MAX_SAFE_INTEGER + 1, "2", null, NaN, Infinity, true, false, {}, [2]]) {
    assert.deepEqual(parseStatus({ state: "ready", checks: { users } }), { state: "ready" });
  }
  assert.deepEqual(parseStatus({ state: "ready", users: 2, checks: {} }), { state: "ready" });
});

test("parseStatus keeps each host time only when it is a valid RFC 3339 time", () => {
  const started_at = "2026-10-14T00:50:00Z";
  const idle_stop_at = "2026-10-14T01:40:00Z";
  const startedAt = Date.UTC(2026, 9, 14, 0, 50);
  const idleStopAt = Date.UTC(2026, 9, 14, 1, 40);
  const ready = { state: "ready" };
  assert.deepEqual(parseStatus({ ...ready, started_at, idle_stop_at }), { ...ready, startedAt, idleStopAt });
  assert.deepEqual(parseStatus({ ...ready, started_at }), { ...ready, startedAt });
  assert.deepEqual(parseStatus({ ...ready, idle_stop_at }), { ...ready, idleStopAt });
  assert.deepEqual(parseStatus(ready), ready);
  for (const bad of [
    null, 42, "", "soon", "2026-10-14", "2026-10-14T01:40:00", "2026-10-14 01:40:00Z", "2026-02-30T01:40:00Z",
    "Wed, 14 Oct 2026 01:40:00 GMT",
  ]) {
    assert.deepEqual(parseStatus({ ...ready, started_at: bad, idle_stop_at }), { ...ready, idleStopAt }, String(bad));
    assert.deepEqual(parseStatus({ ...ready, started_at, idle_stop_at: bad }), { ...ready, startedAt }, String(bad));
  }
});

test("parseStatus drops an idle stop from before the host started", () => {
  const started_at = "2026-10-14T00:50:00Z";
  const startedAt = Date.parse(started_at);
  assert.deepEqual(parseStatus({ state: "ready", started_at, idle_stop_at: "2026-10-14T00:49:59Z" }), { state: "ready", startedAt });
  assert.equal(parseStatus({ state: "ready", started_at, idle_stop_at: started_at })?.idleStopAt, startedAt);
});

test("parseStatus refuses an answer without a known state", () => {
  assert.equal(parseStatus({ state: "running", join_url: JOIN }), null);
  assert.equal(parseStatus({ state: "maintenance" }), null);
  assert.equal(parseStatus(null), null);
  assert.equal(parseStatus("ready"), null);
});

test("only an https web address can stand behind Open Foundry", () => {
  assert.equal(joinLink(JOIN), JOIN);
  assert.equal(joinLink(` ${JOIN} `), JOIN);
  assert.equal(joinLink("http://foundry.example.net/join"), undefined);
  assert.equal(joinLink("javascript:alert(1)"), undefined);
  assert.equal(joinLink("https://player:secret@foundry.example.net/join"), undefined);
  assert.equal(joinLink("foundry.example.net/join"), undefined);
  assert.equal(joinLink(""), undefined);
  assert.equal(joinLink(42), undefined);
  assert.equal(parseStatus({ state: "ready", join_url: "javascript:alert(1)" })?.joinUrl, undefined);
});

test("an unreadable checked_at is left out rather than guessed", () => {
  assert.equal(parseStatus({ state: "ready", checked_at: "yesterday" })?.checkedAt, undefined);
});

test("readAnswer tells access failures apart from Foundry's status", () => {
  assert.deepEqual(readAnswer(401, { code: "signed_out" }), { kind: "signed-out" });
  assert.deepEqual(readAnswer(403, { code: "no_access" }), { kind: "denied" });
  assert.deepEqual(readAnswer(403, { code: "no_access" }, true), { kind: "admin-lost" });
  assert.deepEqual(readAnswer(401, { code: "signed_out" }, true), { kind: "signed-out" });
  assert.deepEqual(readAnswer(500, { code: "no_access" }, true), { kind: "unavailable" });
  assert.deepEqual(readAnswer(503, { code: "access_unavailable" }), { kind: "access-failed" });
  assert.deepEqual(readAnswer(503, { code: "not_configured" }), { kind: "not-configured" });
  assert.deepEqual(readAnswer(404, { code: "no_server" }), { kind: "no-server" });
  assert.deepEqual(readAnswer(200, { state: "stopped", join_url: JOIN }), {
    kind: "status",
    status: { state: "stopped", joinUrl: JOIN },
  });
});

test("a failed status check still carries the configured join link", () => {
  assert.deepEqual(readAnswer(503, { code: "tool_unavailable", message: "…", join_url: JOIN }), {
    kind: "unavailable",
    joinUrl: JOIN,
  });
  assert.deepEqual(readAnswer(503, { code: "tool_unavailable" }), { kind: "unavailable" });
});

test("anything the page can't read is an unavailable status, never an access answer", () => {
  assert.deepEqual(readAnswer(200, { state: "running" }), { kind: "unavailable" });
  assert.deepEqual(readAnswer(404, null), { kind: "unavailable" });
  assert.deepEqual(readAnswer(404, { code: "gone" }), { kind: "unavailable" });
  assert.deepEqual(readAnswer(502, { code: "no_server" }), { kind: "unavailable" });
  assert.deepEqual(readAnswer(500, { code: "no_access", join_url: JOIN }), { kind: "denied" });
  assert.deepEqual(readAnswer(503, { code: "tool_unavailable", join_url: "ftp://x/join" }), { kind: "unavailable" });
});

const status = (state: string, extra: object = {}) =>
  readAnswer(200, { state, join_url: JOIN, checked_at: "2026-10-14T00:59:58Z", ...extra });

const confirmed = (state: "stopped" | "starting" | "ready" | "stopping" | "unresponsive" | "gone", extra = {}): Availability => ({
  kind: "confirmed",
  reading: { state, checkedAt: T0, receivedAt: T0, ...extra },
});

function seen(...answers: [ReturnType<typeof readAnswer>, number][]): Picture | null {
  let p: Picture | null = EMPTY;
  for (const [a, at] of answers) p = take(p ?? EMPTY, a, at);
  return p;
}

test("a confirmed state shows the backend's own time", () => {
  const p = seen([status("ready"), T0])!;
  const a = availability(p, T0)!;
  assert.equal(a.kind, "confirmed");
  const d = describe(a, true, clock);
  assert.equal(d.label, "Foundry is responding");
  assert.equal(d.mark, "on");
  assert.equal(d.when, "Checked at 12:59 AM");
  assert.equal(d.at, Date.parse("2026-10-14T00:59:58Z"));
});

test("a confirmed no-world reading changes the card, announcement and sharing, even with a saved link", () => {
  const ready = seen([status("ready"), T0])!;
  const before = availability(ready, T0)!;
  const setup = take(ready, status("ready", { checks: { no_world: true } }), T0 + 1)!;
  const during = availability(setup, T0 + 1)!;
  const d = describe(during, true, clock);
  assert.equal(d.label, "Foundry is on. No game is open");
  assert.equal(d.mark, "on");
  assert.equal(noGameOpen(during), true);
  assert.equal(canTellFoundry(during), false);
  assert.equal(openIsPrimary(during), false);
  assert.equal(pageTitle(during), "No game open · Foundry · The Lobby");
  assert.equal(announcement(before, during), "Foundry is on. No game is open.");
  assert.equal(announcement(during, during), "");

  for (const checks of [{ world: "test-world" }, {}, { no_world: false }, { no_world: "true" }, { NO_WORLD: true }]) {
    const next = take(setup, status("ready", { checks }), T0 + 2)!;
    const after = availability(next, T0 + 2)!;
    assert.equal(announcement(during, after), "Foundry is responding.");
    assert.equal(noGameOpen(after), false);
    assert.equal(canTellFoundry(after), true);
    assert.equal(openIsPrimary(after), true);
    assert.equal(next.link, JOIN);
  }
  const stopping = availability(take(setup, status("stopping", { checks: { no_world: true } }), T0 + 2)!, T0 + 2)!;
  assert.equal(describe(stopping, true, clock).label, "Foundry is shutting down");
});

test("a stale no-world reading leaves the fallback link available without sharing", () => {
  const setup = seen([status("ready", { checks: { no_world: true } }), T0])!;
  const failed = take(setup, { kind: "unavailable" }, T0 + 1)!;
  const unknown = take(setup, status("unknown"), T0 + 1)!;
  for (const p of [setup, failed, unknown]) {
    const stale = availability(p, T0 + STALE_MS + 1)!;
    assert.equal(stale.kind, "stale");
    assert.equal(p.link, JOIN);
    assert.equal(noGameOpen(stale), false);
    assert.equal(openIsPrimary(stale), true);
    assert.equal(canTellFoundry(stale), false);
    assert.equal(describe(stale, true, clock).stale, true);
  }
});

test("a responding join page alone makes no claim that a game is open", () => {
  const d = describe(availability(seen([status("ready"), T0])!, T0)!, true, clock);
  assert.match(d.message, /Whether a game is open yet/);
  const claim = /\bready\b|opens? a game|game is open\b(?! yet)|world is/i;
  for (const state of ["ready", "stopped", "starting", "stopping", "unresponsive"]) {
    const confirmed = availability(seen([status(state), T0])!, T0)!;
    const stale = availability(seen([status(state), T0], [readAnswer(503, {}), T0])!, T0)!;
    for (const a of [confirmed, stale]) {
      for (const admin of [false, true]) {
        const s = describe(a, true, clock, admin);
        assert.doesNotMatch(`${s.label} ${s.message} ${caveat(a)} ${announcement(null, a, admin)}`, claim, state);
      }
    }
  }
});

test("stopped, starting and shutting down are confirmed states that aren't responding", () => {
  for (const [state, label, mark] of [
    ["stopped", "Foundry is stopped", "off"],
    ["starting", "Foundry is starting", "busy"],
    ["stopping", "Foundry is shutting down", "busy"],
  ] as const) {
    const a = availability(seen([status(state), T0])!, T0)!;
    assert.equal(a.kind, "confirmed");
    const d = describe(a, true, clock);
    assert.equal(d.label, label);
    assert.equal(d.mark, mark);
    assert.equal(openIsPrimary(a), false, state);
    assert.notEqual(caveat(a), "", state);
  }
});

test("not answering and no server are their own confirmed states", () => {
  const unresponsive = availability(seen([status("unresponsive"), T0])!, T0)!;
  assert.equal(describe(unresponsive, true, clock).label, "Foundry isn’t answering");
  const gone = availability(seen([readAnswer(404, { code: "no_server" }), T0])!, T0)!;
  assert.deepEqual(gone, { kind: "confirmed", reading: { state: "gone", checkedAt: T0, receivedAt: T0 } });
  assert.equal(describe(gone, false, clock).label, "Foundry has no server right now");
});

test("a failed check after a confirmed one keeps it, labelled as the last check", () => {
  const p = seen([status("ready"), T0 - 60_000], [readAnswer(503, { code: "tool_unavailable" }), T0])!;
  const a = availability(p, T0)!;
  assert.deepEqual(a.kind, "stale");
  const d = describe(a, true, clock);
  // The last state, in the past tense, with its own mark drawn stale.
  assert.equal(d.label, "Foundry was responding");
  assert.equal(d.mark, "on");
  assert.equal(d.stale, true);
  assert.equal(d.when, "Last checked at 12:59 AM");
  assert.match(d.message, /^This may be out of date\. We couldn’t check again/);
  // The way in stays open, and stays the thing to press.
  assert.equal(p.link, JOIN);
  assert.equal(openIsPrimary(a), true);
});

test("the backend's unknown counts as a failed check, not a state", () => {
  const p = seen([status("stopped"), T0 - 60_000], [status("unknown"), T0])!;
  assert.equal(availability(p, T0)?.kind, "stale");
  assert.equal(p.last?.state, "stopped");
});

test("a confirmed state goes stale once nothing has confirmed it for a while", () => {
  const p = seen([status("ready"), T0])!;
  assert.equal(availability(p, T0 + STALE_MS)?.kind, "confirmed");
  const old = availability(p, T0 + STALE_MS + 1)!;
  assert.equal(old.kind, "stale");
  assert.match(describe(old, true, clock).message, /^This may be out of date\. .*more than five minutes ago/);
});

test("with nothing confirmed, a failed check is an unavailable status", () => {
  const tried = availability(seen([readAnswer(503, { code: "tool_unavailable", join_url: JOIN }), T0])!, T0)!;
  assert.deepEqual(tried, { kind: "unavailable", at: T0 });
  assert.equal(describe(tried, true, clock).when, "Tried at 1:00 AM");
  assert.match(describe(tried, true, clock).message, /still try opening it/);
  assert.match(describe(tried, false, clock).message, /checking again/);

  // The backend did look, and says when, but couldn't read the host. That
  // is still only a try: "Checked" beside "We can’t check" would say both.
  const checked = availability(seen([status("unknown"), T0])!, T0)!;
  assert.deepEqual(checked, { kind: "unavailable", at: Date.parse("2026-10-14T00:59:58Z") });
  assert.equal(describe(checked, true, clock).when, "Tried at 12:59 AM");
});

test("the join link is kept for the visit and comes back with a failure", () => {
  const fromStatus = seen([status("stopped"), T0], [readAnswer(503, { code: "tool_unavailable" }), T0 + 1])!;
  assert.equal(fromStatus.link, JOIN);
  const fromFailure = seen([readAnswer(503, { code: "tool_unavailable", join_url: JOIN }), T0])!;
  assert.equal(fromFailure.link, JOIN);
  const none = seen([readAnswer(503, { code: "tool_unavailable" }), T0])!;
  assert.equal(none.link, null);
});

test("an access answer clears everything about Foundry", () => {
  for (const a of [
    readAnswer(401, { code: "signed_out" }),
    readAnswer(403, { code: "no_access" }),
    readAnswer(503, { code: "access_unavailable" }),
    readAnswer(503, { code: "not_configured" }),
  ]) {
    assert.equal(take(seen([status("ready"), T0])!, a, T0 + 1), null);
  }
});

test("only a failed access check keeps what the visit learned, for after Retry", () => {
  const known = seen([status("ready"), T0])!;
  for (const code of ["signed_out", "no_access", "not_configured"]) {
    assert.equal(forget(known, readAnswer(code === "signed_out" ? 401 : 403, { code })), EMPTY, code);
  }
  const kept = forget(known, readAnswer(503, { code: "access_unavailable" }));
  assert.equal(kept, known);
  // Retry gets past the access check, but the status check fails: the last
  // state and the link are still there.
  const after = take(kept, readAnswer(502, null), T0 + 1)!;
  assert.equal(availability(after, T0 + 1)?.kind, "stale");
  assert.equal(after.link, JOIN);
});

test("nothing is shown before the first answer about Foundry", () => {
  assert.equal(availability(EMPTY, T0), null);
  assert.equal(pageTitle(null), "Foundry · The Lobby");
});

test("without a link, Join in Foundry says why", () => {
  const gone = availability(seen([readAnswer(404, { code: "no_server" }), T0])!, T0)!;
  assert.match(noLink(gone), /no Foundry server/);
  const link = "We don’t have Foundry’s link yet. Check again in a moment.";
  assert.equal(noLink({ kind: "unavailable", at: T0 }), link);
  assert.equal(noLink({ kind: "stale", last: confirmed("stopped").reading, cause: "failed" }), link);
});

test("only a current check that Foundry is responding lets players announce the table", () => {
  assert.equal(canTellFoundry(null), false);
  assert.equal(canTellFoundry(confirmed("ready")), true);
  for (const state of ["stopped", "starting", "stopping", "unresponsive", "gone"] as const) {
    assert.equal(canTellFoundry(confirmed(state)), false, state);
  }
  for (const cause of ["failed", "old"] as const) {
    const last = { state: "ready", checkedAt: T0, receivedAt: T0 } as const;
    assert.equal(canTellFoundry({ kind: "stale", cause, last }), false, cause);
  }
  assert.equal(canTellFoundry({ kind: "unavailable", at: T0 }), false);
});

test("Open Foundry is the thing to press when responding or unconfirmed", () => {
  const ready = availability(seen([status("ready"), T0])!, T0)!;
  assert.equal(openIsPrimary(ready), true);
  assert.equal(caveat(ready), "");
  const unavailable: Availability = { kind: "unavailable", at: T0 };
  assert.equal(openIsPrimary(unavailable), true);
  assert.match(caveat(unavailable), /may not open/);
});

test("Open Foundry stays quiet on a stale state unless Foundry was last seen responding", () => {
  const failed = (answer: ReturnType<typeof readAnswer>) =>
    availability(seen([answer, T0 - 60_000], [readAnswer(503, { code: "tool_unavailable", join_url: JOIN }), T0])!, T0)!;
  const aged = (answer: ReturnType<typeof readAnswer>) => availability(seen([answer, T0])!, T0 + STALE_MS + 1)!;
  for (const [name, answer] of [
    ["stopped", status("stopped")],
    ["starting", status("starting")],
    ["stopping", status("stopping")],
    ["unresponsive", status("unresponsive")],
    ["no server", readAnswer(404, { code: "no_server" })],
  ] as const) {
    for (const [cause, a] of [
      ["failed", failed(answer)],
      ["aged", aged(answer)],
    ] as const) {
      assert.equal(a.kind, "stale", `${name}, ${cause}`);
      assert.equal(openIsPrimary(a), false, `${name}, ${cause}`);
    }
  }
  assert.equal(openIsPrimary(failed(status("ready"))), true);
  assert.equal(openIsPrimary(aged(status("ready"))), true);
});

test("the page speaks only when what it shows changes", () => {
  const ready = availability(seen([status("ready"), T0])!, T0)!;
  const stopped = availability(seen([status("stopped"), T0])!, T0)!;
  assert.equal(announcement(null, ready), "Foundry is responding.");
  assert.equal(announcement(ready, ready), "");
  assert.equal(announcement(ready, stopped), "Foundry is stopped.");
  const stale = availability(seen([status("ready"), T0], [readAnswer(503, {}), T0])!, T0)!;
  assert.match(announcement(ready, stale), /couldn’t check Foundry again/);
  // A state that had already aged, then a failed check: the card changes, so
  // the page says so.
  const later = T0 + STALE_MS + 1;
  const aged = availability(seen([status("ready"), T0])!, later)!;
  const failed = availability(seen([status("ready"), T0], [readAnswer(503, {}), later])!, later)!;
  assert.match(announcement(aged, failed), /couldn’t check Foundry again/);
  assert.equal(rechecked(ready), "The status hasn’t changed.");
  assert.equal(rechecked(stale), "Still no answer.");
});

test("a state that aged unseen is said as out of date, and the next answer as itself", () => {
  const p = seen([status("ready"), T0])!;
  const before = availability(p, T0);
  const back = T0 + STALE_MS + 60_000;
  const aged = availability(p, back);
  assert.equal(announcement(before, aged), "Foundry’s status may be out of date.");
  const fresh = availability(take(p, status("ready"), back + 500)!, back + 500);
  assert.equal(announcement(aged, fresh), "Foundry is responding.");
  // Measured against what was said before the state aged, the same state says
  // nothing. So the page has to record the aged state before the next answer
  // lands (Foundry.tsx's age, on coming back to the tab), or both changes go
  // unsaid. That wiring isn't covered here.
  assert.equal(announcement(before, fresh), "");
});

test("a re-confirmed state keeps its key whatever its join link, so Check again says only that the status held", () => {
  const moved = "https://play.example.org/join";
  const before = seen([status("ready"), T0])!;
  const after = take(before, status("ready", { join_url: moved }), T0 + 5_000)!;
  // Open Foundry now opens the new link, but the status is the same.
  assert.equal(after.link, moved);
  const a = availability(after, T0 + 5_000);
  assert.equal(key(a), key(availability(before, T0)));
  assert.equal(rechecked(a), "The status hasn’t changed.");
});

test("the page asks often only while Foundry is on its way up or down", () => {
  assert.equal(pollDelay(availability(seen([status("starting"), T0])!, T0)!), 10_000);
  assert.equal(pollDelay(availability(seen([status("stopping"), T0])!, T0)!), 10_000);
  assert.equal(pollDelay(availability(seen([status("ready"), T0])!, T0)!), 60_000);
  assert.equal(pollDelay({ kind: "unavailable", at: T0 }), 60_000);
});

test("the tab's title leads with the state", () => {
  assert.equal(pageTitle(availability(seen([status("ready"), T0])!, T0)), "Responding · Foundry · The Lobby");
  assert.equal(pageTitle({ kind: "unavailable", at: T0 }), "Can’t check · Foundry · The Lobby");
});

test("when names the day once it isn't today", () => {
  assert.equal(when(T0, T0, "en-US", "UTC"), "at 1:00 AM");
  assert.equal(when(T0 - 24 * 60 * 60_000, T0, "en-US", "UTC"), "on Tuesday at 1:00 AM");
  assert.equal(when(T0 - 10 * 24 * 60 * 60_000, T0, "en-US", "UTC"), "on Oct 4 at 1:00 AM");
});

test("the address shows the host and port, wrapping only between its parts", () => {
  assert.equal(address(JOIN), "foundry.example.net:30000");
  assert.deepEqual(segments("foundry.example.net:30000"), ["foundry.", "example.", "net:", "30000"]);
  assert.equal(segments("a.b/c").join(""), "a.b/c");
});

// Starting and stopping.

test("only an admin keeps the count from the latest ready status, even after a failed stop", () => {
  const ready = status("ready", { checks: { users: 2 } });
  const admin = take(EMPTY, ready, T0, true)!;
  assert.equal(admin.last?.users, 2);
  assert.equal(take(EMPTY, ready, T0)!.last?.users, undefined);

  const failed = status("ready", { checks: { users: 0, stop: "failed" } });
  const retry = take(admin, failed, T0 + 1, true)!;
  assert.equal(retry.last?.stopFailed, true);
  assert.equal(retry.last?.users, 0);
  assert.equal(take(EMPTY, failed, T0)!.last?.users, undefined);
  assert.equal(take(admin, status("ready"), T0 + 1, true)!.last?.users, undefined);
  assert.equal(take(admin, { kind: "unavailable" }, T0 + 1, true)!.last?.users, undefined);
  for (const state of ["stopped", "starting", "stopping", "unresponsive", "unknown"]) {
    const next = take(admin, status(state, { checks: { users: 1 } }), T0 + 1, true)!;
    assert.equal(next.last?.users, undefined, state);
  }
  assert.equal(admin.last?.users, 2);
});

// 7:02 PM, and 11:40 PM the same evening, in Boise.
const STARTED = "2026-10-14T01:02:00Z";
const IDLE_STOP = "2026-10-14T05:40:00Z";
const EVENING = Date.parse("2026-10-14T04:50:00Z");
const times = (a: Availability, now = EVENING) => {
  const { onSince, stopsBy } = hostTimes(a, now, "en-US", "America/Boise");
  // Intl puts a narrow space before PM.
  return [onSince, stopsBy].map((line) => line?.text.replace(/\s/g, " "));
};
const onAdmin = (extra: object, state = "ready", at = EVENING) =>
  availability(take(EMPTY, status(state, extra), at, true)!, at)!;

test("only a ready status can name an open campaign", () => {
  const sixty = "🐉".repeat(60);
  for (const name of ["A", "The Test Campaign", sixty]) {
    assert.deepEqual(parseStatus({ state: "ready", checks: { campaign: `  ${name}  ` } }), { state: "ready", campaign: name });
  }
  for (const campaign of [
    "", "  ", null, 42, true, {}, ["One"], "a".repeat(61), sixty + "x",
    "One\nTwo", "One\t", "\rOne", "\u0000One", "One\u0085", "One\u2028Two", "One\u2029",
  ]) {
    assert.deepEqual(parseStatus({ state: "ready", checks: { campaign } }), { state: "ready" });
  }
  for (const state of ["stopped", "starting", "stopping", "unresponsive", "unknown"]) {
    assert.deepEqual(parseStatus({ state, checks: { campaign: "One" } }), { state });
  }
  assert.deepEqual(parseStatus({ state: "ready", campaign: "One", checks: { world: "test-world" } }), { state: "ready" });
  assert.deepEqual(parseStatus({ state: "ready", checks: { no_world: true, campaign: "One" } }), { state: "ready", noWorld: true });
});

test("the campaign changes only the player's joining advice and leaves admin details in place", () => {
  const extra = { started_at: STARTED, idle_stop_at: IDLE_STOP, checks: { campaign: "The Test Campaign", users: 0 } };
  const player = availability(seen([status("ready", extra), EVENING])!, EVENING)!;
  const admin = onAdmin(extra);
  for (const [view, isAdmin] of [[player, false], [admin, true]] as const) {
    const d = describe(view, true, clock, isAdmin);
    assert.equal(d.campaignLine, "Open now: The Test Campaign");
    assert.equal(d.label, "Foundry is responding");
    assert.equal(pageTitle(view, isAdmin), "Responding · Foundry · The Lobby");
    assert.equal(canTellFoundry(view), true);
  }
  assert.equal(describe(player, true, clock).message, "Its join page is answering. Foundry stops by itself after an hour with nobody in it.");
  assert.deepEqual(hostTimes(player, EVENING), {});
  assert.equal(describe(admin, true, clock, true).message, "Its join page is answering, so players can open it. Stop Foundry once everyone is done.");
  assert.deepEqual(times(admin), ["On since 7:02 PM", "Stops by itself around 11:40 PM if nobody joins"]);
  assert.equal(stopQuestion(admin), `Foundry reports nobody connected. ${question}`);
  assert.equal(hostTimes(admin, EVENING).connected, "Foundry reports nobody connected.");
});

test("a stale reading or a failed admin stop hides the campaign and keeps it out of announcements", () => {
  const picture = seen([status("ready", { checks: { campaign: "First" } }), T0])!;
  const fresh = availability(picture, T0)!;
  for (const stale of [
    availability(picture, T0 + STALE_MS + 1)!,
    availability(take(picture, readAnswer(503, {}), T0 + 1)!, T0 + 1)!,
    availability(take(picture, status("unknown"), T0 + 1)!, T0 + 1)!,
  ]) {
    for (const admin of [false, true]) {
      assert.equal(describe(stale, true, clock, admin).campaignLine, undefined);
      assert.doesNotMatch(announcement(fresh, stale, admin), /First|Open now/);
      assert.equal(announcement(stale, fresh, admin), "Foundry is responding. Open now: First.");
    }
  }
  const failed = onAdmin({ checks: { stop: "failed", campaign: "First" } });
  const again = onAdmin({ checks: { stop: "failed", campaign: "Second" } });
  assert.equal(describe(failed, true, clock, true).campaignLine, undefined);
  assert.equal(announcement(fresh, failed, true), "Foundry’s stop failed. Press Stop Foundry to try again.");
  assert.equal(announcement(failed, again, true), "");
  assert.equal(announcement(again, fresh, true), "Foundry is responding. Open now: First.");
});

test("the live region announces a new campaign once, even while Foundry stays up", () => {
  const plain = confirmed("ready");
  const first = confirmed("ready", { campaign: "First" });
  const second = confirmed("ready", { campaign: "Second!" });
  const recheck = onAdmin({ checks: { campaign: "Second!", users: 3 }, join_url: "https://other.example.test/join" });
  for (const admin of [false, true]) {
    assert.equal(announcement(null, first, admin), "Foundry is responding. Open now: First.");
    assert.equal(announcement(plain, first, admin), "Foundry is responding. Open now: First.");
    assert.equal(announcement(first, second, admin), "Foundry is responding. Open now: Second!");
    assert.equal(announcement(second, recheck, admin), "");
    assert.equal(announcement(second, plain, admin), "Foundry is responding.");
  }
  assert.notEqual(key(first), key(second));
  assert.equal(key(second), key(recheck));
});

test("setup keeps Stop, its question, the idle timer and the priority of a failed stop", () => {
  const extra = { started_at: STARTED, idle_stop_at: IDLE_STOP, checks: { no_world: true } };
  const admin = onAdmin(extra);
  assert.equal(describe(admin, true, clock, true).label, "Foundry is on. No game is open");
  assert.equal(announcement(null, admin, true), "Foundry is on. No game is open.");
  assert.equal(control(admin), "stop");
  assert.equal(stopQuestion(admin), stopQuestion(confirmed("ready")));
  assert.deepEqual(times(admin), times(onAdmin({ started_at: STARTED, idle_stop_at: IDLE_STOP })));
  const player = availability(seen([status("ready", extra), EVENING])!, EVENING)!;
  assert.deepEqual(hostTimes(player, EVENING), {});
  const failed = onAdmin({ checks: { no_world: true, stop: "failed" } });
  assert.equal(describe(failed, true, clock, true).label, "Foundry’s stop failed");
  assert.equal(control(failed), "stop");
});

test("an admin sees when the host came on and when it will stop by itself, each only when the backend does", () => {
  const since = "On since 7:02 PM";
  const stops = "Stops by itself around 11:40 PM if nobody joins";
  for (const state of ["ready", "unresponsive"]) {
    assert.deepEqual(times(onAdmin({ started_at: STARTED, idle_stop_at: IDLE_STOP }, state)), [since, stops], state);
    assert.deepEqual(times(onAdmin({ started_at: STARTED }, state)), [since, undefined], state);
    assert.deepEqual(times(onAdmin({ idle_stop_at: IDLE_STOP }, state)), [undefined, stops], state);
    assert.deepEqual(times(onAdmin({}, state)), [undefined, undefined], state);
  }
  for (const state of ["stopped", "starting", "stopping"]) {
    assert.deepEqual(times(onAdmin({ started_at: STARTED, idle_stop_at: IDLE_STOP }, state)), [undefined, undefined], state);
  }
});

test("On since names the day once it isn't today", () => {
  const a = onAdmin({ started_at: STARTED });
  assert.equal(times(a, EVENING + 24 * 60 * 60_000)[0], "On since Tuesday at 7:02 PM");
  assert.equal(times(a, EVENING + 10 * 24 * 60 * 60_000)[0], "On since Oct 13 at 7:02 PM");
});

test("On since counts days on the Member's calendar, not hours", () => {
  const a = onAdmin({ started_at: STARTED });
  assert.equal(times(a, Date.parse("2026-10-14T06:01:00Z"))[0], "On since Tuesday at 7:02 PM");
  assert.equal(times(a, Date.parse("2026-10-20T05:59:00Z"))[0], "On since Tuesday at 7:02 PM");
  assert.equal(times(a, Date.parse("2026-10-20T06:01:00Z"))[0], "On since Oct 13 at 7:02 PM");
});

test("the idle stop rounds up to five minutes, past midnight too", () => {
  const stops = (idle_stop_at: string) => times(onAdmin({ idle_stop_at }))[1];
  assert.match(stops("2026-10-14T05:40:01Z")!, /around 11:45 PM if/);
  assert.match(stops("2026-10-14T05:44:59Z")!, /around 11:45 PM if/);
  assert.match(stops("2026-10-14T05:57:00Z")!, /around 12:00 AM if/);
  assert.match(stops("2026-10-14T06:03:00Z")!, /around 12:05 AM if/);
});

test("an idle stop whose time has passed is not promised, whether it came late or passed on screen", () => {
  const at = Date.parse(IDLE_STOP);
  const a = onAdmin({ started_at: STARTED, idle_stop_at: IDLE_STOP });
  assert.notEqual(times(a, at - 1)[1], undefined);
  assert.deepEqual(times(a, at), ["On since 7:02 PM", undefined]);
  assert.deepEqual(times(onAdmin({ started_at: STARTED, idle_stop_at: IDLE_STOP }, "ready", at + 60_000), at + 60_000), [
    "On since 7:02 PM",
    undefined,
  ]);
});

test("a keep-on's messages name the idle stop exactly as the card's line does", () => {
  const plain = (text: string | undefined) => text?.replace(/\s/g, " ");
  const said = (a: Availability | null, now = EVENING) => ({
    time: plain(idleStopTime(a, now, "en-US", "America/Boise")),
    kept: plain(keptOnMessage(a, now, "en-US", "America/Boise")),
    failed: plain(keepOnFailedMessage(a, now, "en-US", "America/Boise")),
  });
  const a = onAdmin({ started_at: STARTED, idle_stop_at: "2026-10-14T05:40:01Z" });
  assert.deepEqual(said(a), {
    time: "11:45 PM",
    kept: "Foundry stays on until around 11:45 PM if nobody joins.",
    failed: "That didn’t work. Foundry still stops by itself around 11:45 PM.",
  });
  assert.equal(times(a)[1], "Stops by itself around 11:45 PM if nobody joins");

  // No line, nothing to say: the time passed, the reading is stale, failed or
  // absent, somebody is connected, or the page never kept the time.
  const p = take(EMPTY, status("ready", { idle_stop_at: IDLE_STOP }), EVENING, true)!;
  const silent = { time: undefined, kept: "", failed: "" };
  assert.deepEqual(said(a, Date.parse("2026-10-14T05:40:01Z")), silent);
  assert.deepEqual(said(availability(p, EVENING + STALE_MS + 1), EVENING + STALE_MS + 1), silent);
  assert.deepEqual(said(availability(take(p, { kind: "unavailable" }, EVENING + 1, true)!, EVENING + 1)), silent);
  assert.deepEqual(said(onAdmin({})), silent);
  assert.deepEqual(said(availability(take(EMPTY, { kind: "unavailable" }, EVENING, true)!, EVENING)), silent);
  assert.deepEqual(said(null), silent);
});

test("the host's times go when nothing confirms them, and the next check brings its own", () => {
  const both = status("ready", { started_at: STARTED, idle_stop_at: IDLE_STOP });
  const p = take(EMPTY, both, EVENING, true)!;
  for (const failed of [readAnswer(503, {}), status("unknown")]) {
    const next = take(p, failed, EVENING + 1, true)!;
    assert.equal(next.last?.idleStopAt, undefined);
    assert.deepEqual(times(availability(next, EVENING + 1)!), [undefined, undefined]);
  }
  assert.deepEqual(times(availability(p, EVENING + STALE_MS + 1)!), [undefined, undefined]);
  // Someone joined: the backend leaves the idle stop out.
  const joined = take(p, status("ready", { started_at: STARTED }), EVENING + 1, true)!;
  assert.deepEqual(times(availability(joined, EVENING + 1)!), ["On since 7:02 PM", undefined]);
});

test("the player page never keeps or says the host's times", () => {
  for (const state of ["ready", "unresponsive", "starting", "stopped"]) {
    const answer = status(state, { started_at: STARTED, idle_stop_at: IDLE_STOP });
    const p = take(EMPTY, answer, EVENING)!;
    assert.equal(p.last?.startedAt, undefined, state);
    assert.equal(p.last?.idleStopAt, undefined, state);
    const a = availability(p, EVENING)!;
    assert.deepEqual(times(a), [undefined, undefined], state);
    const plain = availability(take(EMPTY, status(state), EVENING)!, EVENING)!;
    assert.deepEqual(describe(a, true, clock), describe(plain, true, clock), state);
  }
});

const RUN = { started_at: STARTED, stop_requested_at: "2026-10-14T05:41:00Z" };
const NEXT_MORNING = Date.parse("2026-10-14T15:00:00Z");
const onStopped = (last_run: unknown, at = NEXT_MORNING, extra: object = {}) =>
  onAdmin({ checked_at: new Date(at).toISOString(), last_run, ...extra }, "stopped", at);
const ran = (a: Availability, now = NEXT_MORNING, timeZone = "America/Boise") => {
  const { lastRun, stoppedBy } = hostTimes(a, now, "en-US", timeZone);
  return [lastRun, stoppedBy].map((line) => line?.replace(/\s/g, " "));
};
const NOTHING = [undefined, undefined];

test("a stopped card says when Foundry last ran and, when known, what stopped it", () => {
  const line = "Last on Tuesday, 7:02 PM to 11:41 PM.";
  assert.deepEqual(ran(onStopped({ ...RUN, stopped_by: "idle" })), [line, "It stopped by itself after an hour with nobody in it."]);
  assert.deepEqual(ran(onStopped({ ...RUN, stopped_by: "lobby" })), [line, "It was stopped from The Lobby."]);
  assert.deepEqual(ran(onStopped(RUN)), [line, undefined]);
  assert.deepEqual(ran(onStopped({ started_at: STARTED })), ["Last started Tuesday at 7:02 PM.", undefined]);
  assert.deepEqual(hostTimes(onStopped(undefined), NEXT_MORNING), {});
});

test("parseStatus keeps a last run as one start with an optional stop, on a stopped host alone", () => {
  const stopped = { state: "stopped", checked_at: "2026-10-14T15:00:00Z" };
  const startedAt = Date.parse(STARTED);
  const at = Date.parse(RUN.stop_requested_at);
  const read = (last_run: object, of: object = stopped) => parseStatus({ ...of, last_run })?.lastRun;
  assert.deepEqual(read({ ...RUN, stopped_by: "idle" }), { startedAt, stop: { at, by: "idle" } });
  assert.deepEqual(read(RUN), { startedAt, stop: { at } });
  assert.deepEqual(read({ started_at: STARTED }), { startedAt });
  for (const state of ["starting", "ready", "stopping", "unresponsive", "unknown"]) {
    assert.equal(read(RUN, { ...stopped, state }), undefined, state);
  }
});

test("the last run is told in the Member's own time zone", () => {
  const a = onStopped(RUN);
  assert.equal(ran(a, NEXT_MORNING, "UTC")[0], "Last on today, 1:02 AM to 5:41 AM.");
  assert.equal(ran(a, NEXT_MORNING, "America/New_York")[0], "Last on Tuesday, 9:02 PM to today, 1:41 AM.");
  assert.equal(ran(a, NEXT_MORNING, "Pacific/Auckland")[0], "Last on Wednesday, 2:02 PM to 6:41 PM.");
  assert.equal(ran(onStopped({ started_at: STARTED }), NEXT_MORNING, "UTC")[0], "Last started today at 1:02 AM.");
});

test("the last run's day is today, then a weekday for six days, then a date", () => {
  for (const [now, both, start] of [
    ["2026-10-14T05:50:00Z", "Last on today, 7:02 PM to 11:41 PM.", "Last started today at 7:02 PM."],
    ["2026-10-14T06:01:00Z", "Last on Tuesday, 7:02 PM to 11:41 PM.", "Last started Tuesday at 7:02 PM."],
    ["2026-10-20T05:59:00Z", "Last on Tuesday, 7:02 PM to 11:41 PM.", "Last started Tuesday at 7:02 PM."],
    ["2026-10-20T06:01:00Z", "Last on Oct 13, 7:02 PM to 11:41 PM.", "Last started Oct 13 at 7:02 PM."],
  ] as const) {
    const at = Date.parse(now);
    assert.equal(ran(onStopped(RUN, at), at)[0], both, now);
    assert.equal(ran(onStopped({ started_at: STARTED }, at), at)[0], start, now);
  }
});

test("a run that ended on a later day names both days", () => {
  const overnight = { started_at: STARTED, stop_requested_at: "2026-10-14T06:41:00Z" };
  for (const [now, line] of [
    ["2026-10-14T15:00:00Z", "Last on Tuesday, 7:02 PM to today, 12:41 AM."],
    ["2026-10-15T15:00:00Z", "Last on Tuesday, 7:02 PM to Wednesday, 12:41 AM."],
    ["2026-10-20T15:00:00Z", "Last on Oct 13, 7:02 PM to Wednesday, 12:41 AM."],
    ["2026-10-31T15:00:00Z", "Last on Oct 13, 7:02 PM to Oct 14, 12:41 AM."],
  ] as const) {
    const at = Date.parse(now);
    assert.equal(ran(onStopped(overnight, at), at)[0], line, now);
  }
  const thursday = Date.parse("2026-10-15T15:00:00Z");
  assert.equal(ran(onStopped(overnight, thursday), thursday, "UTC")[0], "Last on Wednesday, 1:02 AM to 6:41 AM.");
});

test("a clock change moves neither the last run's times nor its day", () => {
  for (const [started_at, now, line] of [
    // Boise turned the clocks back on November 1. Seven elapsed days span six local dates here.
    ["2026-11-01T06:30:00Z", "2026-11-08T06:30:00Z", "Last started Sunday at 12:30 AM."],
    ["2026-11-01T06:30:00Z", "2026-11-08T07:10:00Z", "Last started Nov 1 at 12:30 AM."],
    // Boise turned the clocks forward on March 8. The seventh calendar day starts before 144 hours pass.
    ["2026-03-08T06:30:00Z", "2026-03-14T06:10:00Z", "Last started Mar 7 at 11:30 PM."],
  ] as const) {
    const at = Date.parse(now);
    assert.equal(ran(onStopped({ started_at }, at), at)[0], line, now);
  }
  const through = { started_at: "2026-11-01T05:00:00Z", stop_requested_at: "2026-11-01T08:30:00Z" };
  const morning = Date.parse("2026-11-01T16:00:00Z");
  assert.equal(ran(onStopped(through, morning), morning)[0], "Last on Saturday, 11:00 PM to today, 1:30 AM.");
});

test("a malformed run or invalid start leaves Stopped and Start Foundry in place", () => {
  for (const bad of [
    null, 42, "idle", true, [], [RUN], {}, { stop_requested_at: RUN.stop_requested_at, stopped_by: "idle" },
    ...[null, 0, "", "Tuesday", "2026-10-13", "2026-10-14T01:02:00", "2026-02-30T01:02:00Z", "2026-10-14T15:00:01Z"].map(
      (started_at) => ({ ...RUN, stopped_by: "idle", started_at }),
    ),
  ]) {
    const a = onStopped(bad);
    assert.deepEqual(ran(a), NOTHING, JSON.stringify(bad));
    assert.equal(describe(a, true, clock, true).label, "Foundry is stopped", JSON.stringify(bad));
    assert.equal(control(a), "start", JSON.stringify(bad));
  }
});

test("an invalid stop leaves the start alone and drops the cause", () => {
  const started = ["Last started Tuesday at 7:02 PM.", undefined];
  for (const stop_requested_at of [null, 0, "", "later", "2026-10-14T05:41:00", "2026-10-14T01:01:59Z", "2026-10-14T15:00:01Z"]) {
    const a = onStopped({ started_at: STARTED, stop_requested_at, stopped_by: "idle" });
    assert.deepEqual(ran(a), started, String(stop_requested_at));
    assert.equal(control(a), "start", String(stop_requested_at));
  }
  assert.deepEqual(ran(onStopped({ started_at: STARTED, stopped_by: "lobby" })), started);
});

test("a stop can equal the start and either time can equal the check", () => {
  assert.equal(ran(onStopped({ started_at: "2026-10-14T15:00:00Z" }))[0], "Last started today at 9:00 AM.");
  assert.equal(ran(onStopped({ started_at: STARTED, stop_requested_at: STARTED }))[0], "Last on Tuesday, 7:02 PM to 7:02 PM.");
  assert.equal(
    ran(onStopped({ started_at: STARTED, stop_requested_at: "2026-10-14T15:00:00Z" }))[0],
    "Last on Tuesday, 7:02 PM to today, 9:00 AM.",
  );
});

test("a cause the page doesn't know is not said", () => {
  for (const stopped_by of ["unknown", "IDLE", "", "toString", "constructor", null, 1, true, ["idle"], {}]) {
    assert.deepEqual(ran(onStopped({ ...RUN, stopped_by })), ["Last on Tuesday, 7:02 PM to 11:41 PM.", undefined], String(stopped_by));
  }
});

test("without the time of the check, no last run can be believed", () => {
  for (const checked_at of [undefined, null, "yesterday"]) {
    const a = onStopped(RUN, NEXT_MORNING, { checked_at });
    assert.deepEqual(ran(a), NOTHING, String(checked_at));
    assert.equal(control(a), "start");
  }
});

test("the last run goes when nothing confirms it, and the next check brings its own", () => {
  const p = take(EMPTY, status("stopped", { checked_at: "2026-10-14T15:00:00Z", last_run: RUN }), NEXT_MORNING, true)!;
  assert.notDeepEqual(ran(availability(p, NEXT_MORNING)!), NOTHING);
  assert.deepEqual(ran(availability(p, NEXT_MORNING + STALE_MS + 1)!), NOTHING);
  for (const failed of [readAnswer(503, {}), status("unknown", { last_run: RUN })]) {
    const next = take(p, failed, NEXT_MORNING + 1, true)!;
    assert.equal(next.last?.lastRun, undefined);
    assert.deepEqual(ran(availability(next, NEXT_MORNING + 1)!), NOTHING);
  }
  for (const answer of [status("stopped"), status("starting", { last_run: RUN }), readAnswer(404, { code: "no_server" })]) {
    assert.deepEqual(ran(availability(take(p, answer, NEXT_MORNING + 1, true)!, NEXT_MORNING + 1)!), NOTHING);
  }
});

test("a player never keeps the last run, even when an answer carries it or admin access ends", () => {
  const answer = status("stopped", { checked_at: "2026-10-14T15:00:00Z", last_run: { ...RUN, stopped_by: "lobby" } });
  const plain = status("stopped", { checked_at: "2026-10-14T15:00:00Z" });
  assert.deepEqual(take(EMPTY, answer, NEXT_MORNING), take(EMPTY, plain, NEXT_MORNING));
  const admin = take(EMPTY, answer, NEXT_MORNING, true)!;
  assert.deepEqual(playerPicture(admin), take(EMPTY, plain, NEXT_MORNING));
});

test("the last run is never announced and changes nothing else on the card", () => {
  const plain = onStopped(undefined);
  for (const run of [RUN, { ...RUN, stopped_by: "idle" }, { started_at: STARTED }]) {
    const a = onStopped(run);
    assert.equal(key(a), key(plain));
    assert.equal(announcement(null, a, true), "Foundry is stopped.");
    assert.equal(announcement(plain, a, true), "");
    assert.equal(pageTitle(a, true), pageTitle(plain, true));
    assert.deepEqual(describe(a, true, clock, true), describe(plain, true, clock, true));
  }
});

const question = "Is anyone playing or preparing a game in Foundry? Stopping disconnects them.";

test("the admin card shows the count before Stop and the question repeats it, even at zero", () => {
  for (const [users, sentence] of [
    [2, "Foundry reports 2 connected."],
    [1, "Foundry reports 1 connected."],
    [0, "Foundry reports nobody connected."],
  ] as const) {
    const a = onAdmin({ checks: { users } });
    assert.equal(hostTimes(a, EVENING).connected, sentence);
    assert.equal(control(a), "stop");
    assert.equal(stopQuestion(a), `${sentence} ${question}`);
    const player = take(EMPTY, status("ready", { checks: { users } }), EVENING)!;
    assert.deepEqual(hostTimes(availability(player, EVENING)!, EVENING), {});
  }
});

test("the card and stop question drop a missing, invalid or stale count", () => {
  const before = take(EMPTY, status("ready", { checks: { users: 2 } }), T0, true)!;
  const next = (answer: ReturnType<typeof readAnswer>) => availability(take(before, answer, T0 + 1, true)!, T0 + 1)!;
  for (const a of [
    next(status("ready")),
    next(status("ready", { checks: { users: -1 } })),
    next(status("unknown")),
    next({ kind: "unavailable" }),
    availability(before, T0 + STALE_MS + 1)!,
    { kind: "unavailable", at: T0 },
    confirmed("unresponsive", { users: 2 }),
  ] as const) {
    assert.equal(hostTimes(a, T0).connected, undefined);
    assert.equal(stopQuestion(a), question);
  }
  assert.equal(stopQuestion(null), question);
});

test("only the Responding card shows a count, even when another state carries one", () => {
  for (const state of ["stopped", "starting", "stopping", "gone"] as const) {
    assert.equal(hostTimes(confirmed(state, { users: 2 }), T0).connected, undefined, state);
  }
  const setup = onAdmin({ checks: { no_world: true, users: 0 } });
  assert.equal(hostTimes(setup, EVENING).connected, undefined);
  const failed = onAdmin({ checks: { stop: "failed", users: 2 } });
  assert.equal(hostTimes(failed, EVENING).connected, undefined);
  assert.equal(stopQuestion(failed), `Foundry reports 2 connected. ${question}`);
});

test("a count change leaves the status, controls, title and announcements alone", () => {
  const before = confirmed("ready", { users: 2 });
  for (const after of [confirmed("ready", { users: 0 }), confirmed("ready")]) {
    assert.equal(key(after), key(before));
    assert.equal(control(after), control(before));
    assert.equal(rechecked(after), "The status hasn’t changed.");
    for (const admin of [true, false]) {
      assert.deepEqual(describe(after, true, clock, admin), describe(before, true, clock, admin));
      assert.equal(pageTitle(after, admin), pageTitle(before, admin));
      assert.equal(announcement(null, after, admin), announcement(null, before, admin));
      assert.equal(announcement(before, after, admin), "");
    }
  }
});

test("the card offers Start only while Foundry is confirmed stopped, and Stop only while its server is confirmed on", () => {
  assert.equal(control(confirmed("stopped")), "start");
  assert.equal(control(confirmed("ready")), "stop");
  assert.equal(control(confirmed("unresponsive")), "stop");
  for (const s of ["starting", "stopping", "gone"] as const) assert.equal(control(confirmed(s)), null, s);
  assert.equal(control(null), null);
  assert.equal(control({ kind: "stale", last: confirmed("stopped").reading, cause: "old" }), null);
  assert.equal(control({ kind: "unavailable", at: T0 }), null);
});

test("a change's status comes back whether it began or there was nothing to do", () => {
  const began = readChange("start", 202, { state: "starting", join_url: JOIN, checked_at: "2026-10-14T01:00:00Z" });
  assert.equal(began.kind, "status");
  if (began.kind === "status") assert.equal(began.status.state, "starting");
  const nothing = readChange("stop", 200, { state: "stopped", join_url: JOIN });
  assert.equal(nothing.kind, "status");
  if (nothing.kind === "status") assert.equal(nothing.status.state, "stopped");
  assert.deepEqual(readChange("start", 202, { state: "elsewhere" }), { kind: "unavailable" });
});

test("a refusal is read only for a reason that change can be refused for", () => {
  assert.deepEqual(readChange("start", 409, { code: "stopping" }), { kind: "refused", of: "start", code: "stopping" });
  assert.deepEqual(readChange("stop", 409, { code: "starting" }), { kind: "refused", of: "stop", code: "starting" });
  assert.deepEqual(readChange("stop", 409, { code: "agent_offline" }), { kind: "refused", of: "stop", code: "agent_offline" });
  // A start's reason on a stop, a stop's on a start, or no reason at all.
  assert.deepEqual(readChange("stop", 409, { code: "stopping" }), { kind: "unavailable" });
  assert.deepEqual(readChange("start", 409, { code: "agent_offline" }), { kind: "unavailable" });
  assert.deepEqual(readChange("start", 409, "no"), { kind: "unavailable" });
});

test("the site's own answers to a change are read as they are for a check", () => {
  assert.deepEqual(readChange("stop", 401, { code: "signed_out" }), { kind: "signed-out" });
  for (const action of ["start", "stop"] as const) {
    assert.deepEqual(readChange(action, 403, { code: "no_access" }), { kind: "admin-lost" });
    assert.deepEqual(readChange(action, 403, { code: "other" }), { kind: "unavailable" });
  }
  assert.deepEqual(readChange("start", 503, { code: "access_unavailable" }), { kind: "access-failed" });
  assert.deepEqual(readChange("stop", 503, { code: "not_configured" }), { kind: "not-configured" });
  assert.deepEqual(readChange("start", 404, { code: "no_server" }), { kind: "no-server" });
  // The page never sends a stop without its confirmation, so this is the
  // backend not answering as far as the page can tell; and a failed change
  // carries no join link.
  assert.deepEqual(readChange("stop", 400, { code: "confirmation_required" }), { kind: "unavailable" });
  assert.deepEqual(readChange("stop", 503, { code: "tool_unavailable" }), { kind: "unavailable" });
  assert.deepEqual(readChange("start", 403, { code: "cross_site" }), { kind: "unavailable" });
});

test("every refusal says what was refused and why, and a change on its way or unsure is said as such", () => {
  // In the past tense: the check a refusal prompts may show another state.
  assert.equal(refusalSaid({ of: "start", code: "stopping" }), "Foundry was still shutting down, so it wasn’t started.");
  assert.equal(refusalSaid({ of: "stop", code: "starting" }), "Foundry’s server was still starting up, so it wasn’t stopped.");
  assert.equal(
    refusalSaid({ of: "stop", code: "agent_offline" }),
    "Foundry’s server couldn’t take a stop yet, so it wasn’t stopped.",
  );
  assert.equal(askingMessage("start"), "Asking Foundry to start…");
  assert.equal(askingMessage("stop"), "Asking Foundry to stop…");
  assert.match(unsureMessage("stop"), /stop request/);
  assert.match(unsureMessage("start"), /Check again/);
});

test("a stop that failed is read from the backend's checks and kept for an admin until the backend drops it", () => {
  const status = parseStatus({ state: "ready", join_url: JOIN, checks: { host: "running", stop: "failed" } });
  assert.equal(status?.stopFailed, true);
  assert.equal(parseStatus({ state: "ready", join_url: JOIN, checks: { stop: "succeeded" } })?.stopFailed, undefined);
  assert.equal(parseStatus({ state: "ready", join_url: JOIN })?.stopFailed, undefined);

  const p = take(EMPTY, { kind: "status", status: status! }, T0, true)!;
  assert.equal(p.last?.stopFailed, true);
  const a = availability(p, T0)!;
  // It still offers Stop, so the Member can try again.
  assert.equal(control(a), "stop");
  // It is a change worth saying when it appears, and the key tells it apart.
  assert.notEqual(key(a), key(confirmed("ready")));
  // Once the backend reports it no longer, the plain state is back.
  const q = take(p, { kind: "status", status: { state: "ready", joinUrl: JOIN } }, T0 + 1, true)!;
  assert.equal(q.last?.stopFailed, undefined);
  assert.equal(describe(availability(q, T0 + 1)!, true, clock, true).label, "Foundry is responding");
});

test("a failed stop is only shown while the server is on", () => {
  // A host stopped some other way may still carry the record; "still on" would be untrue.
  for (const state of ["stopped", "starting", "stopping"] as const) {
    const status = parseStatus({ state, join_url: JOIN, checks: { stop: "failed" } })!;
    const p = take(EMPTY, { kind: "status", status }, T0, true)!;
    assert.equal(p.last?.stopFailed, undefined, state);
    assert.notEqual(describe(availability(p, T0)!, true, clock, true).label, "Foundry’s stop failed", state);
  }
  const status = parseStatus({ state: "unresponsive", join_url: JOIN, checks: { stop: "failed" } })!;
  const p = take(EMPTY, { kind: "status", status }, T0, true)!;
  assert.equal(p.last?.stopFailed, true);
  assert.equal(control(availability(p, T0)), "stop");
});

test("a player never sees or hears a failed stop", () => {
  // Players can't start or stop Foundry, so it is nothing they can act on.
  for (const [state, said] of [
    ["ready", "Foundry is responding."],
    ["unresponsive", "Foundry isn’t answering."],
  ] as const) {
    const status = parseStatus({ state, join_url: JOIN, checks: { stop: "failed" } })!;
    const p = take(EMPTY, { kind: "status", status }, T0)!;
    assert.equal(p.last?.stopFailed, undefined, state);
    const a = availability(p, T0)!;
    assert.equal(describe(a, true, clock).message, describe(confirmed(state), true, clock).message, state);
    assert.equal(describe(a, true, clock).label, state === "ready" ? "Foundry is responding" : "Foundry isn’t answering", state);
    assert.equal(pageTitle(a), pageTitle(confirmed(state)), state);
    assert.equal(key(a), key(confirmed(state)), state);
    assert.equal(announcement(null, a), said, state);
  }
});


const PLAYER_WORDS = /no game to join|you’ll see in Foundry|message Craig|message him|You can still try opening it/;

test("the player page keeps its own words for every confirmed state, and says who starts Foundry", () => {
  const words = {
    ready:
      "Its join page is answering. Whether a game is open yet, you’ll see in Foundry. Foundry stops by itself after an hour with nobody in it.",
    stopped:
      "It isn’t running, so there’s no game to join yet. Foundry stops by itself after an hour with nobody in it. Craig starts it before a game, so message him if you’re expecting one.",
    starting: "It’s on its way up. This page checks again every few seconds.",
    stopping: "There’s no game to join while it shuts down.",
    unresponsive: "Its server is on, but Foundry’s join page isn’t answering. If this lasts, message Craig.",
    gone: "It may be in the middle of a rebuild. Check back later.",
  } as const;
  for (const [state, message] of Object.entries(words)) {
    const d = describe(confirmed(state as keyof typeof words), true, clock);
    assert.equal(d.message, message, state);
  }
});

test("an admin sees what each confirmed state means for the Member who starts and stops it", () => {
  const words = {
    ready: "Its join page is answering, so players can open it. Stop Foundry once everyone is done.",
    stopped: "Players can’t open it until you start it.",
    starting: "It’s on its way up. This page checks again every few seconds.",
    stopping: "It’s on its way down. This page checks again every few seconds.",
    unresponsive: "Its server is on, but Foundry’s join page isn’t answering. Stop Foundry, then start it again.",
    gone: "There’s no host to start or stop, as happens during a rebuild. Check again once the rebuild is done.",
  } as const;
  for (const [state, message] of Object.entries(words)) {
    const a = confirmed(state as keyof typeof words);
    const d = describe(a, true, clock, true);
    assert.equal(d.message, message, state);
    assert.doesNotMatch(d.message, PLAYER_WORDS, state);
    // The state's own name and mark are the same on both pages.
    assert.equal(d.label, describe(a, true, clock).label, state);
    assert.equal(d.mark, describe(a, true, clock).mark, state);
  }
});

test("a failed stop is a state of its own for an admin", () => {
  for (const state of ["ready", "unresponsive"] as const) {
    const a = availability(take(EMPTY, status(state, { checks: { stop: "failed" } }), T0, true)!, T0)!;
    const d = describe(a, true, clock, true);
    assert.equal(d.label, "Foundry’s stop failed", state);
    assert.equal(d.mark, "problem", state);
    assert.equal(d.scene.lit, false, state);
    assert.equal(
      d.message,
      "A stop sent earlier didn’t finish, so Foundry’s server is still on. Craig has been alerted. Press Stop Foundry to try again.",
      state,
    );
    assert.equal(pageTitle(a, true), "Stop failed · Foundry · The Lobby", state);
    assert.equal(announcement(confirmed(state), a, true), "Foundry’s stop failed. Press Stop Foundry to try again.", state);
    // Stop Foundry is still what the card offers.
    assert.equal(control(a), "stop", state);
  }
});

test("the table follows the words for both roles and only its light goes out on a stale answer", () => {
  const bare = { table: "bare", pieces: false, lit: false };
  const ready = { table: "set", pieces: true, lit: true };
  const dark = { table: "set", pieces: false, lit: false };
  const setup = { table: "set", pieces: false, lit: true };
  const half = { table: "half", pieces: false, lit: false };
  assert.deepEqual(BARE_TABLE, bare);
  for (const admin of [false, true]) {
    assert.deepEqual(describe({ kind: "unavailable", at: T0 }, true, clock, admin).scene, bare);
    for (const [answer, expected] of [
      [readAnswer(404, { code: "no_server" }), bare],
      [status("stopped"), { table: "packed", pieces: false, lit: false }],
      [status("starting"), half],
      [status("stopping"), half],
      [status("ready"), ready],
      [status("ready", { checks: { no_world: true } }), setup],
      [status("unresponsive"), dark],
      [status("ready", { checks: { stop: "failed" } }), admin ? dark : ready],
      [status("ready", { checks: { no_world: true, stop: "failed" } }), admin ? dark : setup],
      [status("unresponsive", { checks: { stop: "failed" } }), dark],
    ] as const) {
      const picture = take(EMPTY, answer, T0, admin)!;
      const fresh = availability(picture, T0)!;
      assert.deepEqual(describe(fresh, true, clock, admin).scene, expected);
      for (const stale of [
        availability(picture, T0 + STALE_MS + 1)!,
        availability(take(picture, readAnswer(503, {}), T0 + 1, admin)!, T0 + 1)!,
      ]) {
        assert.deepEqual(describe(stale, true, clock, admin).scene, { ...expected, lit: false });
      }
    }
  }
});

test("the checking table is bare and each distinct scene has its own decorative drawing", async () => {
  const { module: art } = await runnerImport(import.meta.dirname + "/art.tsx");
  const draw = (scene: Scene | null) => renderToStaticMarkup(createElement(art.Tabletop, { scene }));
  const scenes: Scene[] = [
    BARE_TABLE,
    { table: "packed", pieces: false, lit: false },
    { table: "half", pieces: false, lit: false },
    { table: "set", pieces: false, lit: false },
    { table: "set", pieces: false, lit: true },
    { table: "set", pieces: true, lit: false },
    { table: "set", pieces: true, lit: true },
  ];
  assert.equal(draw(null), draw(BARE_TABLE));
  assert.equal(new Set(scenes.map(draw)).size, scenes.length);
  for (const scene of scenes) {
    const svg = draw(scene);
    assert.match(svg, /<svg [^>]*aria-hidden="true"/);
    assert.match(svg, /<svg [^>]*focusable="false"/);
    assert.equal(svg.includes("var(--custard)"), scene.lit);
    assert.doesNotMatch(svg, /--coral|<image|href=/);
  }
});

test("arrival, folding and lighting each play once, only when visible and wanted", () => {
  const visible = { reduced: false, hidden: false, onScreen: true };
  const still = { settle: false, hinge: false, brighten: false };
  const packed: Scene = { table: "packed", pieces: false, lit: false };
  const half: Scene = { table: "half", pieces: false, lit: false };
  const set: Scene = { table: "set", pieces: true, lit: true };
  assert.deepEqual(sceneMoves(null, BARE_TABLE, visible), { ...still, settle: true });
  assert.deepEqual(sceneMoves(null, set, visible), { ...still, settle: true, brighten: true });
  assert.deepEqual(sceneMoves(packed, half, visible), { ...still, hinge: true });
  assert.deepEqual(sceneMoves(half, set, visible), { ...still, hinge: true, brighten: true });
  assert.deepEqual(sceneMoves(set, half, visible), { ...still, hinge: true });
  assert.deepEqual(sceneMoves(half, packed, visible), { ...still, hinge: true });
  assert.deepEqual(sceneMoves(set, { ...set }, visible), still);
  assert.deepEqual(sceneMoves(set, { ...set, lit: false }, visible), still);
  assert.deepEqual(sceneMoves(set, { ...set, pieces: false }, visible), still);
  assert.deepEqual(sceneMoves({ ...set, lit: false }, set, visible), { ...still, brighten: true });
  for (const off of [{ reduced: true }, { hidden: true }, { onScreen: false }]) {
    assert.deepEqual(sceneMoves(null, set, { ...visible, ...off }), still);
    assert.deepEqual(sceneMoves(half, set, { ...visible, ...off }), still);
  }
});

test("an admin's tab title still leads with the state", () => {
  assert.equal(pageTitle(confirmed("stopped"), true), "Stopped · Foundry · The Lobby");
  assert.equal(pageTitle(confirmed("unresponsive"), true), "Not answering · Foundry · The Lobby");
});

test("a failed status check still offers the link to players and admins", () => {
  const tried: Availability = { kind: "unavailable", at: T0 };
  assert.equal(
    describe(tried, true, clock, true).message,
    "That doesn’t mean it’s down. You can still try opening it.",
  );
  assert.equal(describe(tried, false, clock, true).message, "That doesn’t mean it’s down. Try checking again in a moment.");
  assert.equal(describe(tried, true, clock).message, "That doesn’t mean it’s down. You can still try opening it.");
});

test("the status carries the agent's state only when the backend could tell", () => {
  assert.equal(parseStatus({ state: "ready", checks: { agent: "online" } })?.agent, "online");
  assert.equal(parseStatus({ state: "ready", checks: { agent: "offline" } })?.agent, "offline");
  for (const agent of ["unknown", "not_checked", 1, undefined]) {
    assert.equal(parseStatus({ state: "ready", checks: { agent } })?.agent, undefined);
  }
  assert.equal(parseStatus({ state: "ready" })?.agent, undefined);
});

test("a refusal's notice follows what the check it prompts shows", () => {
  const start: Refusal = { of: "start", code: "stopping" };
  const early: Refusal = { of: "stop", code: "starting" };
  const offline: Refusal = { of: "stop", code: "agent_offline" };
  const failed = availability(seen([status("ready"), T0], [readAnswer(503, {}), T0])!, T0)!;
  const NOT_YET = "Foundry’s server is on, but it can’t take a stop yet. Try again in a minute.";

  // Foundry finished shutting down before the check: the notice never contradicts "Foundry is stopped".
  assert.equal(
    refusalNotice(start, confirmed("stopped")),
    "Foundry was still shutting down a moment ago. It has stopped now, so you can start it.",
  );

  // A stop can be tried again once the check shows the server on and its agent connected.
  for (const state of ["ready", "unresponsive"] as const) {
    assert.equal(
      refusalNotice(early, confirmed(state), "online"),
      "Foundry’s server was still starting up a moment ago. It’s on now, so you can stop it.",
    );
    assert.equal(
      refusalNotice(offline, confirmed(state), "online"),
      "Foundry’s server couldn’t take a stop a moment ago. It can now, so you can stop it.",
    );
    // The agent still isn't connected, whatever the refusal named: another stop would be refused too.
    assert.equal(refusalNotice(early, confirmed(state), "offline"), NOT_YET);
    assert.equal(refusalNotice(offline, confirmed(state), "offline"), NOT_YET);
    // The check couldn't tell whether the agent is connected: it never says a stop can be tried.
    assert.equal(refusalNotice(offline, confirmed(state)), NOT_YET);
    assert.equal(refusalNotice(early, confirmed(state)), NOT_YET);
  }

  // The check confirms a state without the refused control, including one that offers the other: the card says why.
  for (const state of ["stopping", "starting", "ready", "unresponsive", "gone"] as const) {
    assert.equal(refusalNotice(start, confirmed(state)), "");
  }
  for (const state of ["starting", "stopping", "stopped", "gone"] as const) {
    assert.equal(refusalNotice(early, confirmed(state), "online"), "");
    assert.equal(refusalNotice(offline, confirmed(state)), "");
  }

  // The check confirmed nothing, so the card shows what it showed: the notice says what was refused.
  for (const r of [start, early, offline]) assert.equal(refusalNotice(r, failed, "online"), refusalSaid(r));

  // An answer about access: the page shows that instead.
  for (const r of [start, early, offline]) assert.equal(refusalNotice(r, null), "");
});

test("a refusal's notice goes with the next answer, and a change with no answer stays unsure until a check confirms a state", () => {
  const failed = availability(seen([status("ready"), T0], [readAnswer(503, {}), T0])!, T0)!;
  const refused: Request = { kind: "refused", message: refusalSaid({ of: "stop", code: "agent_offline" }) };
  assert.deepEqual(afterAnswer(refused, confirmed("ready")), { kind: "idle" });
  assert.deepEqual(afterAnswer(refused, failed), { kind: "idle" });
  const unsure: Request = { kind: "unsure", of: "stop" };
  assert.deepEqual(afterAnswer(unsure, failed), unsure);
  assert.deepEqual(afterAnswer(unsure, confirmed("ready")), { kind: "idle" });
  // A question being asked, or a change on its way, is the Member's, not the answer's.
  for (const r of [{ kind: "confirming" }, { kind: "asking", of: "start" }, { kind: "asking", of: "keep-on" }] as Request[]) {
    assert.deepEqual(afterAnswer(r, confirmed("stopped")), r);
  }
});

test("only a 200 with a status says a keep-on worked", () => {
  const read = (httpStatus: number, body: unknown) => readAnswer(httpStatus, body, true).kind;
  const body = { state: "ready", idle_stop_at: IDLE_STOP };
  assert.equal(read(200, body), "status");
  assert.equal(read(200, { idle_stop_at: IDLE_STOP }), "unavailable");
  assert.equal(read(202, body), "unavailable");
  assert.equal(read(409, { code: "not_idle" }), "unavailable");
  assert.equal(read(503, { code: "tool_unavailable" }), "unavailable");
  assert.equal(read(403, { code: "no_access" }), "admin-lost");
  assert.equal(read(403, { code: "cross_site" }), "unavailable");
  assert.equal(read(401, { code: "signed_out" }), "signed-out");
  assert.equal(read(404, { code: "no_server" }), "no-server");
});

test("an admin's clock tells two checks in the same minute apart", () => {
  assert.equal(when(T0 + 5_000, T0, "en-US", "UTC", true), "at 1:00:05 AM");
  assert.equal(when(T0 - 24 * 60 * 60_000, T0, "en-US", "UTC", true), "on Tuesday at 1:00:00 AM");
  // The player page keeps the minute.
  assert.equal(when(T0 + 5_000, T0, "en-US", "UTC"), "at 1:00 AM");
});

test("losing admin access keeps the way in and forgets admin details even if the next check fails", () => {
  const reading = status("ready", {
    checks: { stop: "failed", users: 0 }, started_at: "2026-10-14T00:45:00Z", idle_stop_at: "2026-10-14T01:45:00Z",
  });
  const admin = take(EMPTY, reading, T0, true)!;
  assert.match(stopQuestion(availability(admin, T0)), /nobody connected/);
  const player = playerPicture(admin);
  assert.equal(player.link, JOIN);
  const a = availability(player, T0)!;
  assert.equal(describe(a, true, clock).label, "Foundry is responding");
  assert.deepEqual(hostTimes(a, T0), {});
  assert.doesNotMatch(stopQuestion(a), /connected/);
  const stale = availability(take(player, { kind: "unavailable" }, T0 + 1)!, T0 + 1)!;
  assert.equal(describe(stale, true, clock, true).label, "Foundry was responding");
});
