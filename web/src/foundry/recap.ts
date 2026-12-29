// The "Previously on…" recap on the Foundry page (ADR 0023,
// .impeccable/surfaces/route-foundry.md): what the site's answers mean, the
// words the page says about them, and what the writer's draft goes through
// between a keystroke and a published card. No DOM and no requests here, so
// Node's test runner can check it (recap.test.ts). recapRequests.ts sends.
import { instant } from "../instant.ts";

export const TEXTS = ["last_decision", "objective", "open_question"] as const;
export const PARTS = ["session", "played_on", ...TEXTS] as const;
export type Part = (typeof PARTS)[number];

export const LABELS: Record<Part, string> = {
  session: "Session",
  played_on: "Date played",
  last_decision: "Last decision",
  objective: "Current objective",
  open_question: "Open question",
};

const MAX_SESSION = 999;
export const MAX_TEXT = 240;

// A card as the site keeps it. An empty part is null for the session and ""
// for the rest.
export type Card = { session: number | null } & Record<Exclude<Part, "session">, string>;

// The same parts as the form's fields hold them, before the site tidies them.
export type Form = Record<Part, string>;

export const formOf = (card: Card): Form => ({ ...card, session: card.session === null ? "" : String(card.session) });

const sameParts = <T extends Card | Form>(a: T, b: T) => PARTS.every((part) => a[part] === b[part]);

const missing = (card: Card): Part[] => PARTS.filter((part) => !card[part]);
export const isEmpty = (card: Card) => missing(card).length === PARTS.length;

// dayAt reads a calendar day, "2026-12-12", as an instant, or NaN when it is
// not a real day.
function dayAt(day: string): number {
  const at = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : NaN;
  return Number.isNaN(at) || !new Date(at).toISOString().startsWith(day) ? NaN : at;
}

// Go's unicode.IsSpace counts U+0085, which \s leaves out.
const tidied = (text: string) =>
  [...text.replace(/[\s\u0085]+/g, " ").trim()].slice(0, MAX_TEXT).join("").trim();

// asStored is the card the site keeps for a form (NewRecapCard in
// internal/store/recap.go). The page needs it only to tell, after a lost
// answer or a conflict, whether the draft it reads is the one in the form.
export function asStored(form: Form): Card {
  const session = Number(form.session);
  return {
    session: Number.isInteger(session) && session >= 1 && session <= MAX_SESSION ? session : null,
    played_on: Number.isNaN(dayAt(form.played_on)) ? "" : form.played_on,
    last_decision: tidied(form.last_decision),
    objective: tidied(form.objective),
    open_question: tidied(form.open_question),
  };
}

// typed is what a field takes of what was typed into it. A session is a
// number of up to three digits, so the field never shows one the site drops.
export const typed = (part: Part, value: string) =>
  part === "session" ? value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 3) : value;

// charactersLeft is the line under a text that is nearly full, or "".
export function charactersLeft(text: string): string {
  const left = Math.max(0, MAX_TEXT - text.length);
  if (left > 40) return "";
  return left === 1 ? "1 character left" : `${left} characters left`;
}

// ---- the site's answers ----

export type Standing = { kind: "draft" } | { kind: "published" | "withdrawn"; at: number };

// The answer to a Member who can write. changed says that a card is published
// and this draft differs from it.
export type Draft = { card: Card; standing: Standing; changed: boolean; revision: number };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string";

function parseCard(raw: unknown): Card | null {
  if (!isObject(raw)) return null;
  const { session, played_on, last_decision, objective, open_question } = raw;
  if (session !== null && !(typeof session === "number" && Number.isInteger(session) && session >= 1 && session <= MAX_SESSION)) return null;
  if (!isText(played_on) || (played_on !== "" && Number.isNaN(dayAt(played_on)))) return null;
  if (!isText(last_decision) || !isText(objective) || !isText(open_question)) return null;
  return { session, played_on, last_decision, objective, open_question };
}

function parseStanding(raw: unknown): Standing | null {
  if (!isObject(raw)) return null;
  if (raw.kind === "draft") return { kind: "draft" };
  if (raw.kind !== "published" && raw.kind !== "withdrawn") return null;
  const at = instant(raw.at);
  return at === undefined ? null : { kind: raw.kind, at };
}

function parseDraft(raw: unknown): Draft | null {
  if (!isObject(raw)) return null;
  const card = parseCard(raw.draft);
  const standing = parseStanding(raw.standing);
  const { changed, revision } = raw;
  if (!card || !standing || typeof changed !== "boolean" || typeof revision !== "number" || !Number.isSafeInteger(revision)) return null;
  return { card, standing, changed, revision };
}

