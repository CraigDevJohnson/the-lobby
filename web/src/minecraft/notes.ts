// Build notes (docs/minecraft-backend.md, "Build notes"): what the site's
// answers mean, what a note may say, and the words the Launcher shows.
import { instant } from "../instant.ts";

export type Note = { changed: string; next: string; writtenAt: number; mine: boolean };

// One World's place for a note. The revision moves with every write to it, a
// withdrawal too, so of two entries the higher one is the newer.
export type Entry = { world: string; revision: number; note: Note | null };

export function parseEntry(body: unknown): Entry | null {
  const { world, revision, note } = (body ?? {}) as Record<string, unknown>;
  if (typeof world !== "string" || !Number.isSafeInteger(revision) || (revision as number) < 0) return null;
  const entry = { world, revision: revision as number };
  if (note === null) return { ...entry, note };
  const { changed, next, written_at, mine } = (note ?? {}) as Record<string, unknown>;
  const writtenAt = instant(written_at);
  if (typeof changed !== "string" || !changed || typeof next !== "string" || writtenAt === undefined || typeof mine !== "boolean") return null;
  return { ...entry, note: { changed, next, writtenAt, mine } };
}

// parseNotes reads an answer that has to hold each World asked for, once, and
// the Member it was read for.
export function parseNotes(body: unknown, worlds: readonly string[]): { reader: string; entries: Entry[] } | null {
  const { reader, notes: listed } = (body ?? {}) as Record<string, unknown>;
  if (typeof reader !== "string" || !reader || !Array.isArray(listed) || listed.length !== worlds.length) return null;
  const entries = listed.map(parseEntry);
  return worlds.every((id) => entries.some((e) => e?.world === id)) ? { reader, entries: entries as Entry[] } : null;
}

// What a Member is writing, and the revision of the note they are answering.
export type Draft = { changed: string; next: string; revision: number };
export type Field = "changed" | "next";

export const LIMITS: Record<Field, number> = { changed: 280, next: 140 };

// The site's own rules for the text are noteLine and blank in
// internal/minecraft/notes.go. These are the same ones, and
// internal/minecraft/testdata/note_text.json holds both to them. The form
// refuses one thing more, half of a character, which the site never sees as
// one: it arrives there as U+FFFD.

// line is the text as the site keeps it: one line, single spaces. The site's
// spaces aren't \s, which has U+FEFF and leaves out U+0085.
export const line = (typed: string) => typed.replace(/\p{White_Space}+/gu, " ").replace(/^ | $/g, "");

// The joiner inside an emoji, U+200D, is the one format character a note may
// hold. A line of only joiners and spaces is blank.
const blank = (text: string) => /^[ \u200d]*$/.test(text);
const hidden = (text: string) => /(?!\u200d)[\p{Cc}\p{Cf}\p{Cs}]/u.test(text);

// The site counts characters, so a brick emoji is one here too.
const length = (typed: string) => [...line(typed)].length;

export function roomLine(field: Field, typed: string): string {
  const left = LIMITS[field] - length(typed);
  const n = Math.abs(left);
  return `${n} character${n === 1 ? "" : "s"} ${left < 0 ? "too many" : "left"}`;
}

// firstProblem is the first field the site would refuse, and why.
export function firstProblem(draft: Draft): { at: Field; message: string } | null {
  if (blank(line(draft.changed))) return { at: "changed", message: "Say what changed." };
  for (const at of ["changed", "next"] as const) {
    if (hidden(line(draft[at]))) return { at, message: HIDDEN };
    if (length(draft[at]) > LIMITS[at]) return { at, message: `Keep this to ${LIMITS[at]} characters.` };
  }
  return null;
}

export const started = (draft: Draft) => !!(line(draft.changed) || line(draft.next));

// landed says a note is the one the draft would leave. The site keeps a blank
// next step as none.
export function landed(note: Note | null, draft: Draft): boolean {
  const next = line(draft.next);
  return !!note?.mine && note.changed === line(draft.changed) && note.next === (blank(next) ? "" : next);
}

function age(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "just now";
  const [n, unit] = minutes < 60 ? [minutes, "minute"] : minutes < 1440 ? [Math.floor(minutes / 60), "hour"] : [Math.floor(minutes / 1440), "day"];
  return `${n} ${unit}${n === 1 ? "" : "s"} ago`;
}

export const ageLine = (note: Note, now: number) => `${note.mine ? "You left this" : "Left"} ${age(now - note.writtenAt)}`;

export const NO_NOTE = "No note yet. Tell the next player where things stand.";
// A World keeps one note, so the next one takes the place of the last.
export const REPLACES = "Your note replaces the one above.";
export const WHERE_HINT = "Say where the build is, so the next player can find it.";
export const HIDDEN = "This has hidden characters, which a note can’t keep. They often come with pasted text, so try typing it instead.";
export const NOTES_UNREADABLE = "We can’t read the Build notes right now.";
export const NOTES_UNCHECKED = "We can’t check for newer notes right now.";
export const NOTE_CHANGED = "This world’s note changed while you were writing. The card shows it as it is now. Yours isn’t saved yet.";
export const CHANGE_UNREAD = "This world’s note changed, so nothing was sent, and we couldn’t read it as it is now. Try again.";
export const READER_UNKNOWN = "We couldn’t check that you’re still signed in, so nothing was sent. Try again.";
export const NOT_SAVED = "We couldn’t confirm that your note was saved. Your words are still here, so try again.";
export const NOT_WITHDRAWN = "We couldn’t confirm that your note was withdrawn. Try again.";
