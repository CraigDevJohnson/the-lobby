import { useCallback, useRef, useState } from "react";
import { useLatestRead } from "../useLatestRead";
import { useFocusNext } from "../minecraft/focusNext";
import type { Roster } from "./members";
import { getGroup, listedEdits, NO_EDITS, refusedLine, savedLine, saveGroup, type Edits, type Form, type Group, type Refusal } from "./recap";
import { useHeld } from "./useHeld";

// The Foundry recap's group as Lobby Admin holds it, for its card and for the
// Members' rows, which warn before a change that takes the writer's card down.
export type Recap = ReturnType<typeof useRecap>;

export function useRecap() {
  // undefined until the first answer, and null when the site couldn't say.
  const [group, shown, setGroup] = useHeld<Group | null | undefined>(undefined);
  const [reading, setReading] = useState(false);
  const [edits, setEdits] = useState<Edits>(NO_EDITS);
  // Whether the card asks about the save the form stands for.
  const [asking, askingNow, setAsking] = useHeld(false);
  // What the last save did. It holds for the group at that revision. focus:
  // it replaced what was pressed, so it takes focus instead of being read out.
  const [said, setSaid] = useState<{ text: string; focus: boolean; revision: number } | null>(null);
  // A save the site refused or lost, until the card shows what the site has.
  const [owed, owedNow, setOwed] = useHeld<Refusal | null>(null);
  // Said aloud: Check again that came back with nothing again.
  const [stillUnread, setStillUnread] = useState(false);
  // The newest read or save, whose answer is the only one shown.
  const groupRead = useLatestRead();
  const card = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const line = useRef<HTMLParagraphElement>(null);
  const focusNext = useFocusNext();

  // show puts an answer on screen, and with the group what a save did. A
  // save's answer ends the form's edits. When what had focus in the card goes
  // with the render, focus goes to what the save did, or else to the card's
  // title.
  const show = useCallback(
    (got: Group | null, saved = "") => {
      const had = document.activeElement;
      const here = card.current?.contains(had) ?? false;
      const text = got && owedNow.current ? refusedLine(owedNow.current) : saved;
      if (got && text) {
        const focus = here && (askingNow.current || shown.current === null);
        setSaid({ text, focus, revision: got.revision });
        setEdits(NO_EDITS);
        setAsking(false);
        setOwed(null);
        if (focus) focusNext(() => line.current);
      } else {
        focusNext(() => (here && !had?.isConnected ? title.current : null));
      }
      setGroup(got);
      setReading(false);
      setStillUnread(false);
    },
    [askingNow, focusNext, owedNow, setAsking, setGroup, setOwed, shown],
  );

  // read answers what the site said, whether or not a newer read has the card.
  const read = useCallback(async () => {
    const signal = groupRead.start();
    setReading(true);
    const got = await getGroup(signal);
    if (!signal.aborted) show(got);
    return got;
  }, [groupRead, show]);

  // A new Members list may follow a change that took a place, the writer or
  // the card away, so the group is read again with each one.
  const follow = useCallback(
    (roster: Roster) => {
      setEdits((e) => listedEdits(e, roster));
      void read();
    },
    [read],
  );

  // forget drops everything once the person can't see the Members any more.
  const forget = useCallback(() => {
    groupRead.cancel();
    setGroup(undefined);
    setReading(false);
    setEdits(NO_EDITS);
    setAsking(false);
    setSaid(null);
    setOwed(null);
  }, [groupRead, setAsking, setGroup, setOwed]);

  const again = async () => {
    if (reading) return;
    setStillUnread(false);
    setStillUnread((await read()) === null);
  };

  // save sends the form against the group it was made from. Anything but the
  // group for an answer is followed by a fresh read, and only then said. It
  // answers why the site made no such save, or null.
  const save = async (form: Form) => {
    const before = shown.current;
    if (!before) return null;
    const answer = await saveGroup(before.revision, form);
    if (answer.kind === "group") {
      show(answer.group, savedLine(before, answer.group));
      return null;
    }
    setOwed(answer.why);
    await read();
    return answer.why;
  };

  const edit = (e: Partial<Edits>) => {
    setEdits((was) => ({ ...was, ...e }));
    setAsking(false);
    setSaid(null);
  };

  return {
    group,
    reading,
    edits,
    asking,
    said: said && said.revision === group?.revision ? said : null,
    owed: owed !== null,
    stillUnread,
    refs: { card, title, line },
    read,
    follow,
    forget,
    again,
    save,
    edit,
    setAsking,
  };
}