const codeOf = (body: unknown) => (isObject(body) ? body.code : undefined);

// The site's word that this Member may not read or write a recap. A 403 with
// another code, or from in front of the site, says nothing about that.
const noAccess = (status: number, body: unknown) => status === 403 && codeOf(body) === "no_access";

// What a read of the players' card came back with. "refused" is an answer
// about access, which the status request speaks for. writer is for the group's
// writer and every Foundry Admin, and admin for a Foundry Admin alone.
export type RecapRead =
  | { kind: "recap"; card: Card | null; writer: boolean; admin: boolean }
  | { kind: "refused" }
  | { kind: "failed" };

export function readRecap(status: number, body: unknown): RecapRead {
  if (noAccess(status, body)) return { kind: "recap", card: null, writer: false, admin: false };
  if (status === 401 || status === 403) return { kind: "refused" };
  if (status !== 200 || !isObject(body)) return { kind: "failed" };
  const writer = body.writer === true;
  const admin = body.admin === true;
  if (body.recap === null) return { kind: "recap", card: null, writer, admin };
  const card = parseCard(body.recap);
  return card && missing(card).length === 0 ? { kind: "recap", card, writer, admin } : { kind: "failed" };
}

// "ended": the site says this Member can't write the recap.
export type DraftRead = { kind: "draft"; draft: Draft } | { kind: "ended" } | { kind: "failed" };

export function readDraft(status: number, body: unknown): DraftRead {
  if (noAccess(status, body)) return { kind: "ended" };
  const draft = status === 200 ? parseDraft(body) : null;
  return draft ? { kind: "draft", draft } : { kind: "failed" };
}

// What the site said to a save, a publish or a withdrawal. "failed" is an
// answer that says nothing changed. "stale" says the record is no longer the
// one the page read. "unsure" says nothing of the outcome: the site answers
// 503 unavailable also when its table took the change and the reply was lost.
export type ChangeAnswer =
  | { kind: "done"; draft: Draft }
  | { kind: "incomplete"; missing: Part[] }
  | { kind: "ended" }
  | { kind: "failed" }
  | { kind: "stale" }
  | { kind: "unsure" };

export function readChange(status: number, body: unknown): ChangeAnswer {
  if (noAccess(status, body)) return { kind: "ended" };
  if (status === 200) {
    const draft = parseDraft(body);
    return draft ? { kind: "done", draft } : { kind: "unsure" };
  }
  const code = codeOf(body);
  if (status === 409) return { kind: "stale" };
  if (status === 400 && code === "incomplete" && isObject(body) && Array.isArray(body.missing)) {
    const named = body.missing;
    return { kind: "incomplete", missing: PARTS.filter((part) => named.includes(part)) };
  }
  if (status >= 500 && code !== "access_unavailable") return { kind: "unsure" };
  return { kind: "failed" };
}

// What a change came to. After a stale or lost answer the page reads the
// draft again, and that read is the "reread". "unknown" is when it failed too.
export type Outcome =
  | Exclude<ChangeAnswer, { kind: "stale" | "unsure" }>
  | { kind: "reread"; draft: Draft }
  | { kind: "unknown" };

// ---- what the page holds ----

// What players get, as this page last heard.
export type Players = { kind: "none" } | { kind: "card"; card: Card } | { kind: "failed" };

// Whether the words in the form are the site's draft yet.
//   kept:     they are. saved is false until one is saved on this visit.
//   unsaved:  they wait for the pause in typing that sends them.
//   saving:   sent is on its way. The form can move on meanwhile. again is
//             the writer's own Try again.
//   failed:   the site did not take them. Typing or Try again sends them.
//   conflict: the draft holds other words, saved somewhere else since. The
//             writer chooses which stay.
export type Save =
  | { kind: "kept"; saved: boolean }
  | { kind: "unsaved" }
  | { kind: "saving"; sent: Form; again: boolean }
  | { kind: "failed" }
  | { kind: "conflict" };

export type Send = "publish" | "withdraw";

// Why the last publish or withdrawal changed nothing. "replaced": the draft
// was another one by then, which the form now shows.
export type Notice = { kind: "incomplete"; missing: Part[] } | { kind: "failed"; of: Send } | { kind: "replaced" };

