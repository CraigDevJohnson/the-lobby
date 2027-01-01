// Minecraft Admin's players, operators and backups, read and changed through
// the site's /api/minecraft/admin routes, which check the minecraft-admin
// grant first (docs/minecraft-backend.md). Nothing here guesses: an entry the
// page can't read is left out.
import { pageRead } from "../pageReads.ts";

const ID = /^[a-z][a-z0-9-]{0,31}$/;
const ARCHIVE = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\.tar\.gz$/;
const KEEP = "keep/";

export type Edition = "java" | "bedrock";
export type Player = { edition: Edition; name: string };
export type World = { id: string; name: string };
export type WorldOperators = { id: string; operators: Player[] };
export type Archive = { name: string; size: number; made: Date };
// A copy the server kept before an upgrade. hasNewer: the world has a backup
// made after it, without which the server won't release it.
export type KeptCopy = Archive & { hasNewer: boolean };
export type WorldArchives = { backups: Archive[]; kept: KeptCopy[] };

const byName = new Intl.Collator("en", { sensitivity: "base", numeric: true });

// A player is the same player whatever the case of their name.
export const samePlayer = (a: Player, b: Player) =>
  a.edition === b.edition && a.name.toLowerCase() === b.name.toLowerCase();

function players(raw: unknown): Player[] {
  const list: Player[] = [];
  for (const entry of Array.isArray(raw) ? raw : []) {
    const e = (entry ?? {}) as { edition?: unknown; name?: unknown };
    const name = typeof e.name === "string" ? e.name.trim() : "";
    if ((e.edition !== "java" && e.edition !== "bedrock") || !name) continue;
    const player = { edition: e.edition, name } as Player;
    if (!list.some((p) => samePlayer(p, player))) list.push(player);
  }
  return list.sort((a, b) => byName.compare(a.name, b.name) || (a.edition < b.edition ? -1 : 1));
}

// parsePlayers reads the allowlist, A to Z. Unreadable is null.
export function parsePlayers(raw: unknown): Player[] | null {
  const listed = (raw as { players?: unknown } | null)?.players;
  return Array.isArray(listed) ? players(listed) : null;
}

// parseOperators reads each world's operators. Unreadable is null.
export function parseOperators(raw: unknown): WorldOperators[] | null {
  const listed = (raw as { worlds?: unknown } | null)?.worlds;
  if (!Array.isArray(listed)) return null;
  const worlds: WorldOperators[] = [];
  for (const entry of listed) {
    const e = (entry ?? {}) as { id?: unknown; operators?: unknown };
    if (typeof e.id !== "string" || !ID.test(e.id) || worlds.some((w) => w.id === e.id)) continue;
    worlds.push({ id: e.id, operators: players(e.operators) });
  }
  return worlds;
}

// One read of a list: the list, or the reason the site gave for sending
// none ("unavailable" when it gave no reason the page knows).
export type Got<T> = { ok: true; list: T } | { ok: false; code: string };

// What a section knows of its list this visit: the last list read, or
// undefined before one was, and whether the newest read failed. at is the
// number of the read that gave the list, 0 before one did.
export type Listing<T> = { list: T | undefined; failed: boolean; at: number };

export const UNREAD: Listing<never> = { list: undefined, failed: false, at: 0 };

// afterRead is a section's list once read number at has answered. A read
// that fails keeps the list already shown and marks it as maybe out of
// date, so only a section that never read its list has nothing to show.
export function afterRead<T>(prev: Listing<T>, got: Got<T>, at: number): Listing<T> {
  return got.ok ? { list: got.list, failed: false, at } : { ...prev, failed: true };
}

// current is a section's list when its newest read gave it, or null when
// the page can't be sure of it: not read yet, or the last read failed.
export function current<T>(listing: Listing<T>): T | null {
  return listing.failed || listing.list === undefined ? null : listing.list;
}

// retireOperator is the operators as the page keeps them once p's removal
// from the allowlist went through, which ended p's operator status in every
// world. after is the number of the operators read that followed the
// removal's answer. A list from that read or a later one is the server's
// own and stays as read. An older one, kept because that read failed or a
// newer one overtook it, drops p and keeps its mark, so the section still
// says it may be out of date.
export function retireOperator(operators: Listing<WorldOperators[]>, p: Player, after: number): Listing<WorldOperators[]> {
  if (!operators.list || operators.at >= after) return operators;
  const list = operators.list.map((w) => ({ ...w, operators: w.operators.filter((o) => !samePlayer(o, p)) }));
  return { ...operators, list };
}

