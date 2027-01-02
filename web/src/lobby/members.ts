// Lobby Admin's Members, read and changed through the site's
// /api/lobby/members routes, which check the lobby-admin grant first
// (internal/members). Every change answers the whole list as the site now
// has it, so the page shows what was saved rather than what was asked.
import { pageRead } from "../pageReads.ts";
import type { Edition, Player } from "../minecraft/adminTools";
import { listOf } from "../recapGroup/group.ts";
import { shortDate } from "../shortDate.ts";
import { TOOLS, type ToolEntry } from "../tools.ts";

export type Member = {
  email: string;
  tools: string[];
  addedAt: Date | null;
  // When one of their Sign-in sessions was last used, right to the day;
  // null when they aren't signed in anywhere.
  lastHere: Date | null;
  devices: number;
  // Their removal stopped part way. They can't sign in, and all that is left
  // to do is to finish it.
  removing: boolean;
};

// sendsEmail: whether this site can email an invite, so the page offers to.
export type Roster = { you: string; members: Member[]; sendsEmail: boolean };

// A change to the Members on its way. When the site's answer leaves it in
// doubt the page names it.
export type Pending =
  | { kind: "grant"; email: string; tool: string; granted: boolean }
  | { kind: "remove"; email: string }
  | { kind: "sign-out"; email: string; self: boolean }
  // An add, with its player's trip to the allowlist when one was typed.
  | { kind: "add"; email: string }
  // A row's player on its way to the allowlist.
  | { kind: "allowlist"; email: string }
  // An invite on its way to a Member again. added: Email invite was pressed
  // in the add's result, not in their row.
  | { kind: "invite"; email: string; added: boolean };

// The one thing that every control waits for: a change to the Members on its
// way, the recap's group being saved, or the recap being read again before a
// row asks about its writer. That is Remove, or the tick that takes tool.
// stale is a list a failed read left on screen, which holds them until a read
// works.
export type Waiting = Pending | { kind: "recap" } | { kind: "look"; email: string; tool?: string } | { kind: "stale" };

// rowsOf names the list's rows, so a line said about one list can tell when
// a Member has come or gone since. Changes to their Tools don't count.
export const rowsOf = (r: Roster) => r.members.map((m) => m.email).join("\n");

// Lobby Admin's own grant. Only the Owner command gives or takes it, so the
// page offers no box for it and the site refuses it (ADR 0013).
export const OWN_GRANT = "lobby-admin";

export const toolName = (id: string) => TOOLS.find((t) => t.id === id)?.name ?? id;

export type ToolGroup = { title: string; tools: ToolEntry[] };

export function toolGroups(tools: readonly ToolEntry[]): ToolGroup[] {
  const choices = tools.filter((t) => t.id !== OWN_GRANT);
  return [
    { title: "Cabinets", tools: choices.filter((t) => t.kind === "cabinet") },
    { title: "Admin access", tools: choices.filter((t) => t.kind === "admin") },
  ].filter((g) => g.tools.length > 0);
}

// What a Member can open, in their row: the boxes' groups, order and names,
// with Lobby Admin left to its own line (lobbyAdminLine).
export function accessLine(m: Member): string {
  const lines = toolGroups(TOOLS).map((g) => {
    const held = g.tools.filter((t) => m.tools.includes(t.id)).map((t) => t.name);
    return held.length > 0 ? `${g.title}: ${listOf(held)}.` : g.title === "Cabinets" ? "No Cabinets." : "";
  });
  return lines.filter(Boolean).join(" ");
}

// The line in the row of a Member who holds Lobby Admin, in place of a box
// and, for someone else, of Remove, which would take it with them.
export const lobbyAdminLine = (self: boolean) =>
  self
    ? "You hold Lobby Admin. Only the Owner command gives or takes it."
    : "Holds Lobby Admin. Only the Owner command gives or takes it, or removes them.";

// The line in the row of a Member who is being removed, in place of their
// boxes. It says who can finish the removal, as removable has it.
export const removingLine = (m: Member): string =>
  m.tools.includes(OWN_GRANT)
    ? "Being removed. They can’t sign in. Only the Owner command can finish removing them."
    : "Being removed. They can’t sign in. Press Remove again to finish.";

