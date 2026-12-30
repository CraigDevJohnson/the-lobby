// What the Minecraft Launcher shows, worked out from what the backend says
// (docs/minecraft-backend.md). Nothing here guesses: a state the backend did
// not send is "unknown", and a connection value it did not send is absent.
import { instant } from "../instant.ts";

export const STATES = ["stopped", "starting", "ready", "stopping", "maintenance", "failed", "unknown"] as const;
export type ServerState = (typeof STATES)[number];

export type Endpoint = { address: string; port?: number };

// Java and Bedrock each have their own address; Bedrock always needs a port.
export type Connection = { java?: Endpoint; bedrock?: Endpoint & { port: number } };
export type Device = "java" | "bedrock" | "console";

export type ServerStatus = {
  name: string;
  state: ServerState;
  // With "unknown" only: the last state the backend confirmed, if any.
  lastKnown?: Exclude<ServerState, "unknown">;
  connection: Connection;
  idleStopAt?: number;
};

// The name used when the backend could not be asked for the real one.
export const UNNAMED = "Minecraft server";

function isState(v: unknown): v is ServerState {
  return typeof v === "string" && (STATES as readonly string[]).includes(v);
}

function port(v: unknown): number | undefined {
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 65535 ? v : undefined;
}

function endpoint(v: unknown): Endpoint | undefined {
  if (!v || typeof v !== "object") return undefined;
  const { address, port: p } = v as { address?: unknown; port?: unknown };
  if (typeof address !== "string") return undefined;
  const a = address.trim();
  if (!a || a.length > 255 || /\s/.test(a)) return undefined;
  const n = port(p);
  return n === undefined ? { address: a } : { address: a, port: n };
}

// parseStatus reads the backend's status. Anything unreadable is null, which
// the page treats like a backend that did not answer.
export function parseStatus(raw: unknown): ServerStatus | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { name?: unknown; state?: unknown; last_known?: unknown; connection?: unknown; idle_stop_at?: unknown };
  if (!isState(r.state)) return null;
  const name = typeof r.name === "string" && r.name.trim() ? r.name.trim() : UNNAMED;
  const status: ServerStatus = { name, state: r.state, connection: {} };
  if (r.state === "ready") {
    const at = instant(r.idle_stop_at);
    if (at !== undefined) status.idleStopAt = at;
  }
  if (r.state === "unknown" && isState(r.last_known) && r.last_known !== "unknown") {
    status.lastKnown = r.last_known;
  }
  const c = (r.connection && typeof r.connection === "object" ? r.connection : {}) as {
    java?: unknown;
    bedrock?: unknown;
  };
  const java = endpoint(c.java);
  if (java) status.connection.java = java;
  const bedrock = endpoint(c.bedrock);
  if (bedrock?.port !== undefined) status.connection.bedrock = { address: bedrock.address, port: bedrock.port };
  return status;
}

// A World runs on its own server, with its own address, and starts and stops
// on its own (docs/minecraft-backend.md). Its id is what the page sends to
// start or stop it. A backend that lists no worlds has one server, which the
// page shows the same way without an id and addresses without a body.
export type World = ServerStatus & { id?: string };

// The ids the backend may give a world: what the site's proxy checks too.
export const WORLD_ID = /^[a-z][a-z0-9-]{0,31}$/;

// parseWorlds reads GET /server: every world in the backend's order, or the
// one server when it lists none. A world without a usable id is left out,
// since the page could not start or stop it, and one whose state the page
// doesn't know reads as unconfirmed rather than taking down the others. When
// no listed world is usable the page falls back to the top-level status,
// which repeats the first world. Unreadable is null, as for parseStatus.
export function parseWorlds(raw: unknown): World[] | null {
  const listed = raw && typeof raw === "object" ? (raw as { worlds?: unknown }).worlds : undefined;
  const worlds: World[] = [];
  if (Array.isArray(listed)) {
    for (const entry of listed) {
      const id = entry && typeof entry === "object" ? (entry as { id?: unknown }).id : undefined;
      if (typeof id !== "string" || !WORLD_ID.test(id) || worlds.some((w) => w.id === id)) continue;
      const state = (entry as { state?: unknown }).state;
      const status = parseStatus(isState(state) ? entry : { ...entry, state: "unknown" });
      if (status) worlds.push({ id, ...status });
    }
  }
  if (worlds.length) return worlds;
  const status = parseStatus(raw);
  return status ? [status] : null;
}

