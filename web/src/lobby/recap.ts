// Lobby Admin's Foundry recap card (#402): the one group that reads the
// "Previously on…" card and the Member who writes it, through the site's
// /api/lobby/recap, which checks the lobby-admin grant first (internal/recap,
// ADR 0023). The answer says whether a card is published and whether the
// draft holds anything. It never says what either of them says, and this page
// asks no route that would.
import { pageRead } from "../pageReads.ts";
import type { Member, Roster } from "./members";

// The Tool whose page shows the card. The group's players and its writer need
// it as well as their place.
export const FOUNDRY = "foundry";

// As many characters as the site keeps of a group's name.
export const NAME_LIMIT = 60;

// The group as the site has it. members and writer are current memberships
// alone, writer is "" for nobody, and campaign is null for none.
export type Group = {
  name: string;
  members: string[];
  writer: string;
  campaign: string | null;
  campaigns: string[];
  published: boolean;
  draft: boolean;
  revision: number;
};

// parseGroup reads the site's answer, or null when a part of it is missing:
// the page warns by published and draft, so it can't guess either.
export function parseGroup(raw: unknown): Group | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const { name, members, writer, campaign, campaigns, published, draft, revision } = r;
  if (typeof name !== "string" || typeof writer !== "string") return null;
  if (!Array.isArray(members) || !members.every((m): m is string => typeof m === "string")) return null;
  if (campaign !== null && (typeof campaign !== "string" || !campaign)) return null;
  if (!Array.isArray(campaigns) || !campaigns.every((c): c is string => typeof c === "string" && c.length > 0)) return null;
  if (campaign !== null && !campaigns.includes(campaign)) return null;
  if (typeof published !== "boolean" || typeof draft !== "boolean" || !Number.isSafeInteger(revision)) return null;
  return { name, members, writer, campaign, campaigns, published, draft, revision: revision as number };
}

// What the Owner has changed in the form and not saved. The form is these
// over what the site has now, so a newer answer shows under them and a save
// can't undo a change it brought.
export type Edits = { name?: string; places: ReadonlyMap<string, boolean>; writer?: string; campaign?: string | null };
export const NO_EDITS: Edits = { places: new Map() };

// The form as it stands, its members in the list's order.
export type Form = { name: string; members: string[]; writer: string; campaign: string | null };

// formOf offers the listed Members and offered campaigns alone, so a Member
// or campaign that left the list is not sent. An unsaved campaign that is no
// longer offered falls back to the group's saved campaign rather than None.
export function formOf(g: Group, e: Edits, r: Roster): Form {
  const listed = r.members.map((m) => m.email);
  const writer = e.writer ?? g.writer;
  const saved = g.campaign !== null && g.campaigns.includes(g.campaign) ? g.campaign : null;
  const campaign =
    e.campaign === null
      ? null
      : e.campaign !== undefined && g.campaigns.includes(e.campaign)
        ? e.campaign
        : saved;
  return {
    name: e.name ?? g.name,
    members: listed.filter((email) => e.places.get(email) ?? g.members.includes(email)),
    writer: listed.includes(writer) ? writer : "",
    campaign,
  };
}

// listedEdits drops what was chosen for an address the list no longer has, so
// one invited again starts with no place.
export function listedEdits(e: Edits, r: Roster): Edits {
  const listed = (email: string) => r.members.some((m) => m.email === email);
  return {
    name: e.name,
    places: new Map([...e.places].filter(([email]) => listed(email))),
    writer: e.writer && !listed(e.writer) ? undefined : e.writer,
    campaign: e.campaign,
  };
}

// A name as the site keeps it.
const tidied = (name: string) => name.trim().replace(/\s+/g, " ");

// differs says whether the form has anything to save.
export function differs(g: Group, form: Form, r: Roster): boolean {
  const now = formOf(g, NO_EDITS, r);
  return (
    tidied(form.name) !== g.name ||
    form.writer !== now.writer ||
    form.campaign !== now.campaign ||
    form.members.join("\n") !== now.members.join("\n")
  );
}

const listOf = (parts: (string | false)[]) => new Intl.ListFormat("en-GB").format(parts.filter((part) => part !== false));

// What a save takes away besides what it changes, by the site's own rule.
// Another writer, or none, takes the published card down and deletes the
// draft. A writer still named without a place takes down the card alone.
// A draft with no writer was left by one who is no longer a Member, and any
// save deletes it.
export function saveEnds(g: Group, form: Form): { card: boolean; draft: boolean } {
  const another = form.writer !== g.writer || g.writer === "";
  return {
    card: g.published && (another || !form.members.includes(form.writer)),
    draft: g.draft && another,
  };
}

// saveQuestion is what the card asks before such a save, and "" for a save
// that takes nothing away.
export function saveQuestion(g: Group, form: Form): string {
  const { card, draft } = saveEnds(g, form);
  if (!card && !draft) return "";
  if (g.writer === "") return "Save the group? The last writer isn’t a Member any more, so the draft they left is deleted. It can’t be undone.";
  if (form.writer === g.writer) {
    return `Save the group? ${g.writer} writes the recap and won’t have a place in the group, so the published card comes down. Giving the place back doesn’t bring it back.${g.draft ? " Their draft stays." : ""}`;
  }
  const what = listOf([card && "the published card comes down", draft && "their draft is deleted"]);
  return `Save the group? ${g.writer} won’t write the recap any more, so ${what}. It can’t be undone.`;
}