// comesAlong is the Tool that a change to m's tool brings or leaves with it
// (tools.ts, includes): one given with it that they didn't have, or one they
// keep when it is taken. Undefined when there is none.
export function comesAlong(m: Member, tool: string, granted: boolean): string | undefined {
  const along = TOOLS.find((t) => t.id === tool)?.includes;
  return along && m.tools.includes(along) !== granted ? along : undefined;
}

// Why a box can't be unticked: its Tool comes with one they hold.
export const staysTicked = (tool: string, by: string) => `${tool} comes with ${by}, which they hold. Take that away first.`;

// Let's Plan Soccer is public (ALWAYS_SHOWN in tools.ts), so its grant opens
// nothing: it is what a Member's remembered teams and connected calendar need.
export const PUBLIC_TOOL = "soccer";

// The note under its box, which stands among boxes that decide who can open
// a Cabinet.
export const PUBLIC_NOTE = "Everyone can open it. This adds remembered teams and a connected calendar.";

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
  const r = (raw ?? {}) as { you?: unknown; members?: unknown; sends_email?: unknown };
  if (typeof r.you !== "string" || !Array.isArray(r.members)) return null;
  const members: Member[] = [];
  for (const entry of r.members) {
    const e = (entry ?? {}) as Record<string, unknown>;
    if (typeof e.email !== "string" || !e.email.includes("@")) continue;
    if (members.some((m) => m.email === e.email)) continue;
    const tools = Array.isArray(e.tools) ? e.tools.filter((t): t is string => typeof t === "string") : [];
    const devices = typeof e.devices === "number" && e.devices > 0 ? Math.floor(e.devices) : 0;
    members.push({ email: e.email, tools, addedAt: date(e.added_at), lastHere: date(e.last_here), devices, removing: e.removing === true });
  }
  const you = r.you;
  members.sort((a, b) => Number(b.email === you) - Number(a.email === you) || (a.email < b.email ? -1 : a.email > b.email ? 1 : 0));
  return { you, members, sendsEmail: r.sends_email === true };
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

// An address as the site reads it (store.NormalizeEmail): trimmed and in
// lower case, as the list has every Member's.
export const normalEmail = (raw: string) => raw.trim().toLowerCase();

// isListed says whether the list has a row for email, which is normalEmail's.
export const isListed = (r: Roster, email: string) => r.members.some((m) => m.email === email);

// removable says whether the page offers Remove for that row: someone else,
// who doesn't hold Lobby Admin. One who is being removed keeps it, to finish.
// Removing a Lobby Admin, or finishing that removal, is the Owner command's
// alone, as the site's route says.
export function removable(r: Roster, email: string): boolean {
  const m = r.members.find((m) => m.email === email);
  return !!m && m.email !== r.you && !m.tools.includes(OWN_GRANT);
}

export const isRemoving = (r: Roster, email: string) => r.members.some((m) => m.email === email && m.removing);

// offersBoxes says whether that row has its boxes: anyone listed who isn't
// being removed, whose access the site no longer changes.
export const offersBoxes = (r: Roster, email: string) => isListed(r, email) && !isRemoving(r, email);

// offersSignOut says whether that row has something to sign out: any device
// for someone else, and another device on the asker's own row, which keeps
// this one. A Member being removed is signed in nowhere that counts.
export function offersSignOut(r: Roster, email: string): boolean {
  const m = r.members.find((m) => m.email === email);
  return !!m && !m.removing && m.devices > (m.email === r.you ? 1 : 0);
}

// offersInvite says whether that row offers the invite again, to copy or to
// email: someone else who is
// signed in on no device, so the line to send may still be needed. The page
// can't tell that they never signed in, only that they are not now. A Member
// being removed can't use one.
export function offersInvite(r: Roster, email: string): boolean {
  const m = r.members.find((m) => m.email === email);
  return !!m && !m.removing && m.email !== r.you && m.devices === 0;
}

// The browser holds one selection, so at most one place says its invite line
// is selected: a Member's row, named by their address, or the add's result,
// named ADDED. An address has an "@", so ADDED names no row.
export const ADDED = "added";

export type CopyStep = "pressed" | "copied" | "failed";

// selectedAfter is the place that says so once Copy invite has been pressed
// in place, and again once the copy has come to something. A press ends what
// that place said, so a second failure there selects the line and is read out
// again. A failed copy selects its own line, which ends what any other place
// said, and so does a copy that works.
export function selectedAfter(selected: string | null, place: string, step: CopyStep): string | null {
  if (step === "failed") return place;
  if (step === "copied" || selected === place) return null;
  return selected;
}