export function emptyPlayerAndOperatorLists(players: Listing<Player[]>, worlds: World[], operators: Listing<WorldOperators[]>): boolean {
  const listed = current(operators);
  if (current(players)?.length !== 0 || !listed || !worlds.length) return false;
  return worlds.every((w) => listed.find((l) => l.id === w.id)?.operators.length === 0);
}

// sectionWorlds is the worlds Operators and Backups list: the mods' worlds,
// in their order and by their names, then any world the operators answer
// has that the mods didn't list, named by its id. With no mods' worlds it is
// the operators answer's own order. mods is the last list the page read
// this visit, or null; operators is null when unread, undefined until read.
export function sectionWorlds(mods: World[] | null, operators: WorldOperators[] | null | undefined): World[] {
  const worlds = [...(mods ?? [])];
  for (const { id } of operators ?? []) if (!worlds.some((w) => w.id === id)) worlds.push({ id, name: id });
  return worlds;
}

export type WorldsRead = "listed" | "stale" | "loading" | "empty" | "was-empty" | "unavailable";

// worldsRead is what the page knows of the world list. The mods name the
// worlds, so until they answer or fail the operators' ids alone show none.
export function worldsRead(mods: { list: World[] | null; failed: boolean }, operators: Listing<WorldOperators[]>): WorldsRead {
  if (mods.list === null && !mods.failed) return "loading";
  if (mods.list?.length || operators.list?.length) return mods.failed && operators.failed ? "stale" : "listed";
  if (operators.list === undefined && !operators.failed) return "loading";
  if (current(operators) || (mods.list && !mods.failed)) return "empty";
  return mods.list || operators.list ? "was-empty" : "unavailable";
}

export const WERE_NO_WORLDS = "The server listed no worlds when we last checked.";

// operatorWorlds names the worlds where a player is an operator, in the
// sections' order, or null when the operators couldn't be read.
export function operatorWorlds(p: Player, worlds: World[], operators: WorldOperators[] | null | undefined): string[] | null {
  if (!operators) return null;
  return worlds
    .filter((w) => operators.find((o) => o.id === w.id)?.operators.some((o) => samePlayer(o, p)))
    .map((w) => w.name);
}

// listOf joins names as the page writes them: "A", "A and B", "A, B and C".
export function listOf(names: string[]): string {
  if (names.length < 2) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

// removeQuestion asks before a player leaves the allowlist. Leaving it ends
// their operator status in every world, so the question names the worlds
// where they are one, or says so plainly when the operators are unread.
export function removeQuestion(p: Player, operatorIn: string[] | null): { ask: string; consequence?: string } {
  const ask = `Remove ${p.name}?`;
  if (operatorIn === null) return { ask, consequence: `This also removes any operator roles ${p.name} has.` };
  if (operatorIn.length === 0) return { ask };
  return { ask, consequence: `${p.name} will also lose operator status in ${listOf(operatorIn)}.` };
}

// archiveTime reads when an archive was made from its name, which is that
// UTC time. A name that holds no real time is null.
export function archiveTime(name: unknown): Date | null {
  const at = typeof name === "string" ? ARCHIVE.exec(name) : null;
  if (!at) return null;
  const stamp = `${at[1]}-${at[2]}-${at[3]}T${at[4]}:${at[5]}:${at[6]}.000Z`;
  const made = new Date(stamp);
  return at[1] !== "0000" && Number.isFinite(made.getTime()) && made.toISOString() === stamp ? made : null;
}

// parseArchives reads one world's archives, its backups apart from its kept
// copies, each newest first. A copy has both the keep/ name and the kept mark,
// and an entry with only one of them is left out. Unreadable is null.
export function parseArchives(raw: unknown): WorldArchives | null {
  const listed = (raw as { archives?: unknown } | null)?.archives;
  if (!Array.isArray(listed)) return null;
  const backups: Archive[] = [];
  const copies: Archive[] = [];
  for (const entry of listed) {
    const e = (entry ?? {}) as { name?: unknown; size?: unknown; kept?: unknown };
    const name = typeof e.name === "string" ? e.name : "";
    const kept = name.startsWith(KEEP);
    if (kept !== (e.kept === true)) continue;
    const list = kept ? copies : backups;
    const made = archiveTime(kept ? name.slice(KEEP.length) : name);
    if (!made || list.some((a) => a.name === name)) continue;
    const size = typeof e.size === "number" && e.size >= 0 ? e.size : 0;
    list.push({ name, size, made });
  }
  const newestFirst = (a: Archive, b: Archive) => b.made.getTime() - a.made.getTime();
  backups.sort(newestFirst);
  copies.sort(newestFirst);
  return { backups, kept: copies.map((copy) => ({ ...copy, hasNewer: backups.some((b) => b.made > copy.made) })) };
}

// How big an archive is, in the unit that keeps the number short.
export function sizeOf(bytes: number): string {
  if (bytes <= 0) return "";
  if (bytes < 1e6) return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
  if (bytes < 1e9) return `${Math.round(bytes / 1e6)} MB`;
  return `${(bytes / 1e9).toFixed(1)} GB`;
}

const CLOCK = new Set(["hour", "minute", "dayPeriod"]);

// When an archive was made, in the reader's own time: the date and the
// clock time, in the order their locale puts them. A line may break between
// the two, and never inside the clock time.
export function madeParts(made: Date, locale?: string): string[] {
  const parts = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).formatToParts(made);
  const clock = parts.map((p) => CLOCK.has(p.type));
  const from = clock.indexOf(true);
  const to = clock.lastIndexOf(true) + 1;
  const text = (start: number, end?: number) => parts.slice(start, end).map((p) => p.value).join("").trim();
  return [text(0, from), text(from, to).replace(/\s/g, "\u00a0"), text(to)].filter(Boolean);
}

