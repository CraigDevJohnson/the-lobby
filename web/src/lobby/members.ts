// Lobby Admin's Members, read and changed through the site's
// /api/lobby/members routes, which check the lobby-admin grant first
// (internal/members). Every change answers the whole list as the site now
// has it, so the page shows what was saved rather than what was asked.
import type { Edition, Player } from "../minecraft/adminTools";
import { shortDate } from "../shortDate.ts";
import { SECTIONS, TOOLS, type Section, type ToolEntry } from "../tools.ts";

export type Member = {
  email: string;
  tools: string[];
  addedAt: Date | null;
  // When one of their Sign-in sessions was last used, right to the day;
  // null when they aren't signed in anywhere.
  lastHere: Date | null;
  devices: number;
};

export type Roster = { you: string; members: Member[] };

// The one change on its way. Every control waits for it, and when the site's
// answer leaves it in doubt the page names it.
export type Pending =
  | { kind: "grant"; email: string; tool: string; granted: boolean }
  | { kind: "remove"; email: string }
  | { kind: "sign-out"; email: string; self: boolean }
  // An add, with its player's trip to the allowlist when one was typed.
  | { kind: "add"; email: string }
  // A row's player on its way to the allowlist.
  | { kind: "allowlist"; email: string };

// Where the page says what a change did: in the Member's row, or under the
// list once their row is gone.
export type Place = { kind: "row"; email: string } | { kind: "list" };

// placeFor is the one rule for that place: the row while the list shows one
// for email, the list otherwise.
export function placeFor(r: Roster | null, email: string): Place {
  return r?.members.some((m) => m.email === email) ? { kind: "row", email } : { kind: "list" };
}

// rowsOf names the list's rows, so a line said about one list can tell when
// a Member has come or gone since. Changes to their Tools don't count.
export const rowsOf = (r: Roster) => r.members.map((m) => m.email).join("\n");

// Lobby Admin's own grant. Only the Owner command gives or takes it, so the
// page offers no box for it and the site refuses it (ADR 0013).
export const OWN_GRANT = "lobby-admin";

export const toolName = (id: string) => TOOLS.find((t) => t.id === id)?.name ?? id;

export type ToolGroup = { title: string; tools: ToolEntry[] };

// toolGroups is the page's boxes: The VIP Lobby's Tools in its sections and
// order, all but Lobby Admin. A section with nothing to offer has no group.
export function toolGroups(tools: readonly ToolEntry[]): ToolGroup[] {
  return (Object.keys(SECTIONS) as Section[])
    .map((section) => ({ title: SECTIONS[section], tools: tools.filter((t) => t.section === section && t.id !== OWN_GRANT) }))
    .filter((g) => g.tools.length > 0);
}

// The line in the row of a Member who holds Lobby Admin, in place of a box.
export const lobbyAdminLine = (self: boolean) =>
  `${self ? "You hold" : "Holds"} Lobby Admin, which only the Owner command gives or takes.`;

// The Tool whose players join through the Minecraft allowlist.
export const MINECRAFT = "minecraft";

// offersAllowlist says whether the page can offer to put a Member's player
// on the Minecraft allowlist. The site lets only minecraft-admin change it,
// so the person using the page needs it on their own row.
export function offersAllowlist(r: Roster): boolean {
  return r.members.some((m) => m.email === r.you && m.tools.includes("minecraft-admin"));
}

// The player name field's label, in Minecraft Admin's words. It can be left
// empty when inviting a Member.
export function playerLabel(edition: Edition, optional: boolean): string {
  const label = edition === "java" ? "Java account name" : "Bedrock gamertag";
  return optional ? `${label} (optional)` : label;
}

