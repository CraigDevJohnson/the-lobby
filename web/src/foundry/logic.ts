// What the Foundry page shows, worked out from what the site and the Foundry
// backend say (docs/foundry-backend.md). Nothing here guesses: "ready" means
// only that Foundry's join page answered. The controller reports separately
// when it knows no game is open.
import { instant } from "../instant.ts";

export const STATES = ["stopped", "starting", "ready", "stopping", "unresponsive", "unknown"] as const;
export type BackendState = (typeof STATES)[number];

type LastRun = {
  startedAt: number;
  stop?: { at: number; by?: "idle" | "lobby" };
};

export type Status = {
  state: BackendState;
  noWorld?: true;
  campaign?: string;
  joinUrl?: string; // the configured join page, https only
  checkedAt?: number; // when the backend finished looking, in ms
  stopFailed?: boolean; // the latest stop sent since the host started failed, so the host stayed on
  agent?: "online" | "offline"; // whether the host's agent is connected, when the backend could tell; a stop needs it
  users?: number;
  startedAt?: number; // when the host last started, in ms
  idleStopAt?: number; // when the backend will stop the host if nobody joins, in ms
  lastRun?: LastRun;
};

// What one status check came back with.
export type Answer =
  | { kind: "status"; status: Status }
  | { kind: "no-server" } // the backend found no host, as in a rebuild
  | { kind: "unavailable"; joinUrl?: string } // no readable status; the site may still send the link
  | { kind: "signed-out" } // no Sign-in session, or it expired
  | { kind: "denied" } // the player route refused too
  | { kind: "admin-lost" } // check what the Member can still open
  | { kind: "access-failed" } // the site couldn't check access
  | { kind: "not-configured" }; // the site has no Foundry backend

function isState(v: unknown): v is BackendState {
  return typeof v === "string" && (STATES as readonly string[]).includes(v);
}

// joinLink accepts only an https address, so nothing but a web page can be
// put behind Open Foundry.
export function joinLink(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const raw = v.trim();
  if (!raw || raw.length > 2048) return undefined;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || url.username || url.password || !url.hostname) return undefined;
  return url.href;
}

function campaignName(v: unknown): string | undefined {
  if (typeof v !== "string" || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(v)) return undefined;
  const trimmed = v.trim();
  return trimmed && Array.from(trimmed).length <= 60 ? trimmed : undefined;
}

function readLastRun(raw: unknown, checkedAt: number): LastRun | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const { started_at, stop_requested_at, stopped_by } = raw as Record<string, unknown>;
  const startedAt = instant(started_at);
  if (startedAt === undefined || startedAt > checkedAt) return undefined;
  const at = instant(stop_requested_at);
  if (at === undefined || at < startedAt || at > checkedAt) return { startedAt };
  return { startedAt, stop: stopped_by === "idle" || stopped_by === "lobby" ? { at, by: stopped_by } : { at } };
}

// parseStatus reads the backend's status. Anything without a known state is
// null, which the page treats like a backend that did not answer.
export function parseStatus(raw: unknown): Status | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as {
    state?: unknown;
    join_url?: unknown;
    checked_at?: unknown;
    started_at?: unknown;
    idle_stop_at?: unknown;
    last_run?: unknown;
    checks?: unknown;
  };
  if (!isState(r.state)) return null;
  const status: Status = { state: r.state };
  const link = joinLink(r.join_url);
  if (link) status.joinUrl = link;
  const checked = instant(r.checked_at);
  if (checked !== undefined) status.checkedAt = checked;
  const started = instant(r.started_at);
  if (started !== undefined) status.startedAt = started;
  const idleStop = instant(r.idle_stop_at);
  if (idleStop !== undefined && (started === undefined || idleStop >= started)) status.idleStopAt = idleStop;
  if (status.state === "stopped" && checked !== undefined) {
    const run = readLastRun(r.last_run, checked);
    if (run) status.lastRun = run;
  }
  if (r.checks && typeof r.checks === "object") {
    const { stop, agent, users, no_world, campaign } = r.checks as Record<string, unknown>;
    if (status.state === "ready" && no_world === true) status.noWorld = true;
    else if (status.state === "ready") {
      const name = campaignName(campaign);
      if (name) status.campaign = name;
    }
    if (stop === "failed") status.stopFailed = true;
    if (agent === "online" || agent === "offline") status.agent = agent;
    if (typeof users === "number" && Number.isSafeInteger(users) && users >= 0 && !Object.is(users, -0)) {
      status.users = users;
    }
  }
  return status;
}