// What the page is doing about the published card. "asking" is the question
// before a withdrawal. "lost": the page can't tell where the card stands.
export type Step =
  | { kind: "idle"; notice?: Notice }
  | { kind: "asking" }
  | { kind: "sending"; of: Send }
  | { kind: "lost"; checking: boolean };

// The writer's part. draft is what the site last answered: the preview, the
// standing and the revision that every change sends all come from it. kept is
// the form that draft was read or saved as.
export type Desk = { kind: "open"; draft: Draft; form: Form; kept: Form; save: Save; step: Step };

export type Writer =
  | { kind: "none" }
  | { kind: "unread"; checking: boolean } // the draft couldn't be loaded
  | Desk
  | { kind: "ended"; unsaved: boolean }; // could write earlier on this visit

// The group's settings, which only the recap's answer to a Foundry Admin opens.
//   saving: their save is on its way. It changes the record that the draft and
//           the card are in, and the page sends one change to it at a time.
//   ended:  this Member could change them earlier on this visit.
export type Settings = "none" | "open" | "saving" | "ended";

// said is what the recap's own status region says.
export type Recap = { players: Players; writer: Writer; settings: Settings; said: string };

export const START: Recap = { players: { kind: "none" }, writer: { kind: "none" }, settings: "none", said: "" };

export type Event =
  | { type: "recap"; read: RecapRead }
  | { type: "draft"; read: DraftRead }
  | { type: "checking" }
  | { type: "edit"; part: Part; value: string }
  | { type: "saving"; again: boolean }
  | { type: "saved"; outcome: Outcome }
  | { type: "use-saved" }
  | { type: "keep-form" }
  | { type: "ask" }
  | { type: "keep-card" }
  | { type: "sending"; of: Send }
  | { type: "sent"; of: Send; outcome: Outcome }
  | { type: "group-saving" }
  | { type: "group-saved" }
  | { type: "group-lost" };

const IDLE: Step = { kind: "idle" };
const UNSAVED: Save = { kind: "unsaved" };
const SAVED: Save = { kind: "kept", saved: true };

export function reduce(recap: Recap, event: Event): Recap {
  const { writer } = recap;
  switch (event.type) {
    case "recap":
      return afterRecap(recap, event.read);
    case "draft":
      return afterDraft(recap, event.read);
    case "checking":
      if (writer.kind === "unread") return { ...recap, writer: { kind: "unread", checking: true }, said: "" };
      if (writer.kind !== "open") return recap;
      return { ...recap, writer: { ...writer, step: { kind: "lost", checking: true } }, said: "" };
    case "group-saving":
      return { ...recap, settings: "saving" };
    case "group-saved":
      return { ...recap, settings: "open" };
    case "group-lost":
      return ended(recap, { settings: true });
    default:
      return writer.kind === "open" ? atDesk(recap, writer, event) : recap;
  }
}

function atDesk(
  recap: Recap,
  desk: Desk,
  event: Exclude<Event, { type: "recap" | "draft" | "checking" | "group-saving" | "group-saved" | "group-lost" }>,
): Recap {
  const to = (next: Partial<Desk>, said = recap.said): Recap => ({ ...recap, writer: { ...desk, ...next }, said });
  switch (event.type) {
    case "edit":
      return to(edited(desk, { ...desk.form, [event.part]: typed(event.part, event.value) }));
    case "saving":
      // Try again can fail the same way, and is then said again.
      return to({ save: { kind: "saving", sent: desk.form, again: event.again } }, event.again ? "" : recap.said);
    case "saved": {
      if (event.outcome.kind === "ended") return ended(recap, { writer: true, settings: true });
      const next = afterSave(desk, event.outcome);
      return { ...recap, players: playersGet(recap.players, next.draft), writer: next, said: savedSaid(next.save) ?? recap.said };
    }
    case "use-saved": {
      const form = formOf(desk.draft.card);
      return to({ form, kept: form, save: SAVED }, "");
    }
    case "keep-form":
      return to({ save: UNSAVED }, "");
    case "ask":
      return to({ step: { kind: "asking" } });
    case "keep-card":
      return to({ step: IDLE });
    case "sending":
      return to({ step: { kind: "sending", of: event.of } });
    case "sent": {
      if (event.outcome.kind === "ended") return ended(recap, { writer: true, settings: true });
      const next = afterSend(desk, event.of, event.outcome);
      return { ...recap, players: playersGet(recap.players, next.draft), writer: next };
    }
  }
}

