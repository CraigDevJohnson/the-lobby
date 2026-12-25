// What the Launcher holds of the Build notes: each World's note, draft and
// request, all of it in memory and all of it one Member's. It asks who is
// signed in before it shows a first note, when the page is shown again and
// before it sends anything. Another Member, or nobody, drops the lot.
import { readerOf } from "./launcherAccess.ts";
import {
  CHANGE_UNREAD,
  firstProblem,
  landed,
  NOT_SAVED,
  NOT_WITHDRAWN,
  NOTE_CHANGED,
  READER_UNKNOWN,
  type Draft,
  type Entry,
  type Field,
} from "./notes.ts";
import { getNotes, leaveNote, withdrawNote, type NoteChange, type NotesRead } from "./notesApi.ts";
import { pageRead } from "./pageReads.ts";

export type Card = {
  entry: Entry;
  draft: Draft | null;
  // The note changed under the draft, in words. It stays until the draft is
  // saved or dropped.
  newer: string | null;
  asking: boolean; // the question before a withdrawal
  busy: "leave" | "withdraw" | null;
  problem: { at: Field | "form"; message: string } | null;
};

// What came of a press: done, where the card says why not, or null when there
// is nothing to say.
export type Outcome = "done" | Field | "form" | "newer" | null;

export type NotesView = { cards: Record<string, Card>; failed: boolean; retrying: boolean };

export const NOTHING: NotesView = { cards: {}, failed: false, retrying: false };

// cardOf is a World's card. A World can have a name every object has, such as
// constructor, so only a card the board put there counts.
export const cardOf = (cards: Record<string, Card>, world: string): Card | undefined =>
  Object.hasOwn(cards, world) ? cards[world] : undefined;

