// Minecraft Admin's mods: each world's list from the backend, read and
// switched through the site's /api/minecraft/mods routes, which check the
// minecraft-admin grant first (docs/minecraft-backend.md). A switch applies
// at that world's next start. Nothing here guesses: an entry the page can't
// read is left out rather than shown with made-up values.
import type { Problem } from "./api";
import { pageRead } from "../pageReads.ts";

// The ids the site proxy accepts for a world or a mod. Written out here, as
// in logic.ts, so the tests can load this file on its own.
const ID = /^[a-z][a-z0-9-]{0,31}$/;

export type Mod = {
  id: string;
  name: string;
  version: string;
  summary: string;
  source: string; // the mod's own page, or empty when none is known
  default: boolean; // the backend's own starting setting; the page doesn't show it
  enabled: boolean; // whether it is on from the world's next start
};

export type ModWorld = { id: string; name: string; mods: Mod[] };

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

const MOD_PAGE_HOSTS = ["modrinth.com", "github.com"];

function source(v: unknown): string {
  try {
    const url = new URL(text(v));
    return url.protocol === "https:" && MOD_PAGE_HOSTS.includes(url.hostname) ? url.href : "";
  } catch {
    return "";
  }
}

function mod(raw: unknown): Mod | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = text(r.id);
  if (!ID.test(id) || typeof r.enabled !== "boolean" || typeof r.default !== "boolean") return null;
  return {
    id,
    name: text(r.name) || id,
    version: text(r.version),
    summary: text(r.summary),
    source: source(r.source),
    default: r.default,
    enabled: r.enabled,
  };
}

// parseMods reads GET /mods (and a switch's answer, which has the same
// shape): the worlds in the backend's order, each with its mods. A world or
// mod without a usable id is left out, as is a mod without a clear on or
// off. Unreadable is null, which the page treats like a backend that did not
// answer.
export function parseMods(raw: unknown): ModWorld[] | null {
  const listed = raw && typeof raw === "object" ? (raw as { worlds?: unknown }).worlds : undefined;
  if (!Array.isArray(listed)) return null;
  const worlds: ModWorld[] = [];
  for (const entry of listed) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as { id?: unknown; name?: unknown; mods?: unknown };
    const id = text(e.id);
    if (!ID.test(id) || worlds.some((w) => w.id === id)) continue;
    const mods: Mod[] = [];
    for (const m of Array.isArray(e.mods) ? e.mods : []) {
      const read = mod(m);
      if (read && !mods.some((x) => x.id === read.id)) mods.push(read);
    }
    worlds.push({ id, name: text(e.name) || id, mods });
  }
  return worlds;
}

// A mod's row in the admin grid: one line per mod name however many worlds
// offer it and whichever build each runs, listed by name, with a cell per world in the backend's world order
// (null where that world doesn't offer it). Its words and link come from the
// first world listing it;
// the version is shown only when every world has the same one.
export type ModLine = {
  id: string;
  name: string;
  version: string;
  summary: string;
  source: string;
  cells: (Mod | null)[];
};

export function modGrid(worlds: ModWorld[]): ModLine[] {
  const lines: ModLine[] = [];
  const rows = new Map<string, ModLine>();
  const ambiguous = new Set<string>();
  for (const world of worlds) {
    const seen = new Set<string>();
    for (const mod of world.mods) {
      const name = mod.name.toLowerCase();
      if (seen.has(name)) ambiguous.add(name);
      seen.add(name);
    }
  }
  worlds.forEach((w, i) => {
    for (const m of w.mods) {
      // A mod with a build per loader has an id per build and one name, so
      // rows go by name. Two of a name in one world keep a row each.
      const named = m.name.toLowerCase();
      const key = ambiguous.has(named) ? `${named}\n${m.id}` : named;
      let line = rows.get(key);
      if (!line) {
        const { id, name, version, summary, source } = m;
        line = { id, name, version, summary, source, cells: worlds.map(() => null) };
        rows.set(key, line);
        lines.push(line);
      } else if (line.version !== m.version) {
        line.version = "";
      }
      line.cells[i] = m;
    }
  });
  return lines.sort(rowOrder);
}