// A newer answer replaces an older one. A read that failed leaves a card that
// is on screen, as the next read may succeed.
function afterRecap(recap: Recap, read: RecapRead): Recap {
  switch (read.kind) {
    case "failed":
      return recap.players.kind === "card" ? recap : { ...recap, players: { kind: "failed" } };
    case "refused":
      return { ...recap, players: { kind: "none" }, settings: "none" };
    case "recap": {
      const players: Players = read.card ? { kind: "card", card: read.card } : { kind: "none" };
      const settings = read.admin && !manages(recap) ? "open" : recap.settings;
      return ended({ ...recap, players, settings }, { writer: !read.writer, settings: !read.admin });
    }
  }
}

function afterDraft(recap: Recap, read: DraftRead): Recap {
  const { writer } = recap;
  switch (read.kind) {
    case "ended":
      return ended(recap, { writer: true, settings: true });
    case "failed":
      if (writer.kind !== "open") {
        const asked = writer.kind === "unread" && writer.checking;
        return { ...recap, writer: { kind: "unread", checking: false }, said: asked ? UNREAD : recap.said };
      }
      if (writer.step.kind !== "lost") return recap;
      return { ...recap, writer: { ...writer, step: { kind: "lost", checking: false } }, said: LOST };
    case "draft": {
      const { draft } = read;
      const players = playersGet(recap.players, draft);
      if (writer.kind === "open") return { ...recap, players, writer: adopt(writer, draft) };
      const form = formOf(draft.card);
      return { ...recap, players, writer: { kind: "open", draft, form, kept: form, save: { kind: "kept", saved: false }, step: IDLE } };
    }
  }
}

// ended takes the writer's part, the group's settings or both away from a
// Member who had them, and says so.
function ended(recap: Recap, lost: { writer?: boolean; settings?: boolean }): Recap {
  const next = { ...recap };
  const said: string[] = [];
  const { writer } = recap;
  if (lost.writer && (writer.kind === "open" || writer.kind === "unread")) {
    const unsaved = writer.kind === "open" && writer.save.kind !== "kept";
    next.writer = { kind: "ended", unsaved };
    said.push(endedWords(unsaved));
  }
  if (lost.settings && manages(recap)) {
    next.settings = "ended";
    said.push(SETTINGS_ENDED);
  }
  return said.length > 0 ? { ...next, said: said.join(" ") } : next;
}

// playersGet is what the writer's answer says of the players' card. An
// unchanged draft is the published card, word for word. Of a changed one it
// says only that a card is out.
function playersGet(players: Players, { standing, changed, card }: Draft): Players {
  if (standing.kind !== "published") return { kind: "none" };
  return changed ? players : { kind: "card", card };
}

function edited(desk: Desk, form: Form): Desk {
  const step: Step = desk.step.kind === "idle" && desk.step.notice?.kind !== "incomplete" ? IDLE : desk.step;
  switch (desk.save.kind) {
    case "saving":
      return { ...desk, form, step };
    case "conflict":
      return sameParts(asStored(form), desk.draft.card) ? { ...desk, form, kept: form, save: SAVED, step } : { ...desk, form, step };
    default:
      return { ...desk, form, save: sameParts(form, desk.kept) ? SAVED : UNSAVED, step };
  }
}

// adopt takes the draft as the site has it now. Words nobody else changed
// stay as they are in the form, saved or not: a publish or the Owner's change
// to the group also moves the revision on. Other words go into a form that
// holds nothing unsaved, and are a conflict for one that does.
function adopt(desk: Desk, draft: Draft): Desk {
  const next: Desk = { ...desk, draft, step: stepWith(desk.step, draft) };
  if (sameParts(draft.card, desk.draft.card)) return next;
  if (sameParts(draft.card, asStored(desk.form))) return { ...next, kept: desk.form, save: SAVED };
  if (desk.save.kind !== "kept") return { ...next, save: { kind: "conflict" } };
  const form = formOf(draft.card);
  return { ...next, form, kept: form };
}

// stepWith is what the page was doing about the card, once draft says where
// the card stands.
function stepWith(step: Step, draft: Draft): Step {
  if (step.kind === "lost" || (step.kind === "asking" && draft.standing.kind !== "published")) return IDLE;
  if (step.kind !== "idle" || step.notice?.kind !== "incomplete") return step;
  const still = step.notice.missing.filter((part) => !draft.card[part]);
  return still.length > 0 ? { kind: "idle", notice: { kind: "incomplete", missing: still } } : IDLE;
}

