// The group's requests, and what a page holds of the group's settings between
// them. useGroup.ts shows it. The newest read or save is the only one whose
// answer counts, and forget drops that one too.
import { latestRead } from "../pageReads.ts";
import { getGroup, listedEdits, NO_EDITS, refusedLine, savedLine, saveGroup, type Choice, type Edits, type Form, type Group, type Refusal, type Route } from "./group.ts";

export type Held<G extends Group> = {
  // undefined until the first answer, and null when the site couldn't say.
  group: G | null | undefined;
  reading: boolean;
  edits: Edits;
  // Whether the form asks about the save it stands for.
  asking: boolean;
  // What the last save did. It holds for the group at that revision. focus:
  // it replaced what was pressed, so it takes focus instead of being read out.
  said: { text: string; focus: boolean; revision: number } | null;
  // A save the site refused or lost, until the page shows what the site has.
  owed: Refusal | null;
  // Said aloud: Check again that came back with nothing again.
  stillUnread: boolean;
};

export const START: Held<never> = { group: undefined, reading: false, edits: NO_EDITS, asking: false, said: null, owed: null, stillUnread: false };

export type Page<G extends Group> = {
  show: (held: Held<G>) => void;
  // Called before an answer is shown. "line": what a save did replaces what
  // was pressed. "title": what had focus may go. It says whether focus was in
  // the settings.
  refocus: (to: "line" | "title") => boolean;
  // The site refused this Member the group. Without it, that is a group the
  // page can't read.
  lost?: () => void;
};

export function createGroupRequests<G extends Group>(route: Route<G>, page: Page<G>) {
  let held: Held<G> = START;
  // The newest revision this page has heard of from the draft's answers.
  let newest = 0;
  const latest = latestRead();

  const set = (next: Partial<Held<G>>) => {
    held = { ...held, ...next };
    page.show(held);
  };

  // show puts an answer on screen, and with the group what a save did. A
  // save's answer ends the form's edits.
  const show = (got: G | null, saved = "") => {
    const { owed, asking, group, edits } = held;
    const next = { group: got, reading: false, stillUnread: false };
    const text = got && owed ? refusedLine(owed, route.by) : saved;
    if (got && text) {
      const focus = (asking || group === null) && page.refocus("line");
      set({ ...next, said: { text, focus, revision: got.revision }, edits: NO_EDITS, asking: false, owed: null });
    } else {
      page.refocus("title");
      set({ ...next, edits: got && route.choices ? listedEdits(edits, route.choices(got)) : edits });
    }
  };

  // forget drops everything once the person can't see the group any more.
  const forget = () => {
    latest.cancel();
    newest = 0;
    set(START);
  };

  const read = async (): Promise<G | null> => {
    const signal = latest.start();
    set({ reading: true });
    const got = await getGroup(route, signal);
    if (signal.aborted) return null;
    if (got === "lost" && page.lost) {
      forget();
      page.lost();
      return null;
    }
    const group = got === "lost" ? null : got;
    // It was read before a change this page has made since.
    if (group && group.revision < newest) return read();
    show(group);
    return group;
  };

  return {
    read,
    forget,
    stop: latest.cancel,
    // A new list of who can be chosen may follow a change that took a place,
    // the writer or the card away, so the group is read again with each one.
    follow(choices: Choice[]) {
      set({ edits: listedEdits(held.edits, choices) });
      void read();
    },
    async again() {
      if (held.reading) return;
      set({ stillUnread: false });
      await read();
      if (held.group === null) set({ stillUnread: true });
    },
    // save sends the form against the group it was made from. Anything but the
    // group for an answer is followed by a fresh read, and only then said. It
    // answers why the site made no such save, or null.
    async save(form: Form): Promise<Refusal | null> {
      const before = held.group;
      if (!before) return null;
      const signal = latest.start();
      const answer = await saveGroup(route, before.revision, form);
      if (signal.aborted) return null;
      if (answer.kind === "group") {
        show(answer.group, savedLine(before, answer.group));
        return null;
      }
      if (answer.why === "lost" && page.lost) {
        forget();
        page.lost();
        return answer.why;
      }
      set({ owed: answer.why });
      await read();
      return answer.why;
    },
    // heard takes what the draft's answer says of the same record. When this
    // page's own change moved it on from the group on screen, nothing else in
    // the group has changed. Otherwise the group is read again, unless a read
    // is on its way, which looks at newest when it answers.
    heard(now: { revision: number; published: boolean; draft: boolean }, from?: number) {
      newest = now.revision;
      const { group } = held;
      if (!group || held.reading || group.revision >= now.revision) return;
      if (group.revision === from) set({ group: { ...group, ...now } });
      else void read();
    },
    edit: (e: Partial<Edits>) => set({ edits: { ...held.edits, ...e }, asking: false, said: null }),
    setAsking: (asking: boolean) => set({ asking }),
  };
}

export type GroupRequests<G extends Group> = ReturnType<typeof createGroupRequests<G>>;