// readAnswer turns the site's reply into an Answer. Only the site's own codes
// mean something about access; anything else is a status the page can't read.
export function readAnswer(httpStatus: number, body: unknown, admin = false): Answer {
  if (httpStatus === 200) {
    const status = parseStatus(body);
    return status ? { kind: "status", status } : { kind: "unavailable" };
  }
  const b = (body && typeof body === "object" ? body : {}) as { code?: unknown; join_url?: unknown };
  switch (b.code) {
    case "signed_out":
      return { kind: "signed-out" };
    case "no_access":
      if (!admin) return { kind: "denied" };
      return httpStatus === 403 ? { kind: "admin-lost" } : { kind: "unavailable" };
    case "access_unavailable":
      return { kind: "access-failed" };
    case "not_configured":
      return { kind: "not-configured" };
    case "no_server":
      if (httpStatus === 404) return { kind: "no-server" };
  }
  // The site sends the configured link with a failed status check to a
  // Member who passed the access check, so the check never blocks joining.
  const link = joinLink(b.join_url);
  return link ? { kind: "unavailable", joinUrl: link } : { kind: "unavailable" };
}

// A state the backend confirmed. "gone" is the backend's no_server: it found
// no Foundry host at all.
export type Confirmed = Exclude<BackendState, "unknown"> | "gone";

export type Reading = {
  state: Confirmed;
  noWorld?: true;
  campaign?: string;
  checkedAt: number; // when it was checked, as shown on the page
  receivedAt: number; // when this page got it, by this browser's clock
  stopFailed?: boolean; // a stop sent earlier failed and the host is still on
  users?: number; // only for an admin's card and stop question
  startedAt?: number; // only for an admin's "On since"
  idleStopAt?: number; // only for an admin's "Stops by itself"
  lastRun?: LastRun;
};

// Everything the page knows about Foundry on this visit.
export type Picture = {
  last: Reading | null; // the newest confirmed state
  failedAt: number | null; // when the newest check failed, if it came after `last`
  failedCheckedAt?: number; // the backend's own time for that check, when it answered "unknown"
  link: string | null; // the join page, once the site has sent it
};

export const EMPTY: Picture = { last: null, failedAt: null, link: null };

// forget is what the page still knows after an answer about access or setup.
// A failed access check is not a change of access, so what this visit has
// learned waits, out of sight, for the answer after Retry; signing out,
// losing the grant, or a site without Foundry clears it.
export function forget(p: Picture, a: Answer): Picture {
  return a.kind === "access-failed" ? p : EMPTY;
}

function afterFailedCheck(last: Reading | null): Reading | null {
  if (!last) return last;
  const { users, idleStopAt, lastRun, campaign, ...reading } = last;
  return reading;
}

// A failed player check can leave the previous reading on screen. Drop
// everything private to the admin card before asking for that check.
export function playerPicture(p: Picture): Picture {
  if (!p.last) return p;
  const { users, idleStopAt, startedAt, lastRun, stopFailed, ...last } = p.last;
  return { ...p, last };
}

export const ADMIN_LOST = "You can no longer start or stop Foundry.";