export const madeAt = (made: Date, locale?: string) => madeParts(made, locale).join(" ");

// nameProblem says what is wrong with a name before the server is asked, by
// the server's own rules. Empty when it could be a player's name.
export function nameProblem(edition: Edition, name: string): string {
  if (name === "") return "Type the player’s name.";
  if (edition === "java") {
    return /^[A-Za-z0-9_]{3,16}$/.test(name) ? "" : "A Java name is 3 to 16 letters, digits or underscores.";
  }
  return name.length <= 16 && /^[\p{L}\p{N} _]+$/u.test(name)
    ? ""
    : "A gamertag is up to 16 letters, digits, spaces or underscores.";
}

export const hasNameFormatError = (edition: Edition, name: string) => name !== "" && nameProblem(edition, name) !== "";

export const EDITION: Record<Edition, string> = { java: "Java", bedrock: "Bedrock" };

export function nameHelp(edition: Edition): string {
  return edition === "java"
    ? "Use 3 to 16 letters, digits or underscores, like Pixel_Miner42."
    : "Use up to 16 letters, digits, spaces or underscores, like Pixel Miner 42.";
}

// Where a list stands after a change the page couldn't confirm: read again
// on this page, not read again because that read failed, or not on this
// page at all, as on Lobby Admin, which has no allowlist to read.
export type Reread = "read" | "unread" | "elsewhere";

const REREAD: Record<Reread, string> = {
  read: "The list has been read again and shows what the server has.",
  unread: "The list couldn’t be read again just now, so it may not show what the server has.",
  elsewhere: "Players on Minecraft Admin shows what the server has.",
};

// What the page says after a change to the allowlist. code is empty when it
// went through. reread says where the list stands if it didn't. operatorIn
// names the worlds where a player taken off was an operator until then, or
// is null when the operators couldn't be read before, so no world is named.
export function playerOutcome(
  operation: "add" | "remove",
  p: Player,
  code: string,
  reread: Reread = "read",
  operatorIn: string[] | null = [],
): string {
  switch (code) {
    case "":
      if (operation === "add") {
        const listName = reread === "elsewhere" ? "allowlist" : "player list";
        return `${p.name} is on the ${listName} and can join running and stopped worlds now. A world that is starting takes the change at its next start.`;
      }
      if (operatorIn === null) return `${p.name} is off the player list and is no longer an operator in any world.`;
      return operatorIn.length === 0
        ? `${p.name} is off the player list.`
        : `${p.name} is off the player list and is no longer an operator in ${listOf(operatorIn)}.`;
    case "player_not_found":
      return p.edition === "java"
        ? `No Java account is named ${p.name}. Check the spelling, or choose Bedrock if they play that edition.`
        : `No Bedrock player has the gamertag ${p.name}. Check the spelling, or choose Java if they play that edition.`;
    case "linked_account":
      return `${p.name} is linked to a Java account. Add that Java account’s name instead.`;
    // The backend keeps the change before any world takes it, and answers
    // an error when a world is starting, which takes it at its next start.
    // The page can't tell whether the change reached the backend at all, so
    // what follows from it is said only if it was saved.
    default:
      return `We couldn’t confirm that ${p.name} was ${operation === "add" ? "added" : "removed"}. ${REREAD[reread]} If the change was saved, a running world can take a minute or two to catch up, and a world that is starting takes it at its next start.`;
  }
}