// worldKey names a world on the page: its id, or "" for the one server.
export const worldKey = (w: World) => w.id ?? "";

export function boardOrder(worlds: readonly World[], shown: readonly World[] | null): World[] {
  if (!shown) return [...worlds.filter((w) => w.state === "ready"), ...worlds.filter((w) => w.state !== "ready")];
  const places = new Map(shown.map((w, index) => [worldKey(w), index]));
  const place = (w: World) => places.get(worldKey(w)) ?? shown.length;
  return [...worlds].sort((a, b) => place(a) - place(b));
}

// unconfirmed is what the page shows when the backend could not be asked:
// the last status it gave, no longer vouched for.
export function unconfirmed<S extends ServerStatus>(previous: S): S {
  const lastKnown = previous.state === "unknown" ? previous.lastKnown : previous.state;
  const status = { ...previous, state: "unknown", ...(lastKnown ? { lastKnown } : {}) };
  delete status.idleStopAt;
  return status;
}

// allUnconfirmed is every world the page has shown, no longer vouched for.
// Before it has shown any there is nothing to vouch for, and the page says
// it can't confirm the server status instead of showing a world it made up.
export const allUnconfirmed = (shown: readonly World[]) => shown.map((w) => unconfirmed(w));

// javaAddress is what a Java player types: the address, with the port only
// when the server uses one other than Java's own default.
export function javaAddress(e: Endpoint): string {
  if (e.port === undefined) return e.address;
  const host = e.address.includes(":") && !e.address.startsWith("[") ? `[${e.address}]` : e.address;
  return `${host}:${e.port}`;
}

export const canStart = (s: ServerState) => s === "stopped" || s === "failed";

// Only a ready server offers Stop. The backend then stops it only when nobody
// is playing; it never kicks anyone, and the page never asks it to.
export const canStop = (s: ServerState) => s === "ready";

export const canTellWorld = (world: ServerStatus) => world.state === "ready" && hasDetails(world.connection);

export function worldTellAddress(c: Connection, device: Device): string | undefined {
  if (device === "java") return c.java ? javaAddress(c.java) : undefined;
  if (device === "bedrock" && c.bedrock) return `${c.bedrock.address}, port ${c.bedrock.port}`;
  return undefined;
}

// Why the backend would not stop the server, or start or stop a world
// (docs/minecraft-backend.md). Nothing changed when it says so. The page
// never says how many are playing, even when the backend does: the Launcher
// leaves player information out (.impeccable/surfaces/route-minecraft.md).
// unknown_world means the backend no longer has the world the page showed.
export type Refusal =
  | { code: "players_online" }
  | { code: "players_unknown" }
  | { code: "starting" }
  | { code: "unknown_world" };

// parseRefusal reads the backend's 409. A reason the page does not know is
// null, which the page treats like a request it could not confirm.
export function parseRefusal(raw: unknown): Refusal | null {
  if (!raw || typeof raw !== "object") return null;
  const { code } = raw as { code?: unknown };
  switch (code) {
    case "players_online":
      return { code: "players_online" };
    case "players_unknown":
      return { code: "players_unknown" };
    case "starting":
      return { code: "starting" };
    case "unknown_world":
      return { code: "unknown_world" };
    default:
      return null;
  }
}

// refusalMessage is what the page says in a world's card when the backend
// would not start or stop it. Without a world's name it speaks of the one
// server, as the page did before there were worlds.
export function refusalMessage(r: Refusal, world?: string): string {
  switch (r.code) {
    case "players_online":
      return world
        ? `Someone is still playing in ${world}. Ask them to leave first.`
        : "Someone is still playing. Ask them to leave first.";
    case "players_unknown":
      return `${world ?? "The server"} could not be asked who is playing. Try again in a moment.`;
    case "starting":
      return `${world ?? "The server"} is still starting. Wait for it to be ready.`;
    case "unknown_world":
      return "The server doesn’t have this World any more. The list has been checked again.";
  }
}