// show hears every change before the page draws it.
export function noteBoard(show: (view: NotesView) => void, onLost: (why: "signed-out" | "denied") => void) {
  let view = NOTHING;
  let worlds: readonly string[] = [];
  let reader: string | null = null;
  let over = false;
  // Goes up when the cards are dropped, so an answer to a request sent
  // before then finds nothing to change.
  let era = 0;
  let newestRead = 0;
  // Whether an answer has shown that this site has the trial. Until one has,
  // a read that fails says nothing: the site may not offer notes at all.
  let offered = false;

  const set = (next: Partial<NotesView>) => show((view = { ...view, ...next }));
  const setCard = (world: string, next: Partial<Card>) => {
    const card = cardOf(view.cards, world);
    if (card) set({ cards: { ...view.cards, [world]: { ...card, ...next } } });
  };

  const drop = () => {
    era++;
    set(NOTHING);
  };
  const end = (why: "signed-out" | "denied") => {
    if (over) return;
    over = true;
    drop();
    onLost(why);
  };

  // One check at a time, so an older answer never names the reader last.
  let checks: Promise<unknown> = Promise.resolve();
  const whoReads = (): Promise<"known" | "changed" | "unknown"> => {
    const check = checks.then(async () => {
      const who = readerOf(await pageRead("/api/me"));
      if (!who) return "unknown";
      if (who.role === "visitor") end("signed-out");
      else if (!who.tools?.includes("minecraft")) end("denied");
      if (over || who.role === "visitor") return "changed";
      const before = reader;
      reader = who.email;
      if (before === null || before === reader) return "known";
      drop();
      return "changed";
    });
    checks = check;
    return check;
  };

  // take shows what the site says is on the Worlds. An entry older than the
  // one shown is from a read that a write overtook. A draft whose note changed
  // is kept, and now answers the note the Member can see.
  const take = (entries: readonly Entry[], message = NOTE_CHANGED) => {
    const cards = { ...view.cards };
    for (const entry of entries) {
      const card = cardOf(cards, entry.world) ?? { entry, draft: null, newer: null, asking: false, busy: null, problem: null };
      // A card with a write on its way waits for that write's own answer.
      if (card.busy || entry.revision < card.entry.revision) continue;
      const { draft } = card;
      const next: Card = { ...card, entry, asking: card.asking && entry.revision === card.entry.revision };
      if (!draft || entry.revision <= draft.revision) cards[entry.world] = next;
      else if (landed(entry.note, draft)) cards[entry.world] = { ...next, draft: null, newer: null, problem: null };
      else cards[entry.world] = { ...next, draft: { ...draft, revision: entry.revision }, newer: message };
    }
    set({ cards });
  };

  // hasNotes says whether a read has notes. One that says the Member lost
  // access, or that the site has no trial, ends the section.
  const hasNotes = (read: NotesRead): read is Extract<NotesRead, { kind: "notes" }> => {
    if (read.kind === "lost") end(read.why);
    if (read.kind === "off") {
      over = true;
      drop();
    }
    if (read.kind === "notes" || (read.kind === "failed" && read.offered)) offered = true;
    return read.kind === "notes";
  };

  const read = async () => {
    if (over || !worlds.length) return;
    const id = ++newestRead;
    // The first read goes before the check, so a site without the trial is
    // asked once and no more.
    let who = reader === null ? null : await whoReads();
    if (over) return;
    const asked = era;
    const answer: NotesRead = who === "unknown" ? { kind: "failed", offered: false } : await getNotes(worlds);
    if (over) return;
    // The cards were dropped while this was on its way: the account changed,
    // and the newest read goes again.
    const again = async () => {
      if (id === newestRead) await read();
    };
    if (asked !== era) return again();
    const notes = hasNotes(answer) ? answer : null;
    if (over) return;
    if (notes && who === null) who = await whoReads();
    if (over) return;
    if (asked !== era) return again();
    // An answer read for another Member says whose each note is for them, and
    // is never shown. The newest one shows that the account changed, so the
    // cards go before the next read, which may fail.
    if (notes && who !== "unknown" && notes.reader !== reader) {
      if (id === newestRead) drop();
      return again();
    }
    const done = notes !== null && who !== "unknown";
    if (done) take(notes.entries);
    if (id === newestRead) set({ failed: !done && offered, retrying: false });
  };

  // startOver is for an answer that shows another Member signed in. The cards
  // go before the next read, which may fail.
  const startOver = () => {
    drop();
    void read();
    return null;
  };

  // send asks for one write to a World and gives its answer, or null when the
  // cards it was for are gone. Nothing is sent before the page knows which
  // Member it has. Another can still sign in before the write arrives, so it
  // names the Member it is from and the site refuses it for anyone else.
  const send = async (world: string, busy: "leave" | "withdraw", write: (from: string) => Promise<NoteChange>): Promise<NoteChange | null> => {
    const asked = era;
    setCard(world, { busy, problem: null });
    const who = await whoReads();
    if (who === "changed") void read();
    if (over || asked !== era) return null;
    if (who === "unknown" || reader === null) {
      setCard(world, { busy: null, problem: { at: "form", message: READER_UNKNOWN } });
      return { kind: "unsure" };
    }
    const answer = await write(reader);
    if (over || asked !== era) return null;
    if (answer.kind === "lost") {
      end(answer.why);
      return null;
    }
    if (answer.kind === "reader-changed") return startOver();
    if (answer.kind === "saved") {
      setCard(world, { draft: null, newer: null, asking: false, busy: null });
      take([answer.entry]);
      return answer;
    }
    if (answer.kind === "refused") {
      const at = answer.code === "bad_changed" ? "changed" : answer.code === "bad_next" ? "next" : "form";
      setCard(world, { busy: null, asking: false, problem: { at, message: answer.message } });
      return answer;
    }
    // Another write came first, or this one may have landed: the World's
    // entry says which.
    const now = await getNotes([world]);
    if (over || asked !== era) return null;
    const known = hasNotes(now);
    if (over) return null;
    setCard(world, { busy: null });
    if (known && now.reader !== reader) return startOver();
    if (known) take(now.entries, answer.kind === "conflict" ? answer.message : NOTE_CHANGED);
    else if (answer.kind === "conflict") setCard(world, { problem: { at: "form", message: CHANGE_UNREAD } });
    return answer;
  };

  return {
    // list names the Worlds on the page and reads their notes.
    list: (ids: readonly string[]) => {
      worlds = ids;
      return read();
    },
    // reread is for the page being shown again.
    reread: read,
    retry: () => {
      if (view.retrying) return Promise.resolve();
      set({ retrying: true });
      return read();
    },
    write: (world: string) => {
      const card = cardOf(view.cards, world);
      if (card && !card.busy) setCard(world, { draft: { changed: "", next: "", revision: card.entry.revision }, problem: null });
    },
    edit: (world: string, field: Field, typed: string) => {
      const card = cardOf(view.cards, world);
      if (!card?.draft || card.busy) return;
      const other: Field = field === "changed" ? "next" : "changed";
      setCard(world, { draft: { ...card.draft, [field]: typed }, problem: card.problem?.at === other ? card.problem : null });
    },
    discard: (world: string) => {
      if (!cardOf(view.cards, world)?.busy) setCard(world, { draft: null, newer: null, problem: null });
    },
    leave: async (world: string): Promise<Outcome> => {
      const { draft, busy } = cardOf(view.cards, world) ?? {};
      if (!draft || busy) return null;
      const problem = firstProblem(draft);
      if (problem) {
        setCard(world, { problem });
        return problem.at;
      }
      const answered = await send(world, "leave", (from) => leaveNote(from, world, draft));
      const card = cardOf(view.cards, world);
      if (!answered || !card) return null;
      if (!card.draft) return "done";
      if (card.problem) return card.problem.at;
      if (card.draft.revision > draft.revision) return "newer";
      setCard(world, { problem: { at: "form", message: NOT_SAVED } });
      return "form";
    },
    ask: (world: string, asking: boolean) => {
      if (!cardOf(view.cards, world)?.busy) setCard(world, { asking, problem: null });
    },
    withdraw: async (world: string): Promise<Outcome> => {
      const { entry, busy } = cardOf(view.cards, world) ?? {};
      if (!entry?.note || busy) return null;
      const answer = await send(world, "withdraw", (from) => withdrawNote(from, world, entry.revision));
      const card = cardOf(view.cards, world);
      if (!answer || !card) return null;
      setCard(world, { asking: false });
      if (!card.entry.note) return "done";
      if (!card.problem) setCard(world, { problem: { at: "form", message: answer.kind === "conflict" ? answer.message : NOT_WITHDRAWN } });
      return "form";
    },
  };
}
