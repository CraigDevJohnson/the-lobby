// The one group that reads the Foundry recap (#402, #465): who is in it, who
// writes the recap and which campaign it plays. The Owner sets it on Lobby
// Admin and a Foundry Admin on the Foundry page, with the same form and rules.
// Each page asks a route of its own, which checks that grant first
// (internal/recap). An answer says whether a card is published and whether the
// draft holds anything, and never what either of them says.
import { pageRead } from "../pageReads.ts";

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

// A Foundry Admin's answer also names who they can choose. The Owner's page
// has the Members list for that.
export type AdminGroup = Group & { roster: string[] };

const isTexts = (v: unknown): v is string[] => Array.isArray(v) && v.every((each) => typeof each === "string");

// parseGroup reads the site's answer, or null when a part of it is missing:
// the page warns by published and draft, so it can't guess either.
export function parseGroup(raw: unknown): Group | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const { name, members, writer, campaign, campaigns, published, draft, revision } = r;
  if (typeof name !== "string" || typeof writer !== "string" || !isTexts(members)) return null;
  if (campaign !== null && (typeof campaign !== "string" || !campaign)) return null;
  if (!isTexts(campaigns) || campaigns.includes("")) return null;
  if (campaign !== null && !campaigns.includes(campaign)) return null;
  if (typeof published !== "boolean" || typeof draft !== "boolean" || !Number.isSafeInteger(revision)) return null;
  return { name, members, writer, campaign, campaigns, published, draft, revision: revision as number };
}

export function parseAdminGroup(raw: unknown): AdminGroup | null {
  const group = parseGroup(raw);
  const { roster } = (raw ?? {}) as Record<string, unknown>;
  return group && isTexts(roster) ? { ...group, roster } : null;
}

// Someone the form offers: whether they can open Foundry, and whether they are
// a Foundry Admin. admin is undefined where the page isn't told.
export type Choice = { email: string; foundry: boolean; admin?: boolean };

// Who is changing the group, and the route that answers them. choices is
// there when the answer itself says who can be chosen.
export type Route<G extends Group> = {
  by: "owner" | "admin";
  path: string;
  parse: (raw: unknown) => G | null;
  choices?: (group: G) => Choice[];
};
export const OWNER: Route<Group> = { by: "owner", path: "/api/lobby/recap", parse: parseGroup };
export const ADMIN = {
  by: "admin",
  path: "/api/foundry/recap/group",
  parse: parseAdminGroup,
  choices: (group) => group.roster.map((email) => ({ email, foundry: true })),
} satisfies Route<AdminGroup>;

// What has been changed in the form and not saved. The form is these over
// what the site has now, so a newer answer shows under them and a save can't
// undo a change it brought.
export type Edits = { name?: string; places: ReadonlyMap<string, boolean>; writer?: string; campaign?: string | null };
export const NO_EDITS: Edits = { places: new Map() };

// The form as it stands, its members in the list's order.
export type Form = { name: string; members: string[]; writer: string; campaign: string | null };