// take folds an answer into what the page knows. Null means the answer was
// about access or setup, and nothing about Foundry stays on screen.
export function take(p: Picture, a: Answer, at: number, admin = false): Picture | null {
  switch (a.kind) {
    case "status": {
      const link = a.status.joinUrl ?? p.link;
      if (a.status.state === "unknown") {
        return { last: afterFailedCheck(p.last), failedAt: at, failedCheckedAt: a.status.checkedAt, link };
      }
      const last: Reading = { state: a.status.state, checkedAt: a.status.checkedAt ?? at, receivedAt: at };
      if (a.status.noWorld) last.noWorld = true;
      if (a.status.campaign) last.campaign = a.status.campaign;
      if (admin && (last.state === "ready" || last.state === "unresponsive")) {
        // A failed stop is only news while the server is on: it is what Stop
        // Foundry is offered again for. A host that stopped some other way
        // may still carry the record.
        if (a.status.stopFailed) last.stopFailed = true;
        if (a.status.startedAt !== undefined) last.startedAt = a.status.startedAt;
        if (a.status.idleStopAt !== undefined) last.idleStopAt = a.status.idleStopAt;
      }
      if (admin && last.state === "ready" && a.status.users !== undefined) last.users = a.status.users;
      if (admin && a.status.lastRun) last.lastRun = a.status.lastRun;
      return { last, failedAt: null, link };
    }
    case "no-server":
      return { last: { state: "gone", checkedAt: at, receivedAt: at }, failedAt: null, link: p.link };
    case "unavailable":
      return { last: afterFailedCheck(p.last), failedAt: at, link: a.joinUrl ?? p.link };
    default:
      return null;
  }
}

// After this long without a newer confirmation (the tab slept, say), a
// confirmed state is shown as possibly out of date.
export const STALE_MS = 5 * 60_000;

export type Availability =
  | { kind: "confirmed"; reading: Reading }
  | { kind: "stale"; last: Reading; cause: "failed" | "old" }
  | { kind: "unavailable"; at: number };

// availability is what the page can honestly say now. Null until the first
// answer about Foundry.
export function availability(p: Picture, now: number): Availability | null {
  if (p.last && p.failedAt === null) {
    return now - p.last.receivedAt > STALE_MS
      ? { kind: "stale", last: p.last, cause: "old" }
      : { kind: "confirmed", reading: p.last };
  }
  if (p.last) return { kind: "stale", last: p.last, cause: "failed" };
  if (p.failedAt === null) return null;
  return { kind: "unavailable", at: p.failedCheckedAt ?? p.failedAt };
}

// Check again and the live region compare the same status, including the
// open campaign but excluding the time, link and connected count.
export function key(a: Availability | null): string {
  if (!a) return "";
  if (a.kind === "confirmed") {
    const shown = shownAs(a.reading, true);
    const campaign = campaignLine(a.reading, shown);
    return campaign ? `confirmed:${shown}:${campaign}` : `confirmed:${shown}`;
  }
  return a.kind === "stale" ? `stale:${a.cause}` : a.kind;
}

export type Mark = "on" | "off" | "busy" | "problem" | "unknown";

// Only an admin sees a failed stop as a state of its own.
type PlayerState = Confirmed | "no-world";
type Shown = PlayerState | "stop-failed";

function playerState(r: Reading): PlayerState {
  return r.noWorld ? "no-world" : r.state;
}

function shownAs(r: Reading, admin: boolean): Shown {
  return admin && r.stopFailed ? "stop-failed" : playerState(r);
}

function campaignLine(r: Reading, shown: Shown): string | undefined {
  return shown === "ready" && r.campaign ? `Open now: ${r.campaign}` : undefined;
}

const LABELS: Record<Shown, string> = {
  ready: "Foundry is responding",
  "no-world": "Foundry is on. No game is open",
  stopped: "Foundry is stopped",
  starting: "Foundry is starting",
  stopping: "Foundry is shutting down",
  unresponsive: "Foundry isn’t answering",
  gone: "Foundry has no server right now",
  "stop-failed": "Foundry’s stop failed",
};

const MARKS: Record<Shown, Mark> = {
  ready: "on",
  "no-world": "on",
  stopped: "off",
  starting: "busy",
  stopping: "busy",
  unresponsive: "problem",
  gone: "problem",
  "stop-failed": "problem",
};

// The rule as players hear it. It says nothing of who is connected now, or
// when: only admins get those details.
const STOPS_BY_ITSELF = "Foundry stops by itself after an hour with nobody in it.";