// The last change asked of the allowlist: which player, which way, the
// reason it didn't go through ("" when it did), the number of the read of
// the players that followed its answer, and for a removal the worlds where
// the player was an operator until then, or null when that is unknown.
export type PlayerChange = { player: Player; operation: "add" | "remove"; code: string; after: number; operatorIn: string[] | null };

// playerLine is what Players' status line says about its last change,
// against the players as the page last read them. A change it couldn't
// confirm says the list was read again only while the list on screen is
// from a read that started after its answer, whichever read that was.
export function playerLine(change: PlayerChange, players: Listing<Player[]>): string {
  const { player, operation, code, after, operatorIn } = change;
  return playerOutcome(operation, player, code, players.at >= after ? "read" : "unread", operatorIn);
}

const worldGone = (world: string) => `The server doesn’t have ${world} any more.`;

// What the page says after a change to a world's operators. reread: the
// operators were read again after the answer.
export function operatorOutcome(operation: "add" | "remove", p: Player, world: string, code: string, reread = true): string {
  switch (code) {
    case "":
      return operation === "add" ? `${p.name} is an operator in ${world}.` : `${p.name} is no longer an operator in ${world}.`;
    case "not_allowlisted":
      return `${p.name} isn’t on the player list, so can’t be an operator.`;
    case "unknown_world":
      return worldGone(world);
    default:
      return `We couldn’t confirm the change to ${p.name} in ${world}. ${REREAD[reread ? "read" : "unread"]} A running world can take a minute or two to catch up.`;
  }
}

// The last change asked of one world's operators: which player, which way,
// the reason it didn't go through ("" when it did), and the number of the
// read of the operators that followed its answer.
export type OperatorChange = { player: Player; operation: "add" | "remove"; code: string; after: number };

// operatorLine is what a world's status line says about its last change,
// from changes, the last change in each world by its id, against the
// operators as the page last read them. A change that went through is said
// while no list has been read since its answer, and after that only while
// the newest list agrees with it, so a later change, made here or in
// another tab, takes the line away. A change that didn't go through is
// said as it was answered.
export function operatorLine(
  world: World,
  changes: ReadonlyMap<string, OperatorChange>,
  operators: Listing<WorldOperators[]>,
): string {
  const change = changes.get(world.id);
  if (!change) return "";
  const { player, operation, code, after } = change;
  const reread = operators.at >= after;
  if (code === "" && reread) {
    const listed = operators.list?.find((w) => w.id === world.id)?.operators.some((o) => samePlayer(o, player)) ?? false;
    if (listed !== (operation === "add")) return "";
  }
  return operatorOutcome(operation, player, world.name, code, reread);
}

// How a release of a kept copy ended: the list is read again after any of
// these, and a refusal changes nothing.
export type ReleaseResult = "released" | "archive_not_found" | "unconfirmed";
export type ReleaseRefusal = "no_newer_archive" | "restore_in_progress" | "unknown_world";

// Where a world's one release stands.
export type Release =
  | { step: "idle" }
  | { step: "asking" | "releasing"; copy: Archive }
  | { step: "refused"; copy: Archive; why: ReleaseRefusal }
  | { step: "done"; copy: Archive; result: ReleaseResult };

export const copyName = (world: string, { made }: Archive) => `${world}’s copy from ${madeAt(made)}`;

export function releaseQuestion(world: string, copy: Archive): { ask: string; consequence: string } {
  return {
    ask: `Release ${copyName(world, copy)}?`,
    consequence: "The Owner can bring it back for 14 days. After that it’s gone.",
  };
}

// What the page says after a release. reread: the world's backups were read
// again after the answer.
export function releaseOutcome(world: string, copy: Archive, code: ReleaseResult | ReleaseRefusal, reread = true): string {
  switch (code) {
    case "released":
      return `Released ${copyName(world, copy)}.`;
    case "archive_not_found":
      return `Someone else already released ${copyName(world, copy)}.`;
    case "no_newer_archive":
      return `Nothing was released. ${world} needs a newer backup first. It saves one when it stops.`;
    case "restore_in_progress":
      return `Nothing was released. ${world} is being restored from this copy.`;
    case "unknown_world":
      return worldGone(world);
    case "unconfirmed":
      return `We couldn’t confirm that ${copyName(world, copy)} was released. ${REREAD[reread ? "read" : "unread"]}`;
  }
}