// formOf offers the listed Members and offered campaigns alone, so a Member
// or campaign that left the list is not sent. An unsaved campaign that is no
// longer offered falls back to the group's saved campaign rather than None.
export function formOf(g: Group, e: Edits, choices: Choice[]): Form {
  const listed = choices.map((c) => c.email);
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
export function listedEdits(e: Edits, choices: Choice[]): Edits {
  const listed = (email: string) => choices.some((c) => c.email === email);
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
export function differs(g: Group, form: Form, choices: Choice[]): boolean {
  const now = formOf(g, NO_EDITS, choices);
  return (
    tidied(form.name) !== g.name ||
    form.writer !== now.writer ||
    form.campaign !== now.campaign ||
    form.members.join("\n") !== now.members.join("\n")
  );
}

export const listOf = (parts: (string | false)[]) => new Intl.ListFormat("en-GB").format(parts.filter((part) => part !== false));

// saveQuestion is what the form asks before a save that can take something
// away besides what it changes, by the site's own rule, and "" for any other.
// Another writer, or none, takes the published card down and deletes the
// draft. A writer still named without a place loses only a card of their own,
// and no answer says whose the card is, so the question can't either.
export function saveQuestion(g: Group, form: Form, choices: Choice[], by: Route<Group>["by"]): string {
  const what = listOf([g.published && "the published card comes down", g.draft && "the draft is deleted"]);
  if (!what) return "";
  if (form.writer !== g.writer) {
    const who = g.writer ? `${g.writer} won’t be the writer any more` : `${form.writer} becomes the writer`;
    return `Save the group? ${who}, so ${what}. It can’t be undone.`;
  }
  if (!g.writer) {
    // The Owner's save also clears a writer who isn't a Member now, whom the
    // answer leaves out. A Foundry Admin's keeps one it wasn't told of.
    return by === "owner" ? `Save the group? If the last writer isn’t a Member any more, ${what}. It can’t be undone.` : "";
  }
  const losesPlace = g.members.includes(g.writer) && !form.members.includes(g.writer);
  const admin = choices.some((c) => c.email === g.writer && c.admin);
  if (!g.published || !losesPlace || admin) return "";
  return `Save the group? ${g.writer} is the writer and won’t have a place in the group. If they published the card and aren’t a Foundry Admin, it comes down. Giving the place back doesn’t bring it back.${g.draft ? " The draft stays." : ""}`;
}

// savedLine says what a save did, by what the site had before it and has now.
export function savedLine(before: Group, now: Group): string {
  const card = before.published && !now.published ? " The published card came down." : "";
  const draft = before.draft && !now.draft ? " The draft was deleted." : "";
  return `Group saved.${card}${draft}`;
}

// Why a save has no group for an answer. "lost" is a Member who is signed out
// or without the grant now. "unsure" may have been saved.
export type Refusal = "conflict" | "not_member" | "lost" | "unsure";

// What the form says of such a save, once it shows the group as the site has
// it.
export function refusedLine(why: Refusal, by: Route<Group>["by"]): string {
  switch (why) {
    case "conflict":
      return "The recap changed after this page read it, so nothing was saved. This is what the site has now.";
    case "not_member":
      return by === "owner"
        ? "Nothing was saved. Someone you chose isn’t a Member any more, or is being removed. This is what the site has now."
        : "Nothing was saved. Someone you chose can’t be chosen any more. This is what the site has now.";
    default:
      return "We couldn’t tell whether that change was saved. This is what the site has now.";
  }
}

// What the page says in place of a group it can't read. afterSave: the read
// that failed was to show what a save did.
export const unreadLine = (afterSave: boolean) =>
  afterSave
    ? "We couldn’t read the group just now. Check again to see whether your change was saved."
    : "We couldn’t read the group just now.";

export const standingLine = (g: Group) => (g.published ? "A card is published." : "No card is published.");

// The note beside a Member whose place in the group reads nothing yet.
export const placeNote = (c: Choice) => (c.foundry ? "" : "Can’t open Foundry yet");

// Why the Member the form names can't write yet, or "" when they can. A
// Foundry Admin writes without a place in the group.
export function writerNote(form: Form, choices: Choice[]): string {
  const c = choices.find((each) => each.email === form.writer);
  if (!c) return "";
  const placeless = !c.admin && !form.members.includes(c.email);
  if (placeless && c.admin === undefined) return `${c.email} needs a place in the group to write, unless they’re a Foundry Admin.`;
  const lacks = listOf([placeless && "a place in the group", !c.foundry && "Foundry"]);
  return lacks && `${c.email} can’t write yet. They need ${lacks}.`;
}

// "lost" is a Member who is signed out or without the grant now, and null a
// site that couldn't say.
export async function getGroup<G extends Group>(route: Route<G>, signal: AbortSignal): Promise<G | "lost" | null> {
  const got = await pageRead(route.path, { signal, timeoutMs: 10_000 });
  if (got?.status === 200) return route.parse(got.body);
  return refusalOf(got) === "lost" ? "lost" : null;
}

export type Saved<G extends Group> = { kind: "group"; group: G } | { kind: "refused"; why: Refusal };

const REFUSALS: Record<string, Refusal> = {
  "409 conflict": "conflict",
  "404 not_member": "not_member",
  "401 signed_out": "lost",
  "403 no_access": "lost",
};

type Answer = { status: number; body: unknown } | null;

const refusalOf = (got: Answer): Refusal => REFUSALS[`${got?.status} ${(got?.body as { code?: unknown } | null | undefined)?.code}`] ?? "unsure";

async function ask(path: string, body: object): Promise<Answer> {
  try {
    const res = await fetch(path, {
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

// saveGroup sends the whole form against the revision it was made from.
export async function saveGroup<G extends Group>(route: Route<G>, revision: number, { name, members, writer, campaign }: Form): Promise<Saved<G>> {
  const got = await ask(route.path, { revision, name, members, writer, campaign });
  const group = got?.status === 200 ? route.parse(got.body) : null;
  return group ? { kind: "group", group } : { kind: "refused", why: refusalOf(got) };
}