// The page has no way to reach Craig and never says it does: when a start
// keeps going wrong, the Member tells him themselves.
const TELL_CRAIG = (when: string) => `${when}, tell Craig yourself: this page doesn’t let him know.`;

export type Description = {
  label: string; // the state in a few words, beside the status mark
  message: string; // what it means for joining
  idleMessage?: string;
  mark: "off" | "busy" | "on" | "problem" | "closed" | "unknown";
};

const LABELS: Record<ServerState, string> = {
  stopped: "Stopped",
  starting: "Starting",
  ready: "Ready to join",
  stopping: "Stopping",
  maintenance: "Down for maintenance",
  failed: "Didn’t start",
  unknown: "Status unknown",
};

function idleStopMessage(at: number): string {
  const fiveMinutes = 5 * 60_000;
  const rounded = Math.round(at / fiveMinutes) * fiveMinutes;
  const time = new Date(rounded).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
  return `Nobody’s playing. It turns itself off around ${time.replace(/\s+/g, " ")}.`;
}

// describe says a world's state in words. Without a world's name it speaks
// of the one server, as the page did before there were worlds.
export function describe(s: ServerStatus, world?: string, device: Device = "java"): Description {
  const it = world ?? "the server";
  const It = world ?? "The server";
  switch (s.state) {
    case "stopped":
      return { label: LABELS.stopped, message: `Start ${it} before joining.`, mark: "off" };
    case "starting":
      return {
        label: LABELS.starting,
        message: "This can take a few minutes. This page and the tab title show when it’s ready. You can ask to stop it then.",
        mark: "busy",
      };
    case "ready":
      return {
        label: readyFor(s, device) ? LABELS.ready : "Ready",
        message: hasDetails(s.connection)
          ? "Open Minecraft and join with the details here."
          : "Its address didn’t come through, so there’s nothing to copy yet. This page keeps checking.",
        idleMessage: s.idleStopAt === undefined ? undefined : idleStopMessage(s.idleStopAt),
        mark: "on",
      };
    case "stopping":
      return {
        label: LABELS.stopping,
        message: `${It} is shutting down. This takes about ten minutes. You can start it again once it has stopped.`,
        mark: "busy",
      };
    case "maintenance":
      return {
        label: LABELS.maintenance,
        message: `${It} can’t be started right now. Please check back later.`,
        mark: "closed",
      };
    case "failed":
      return {
        label: LABELS.failed,
        message: `${It} didn’t start. You can try starting it again. ${TELL_CRAIG("If it fails again")}`,
        mark: "problem",
      };
    case "unknown": {
      const whose = world ? `${world}’s status` : "the server status";
      return {
        label: LABELS.unknown,
        message: s.lastKnown
          ? `We can’t confirm ${whose}. Last known: ${LABELS[s.lastKnown].toLowerCase()}, not confirmed now.`
          : `We can’t confirm ${whose}.`,
        mark: "unknown",
      };
    }
  }
}

export function spokenState(s: ServerStatus, device: Device = "java") {
  if (s.state !== "ready") return s.state;
  if (!hasDetails(s.connection)) return "no-address";
  return readyFor(s, device) ? "ready" : "server-ready";
}
type SpokenState = ReturnType<typeof spokenState>;

export function announcement(before: SpokenState | undefined, after: ServerStatus, world?: string, device: Device = "java"): string {
  const state = spokenState(after, device);
  if (before === state) return "";
  const It = world ?? "The server";
  switch (state) {
    case "no-address":
      return `${It} is up, but there’s no address yet.`;
    case "server-ready":
      return `${It} is ready.${otherEdition(device)}`;
    case "ready":
      return `${It} is ready to join.`;
    case "starting":
      return `${It} is starting.`;
    case "stopped":
      return before === undefined ? "" : `${It} has stopped.`;
    case "unknown":
      return world ? `We can’t confirm ${world}’s status.` : "We can’t confirm the server status.";
    default:
      return world ? `${world}: ${describe(after).label}.` : `Server status: ${describe(after).label}.`;
  }
}

// A world's change, as one answer shows it: its state before, its status
// now, and its name, which the one server of a backend without worlds has none of.
export type Change = { before: SpokenState | undefined; after: ServerStatus; world?: string };