export function operatorOffer(
  worlds: World[],
  changes: ReadonlyMap<string, OperatorChange>,
  allowlist: Listing<Player[]>,
  operators: Listing<WorldOperators[]>,
): { from: string; player: Player; worlds: World[] } | null {
  let newest: [string, OperatorChange] | undefined;
  for (const entry of changes) {
    if (!newest || entry[1].after > newest[1].after) newest = entry;
  }
  if (!newest) return null;
  const [from, change] = newest;
  const listed = current(operators);
  if (change.operation !== "add" || change.code !== "" || !listed || operators.at < change.after) return null;
  const player = current(allowlist)?.find((p) => samePlayer(p, change.player));
  if (!player) return null;
  const has = (w: WorldOperators) => w.operators.some((o) => samePlayer(o, player));
  if (!listed.some((w) => w.id === from && has(w))) return null;
  const others = worlds.filter(({ id }) => listed.some((w) => w.id === id && !has(w)));
  return others.length > 0 ? { from, player, worlds: others } : null;
}

// What a change to the allowlist or the operators says once it has been on
// its way for a while. A running world answers only once it has taken the
// change (docs/minecraft-backend.md).
export const SLOW_CHANGE = "A running world can take up to half a minute to take the change. Nothing needs pressing.";

// How long a change is on its way before SLOW_CHANGE shows, in ms.
export const SLOW_AFTER = 3000;

// How many backups a world shows at first, and how many more at a time.
export const BACKUPS_PAGE = 5;

// The words on the control that shows more backups, left of them not shown.
export const showMore = (left: number) => `Show ${Math.min(BACKUPS_PAGE, left)} more`;

// One answer from the site: what it sent back, or the reason it gave. Any
// trouble without a reason the page knows is "unavailable".
export type Answer = { ok: true; status: number; body: unknown } | { ok: false; code: string };

// lostAccess: the site said the Member is signed out or no longer has the
// grant, which is the page's to say, not a section's.
export type Lost = "signed_out" | "no_access";
export const lostAccess = (code: string): code is Lost => code === "signed_out" || code === "no_access";

function answered(status: number, body: unknown): Answer {
  if (status >= 200 && status < 300) return { ok: true, status, body };
  const code = (body as { code?: unknown } | null)?.code;
  const known = typeof code === "string" && (status === 404 || status === 409 || lostAccess(code));
  return { ok: false, code: known ? code : "unavailable" };
}

// look reads one of the admin routes, and ask sends one a change.
export async function look(path: string): Promise<Answer> {
  const reply = await pageRead(`/api/minecraft/admin/${path}`);
  return reply ? answered(reply.status, reply.body) : { ok: false, code: "unavailable" };
}

export async function ask(path: string, body: unknown, signal?: AbortSignal): Promise<Answer> {
  try {
    const res = await fetch(`/api/minecraft/admin/${path}`, {
      credentials: "same-origin",
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    return answered(res.status, await res.json().catch(() => null));
  } catch {
    return { ok: false, code: "unavailable" };
  }
}

export function got<T>(a: Answer, parse: (raw: unknown) => T | null): Got<T> {
  if (!a.ok) return a;
  const list = parse(a.body);
  return list === null ? { ok: false, code: "unavailable" } : { ok: true, list };
}

export const getPlayers = async () => got(await look("players"), parsePlayers);

export const getOperators = async () => got(await look("operators"), parseOperators);

export const getArchives = async (world: string) => got(await look(`archives?world=${encodeURIComponent(world)}`), parseArchives);

// Each change answers the reason it didn't go through, or "" when it did.
const reason = (a: Answer) => (a.ok ? "" : a.code);

export const changePlayer = async (operation: "add" | "remove", p: Player) =>
  reason(await ask("players", { operation, edition: p.edition, name: p.name }));

export const changeOperator = async (world: string, operation: "add" | "remove", p: Player) =>
  reason(await ask("operators", { world, operation, edition: p.edition, name: p.name }));

const RELEASE_TIMEOUT_MS = 12_000;

// releaseCopy asks for one kept copy to be released, once. Only an answer that
// names the world and the copy says it was.
export async function releaseCopy(world: string, copy: string): Promise<ReleaseResult | ReleaseRefusal | Lost> {
  const answer = await ask("archives/release", { world, archive: copy }, AbortSignal.timeout(RELEASE_TIMEOUT_MS));
  if (answer.ok) {
    const named = answer.body as { world?: unknown; released?: unknown } | null;
    return answer.status === 200 && named?.world === world && named?.released === copy ? "released" : "unconfirmed";
  }
  switch (answer.code) {
    case "signed_out":
    case "no_access":
    case "archive_not_found":
    case "no_newer_archive":
    case "restore_in_progress":
    case "unknown_world":
      return answer.code;
    default:
      return "unconfirmed";
  }
}
