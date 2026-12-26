// Calls to the site's Build note routes (docs/minecraft-backend.md, "Build
// notes"). They are never part of the status checks, and each has a timeout.
import { call, codeOf, lost, words } from "./goalsApi.ts";
import { line, parseEntry, parseNotes, type Draft, type Entry } from "./notes.ts";
import { pageRead } from "../pageReads.ts";

type Lost = { kind: "lost"; why: "signed-out" | "denied" };

// "off" is a site that doesn't offer the trial. A failed read is offered when
// the failure is one only a site with the trial answers.
export type NotesRead = { kind: "notes"; reader: string; entries: Entry[] } | { kind: "off" } | { kind: "failed"; offered: boolean } | Lost;

export async function getNotes(worlds: readonly string[]): Promise<NotesRead> {
  const reply = await pageRead(`/api/minecraft/notes?${new URLSearchParams(worlds.map((id) => ["world", id]))}`);
  if (!reply) return { kind: "failed", offered: false };
  const why = lost(reply);
  if (why) return { kind: "lost", why };
  if (reply.status === 404 && codeOf(reply) === "not_offered") return { kind: "off" };
  const notes = reply.status === 200 ? parseNotes(reply.body, worlds) : null;
  return notes ? { kind: "notes", ...notes } : { kind: "failed", offered: reply.status === 503 && OFFERED.has(codeOf(reply)) };
}

// The site says that it can't reach the notes, or can't check access, only
// once it has found that it offers them.
const OFFERED = new Set<unknown>(["tool_unavailable", "access_unavailable"]);

// What a write answers: the World's entry as saved, what the site refused in
// its own words, a note that changed first, another Member signed in, or that
// nothing is known of the outcome.
export type NoteChange =
  | { kind: "saved"; entry: Entry }
  | { kind: "refused"; code: string; message: string }
  | { kind: "conflict"; message: string }
  | { kind: "reader-changed" }
  | { kind: "unsure" }
  | Lost;

async function change(path: string, world: string, body: object): Promise<NoteChange> {
  const reply = await call(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ world, ...body }), signal: AbortSignal.timeout(15_000) });
  if (!reply) return { kind: "unsure" };
  const why = lost(reply);
  if (why) return { kind: "lost", why };
  if (reply.status === 200) {
    const entry = parseEntry(reply.body);
    return entry?.world === world ? { kind: "saved", entry } : { kind: "unsure" };
  }
  const code = codeOf(reply);
  const message = words(reply);
  if (reply.status === 409 && code === "reader_changed") return { kind: "reader-changed" };
  if (reply.status === 409 && code === "conflict" && message) return { kind: "conflict", message };
  if (typeof code === "string" && REFUSALS.has(code) && message) return { kind: "refused", code, message };
  return { kind: "unsure" };
}

const REFUSALS = new Set(["bad_changed", "bad_next", "not_writer"]);

// reader is the Member the page has. The site refuses the write for another.
export const leaveNote = (reader: string, world: string, draft: Draft) =>
  change("/api/minecraft/notes", world, { reader, changed: line(draft.changed), next: line(draft.next), revision: draft.revision });

export const withdrawNote = (reader: string, world: string, revision: number) => change("/api/minecraft/notes/withdraw", world, { reader, revision });