// Players get joining advice. Admins also need to know when to act.
const MEANINGS: { player: Record<PlayerState, string>; admin: Record<Shown, string> } = {
  player: {
    ready: `Its join page is answering. Whether a game is open yet, you’ll see in Foundry. ${STOPS_BY_ITSELF}`,
    "no-world": `This page checks again about once a minute. ${STOPS_BY_ITSELF}`,
    stopped: `It isn’t running, so there’s no game to join yet. ${STOPS_BY_ITSELF} Craig starts it before a game, so message him if you’re expecting one.`,
    starting: "It’s on its way up. This page checks again every few seconds.",
    stopping: "There’s no game to join while it shuts down.",
    unresponsive: "Its server is on, but Foundry’s join page isn’t answering. If this lasts, message Craig.",
    gone: "It may be in the middle of a rebuild. Check back later.",
  },
  admin: {
    ready: "Its join page is answering, so players can open it. Stop Foundry once everyone is done.",
    "no-world": "Players can join once a game opens in Foundry. Stop Foundry if everyone is done.",
    stopped: "Players can’t open it until you start it.",
    starting: "It’s on its way up. This page checks again every few seconds.",
    stopping: "It’s on its way down. This page checks again every few seconds.",
    unresponsive: "Its server is on, but Foundry’s join page isn’t answering. Stop Foundry, then start it again.",
    gone: "There’s no host to start or stop, as happens during a rebuild. Check again once the rebuild is done.",
    "stop-failed":
      "A stop sent earlier didn’t finish, so Foundry’s server is still on. Craig has been alerted. Press Stop Foundry to try again.",
  },
};

function meaning(r: Reading, admin: boolean): string {
  return admin ? MEANINGS.admin[shownAs(r, admin)] : MEANINGS.player[playerState(r)];
}

// What a stale state was, in the past tense.
const WAS: Record<Shown, string> = {
  ready: "Foundry was responding",
  "no-world": "No game was open",
  stopped: "Foundry was stopped",
  starting: "Foundry was starting",
  stopping: "Foundry was shutting down",
  unresponsive: "Foundry wasn’t answering",
  gone: "Foundry had no server",
  "stop-failed": "Foundry’s stop had failed",
};

export type Scene =
  | { table: "bare" | "packed" | "half"; pieces: false; lit: false }
  | { table: "set"; pieces: boolean; lit: boolean };

export const BARE_TABLE: Scene = { table: "bare", pieces: false, lit: false };

const SCENES: Record<Shown, Scene> = {
  gone: BARE_TABLE,
  stopped: { table: "packed", pieces: false, lit: false },
  starting: { table: "half", pieces: false, lit: false },
  stopping: { table: "half", pieces: false, lit: false },
  ready: { table: "set", pieces: true, lit: true },
  "no-world": { table: "set", pieces: false, lit: true },
  unresponsive: { table: "set", pieces: false, lit: false },
  "stop-failed": { table: "set", pieces: false, lit: false },
};

export function sceneMoves(
  before: Scene | null,
  after: Scene,
  view: { reduced: boolean; hidden: boolean; onScreen: boolean },
) {
  const firstAnswer = before === null;
  const move = !view.reduced && !view.hidden && view.onScreen;
  return {
    settle: move && firstAnswer,
    hinge: move && !firstAnswer && before.table !== after.table,
    brighten: move && !before?.lit && after.lit,
  };
}

export type Description = {
  label: string; // the state in a few words, beside its mark
  mark: Mark;
  stale: boolean; // the mark is drawn as no longer confirmed
  scene: Scene;
  when: string; // when it was checked
  at: number; // the same moment, for a <time> element
  campaignLine?: string;
  message: string; // what it means for joining, or what an admin can do
};