// What the page says and asks of its rows, each about the Member it names.
export type RowNews = {
  pending: Waiting | null;
  asking: { email: string } | null;
  said: { email: string } | null;
  // The place whose invite line is selected (selectedAfter).
  selected: string | null;
};

// Whether a row shows its boxes and actions. locked: open, and Change access
// can't close it while the row asks or a change of its own is on its way.
export type RowState = "closed" | "open" | "locked";

// rowState is the state of the row of a Member with boxes. opened holds the
// rows that stay open until the Owner closes them (openedBy).
export function rowState(email: string, opened: ReadonlySet<string>, { pending, asking, said, selected }: RowNews): RowState {
  if (asking?.email === email || ownChange(email, pending)) return "locked";
  return opened.has(email) || said?.email === email || selected === email ? "open" : "closed";
}

// ownChange is whether the change on its way began in email's row. An add,
// and an invite emailed from the add's result, began in Invite a Member, and
// stay its own when that result goes while they are on their way.
function ownChange(email: string, pending: Waiting | null): boolean {
  if (!pending || !("email" in pending) || pending.email !== email) return false;
  return pending.kind !== "add" && !(pending.kind === "invite" && pending.added);
}

// openedBy adds to opened every row that news opens, so a row stays open
// after its question, its change or its words have gone, and drops those with
// no boxes any more. It is opened itself when nothing changes.
export function openedBy(opened: ReadonlySet<string>, r: Roster, news: RowNews): ReadonlySet<string> {
  const now = r.members.map((m) => m.email).filter((email) => offersBoxes(r, email) && rowState(email, opened, news) !== "closed");
  return now.length === opened.size && now.every((email) => opened.has(email)) ? opened : new Set(now);
}

// What a change's outcome says about a Member's row, as the list it answered
// with had it: their Tools and devices and whether they are being removed, or
// null once they have no row.
export type Seen = { tools: readonly string[]; devices: number; removing: boolean } | null;

export function seenIn(r: Roster, email: string): Seen {
  const m = r.members.find((m) => m.email === email);
  return m ? { tools: m.tools, devices: m.devices, removing: m.removing } : null;
}

const sameSeen = (a: Seen, b: Seen) =>
  a === null || b === null
    ? a === b
    : a.removing === b.removing &&
      a.devices === b.devices &&
      a.tools.length === b.tools.length &&
      a.tools.every((t) => b.tools.includes(t));

// stillSaid keeps an outcome while a newer list still has that Member's row
// as the change left it, so a read that finds nothing new leaves it where
// the Owner is looking. Once their row has changed, it no longer says what
// is there.
export const stillSaid = <T extends { email: string; seen: Seen }>(said: T | null, r: Roster): T | null =>
  said && sameSeen(said.seen, seenIn(r, said.email)) ? said : null;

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
    case "grant": {
      const does = p.tool === PUBLIC_TOOL ? "use remembered teams and a connected calendar in" : "open";
      return p.granted
        ? `We couldn’t tell whether ${p.email} can ${does} ${toolName(p.tool)} now.`
        : `We couldn’t tell whether ${p.email} can still ${does} ${toolName(p.tool)}.`;
    }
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
    case "invite":
      return `We couldn’t tell whether the invite to ${p.email} was sent.`;
  }
}

// What a problem panel says of a change in doubt. The list shows what became
// of any change but an email, which it can't tell.
export const doubtNote = (p: Pending) =>
  p.kind === "invite" ? unsureNote(p) : `${unsureNote(p)} Retry to see what the site has.`;

// What the page says once a Retry has read the list after such a change.
export const checkedNote = (p: Pending) =>
  p.kind === "invite" ? inviteOutcome(p.email, "unavailable", true) : `${unsureNote(p)} The list now shows what the site has.`;

// listFailedNote is said when the Members can't be read: the change in doubt
// (unsure) when there is one. Without one it promises only that reading
// changed nothing, since a change made just before may well have been saved.
export const listFailedNote = (unsure: string) => unsure || "Anything already saved is kept.";

// staysInDoubt says whether a change is held, and named on the page until a
// list comes back: its own answer (code) left it unconfirmed, and the read
// after it (after) showed no list, because the Members or the person's
// access couldn't be read. A read that finds them signed out, or without
// Lobby Admin, ends what the page says about the Members, so it drops it.
export const staysInDoubt = (code: string, after: Answer["kind"]) =>
  code === "unavailable" && (after === "unavailable" || after === "access-failed");