function date(raw: unknown): Date | null {
  if (typeof raw !== "string" || raw === "") return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

// parseRoster reads the site's list, the asker first and everyone else A to
// Z. A Member without a readable address is left out; anything else
// unreadable makes the whole list null.
export function parseRoster(raw: unknown): Roster | null {
  const r = (raw ?? {}) as { you?: unknown; members?: unknown };
  if (typeof r.you !== "string" || !Array.isArray(r.members)) return null;
  const members: Member[] = [];
  for (const entry of r.members) {
    const e = (entry ?? {}) as Record<string, unknown>;
    if (typeof e.email !== "string" || !e.email.includes("@")) continue;
    if (members.some((m) => m.email === e.email)) continue;
    const tools = Array.isArray(e.tools) ? e.tools.filter((t): t is string => typeof t === "string") : [];
    const devices = typeof e.devices === "number" && e.devices > 0 ? Math.floor(e.devices) : 0;
    members.push({ email: e.email, tools, addedAt: date(e.added_at), lastHere: date(e.last_here), devices });
  }
  const you = r.you;
  members.sort((a, b) => Number(b.email === you) - Number(a.email === you) || (a.email < b.email ? -1 : a.email > b.email ? 1 : 0));
  return { you, members };
}

// Grants the page has no box for (known lists the ones it has), which the
// site keeps on the record.
export const otherGrants = (m: Member, known: readonly string[]) => m.tools.filter((t) => !known.includes(t));

const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

// lastHereLine says when a Member was last here and on how many devices,
// in whole days of the reader's own calendar.
export function lastHereLine(m: Member, now: Date): string {
  if (!m.lastHere || m.devices === 0) return "Not signed in anywhere";
  const days = Math.round((midnight(now) - midnight(m.lastHere)) / 86_400_000);
  const when =
    days <= 0 ? "today" : days === 1 ? "yesterday" : days < 7 ? `${days} days ago` : `on ${shortDate(m.lastHere, now)}`;
  return `Last here ${when}, signed in on ${m.devices === 1 ? "1 device" : `${m.devices} devices`}`;
}

export function addedLine(m: Member, now: Date): string {
  return m.addedAt ? `Added ${shortDate(m.addedAt, now)}` : "";
}

// emailProblem says what is wrong with a typed address before the site is
// asked, by the site's own rule. Empty when it could be an address.
export function emailProblem(raw: string): string {
  const email = raw.trim();
  if (email === "") return "Type their email address.";
  const at = email.indexOf("@");
  const domain = email.slice(at + 1).replace(/^\.+|\.+$/g, "");
  if (at <= 0 || email.length > 254 || /\s/.test(email) || email.indexOf("@", at + 1) !== -1 || !domain.includes(".")) {
    return "That doesn’t look like an email address.";
  }
  return "";
}

// listedAs finds a typed address on the list as the site would read it,
// trimmed and in lower case, so an invite for a Member is answered before
// the site is asked.
export function listedAs(r: Roster, raw: string): string | null {
  const email = raw.trim().toLowerCase();
  return r.members.some((m) => m.email === email) ? email : null;
}

// The line to send a new Member, so they know where to go and which address
// to sign in with.
export function inviteText(origin: string, email: string): string {
  return `You’re invited to The Lobby. Go to ${origin}, choose Sign in and enter ${email}. You’ll get a code by email to finish signing in.`;
}

// What the page says when a change answered unclearly and the list couldn't
// be read again either, so nothing on screen shows what the site has. It
// names the change, so a Retry later still says which one it was.
export function unsureNote(p: Pending): string {
  switch (p.kind) {
    case "grant":
      return p.granted
        ? `We couldn’t tell whether ${p.email} can open ${toolName(p.tool)} now.`
        : `We couldn’t tell whether ${p.email} can still open ${toolName(p.tool)}.`;
    case "remove":
      return `We couldn’t tell whether ${p.email} was removed.`;
    case "sign-out":
      return p.self
        ? "We couldn’t tell whether your other devices were signed out."
        : `We couldn’t tell whether ${p.email} was signed out everywhere.`;
    case "add":
      return `We couldn’t tell whether ${p.email} was added.`;
    case "allowlist":
      return `We couldn’t tell whether ${p.email}’s player is on the allowlist.`;
  }
}

// What the page says once a Retry has read the list after such a change.
export const checkedNote = (p: Pending) => `${unsureNote(p)} The list now shows what the site has.`;

const COULD_NOT_TELL = "We couldn’t tell whether that change was saved. The list has been read again and shows what the site has.";

// What the page says after a change. code is empty when it went through;
// tool is the Tool's name as the page shows it.
export function grantOutcome(email: string, tool: string, granted: boolean, code: string): string {
  switch (code) {
    case "":
      return granted ? `${email} can open ${tool} now.` : `${email} can’t open ${tool} any more.`;
    case "owner_command":
      return "Lobby Admin is given and taken only with the Owner command.";
    case "not_member":
      return `${email} isn’t a Member any more.`;
    case "unknown_tool":
      return `The site doesn’t offer ${tool} any more.`;
    default:
      return COULD_NOT_TELL;
  }
}

// Whether the site emailed a new Member their invite (ADR 0014). An add's
// answer says, except where the site sends no email.
export type InviteEmail = "sent" | "failed";

// What the page says after an add. The invite line follows in every case,
// to copy and send another way.
export function addOutcome(email: string, code: string, invite?: InviteEmail): string {
  switch (code) {
    case "":
      if (invite === "sent") return `${email} is a Member. Their invite is on its way by email. To send it another way too:`;
      if (invite === "failed") return `${email} is added, but the email didn’t send. Send them this:`;
      return `${email} is a Member. Send them this:`;
    case "already_member":
      return `${email} is already a Member.`;
    case "invalid_email":
      return "That doesn’t look like an email address.";
    case "owner_command":
      return "Lobby Admin is given only with the Owner command. Nobody was added.";
    case "unknown_tool":
      return "One of those Tools isn’t offered any more. The list has been read again.";
    default:
      return `We couldn’t tell whether ${email} was added. The list has been read again and shows what the site has.`;
  }
}

// Remove's question, naming everything the removal deletes
// (store.DeleteMember) as Privacy does.
export const removeQuestion = (email: string) =>
  `Remove ${email}? This deletes their Tools, personal wish list, Google and iCloud calendar connections, remembered teams and any Member link, and can’t be undone.`;

// The site never knew a Member's player, so it can't take them off the
// allowlist. These lines end by naming Minecraft Admin, where that is done,
// which the page links for someone who can open it.
export const ALLOWLIST_STAYS = "If their player is on the Minecraft allowlist, it stays there until it’s removed on";
export const ALLOWLIST_NEEDED = "Their player isn’t on the Minecraft allowlist yet. Add it once you know it, on";

// Whether a removal that went through should say ALLOWLIST_STAYS.
export const leavesPlayerOnAllowlist = (m: Member, code: string) => code === "" && m.tools.includes(MINECRAFT);

// Whether an invite should say ALLOWLIST_NEEDED: it went through, gave
// Minecraft Launcher, came with no player, and the asker can add one.
export const invitedWithoutPlayer = (tools: readonly string[], player: Player | undefined, allowlist: boolean, code: string) =>
  code === "" && allowlist && tools.includes(MINECRAFT) && !player;

export function removeOutcome(email: string, code: string): string {
  switch (code) {
    case "":
      return `${email} is no longer a Member and is signed out everywhere.`;
    case "self":
      return "You can’t remove yourself.";
    case "not_member":
      return `${email} isn’t a Member any more.`;
    default:
      return COULD_NOT_TELL;
  }
}

export function signOutOutcome(email: string, self: boolean, code: string): string {
  switch (code) {
    case "":
      return self ? "Your other devices are signed out." : `${email} is signed out everywhere. They can sign in again.`;
    case "not_member":
      return `${email} isn’t a Member any more.`;
    default:
      return COULD_NOT_TELL;
  }
}

// One answer from the site: the list, a reason the change was refused, or
// why the page can't show the Members at all. An add's list also says how
// the invite email went.
export type Answer =
  | { kind: "roster"; roster: Roster; invite?: InviteEmail }
  | { kind: "refused"; code: string }
  | { kind: "signed-out" }
  | { kind: "denied" }
  | { kind: "access-failed" }
  | { kind: "unavailable" };

// The reasons a change is refused that the page can explain.
const REFUSALS = new Set(["already_member", "invalid_email", "unknown_tool", "not_member", "self", "owner_command"]);

export function readAnswer(status: number, body: unknown): Answer {
  if (status === 200) {
    const roster = parseRoster(body);
    if (!roster) return { kind: "unavailable" };
    const invite = (body as { invite?: unknown }).invite;
    return invite === "sent" || invite === "failed" ? { kind: "roster", roster, invite } : { kind: "roster", roster };
  }
  const code = (body as { code?: unknown } | null)?.code;
  if (status === 401 && code === "signed_out") return { kind: "signed-out" };
  if (status === 403 && code === "no_access") return { kind: "denied" };
  if (status === 503 && code === "access_unavailable") return { kind: "access-failed" };
  if (status >= 400 && status < 500 && typeof code === "string" && REFUSALS.has(code)) return { kind: "refused", code };
  return { kind: "unavailable" };
}

async function ask(path: string, body?: unknown): Promise<Answer> {
  try {
    const res = await fetch(`/api/lobby/members${path}`, {
      credentials: "same-origin",
      method: body === undefined ? "GET" : "POST",
      headers: { Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const answer: unknown = await res.json().catch(() => null);
    return readAnswer(res.status, answer);
  } catch {
    return { kind: "unavailable" };
  }
}

export const getRoster = () => ask("");
export const addMember = (email: string, tools: string[]) => ask("/add", { email: email.trim(), tools });
export const removeMember = (email: string) => ask("/remove", { email });
export const setGrant = (email: string, tool: string, granted: boolean) => ask("/grant", { email, tool, granted });
export const signOutMember = (email: string) => ask("/sign-out", { email });