// describe says the state, when it was checked, and what it means. `clock`
// writes a moment as "at 7:42 PM" (see when).
export function describe(
  a: Availability,
  hasLink: boolean,
  clock: (at: number) => string,
  admin = false,
): Description {
  switch (a.kind) {
    case "confirmed": {
      const shown = shownAs(a.reading, admin);
      const campaign = campaignLine(a.reading, shown);
      return {
        label: LABELS[shown],
        mark: MARKS[shown],
        stale: false,
        scene: SCENES[shown],
        when: `Checked ${clock(a.reading.checkedAt)}`,
        at: a.reading.checkedAt,
        campaignLine: campaign,
        message: campaign && !admin ? `Its join page is answering. ${STOPS_BY_ITSELF}` : meaning(a.reading, admin),
      };
    }
    case "stale": {
      // The last state the backend confirmed, in the past tense, with its own
      // mark drawn open on a dashed outline, so it reads apart from both a
      // confirmed state and a status the page couldn't check.
      const shown = shownAs(a.last, admin);
      return {
        label: WAS[shown],
        mark: MARKS[shown],
        stale: true,
        scene: { ...SCENES[shown], lit: false },
        when: `Last checked ${clock(a.last.checkedAt)}`,
        at: a.last.checkedAt,
        message:
          a.cause === "failed"
            ? "This may be out of date. We couldn’t check again just now."
            : "This may be out of date. That check was more than five minutes ago.",
      };
    }
    case "unavailable":
      // Even when the backend looked, it couldn't tell, so this was a try.
      return {
        label: "We can’t check Foundry right now",
        mark: "unknown",
        stale: false,
        scene: BARE_TABLE,
        when: `Tried ${clock(a.at)}`,
        at: a.at,
        message: `That doesn’t mean it’s down. ${
          hasLink ? "You can still try opening it." : "Try checking again in a moment."
        }`,
      };
  }
}

function calendarDayNumber(at: number, timeZone?: string): number {
  const date = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "numeric", day: "numeric", timeZone });
  const part = Object.fromEntries(date.formatToParts(at).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(part.year, part.month - 1, part.day) / (24 * 60 * 60_000);
}

function dayAndTime(at: number, now: number, locale?: string, timeZone?: string, seconds = false) {
  const time = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    second: seconds ? "2-digit" : undefined,
    timeZone,
  }).format(at);
  const date = calendarDayNumber(at, timeZone);
  const days = Math.abs(calendarDayNumber(now, timeZone) - date);
  if (days === 0) return { date, time };
  const day =
    days <= 6
      ? new Intl.DateTimeFormat(locale, { weekday: "long", timeZone }).format(at)
      : new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone }).format(at);
  return { date, day, time };
}

// when writes a moment for "Checked …". An admin sees `seconds`, so
// two checks a few seconds apart read apart.
export function when(at: number, now: number, locale?: string, timeZone?: string, seconds = false): string {
  const { day, time } = dayAndTime(at, now, locale, timeZone, seconds);
  return day ? `on ${day} at ${time}` : `at ${time}`;
}

const FIVE_MINUTES = 5 * 60_000;

export type HostTime = { at: number; text: string };
export type HostTimes = {
  connected?: string;
  onSince?: HostTime;
  stopsBy?: HostTime;
  lastRun?: string;
  stoppedBy?: string;
};

function connectedLine(users: number): string {
  return `Foundry reports ${users === 0 ? "nobody" : users} connected.`;
}

function lastRunLine({ startedAt, stop }: LastRun, now: number, locale?: string, timeZone?: string): string {
  const { date, day = "today", time } = dayAndTime(startedAt, now, locale, timeZone);
  if (!stop) return `Last started ${day} at ${time}.`;
  const end = dayAndTime(stop.at, now, locale, timeZone);
  const endDay = end.date === date ? "" : `${end.day ?? "today"}, `;
  return `Last on ${day}, ${time} to ${endDay}${end.time}.`;
}

const STOPPED_BY = {
  idle: "It stopped by itself after an hour with nobody in it.",
  lobby: "It was stopped from The Lobby.",
};

// The backend checks for an idle host every few minutes. Round the estimate
// up to five minutes and drop it when the reported time passes.
export function idleStopTime(a: Availability | null, now: number, locale?: string, timeZone?: string): string | undefined {
  if (a?.kind !== "confirmed") return undefined;
  const { idleStopAt } = a.reading;
  if (idleStopAt === undefined || idleStopAt <= now) return undefined;
  const at = Math.ceil(idleStopAt / FIVE_MINUTES) * FIVE_MINUTES;
  return dayAndTime(at, at, locale, timeZone).time;
}

