// The recap rule. A throwaway prototype for issue #247, with invented people
// and an invented story. Nothing here reads or writes the site.
//
// A person: { id, name, grants: [Tool id, ...] }
// A group:  { name, members: [person id, ...], writer: person id }
// A card:   { session, played_on, last_decision, objective, open_question }
// A recap:  { group, draft: card, standing }
//   standing: { kind: "draft" }                       never published
//           | { kind: "published", shown: card, at }  shown is what players get
//           | { kind: "withdrawn", at }               the published copy is gone
//
// The draft is the writer's one working copy. Publishing copies it into
// shown, so players keep what was published while the writer goes on editing.
// Every refused change returns { ok: false, reason } and changes nothing.

export const TEXTS = ["last_decision", "objective", "open_question"];
const PARTS = ["session", "played_on", ...TEXTS];
export const MAX_TEXT = 240;
export const MAX_SESSION = 999;

// utc reads a calendar day, "2026-12-12", as an instant, or NaN when it is
// not a real day.
export function utc(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return NaN;
  const at = Date.UTC(+m[1], m[2] - 1, +m[3]);
  return new Date(at).toISOString().startsWith(day) ? at : NaN;
}

// card reads whatever a writer sent into a card. A part that is missing or
// unreadable comes out empty, and publish refuses a card with an empty part.
export function card(raw) {
  const sent = raw ?? {};
  const session = Number(sent.session);
  const day = String(sent.played_on ?? "");
  const out = {
    session: Number.isInteger(session) && session >= 1 && session <= MAX_SESSION ? session : null,
    played_on: Number.isNaN(utc(day)) ? "" : day,
  };
  for (const part of TEXTS) out[part] = String(sent[part] ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
  return out;
}

export const missing = (c) => PARTS.filter((part) => !c[part]);

export function newRecap(group) {
  return { group, draft: card(), standing: { kind: "draft" } };
}

// save changes the working copy alone. What players get stays as it was.
export function save(recap, raw) {
  return { ...recap, draft: card(raw) };
}

export function publish(recap, at) {
  const gaps = missing(recap.draft);
  if (gaps.length) return { ok: false, reason: "incomplete", missing: gaps };
  return { ok: true, recap: { ...recap, standing: { kind: "published", shown: { ...recap.draft }, at } } };
}

// withdraw drops the published copy, so no later answer can carry it. The
// working copy stays, and publishing it again takes one press.
export function withdraw(recap, at) {
  if (recap.standing.kind !== "published") return { ok: false, reason: "not-published" };
  return { ok: true, recap: { ...recap, standing: { kind: "withdrawn", at } } };
}

// shown is the card players get: the published copy, or nothing.
export function shown(recap) {
  return recap.standing.kind === "published" ? recap.standing.shown : null;
}

export const holds = (person, grant) => person.grants.includes(grant);

// Reading takes both: a place in the group and Foundry player access. A
// Foundry grant alone reads nothing, and neither does a place in the group.
export function mayRead(person, group) {
  return group.members.includes(person.id) && holds(person, "foundry");
}

// Writing belongs to the group's one writer, who must still be able to read.
// Foundry Admin, which starts and stops the server, plays no part in it.
export function mayWrite(person, group) {
  return group.writer === person.id && mayRead(person, group);
}