// outcomeSaid says whether a change's own outcome is said once it is done:
// not while it is held in doubt, which the problem panels name and the next
// list says, and not once the change or the read after it (after) found the
// person signed out or without Lobby Admin, when the page says nothing about
// the Members.
export const outcomeSaid = (code: string, after: Answer["kind"]) =>
  !staysInDoubt(code, after) && after !== "signed-out" && after !== "denied";

const COULD_NOT_TELL = "We couldn’t tell whether that change was saved. The list has been read again and shows what the site has.";

// What a change the site refused as not_member says. listed says whether
// the list on screen has a row for the address, which is where it is said.
// Without one, under the list, the Member is gone. With one, that row is the
// address invited again, or a Member still being removed, and shows them as
// the site has them now.
const notMember = (email: string, listed: boolean) =>
  listed
    ? `That change wasn’t made: ${email} was removed and invited again, or is being removed. The list shows them as they are now.`
    : `${email} isn’t a Member any more.`;

// What the page says after a change. code is empty when it went through;
// tool is the Tool's name as the page shows it; listed is notMember's; along
// is the name of the Tool comesAlong found.
export function grantOutcome(email: string, id: string, granted: boolean, code: string, listed: boolean, along?: string): string {
  const tool = toolName(id);
  switch (code) {
    case "":
      if (id === PUBLIC_TOOL) {
        return granted
          ? `${email} can use remembered teams and a connected calendar in ${tool} now.`
          : `${email} can’t use remembered teams or a connected calendar in ${tool} any more. Everyone can still open it.`;
      }
      if (granted) return `${email} can open ${along ? `${tool} and ${along}` : tool} now.`;
      return `${email} can’t open ${tool} any more.${along ? ` They can still open ${along}.` : ""}`;
    case "included": {
      const by = TOOLS.find((t) => t.includes === id);
      return by ? staysTicked(tool, by.name) : `Remove their admin access before removing access to ${tool}.`;
    }
    case "owner_command":
      return "Lobby Admin is given and taken only with the Owner command.";
    case "not_member":
      return notMember(email, listed);
    case "unknown_tool":
      return `The site doesn’t offer ${tool} any more.`;
    default:
      return COULD_NOT_TELL;
  }
}

// Whether the site emailed a Member their invite (ADR 0014). The answer to an
// add, or to an invite sent again, says, except where the site sends no email.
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
      return "One of those Cabinets isn’t offered any more. The list has been read again.";
    default:
      return `We couldn’t tell whether ${email} was added. The list has been read again and shows what the site has.`;
  }
}

// What the page says after emailing a Member's invite again. Where it didn't
// go, or may not have, the line to copy is there to send another way.
export function inviteOutcome(email: string, code: string, listed: boolean, invite?: InviteEmail): string {
  switch (code) {
    case "":
      return invite === "sent"
        ? `The invite to ${email} is on its way by email.`
        : `The email to ${email} didn’t send. Try again, or copy the invite and send it yourself.`;
    case "not_member":
      return listed ? `No email was sent: ${email} is being removed, or was removed and invited again.` : `${email} isn’t a Member any more, so no email was sent.`;
    case "no_email":
      return "This site doesn’t send email. Copy the invite and send it yourself.";
    default:
      return `We couldn’t tell whether the invite to ${email} was sent. If you email it again, they may get it twice.`;
  }
}

// Remove's question, naming everything the removal ends and deletes
// (store.DeleteMember) in Privacy's words, with what it does to the Foundry
// recap for the Member who writes it (removalEnds).
export const removeQuestion = (email: string, recap = "") =>
  `Remove ${email}? This ends their access to their Cabinets and deletes their personal wish list, connected calendars, remembered teams and any Member link.${recap && ` ${recap}`} It can’t be undone.`;

// asksForPlayer says whether the row asks for a Member's player after this
// change: a grant that went through and gave them Minecraft, by its own box
// or along with Minecraft Admin's, made by someone who can put the player on
// the allowlist.
export const asksForPlayer = (tool: string, granted: boolean, along: string | undefined, allowlist: boolean, code: string) =>
  code === "" && granted && (tool === MINECRAFT || along === MINECRAFT) && allowlist;