export function hostTimes(a: Availability, now: number, locale?: string, timeZone?: string): HostTimes {
  if (a.kind !== "confirmed") return {};
  const { users, startedAt, idleStopAt, lastRun } = a.reading;
  const times: HostTimes = {};
  if (users !== undefined && shownAs(a.reading, true) === "ready") times.connected = connectedLine(users);
  if (startedAt !== undefined) {
    const { day, time } = dayAndTime(startedAt, now, locale, timeZone);
    times.onSince = { at: startedAt, text: `On since ${day ? `${day} at ` : ""}${time}` };
  }
  const stopsAround = idleStopTime(a, now, locale, timeZone);
  if (idleStopAt !== undefined && stopsAround) {
    times.stopsBy = { at: idleStopAt, text: `Stops by itself around ${stopsAround} if nobody joins` };
  }
  if (lastRun) {
    times.lastRun = lastRunLine(lastRun, now, locale, timeZone);
    if (lastRun.stop?.by) times.stoppedBy = STOPPED_BY[lastRun.stop.by];
  }
  return times;
}

// A failed or stale check must still let a player try the saved link.
export function noGameOpen(a: Availability | null): boolean {
  return a?.kind === "confirmed" && a.reading.noWorld === true;
}

export function canTellFoundry(a: Availability | null): boolean {
  return a?.kind === "confirmed" && playerState(a.reading) === "ready";
}

// Open Foundry takes the custard face when opening it is the sensible next
// step: Foundry is responding, was responding when last checked, or nothing
// has been confirmed on this visit. When Foundry was last seen not answering
// players, it stays a working link with a quiet face and says why it may not
// open, even once that is out of date: nothing newer says otherwise.
export function openIsPrimary(a: Availability): boolean {
  switch (a.kind) {
    case "confirmed":
      return canTellFoundry(a);
    case "stale":
      return a.last.state === "ready";
    case "unavailable":
      return true;
  }
}

// Each says only whether the link may open, never that a game will be there.
const CAVEATS: Record<Confirmed, string> = {
  ready: "",
  stopped: "It won’t open while Foundry is stopped.",
  starting: "It may not open until Foundry is responding.",
  stopping: "It may not open while Foundry shuts down.",
  unresponsive: "It may not open until Foundry answers.",
  gone: "It won’t open while there’s no server.",
};

// caveat is the line under Open Foundry, or "" when it needs none.
export function caveat(a: Availability): string {
  if (a.kind === "confirmed") return CAVEATS[a.reading.state];
  return "We can’t confirm Foundry is up, so it may not open.";
}

// noLink is what Join in Foundry says when the page doesn't know the link:
// only a failed check or no server at all comes without it.
export function noLink(a: Availability): string {
  return a.kind === "confirmed"
    ? "There’s no Foundry server to open right now."
    : "We don’t have Foundry’s link yet. Check again in a moment.";
}

// announcement is what a screen reader hears when what the page shows
// changes, or nothing when it did not.
export function announcement(before: Availability | null, after: Availability | null, admin = false): string {
  if (!after || key(before) === key(after)) return "";
  switch (after.kind) {
    case "confirmed": {
      const shown = shownAs(after.reading, admin);
      if (shown === "stop-failed") return `${LABELS[shown]}. Press Stop Foundry to try again.`;
      const line = campaignLine(after.reading, shown);
      if (line) return `${LABELS[shown]}. ${line}${/[.!?]$/.test(line) ? "" : "."}`;
      return `${LABELS[shown]}.`;
    }
    case "stale":
      return after.cause === "failed"
        ? "We couldn’t check Foundry again. The last check is shown."
        : "Foundry’s status may be out of date.";
    case "unavailable":
      return "We can’t check Foundry right now.";
  }
}

// rechecked is what Check again says when its answer left the status as it
// was, so pressing it is never met with silence. It speaks only of the
// status, as that is all key compares; the time above it already says when.
export function rechecked(a: Availability | null): string {
  return a?.kind === "confirmed" ? "The status hasn’t changed." : "Still no answer.";
}

// STILL_NO_ACCESS is what the page says when Retry still can't check access.
export const STILL_NO_ACCESS = "Checked just now. We still couldn’t check your access.";

// How long the page waits before asking again: often while Foundry is on its
// way up or down, about once a minute otherwise.
export function pollDelay(a: Availability): number {
  return a.kind === "confirmed" && (a.reading.state === "starting" || a.reading.state === "stopping")
    ? 10_000
    : 60_000;
}