export function differingVersions(worlds: ModWorld[], { cells, version }: ModLine): { id: string; name: string; version: string }[] {
  if (version) return [];
  const offered = worlds.flatMap(({ id, name }, i) => {
    const m = cells[i];
    return m ? [{ id, name, version: m.version }] : [];
  });
  const named = new Set(offered.map((o) => o.version).filter(Boolean));
  return named.size > 1 ? offered : [];
}

export function detailsLabel(opens: { cut: boolean; differ: boolean }): string {
  if (opens.differ) return opens.cut ? "Details and versions" : "Compare versions";
  return opens.cut ? "More" : "";
}

// Rows run A to Z by name whatever the case, with numbers in counting order.
const byName = new Intl.Collator("en", { sensitivity: "base", numeric: true });
const rowOrder = (a: { id: string; name: string }, b: { id: string; name: string }) =>
  byName.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// A world can offer two builds of one name even if only one is on.
export function modsOn({ mods }: ModWorld): { id: string; label: string }[] {
  const names = new Map<string, number>();
  for (const mod of mods) {
    const name = mod.name.toLowerCase();
    names.set(name, (names.get(name) ?? 0) + 1);
  }
  return mods
    .filter((m) => m.enabled)
    .sort(rowOrder)
    .map(({ id, name }) => ({ id, label: names.get(name.toLowerCase()) === 1 ? name : `${name} (${id})` }));
}

export type OnList = { title: string; mods: { id: string; label: string; world: ModWorld; note: string }[] };

export function enabledLists(
  { worlds, lines }: { worlds: ModWorld[]; lines: ModLine[] },
  world: ModWorld,
  other?: ModWorld,
): OnList[] {
  if (!other) return [{ title: `On in ${world.name}`, mods: modsOn(world).map((m) => ({ ...m, world, note: "" })) }];
  const here = worlds.indexOf(world);
  const there = worlds.indexOf(other);
  const labels = (w: ModWorld) => new Map(modsOn(w).map((m) => [m.id, m.label]));
  const left = labels(world);
  const right = labels(other);
  const onlyHere: OnList["mods"] = [];
  const onlyThere: OnList["mods"] = [];
  const shared: OnList["mods"] = [];
  const reason = (w: ModWorld, mod: Mod | null) => mod ? `Off in ${w.name}` : notOffered([w.name]);
  for (const { cells } of lines) {
    const a = cells[here];
    const b = cells[there];
    if (a?.enabled) {
      const link = { id: a.id, label: left.get(a.id) ?? a.name, world };
      if (b?.enabled) shared.push({ ...link, note: "" });
      else onlyHere.push({ ...link, note: reason(other, b) });
    } else if (b?.enabled) {
      onlyThere.push({ id: b.id, label: right.get(b.id) ?? b.name, world: other, note: reason(world, a) });
    }
  }
  const list = (title: string, mods: OnList["mods"]) => ({ title: `${title}: ${mods.length || "none"}`, mods });
  return [
    list(`On only in ${world.name}`, onlyHere),
    list(`On only in ${other.name}`, onlyThere),
    list("On in both", shared),
  ];
}