// Said in the row after the outcome of the tick that opens that question,
// while it is open, to assistive technology: on screen the question is there
// to see.
export const QUESTION_FOLLOWS = "A question about their player name follows.";

// The site never knew a Member's player, so it can't say whether one is on
// the allowlist or take one off. These lines end by naming Minecraft Admin,
// where that is done, which the page links for someone who can open it.
export const ALLOWLIST_STAYS = "If their player is on the Minecraft allowlist, it stays there until you remove it on";
export const ALLOWLIST_NEEDED = "If their player isn’t on the Minecraft allowlist yet, add it on";

// playerMayStay is the one rule for saying ALLOWLIST_STAYS: after a change
// that went through and ended a Member's Minecraft, by taking it or
// removing them, when they held it or the asker can change the allowlist
// (allowlist), either of which may have put their player there.
export function playerMayStay(p: Pending, m: Member, allowlist: boolean, code: string): boolean {
  const ends = p.kind === "remove" || (p.kind === "grant" && p.tool === MINECRAFT && !p.granted);
  return ends && code === "" && (allowlist || m.tools.includes(MINECRAFT));
}

// Whether an invite should say ALLOWLIST_NEEDED: it went through, gave
// Minecraft, came with no player, and the asker can add one.
export const invitedWithoutPlayer = (tools: readonly string[], player: Player | undefined, allowlist: boolean, code: string) =>
  code === "" && allowlist && tools.includes(MINECRAFT) && !player;

export function removeOutcome(email: string, code: string, listed: boolean): string {
  switch (code) {
    case "":
      return `${email} is no longer a Member and is signed out everywhere.`;
    case "self":
      return "You can’t remove yourself.";
    case "owner_command":
      return `${email} holds Lobby Admin, so only the Owner command removes them.`;
    case "not_member":
      return notMember(email, listed);
    default:
      return `We couldn’t tell whether ${email} was removed. If they’re still listed, press Remove again to finish.`;
  }
}

// What a row asks before it signs a Member out, and its two answers. The
// Owner's own row signs out their other devices and leaves this one.
export function signOutAsk(email: string, self: boolean) {
  return {
    question: self
      ? "Sign out your other devices? This one stays signed in."
      : `Sign out ${email} everywhere? They’ll need to sign in again on each device.`,
    keep: "Keep them signed in",
    confirm: "Yes, sign out",
  };
}

// removing says that the list now has them as being removed, which a page
// that was behind didn't know when it offered the sign-out. They can't sign
// in again.
export function signOutOutcome(email: string, self: boolean, code: string, listed: boolean, removing: boolean): string {
  switch (code) {
    case "":
      if (self) return "Your other devices are signed out.";
      return removing ? `${email} is signed out everywhere.` : `${email} is signed out everywhere. They can sign in again.`;
    case "not_member":
      return notMember(email, listed);
    default:
      return COULD_NOT_TELL;
  }
}

// One answer from the site: the list, a reason the change was refused, or
// why the page can't show the Members at all. The list after an add or an
// invite sent again also says how the email went.
export type Answer =
  | { kind: "roster"; roster: Roster; invite?: InviteEmail }
  | { kind: "refused"; code: string }
  | { kind: "signed-out" }
  | { kind: "denied" }
  | { kind: "access-failed" }
  | { kind: "unavailable" };

// The reasons a change is refused that the page can explain.
const REFUSALS = new Set(["already_member", "invalid_email", "unknown_tool", "not_member", "self", "owner_command", "included", "no_email"]);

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

async function ask(path: string, body: object): Promise<Answer> {
  try {
    const res = await fetch(`/api/lobby/members${path}`, {
      credentials: "same-origin",
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const answer: unknown = await res.json().catch(() => null);
    return readAnswer(res.status, answer);
  } catch {
    return { kind: "unavailable" };
  }
}

export async function getRoster(signal?: AbortSignal): Promise<Answer> {
  const reply = await pageRead("/api/lobby/members", { signal });
  return reply ? readAnswer(reply.status, reply.body) : { kind: "unavailable" };
}

export const addMember = (email: string, tools: string[]) => ask("/add", { email: email.trim(), tools });
export const removeMember = (email: string) => ask("/remove", { email });
export const setGrant = (email: string, tool: string, granted: boolean) => ask("/grant", { email, tool, granted });
export const signOutMember = (email: string) => ask("/sign-out", { email });
export const emailInvite = (email: string) => ask("/invite", { email });