const SHORT: Record<Shown, string> = {
  ready: "Responding",
  "no-world": "No game open",
  stopped: "Stopped",
  starting: "Starting",
  stopping: "Shutting down",
  unresponsive: "Not answering",
  gone: "No server",
  "stop-failed": "Stop failed",
};

// pageTitle puts the state first, so a player waiting in another tab sees it.
export function pageTitle(a: Availability | null, admin = false): string {
  const page = "Foundry · The Lobby";
  if (!a) return page;
  const state =
    a.kind === "confirmed" ? SHORT[shownAs(a.reading, admin)] : a.kind === "stale" ? "Out of date" : "Can’t check";
  return `${state} · ${page}`;
}

// address is what Open Foundry opens, as a person would read it: the host,
// with its port when it has one.
export function address(link: string): string {
  return new URL(link).host;
}

// segments splits a value after each ".", ":" and "/", so on screen it wraps
// only between its parts. Joined, the parts are the value exactly.
export function segments(value: string): string[] {
  return value.match(/[^.:/]*[.:/]|[^.:/]+$/g) ?? [value];
}

// Starting and stopping (docs/foundry-backend.md). Only a Member with the
// foundry-admin grant may do either, and only for a confirmed state.

export type Change = "start" | "stop";

export type Control = Change | null;

// control is the change the status card offers: Start while Foundry is
// confirmed stopped, Stop while its server is confirmed on (responding, or
// on but not answering players, which a stop and a fresh start can clear).
// Nothing while it is on its way up or down, when there is no server, or
// when the state is stale or couldn't be checked: Check again comes first.
export function control(a: Availability | null): Control {
  if (!a || a.kind !== "confirmed") return null;
  switch (a.reading.state) {
    case "stopped":
      return "start";
    case "ready":
    case "unresponsive":
      return "stop";
    default:
      return null;
  }
}

// The reasons the backend refuses a change, by what was asked: a start while
// the host is still shutting down, a stop while the host is still starting
// or its agent isn't connected yet. Nothing changed in either case.
export type Refusal = { of: "start"; code: "stopping" } | { of: "stop"; code: "starting" | "agent_offline" };

export type ChangeAnswer = Answer | ({ kind: "refused" } & Refusal);

// readChange turns the site's reply to a start or stop into an answer. The
// status comes back as it does for a check, whether the change began (202)
// or there was nothing to change (200); a 409 is a refusal only for a reason
// that change can be refused for. A change's failed answer never carries
// the join link; only the status does.
export function readChange(of: Change, httpStatus: number, body: unknown): ChangeAnswer {
  if (httpStatus === 200 || httpStatus === 202) {
    const status = parseStatus(body);
    return status ? { kind: "status", status } : { kind: "unavailable" };
  }
  if (httpStatus === 409) {
    const code = (body && typeof body === "object" ? (body as { code?: unknown }).code : undefined) as unknown;
    if (of === "start" && code === "stopping") return { kind: "refused", of, code };
    if (of === "stop" && (code === "starting" || code === "agent_offline")) return { kind: "refused", of, code };
    return { kind: "unavailable" };
  }
  return readAnswer(httpStatus, body, true);
}

// refusalSaid says what was refused and why, as of the moment it was
// refused. The check a refusal prompts may show anything by the time it
// lands, so this never speaks for the present.
export function refusalSaid(r: Refusal): string {
  switch (r.code) {
    case "stopping":
      return "Foundry was still shutting down, so it wasn’t started.";
    case "starting":
      return "Foundry’s server was still starting up, so it wasn’t stopped.";
    case "agent_offline":
      return "Foundry’s server couldn’t take a stop yet, so it wasn’t stopped.";
  }
}

// askingMessage takes the meaning line's place while a change is on its way.
export function askingMessage(of: Change): string {
  return of === "start" ? "Asking Foundry to start…" : "Asking Foundry to stop…";
}

// unsureMessage is what the page says when a change got no readable answer:
// it may or may not have reached Foundry, so the page offers a check and
// never the same request again.
export function unsureMessage(of: Change): string {
  return `We couldn’t tell whether Foundry got the ${of} request. Check again before trying again.`;
}