function afterSave(desk: Desk, outcome: Exclude<Outcome, { kind: "ended" }>): Desk {
  if (desk.save.kind !== "saving") return desk;
  const { sent } = desk.save;
  // Words typed since it was sent go out with the next save.
  const movedOn = !sameParts(desk.form, sent);
  const landed = (draft: Draft): Desk => ({
    ...desk,
    draft,
    kept: sent,
    save: movedOn ? UNSAVED : SAVED,
    step: stepWith(desk.step, draft),
  });
  if (outcome.kind === "done") return landed(outcome.draft);
  const notSaved: Save = movedOn ? UNSAVED : { kind: "failed" };
  if (outcome.kind !== "reread") return { ...desk, save: notSaved };
  const { draft } = outcome;
  if (sameParts(draft.card, asStored(sent))) return landed(draft);
  // The same draft at a later revision means that something else about the
  // recap changed, so these words go out again over the new one.
  const save = draft.revision === desk.draft.revision ? notSaved : UNSAVED;
  return adopt({ ...desk, save }, draft);
}

function afterSend(desk: Desk, of: Send, outcome: Exclude<Outcome, { kind: "ended" }>): Desk {
  if (desk.step.kind !== "sending") return desk;
  switch (outcome.kind) {
    case "done":
      return { ...adopt(desk, outcome.draft), step: IDLE };
    case "incomplete":
      return { ...desk, step: { kind: "idle", notice: outcome } };
    case "failed":
      return { ...desk, step: { kind: "idle", notice: { kind: "failed", of } } };
    case "unknown":
      return { ...desk, step: { kind: "lost", checking: false } };
    case "reread": {
      const { draft } = outcome;
      const next = adopt(desk, draft);
      const sameWords = sameParts(draft.card, desk.draft.card);
      const published = draft.standing.kind === "published";
      if (of === "withdraw" ? !published : published && !draft.changed && sameWords) return { ...next, step: IDLE };
      const replaced = of === "publish" && !sameWords && next.save.kind === "kept";
      return { ...next, step: { kind: "idle", notice: replaced ? { kind: "replaced" } : { kind: "failed", of } } };
    }
  }
}

// ---- what the writer may do ----

// changing says that a change is on its way. The page sends one at a time.
export const changing = ({ writer, settings }: Recap) =>
  settings === "saving" || (writer.kind === "open" && (writer.save.kind === "saving" || writer.step.kind === "sending"));

// waitsToSave says that the form holds words to send once typing pauses. A
// publish, a withdrawal, the group's save or a check of where the card stands
// goes first.
export function waitsToSave({ writer, settings }: Recap): boolean {
  if (writer.kind !== "open" || writer.save.kind !== "unsaved" || settings === "saving") return false;
  return writer.step.kind !== "sending" && !(writer.step.kind === "lost" && writer.step.checking);
}

// unsaved says that leaving the page would lose words.
export const unsaved = ({ writer }: Recap) => writer.kind === "open" && writer.save.kind !== "kept";

// offersPublish says whether Publish has anything to send. It is there, and
// unavailable, from the first keystroke over a published card, so that it
// never appears under a press meant for Withdraw.
export const offersPublish = ({ draft, save }: Desk) =>
  draft.standing.kind !== "published" || draft.changed || save.kind !== "kept";

// canPublish waits for the last save, so the card published is the one the
// preview shows.
export const canPublish = (desk: Desk) => offersPublish(desk) && desk.save.kind === "kept" && desk.step.kind === "idle";

// canWithdraw waits only for a save on its way, which moves the revision on.
// Words that could not be saved never keep a card up.
export const canWithdraw = ({ draft, save, step }: Desk) =>
  draft.standing.kind === "published" && save.kind !== "saving" && (step.kind === "idle" || step.kind === "asking");

// manages says that this Member has the group's settings.
export const manages = ({ settings }: Recap) => settings === "open" || settings === "saving";

// canSaveGroup waits for the draft's last save, as Publish does. A save of
// either moves the revision that the other sends.
export const canSaveGroup = (recap: Recap) => recap.settings === "open" && !changing(recap) && !waitsToSave(recap);

// ---- words ----

// localDay is a moment's calendar day where this browser is.
export const localDay = (at: Date) =>
  [String(at.getFullYear()).padStart(4, "0"), ...[at.getMonth() + 1, at.getDate()].map((n) => String(n).padStart(2, "0"))].join("-");

const DAY_MS = 86_400_000;