// savedLine says what a save did, by what the site had before it and has now.
export function savedLine(before: Group, now: Group): string {
  const card = before.published && !now.published ? " The published card came down." : "";
  const draft = before.draft && !now.draft ? " The draft was deleted." : "";
  return `Group saved.${card}${draft}`;
}

// Why a save has no group for an answer. "lost" is a Member who is signed out
// or without Lobby Admin now. "unsure" may have been saved.
export type Refusal = "conflict" | "not_member" | "lost" | "unsure";

// What the card says of such a save, once it shows the group as the site has
// it.
export function refusedLine(why: Refusal): string {
  switch (why) {
    case "conflict":
      return "The recap changed after this page read it, so nothing was saved. This is what the site has now.";
    case "not_member":
      return "Nothing was saved. Someone you chose isn’t a Member any more, or is being removed. This is what the site has now.";
    default:
      return "We couldn’t tell whether that change was saved. This is what the site has now.";
  }
}

// What the card says in place of a group it can't read. afterSave: the read
// that failed was to show what a save did.
export const unreadLine = (afterSave: boolean) =>
  afterSave
    ? "We couldn’t read the group just now. Check again to see whether your change was saved."
    : "We couldn’t read the group just now.";

export const standingLine = (g: Group) => (g.published ? "A card is published." : "No card is published.");

const opensFoundry = (m: Member) => m.tools.includes(FOUNDRY);

// The note beside a Member whose place in the group reads nothing yet.
export const placeNote = (m: Member) => (opensFoundry(m) ? "" : "Can’t open Foundry yet");

// Why the Member the form names can't write yet, or "" when they can.
export function writerNote(form: Form, r: Roster): string {
  const m = r.members.find((m) => m.email === form.writer);
  if (!m) return "";
  const lacks = listOf([!form.members.includes(m.email) && "a place in the group", !opensFoundry(m) && "Foundry"]);
  return lacks && `${m.email} can’t write yet. They need ${lacks}.`;
}

// The line in the writer's row.
export const writerLine = (self: boolean) => (self ? "You write the Foundry recap." : "Writes the Foundry recap.");

// mayWrite says whether email may be the recap's writer. null is a group the
// page couldn't read, whose writer may be anyone.
export const mayWrite = (g: Group | null, email: string) => !g || g.writer === email;

// removalEnds is what removing a Member does to the recap, for Remove's
// question. It is "" for anyone but the writer.
export function removalEnds(g: Group | null, email: string): string {
  if (!g) return "If they write the Foundry recap, its published card comes down, its draft is deleted and its group has no writer.";
  if (g.writer !== email) return "";
  const what = listOf([g.published && "its published card comes down", g.draft && "its draft is deleted", "its group has no writer"]);
  return `They write the Foundry recap, so ${what}.`;
}

// takesCardDown says whether taking Foundry from a Member is asked about
// first: they write the recap and a card is published, or the page can't tell.
export const takesCardDown = (g: Group | null, email: string) => !g || (g.writer === email && g.published);

// What a row asks before it takes Foundry from the recap's writer, and its
// two answers. A newer answer from the site can change the words while the
// question is open, to a card that is not published any more.
export function foundryAsk(g: Group | null, email: string, self: boolean) {
  const stays = "Giving Foundry back doesn’t bring it back.";
  const does = !g
    ? `We couldn’t read the Foundry recap. If ${self ? "you" : "they"} write it, its published card comes down. ${stays}`
    : takesCardDown(g, email)
      ? `${self ? "You" : "They"} write the Foundry recap, so its published card comes down. ${stays}${g.draft ? " The draft stays." : ""}`
      : "No recap card comes down.";
  return {
    question: `Take Foundry from ${self ? "yourself" : email}? ${does}`,
    keep: "Keep Foundry",
    confirm: "Yes, take Foundry",
  };
}

async function ask(body: object): Promise<{ status: number; body: unknown } | null> {
  try {
    const res = await fetch("/api/lobby/recap", {
      credentials: "same-origin",
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    return { status: res.status, body: await res.json() };
  } catch {
    return null;
  }
}

// getGroup asks the site, and answers null when it couldn't say.
export async function getGroup(signal?: AbortSignal): Promise<Group | null> {
  const got = await pageRead("/api/lobby/recap", { signal, timeoutMs: 10_000 });
  return got?.status === 200 ? parseGroup(got.body) : null;
}

export type Saved = { kind: "group"; group: Group } | { kind: "refused"; why: Refusal };

const REFUSALS: Record<string, Refusal> = {
  "409 conflict": "conflict",
  "404 not_member": "not_member",
  "401 signed_out": "lost",
  "403 no_access": "lost",
};

// saveGroup sends the whole form against the revision it was made from.
export async function saveGroup(revision: number, { name, members, writer, campaign }: Form): Promise<Saved> {
  const got = await ask({ revision, name, members, writer, campaign });
  const group = got?.status === 200 ? parseGroup(got.body) : null;
  if (group) return { kind: "group", group };
  const code = (got?.body as { code?: unknown } | null | undefined)?.code;
  return { kind: "refused", why: REFUSALS[`${got?.status} ${code}`] ?? "unsure" };
}