// What the page is doing about Start Foundry or Stop Foundry, apart from
// what the backend says. "confirming": Stop Foundry was pressed and the
// page is asking whether anyone is playing; nothing has been sent.
// "asking": the request is on its way. "refused": the backend would not
// change the server, for the reason given, and nothing changed. "unsure":
// the request may or may not have reached Foundry, so the page offers a
// check, never the same request again. A keep-on is asked through the same
// slot and fails as "refused"; it changes no state, so it is never "unsure".
export type Request =
  | { kind: "idle" }
  | { kind: "confirming" }
  | { kind: "asking"; of: Change | "keep-on" }
  | { kind: "refused"; message: string }
  | { kind: "unsure"; of: Change };

export const IDLE: Request = { kind: "idle" };

// afterAnswer is what a request becomes when an answer about Foundry lands.
// A refusal's notice was written from the check the refusal prompted, so
// any newer answer outdates it. An unsure change is settled by a confirmed
// state; an answer the backend couldn't confirm leaves it unsure.
export function afterAnswer(r: Request, after: Availability | null): Request {
  if (r.kind === "refused") return IDLE;
  if (r.kind === "unsure") return after?.kind === "confirmed" ? IDLE : r;
  return r;
}

// What the notice says once the reason for a refusal has passed: the check
// the refusal prompted still offers the change, so it can be tried again.
const PASSED: Record<Refusal["code"], string> = {
  stopping: "Foundry was still shutting down a moment ago. It has stopped now, so you can start it.",
  starting: "Foundry’s server was still starting up a moment ago. It’s on now, so you can stop it.",
  agent_offline: "Foundry’s server couldn’t take a stop a moment ago. It can now, so you can stop it.",
};

// The server is on and Stop Foundry is offered, but its agent isn't known
// to be connected, so another stop would be refused too.
const NOT_YET = "Foundry’s server is on, but it can’t take a stop yet. Try again in a minute.";

// refusalNotice is the notice in the card after a refused change, given
// what the check it prompted shows, so the two never disagree. "" when the
// answer was about access, or when the check confirms a state that no
// longer offers the change: the state on the card says why. A check that
// confirmed nothing leaves the card possibly out of date and without a
// control, so the notice says what was refused. A check that still offers the change says it can be tried again,
// unless it is a stop and the check didn't find the host's agent connected:
// another stop would be refused too.
export function refusalNotice(r: Refusal, after: Availability | null, agent?: Status["agent"]): string {
  if (!after) return "";
  if (after.kind !== "confirmed") return refusalSaid(r);
  if (control(after) !== r.of) return "";
  if (r.of === "stop" && agent !== "online") return NOT_YET;
  return PASSED[r.code];
}

// The Member must confirm even at zero. Someone could have joined since the check.
export const STOP_QUESTION = "Is anyone playing or preparing a game in Foundry? Stopping disconnects them.";
export const STOP_CONFIRM = "Nobody is, stop";
export const STOP_KEEP = "Keep it running";

export function stopQuestion(a: Availability | null): string {
  if (a?.kind !== "confirmed" || a.reading.state !== "ready" || a.reading.users === undefined) return STOP_QUESTION;
  return `${connectedLine(a.reading.users)} ${STOP_QUESTION}`;
}

// Keeping Foundry on starts the idle stop's hour again from now. It is offered
// only beside the line that says when Foundry stops by itself, and both
// messages name that line's time. Each is "" when the line would not show.
export const KEEP_ON = "Keep it on for an hour";
export const KEEP_ON_ASKING = "Asking…";

export function keptOnMessage(a: Availability | null, now: number, locale?: string, timeZone?: string): string {
  const time = idleStopTime(a, now, locale, timeZone);
  return time ? `Foundry stays on until around ${time} if nobody joins.` : "";
}

export function keepOnFailedMessage(a: Availability | null, now: number, locale?: string, timeZone?: string): string {
  const time = idleStopTime(a, now, locale, timeZone);
  return time ? `That didn’t work. Foundry still stops by itself around ${time}.` : "";
}