// announcements is what a screen reader hears when one answer changes
// several worlds: one sentence for the worlds that changed the same way, so
// a blip that leaves every world unconfirmed is said once, not once a world.
export function announcements(changes: readonly Change[], device: Device = "java"): string {
  const alike = new Map<SpokenState, Change[]>();
  for (const c of changes) {
    const state = spokenState(c.after, device);
    if (announcement(c.before, c.after, c.world, device)) alike.set(state, [...(alike.get(state) ?? []), c]);
  }
  return [...alike]
    .map(([state, group]) => {
      if (group.length === 1) return announcement(group[0].before, group[0].after, group[0].world, device);
      const who = names(group.map((c) => ({ name: c.world ?? "" })));
      switch (state) {
        case "no-address":
          return `${who} are up, but there are no addresses yet.`;
        case "server-ready":
          return `${who} are ready.${otherEdition(device, true)}`;
        case "ready":
          return `${who} are ready to join.`;
        case "starting":
          return `${who} are starting.`;
        case "stopped":
          return `${who} have stopped.`;
        case "unknown":
          return `We can’t confirm the status of ${who}.`;
        default:
          return `${who}: ${LABELS[state]}.`;
      }
    })
    .join(" ");
}

// How long the page waits before asking again: often while any world is on
// its way somewhere, rarely otherwise. A world that was on its way when a
// check failed still is, as far as the page knows.
const busyState = (s: ServerState | undefined) => s === "starting" || s === "stopping";
export const pollDelay = (worlds: readonly ServerStatus[]) =>
  worlds.some((w) => busyState(w.state) || (w.state === "unknown" && busyState(w.lastKnown))) ? 5_000 : 30_000;

// After this long in "starting" as seen from the page, it says the start is
// slow and that nothing needs pressing. It never calls a slow start failed.
export const SLOW_START_MS = 4 * 60_000;

// hasDetails says whether the backend sent anything a player can join with.
export const hasDetails = (c: Connection) => Boolean(c.java || c.bedrock);

export const readyFor = (w: World, device: Device) =>
  w.state === "ready" && device !== "console" && Boolean(w.connection[device]);

function otherEdition(device: Device, several = false) {
  if (device === "console") return "";
  const edition = device === "java" ? "Bedrock" : "Java";
  return several ? ` Only ${edition} addresses are available.` : ` Only the ${edition} address is available.`;
}

const LEADS: Record<ServerState, string> = {
  stopped: "Start the server, then join from Minecraft.",
  starting: "Get set up to join while the server starts.",
  ready: "The server is up. Copy the address and join from Minecraft.",
  stopping: "Joining is closed while the server shuts down.",
  maintenance: "Joining is closed while the server is down for maintenance.",
  failed: "The server didn’t start. Try starting it again.",
  unknown: "Check the server’s status before starting it or joining.",
};

// inProse puts items in a sentence's list: a, "a and b", "a, b and c".
function inProse<T>(items: readonly T[]): (T | string)[] {
  return items.flatMap((x, i) => (i === 0 ? [x] : [i === items.length - 1 ? " and " : ", ", x]));
}

// names lists worlds in prose: "Creative", "Survival and Creative",
// "Survival, Creative and Adventure".
export const names = (worlds: readonly { name: string }[]) => inProse(worlds.map((w) => w.name)).join("");

// cardId is the id of a world's card on the page, which the lead links to.
export const cardId = (w: World) => `world-${w.id ?? "server"}`;

// The lead is words, with a ready world's name as a link to its card, which
// on a phone can be far down the page.
export type Lead = readonly (string | { world: string; href: string })[];
export const leadText = (lead: Lead) => lead.map((p) => (typeof p === "string" ? p : p.world)).join("");

function failedStart(worlds: readonly World[]) {
  const failed = worlds.filter((w) => w.id && w.state === "failed");
  return failed.length ? `${names(failed)} didn’t start` : "";
}

export function lead(worlds: readonly World[] | null, device: Device = "java"): Lead {
  if (!worlds?.length) return ["Each World’s status, and how to join it from Minecraft."];
  const failed = failedStart(worlds);
  const advice = joiningAdvice(worlds, device);
  return failed ? [`${failed}. `, ...advice] : advice;
}