// findMods narrows the grid to what was typed: lines whose name, id or
// summary contain every word.
export function findMods(lines: ModLine[], query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return lines.filter((l) => {
    const hay = `${l.name} ${l.id} ${l.summary}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

// countLine is the line under the search: how many mods there are, or how
// many of them the search leaves.
export function countLine(c: { total: number; matching: number; query: string }): string {
  const mods = c.total === 1 ? "mod" : "mods";
  if (c.query.trim() === "") return `${c.total} ${mods}`;
  return `${c.matching} of ${c.total} ${mods} ${c.matching === 1 ? "matches" : "match"} your search`;
}

// What the grid says in place of rows when the search leaves none.
export const NONE_FOUND = "No mods match that.";

// notOffered is the one line a stacked row gives the worlds that don't offer
// its mod, in place of a line each. Empty when every world offers it.
export function notOffered(worlds: string[]): string {
  if (worlds.length === 0) return "";
  const last = worlds[worlds.length - 1];
  const rest = worlds.slice(0, -1).join(", ");
  return `Not offered in ${rest ? `${rest} or ${last}` : last}`;
}

// stackUnder is the window width, in rem, under which the grid has no room
// for a column per world and stacks each mod over its worlds instead. A
// column needs 9.25rem and the mod's words 15rem (the grid's own minimums in
// styles.css), inside the card's 2px outline and the page's gutters, which
// are 5% of the window a side. The extra 1rem is room for a classic
// scrollbar, which the media query and the gutters both count as window.
// Never under 48rem, where the page is a phone's. Past the page's widest
// (84rem less its gutters) the columns never fit.
export function stackUnder(worlds: number): number {
  const card = 15.25 + 9.25 * worlds;
  if (card > 73) return 9999;
  return Math.max(48, Math.ceil((card + 1) / 0.9));
}

// The setting each cell had when the page first showed it this visit, a
// cell to a key. An id can't hold "/", so a key is one world's one mod. It
// lives in the page alone: the backend says nothing about what is waiting
// for a world's next start, so a reload starts it again.
export type Settings = ReadonlyMap<string, boolean>;

// firstSeen adds the cells an answer has that the page hasn't shown before,
// and never changes one it has: a cell can only be switched once it has been
// shown, so its first setting is the one from before any switch this visit.
// With nothing to add it gives back the same map, so nothing is drawn again.
export function firstSeen(prev: Settings | null, worlds: ModWorld[]): Settings {
  let next: Map<string, boolean> | null = null;
  for (const w of worlds)
    for (const m of w.mods) {
      const key = `${w.id}/${m.id}`;
      if (prev?.has(key) || next?.has(key)) continue;
      next ??= new Map(prev);
      next.set(key, m.enabled);
    }
  return next ?? prev ?? new Map();
}

// changedSince says whether a mod's setting in a world differs from the one
// it had when the page first showed it, which is what the grid marks
// CHANGED. Switching it back clears the mark.
export function changedSince(first: Settings | null, world: string, m: Mod): boolean {
  const was = first?.get(`${world}/${m.id}`);
  return was !== undefined && was !== m.enabled;
}

// switched is what the page says after a switch went through.
export function switched(world: ModWorld, m: Mod): string {
  return `${m.name} is ${m.enabled ? "on" : "off"} in ${world.name} from its next start.`;
}

// launcherCue follows a switch that went through: where a world's next start
// happens. The Launcher starts worlds and can stop a ready one; it has no
// restart, so none is promised. The cue is the same whatever any world is
// doing, because this page doesn't know.
export function launcherCue(launcher: boolean) {
  return launcher
    ? { before: "Worlds start and stop on ", link: "the Worlds tab", after: "." }
    : { before: "Someone with Minecraft access can start or stop the world.", link: "", after: "" };
}

// What the page says in place of a list it has nothing to put in.
export const NO_WORLDS = {
  title: "The server lists no worlds yet.",
  detail: "Mods are switched for one world at a time, so there’s nothing to switch until it lists one.",
  still: "Checked just now. The server still lists no worlds.",
};

// What the page says aloud when a Retry on a panel brings the grid.
export const LISTED = "The mods are listed now.";

export const NO_MODS = {
  title: "No mods are offered for any world yet.",
  detail: "When the server offers one, it’s listed here with a switch for each world that has it.",
};

// The mark on a switch whose setting differs from the one the page first
// showed this visit. It says only what the page saw: a reload clears it.
export const CHANGED = "Changed this visit";

export function waitFor(world: ModWorld, mod: Mod): string {
  return `Try again when ${mod.name} in ${world.name} finishes switching.`;
}

export const NEW_TAB = "opens in a new tab";

// unswitched is what the page says when a switch didn't go through. The page
// reads the list again either way, so what it shows is the backend's.
export function unswitched(reason: "unknown_world" | "unknown_mod" | "unavailable", name: string): string {
  switch (reason) {
    case "unknown_world":
      return `${name} couldn’t be switched: the server doesn’t have that world any more. The list has been read again.`;
    case "unknown_mod":
      return `${name} couldn’t be switched: that world doesn’t offer it any more. The list has been read again.`;
    case "unavailable":
      return `We couldn’t tell whether ${name} was switched. The list has been read again, so it shows what the server has.`;
  }
}

export type ModsAnswer = { kind: "mods"; worlds: ModWorld[] } | Problem;
export type SwitchAnswer = ModsAnswer | { kind: "refused"; code: "unknown_world" | "unknown_mod" };

// The mods as the last read found them. note: a switch the page couldn't
// confirm, kept until the mods can be read again.
export type ModsView =
  | { kind: "listed"; worlds: ModWorld[] }
  | { kind: "unavailable"; note?: string }
  | { kind: "not-configured" };

export const LEDGER = { world: "creative", mod: "ledger" };

export type LedgerSetting = "on" | "off" | "switching" | "unknown";

export function ledgerSetting(mods: ModsView | null, pending: { world: string; mod: string } | null): LedgerSetting {
  if (pending?.world === LEDGER.world && pending.mod === LEDGER.mod) return "switching";
  if (mods?.kind !== "listed") return "unknown";
  const ledger = mods.worlds.find((w) => w.id === LEDGER.world)?.mods.find((m) => m.id === LEDGER.mod);
  if (!ledger) return "unknown";
  return ledger.enabled ? "on" : "off";
}

// Only a Member with a confirmed grant opens the tab. A failed read
// leaves the last World list available to the other sections.
export type AdminState = { mods: ModsView | null; known: ModWorld[] | null };
export const START: AdminState = { mods: null, known: null };

export function afterMods(state: AdminState, answer: ModsAnswer): AdminState {
  switch (answer.kind) {
    case "mods":
      return { mods: { kind: "listed", worlds: answer.worlds }, known: answer.worlds };
    case "access-failed":
    case "unavailable":
      return { known: state.known, mods: state.mods?.kind === "unavailable" ? state.mods : { kind: "unavailable" } };
    case "not-configured":
      return { mods: answer, known: null };
    case "signed-out":
    case "denied":
      return START;
  }
}

export function adminScene({ mods }: AdminState) {
  if (mods?.kind === "not-configured") return "not-configured";
  if (!mods) return "mods-loading";
  if (mods.kind !== "listed") return "mods-unavailable";
  if (mods.worlds.length === 0) return "no-worlds";
  return mods.worlds.every((w) => w.mods.length === 0) ? "no-mods" : "grid";
}

const codeOf = (body: unknown) => {
  const code = (body as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "";
};

// Only status and code pairs the site sends can end access. An unreadable
// reply or an error page in front of the site is a failure of Mods alone.
export function modsReply(status: number, body: unknown): ModsAnswer {
  const worlds = status >= 200 && status < 300 ? parseMods(body) : null;
  if (worlds) return { kind: "mods", worlds };
  const code = codeOf(body);
  if (status === 401 && code === "signed_out") return { kind: "signed-out" };
  if (status === 403 && code === "no_access") return { kind: "denied" };
  if (status === 503 && code === "access_unavailable") return { kind: "access-failed" };
  if ((status === 503 && code === "not_configured") || (status === 404 && code === "no_server")) return { kind: "not-configured" };
  return { kind: "unavailable" };
}

export function switchReply(status: number, body: unknown): SwitchAnswer {
  const code = codeOf(body);
  if (status === 409 && (code === "unknown_world" || code === "unknown_mod")) return { kind: "refused", code };
  return modsReply(status, body);
}

// What the Mods section says in place of the grid when the mods can't be
// read.
export function modsNotice(view: ModsView | null): string {
  const first = view?.kind === "unavailable" && view.note ? `${view.note} Retry to see what the server has.` : "Nothing has been switched.";
  return `${first} Goals, Players, Operators and Backups can still load separately.`;
}

// The site's answer to a switch: its status and its body, or null when the
// body wasn't JSON. No answer at all is null.
async function reply(path: string, init: RequestInit): Promise<{ status: number; body: unknown } | null> {
  let res: Response;
  try {
    res = await fetch(path, {
      credentials: "same-origin",
      ...init,
      headers: { Accept: "application/json", ...init.headers },
    });
  } catch {
    return null;
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // Not one of the site's own answers.
  }
  return { status: res.status, body };
}

export async function getMods(): Promise<ModsAnswer> {
  const r = await pageRead("/api/minecraft/mods");
  return r ? modsReply(r.status, r.body) : { kind: "unavailable" };
}

export async function switchMod(world: string, mod: string, enabled: boolean): Promise<SwitchAnswer> {
  const r = await reply("/api/minecraft/mods", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ world, mod, enabled }),
  });
  return r ? switchReply(r.status, r.body) : { kind: "unavailable" };
}