// sessionLine says which session a card is from and how long ago it was
// played, so an old recap reads as old: "Session 11 · played Sat, Dec 12 ·
// 12 days ago". today is a calendar day.
export function sessionLine(card: Card, today: string): string {
  const session = card.session === null ? "Session not set" : `Session ${card.session}`;
  const at = dayAt(card.played_on);
  if (Number.isNaN(at)) return `${session} · date not set`;
  const played = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: card.played_on.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric",
    timeZone: "UTC",
  }).format(at);
  return [session, `played ${played}`, ago(Math.round((dayAt(today) - at) / DAY_MS))].filter(Boolean).join(" · ");
}

function ago(days: number): string {
  if (days < 0) return "";
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return `${Math.floor(days / 30)} months ago`;
}

export const NOT_WRITTEN = "Not written yet";
export const NOT_LOADED = "We couldn’t load the recap just now. You can still check Foundry’s status.";
export const UNREAD = "We couldn’t load your draft just now.";
export const LOST = "We couldn’t tell whether that worked. Check the recap before you try again.";
export const NOT_SAVED = "We couldn’t save your draft. Your words are still here.";
export const CONFLICT =
  "The draft was changed somewhere else after this page read it. The preview shows that saved draft. Your words here aren’t saved.";
export const WITHDRAW_QUESTION = "Withdraw the recap? Your group will see nothing, and only your draft is kept.";
export const WITHDRAW_KEEP = "Keep it published";
export const WITHDRAW_CONFIRM = "Yes, withdraw";

export const endedWords = (unsaved: boolean) =>
  `This page can no longer write the recap.${unsaved ? " The changes you hadn’t saved are gone." : ""}`;

export const SETTINGS_ENDED = "This page can no longer change the group.";

// saveLine is the small line under the form.
export function saveLine(save: Save): string {
  switch (save.kind) {
    case "kept":
      return save.saved ? "Draft saved." : "";
    case "unsaved":
      return "Saving…";
    case "saving":
      return save.again ? NOT_SAVED : "Saving…";
    case "failed":
      return NOT_SAVED;
    case "conflict":
      return CONFLICT;
  }
}

// savedSaid is how a save ended, for the status region. The region says
// "Draft saved." once and then stays quiet, as the same words again are not
// news, until a save ends another way.
const savedSaid = (save: Save) => (save.kind === "unsaved" || save.kind === "saving" ? undefined : saveLine(save));

// standingWords says where the card stands. clock writes a moment as "at
// 7:42 PM" (when in logic.ts). A withdrawn card says that the draft is kept
// only while there is one. A writer named after the card came down has none,
// because the site deleted the draft of the writer before them.
export function standingWords({ card, standing, changed }: Draft, clock: (at: number) => string): string {
  switch (standing.kind) {
    case "draft":
      return "Not published. Your group sees no recap.";
    case "published":
      return changed
        ? `Published ${clock(standing.at)}. Your group still sees that card, without the changes in your draft.`
        : `Published ${clock(standing.at)}. Your group sees exactly this.`;
    case "withdrawn": {
      const gone = `Withdrawn ${clock(standing.at)}. Your group sees no recap.`;
      return isEmpty(card)
        ? gone
        : `${gone} Only your draft is kept, and publishing sends it as the preview shows.`;
    }
  }
}

// standingLines is what the writer reads where Publish and Withdraw are: what
// the last one came to, if there is something to say, and where the card
// stands. While the page has lost track of the card it says only that.
export function standingLines({ draft, step }: Desk, clock: (at: number) => string): string[] {
  if (step.kind === "lost") return [LOST];
  const standing = standingWords(draft, clock);
  if (step.kind !== "idle" || !step.notice) return [standing];
  const said = noticeWords(step.notice);
  // "Not published." is enough once.
  return step.notice.kind === "incomplete" && draft.standing.kind === "draft" ? [said] : [said, standing];
}

// publishLabel names the session a publish would send where no card is out.
export function publishLabel({ standing, card }: Draft): string {
  if (standing.kind === "published") return "Publish these changes";
  return card.session === null ? "Publish" : `Publish session ${card.session}`;
}

export function noticeWords(notice: Notice): string {
  switch (notice.kind) {
    case "incomplete":
      return `Not published. Still to fill in: ${notice.missing.map((part) => LABELS[part].toLowerCase()).join(", ")}.`;
    case "failed":
      return `That didn’t work. Nothing was ${notice.of === "publish" ? "published" : "withdrawn"}.`;
    case "replaced":
      return "The draft was changed somewhere else, and this page now shows the saved one. Read the preview before you publish.";
  }
}