function joiningAdvice(worlds: readonly World[], device: Device): Lead {
  const single = worlds.length === 1 && !worlds[0].id;
  const ready = worlds.filter((w) => w.state === "ready");
  const up = ready.filter((w) => readyFor(w, device));
  const starting = worlds.filter((w) => w.state === "starting");
  const alsoStarting = starting.length ? ` ${names(starting)} ${starting.length === 1 ? "is" : "are"} starting.` : "";
  const who = single ? "The server" : names(ready);
  const status = `${who} ${ready.length === 1 ? "is" : "are"} up`;
  if (device === "console")
    return [`${ready.length ? status + ". " : ""}Joining from a console hasn’t been confirmed yet.${alsoStarting}`];
  if (single && (!ready.length || up.length)) return [LEADS[worlds[0].state]];
  if (up.length)
    return [
      ...inProse(up.map((w) => ({ world: w.name, href: `#${cardId(w)}` }))),
      up.length === 1 ? " is up. Copy its address and join from Minecraft." : " are up. Copy an address and join from Minecraft.",
      ...(alsoStarting ? [alsoStarting] : []),
    ];
  if (ready.length) {
    if (single && !hasDetails(ready[0].connection)) return ["The server is up, but there’s no address to join with yet."];
    if (ready.length === 1 && hasDetails(ready[0].connection))
      return [`${status}.${otherEdition(device)}${alsoStarting}`];
    const missing = ready.length === 1 ? "there’s no address yet" : "there are no addresses for this device yet";
    return [`${status}, but ${missing}.${alsoStarting}`];
  }
  if (starting.length)
    return [`Get set up to join while ${names(starting)} ${starting.length === 1 ? "starts" : "start"}.`];
  if (worlds.every((w) => w.state === "unknown")) return ["Check the Worlds’ status before starting one or joining."];
  if (!worlds.some((w) => canStart(w.state))) return ["No World can start right now. This page keeps checking."];
  return ["Each World runs on its own. Start the one you want, then join it from Minecraft."];
}

// RECHECKED is what the page says when Check status again brings back the
// same unconfirmed answer, so pressing it is never met with silence.
export const RECHECKED = "Checked just now. We still can’t confirm it. This page keeps checking.";
export const RECHECKED_ALL = "Checked just now. We still can’t confirm the Worlds’ status. This page keeps checking.";

// STILL_NO_ACCESS is what the page says when Retry still can't check access,
// and STILL_UNAVAILABLE when Check again still gets no status.
export const STILL_NO_ACCESS = "Checked just now. Still no answer about your access.";
export const STILL_UNAVAILABLE = "Checked just now. Still no answer from the server.";

// ANSWERED is what a screen reader hears when worlds take the place of that
// problem and none of them has anything else to say.
export const ANSWERED = "The server answered. Its status is on the page.";

// SLOW_START is the note for a start that has run past SLOW_START_MS.
export const SLOW_START = `This is taking longer than usual. It’s still starting, and there’s nothing to press. ${TELL_CRAIG("If it isn’t ready in a few more minutes")}`;

export function pageTitle(worlds: readonly World[] | null, device: Device = "java"): string {
  const page = "Minecraft · The Lobby";
  if (!worlds?.length) return page;
  if (worlds.length === 1 && !worlds[0].id) return `${describe(worlds[0], undefined, device).label} · ${page}`;
  const up = worlds.filter((w) => w.state === "ready");
  const starting = worlds.filter((w) => w.state === "starting");
  const now = [
    failedStart(worlds),
    ...(up.length ? [`${names(up)} ${up.length === 1 ? "is" : "are"} ready`] : []),
    ...(starting.length ? [`${names(starting)} starting`] : []),
  ].filter(Boolean).join(", ");
  return now ? `${now} · ${page}` : page;
}

// segments splits a connection value after each "." and ":", so on screen it
// wraps only between its parts. Joined, the parts are the value exactly.
export function segments(value: string): string[] {
  return value.match(/[^.:]*[.:]|[^.:]+$/g) ?? [value];
}
