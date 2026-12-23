import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from "react";
import { madeAt, type World } from "./adminTools";
import { useFailedRead, useRetry } from "./failedReads";
import { useFocusOnRemoval } from "./focusNext";
import {
  receiptWords,
  refusalWords,
  restoreQuestion,
  restoreView,
  unsureWords,
  waitingWords,
  type RestoreRequests,
  type Review,
  type WorldRestore,
} from "./restores";
import { useShownAgain } from "./useShownAgain";

export function RestoreQuestion({ world, made }: { world: string; made: Date }) {
  const { question, notes } = restoreQuestion(world, madeAt(made));
  return (
    <>
      {question}
      {notes.map(({ lead, detail }) => (
        <span key={lead} className="mcx-restore-note">
          {" "}
          <strong>{lead}</strong> {detail}
        </span>
      ))}
    </>
  );
}

export function ReviewButton({
  made,
  checking,
  held,
  describedBy,
  buttonRef,
  onPress,
}: {
  made: Date;
  checking: boolean;
  held: boolean;
  describedBy: string | undefined;
  buttonRef: Ref<HTMLButtonElement>;
  onPress: () => void;
}) {
  return (
    <button
      ref={buttonRef}
      className="quiet-button"
      type="button"
      aria-disabled={held || undefined}
      data-busy={checking || undefined}
      aria-describedby={describedBy}
      onClick={held ? undefined : onPress}
    >
      {checking ? "Checking…" : "Review restore"}
      <span className="visually-hidden">
        {checking ? " whether you can restore" : " of"} the backup from {madeAt(made)}
      </span>
    </button>
  );
}

// The reviewed backup's status line is there from the press on, empty, so a
// refusal arrives in a status that already exists.
export function ReviewRefusal({ world, review, lineRef }: { world: string; review: Review; lineRef: Ref<HTMLParagraphElement> }) {
  return (
    <p ref={lineRef} className="mcx-said" role="status" tabIndex={-1}>
      {review.step === "refused" && refusalWords(world, review.why)}
      {review.step === "refused" && review.why === "not_stopped" && (
        <a className="mcx-next" href="/minecraft">
          Open the Launcher
        </a>
      )}
    </p>
  );
}

// useRestoreRecords is what the page knows of a world's last restore, and a
// request whose answer never came, each with the backup it belongs beside.
// They are no live region: they are there from one visit to the next, and
// take focus when they answer what the admin just did. The receipt is read
// when the world is first shown, when the page is shown again and when an
// admin asks, never on a timer.
export function useRestoreRecords({
  world,
  restore,
  requests,
  say,
}: {
  world: World;
  restore: WorldRestore;
  requests: RestoreRequests;
  say: (text: string) => void;
}) {
  const [rechecked, setRechecked] = useState(false);
  const receiptId = useId();
  const recheckId = useId();
  const loose = useRef<HTMLDivElement>(null);
  const receiptLine = useRef<HTMLParagraphElement>(null);
  const unsureLine = useRef<HTMLParagraphElement>(null);
  const link = useRef<HTMLAnchorElement>(null);
  const { failed } = restore.read;
  const view = restoreView(restore);
  const { last, unsure } = view;
  const waiting = waitingWords(world.name, view);

  const retry = useRetry(() => requests.read(world.id));
  useFailedRead("backups", failed ? retry.start : undefined);
  useEffect(() => {
    void requests.read(world.id);
    return () => requests.close(world.id);
  }, [requests, world.id]);
  useShownAgain(() => {
    setRechecked(false);
    void retry.start();
  });

  // The button goes when the result is in or the check fails, and moves with
  // its record when a newer receipt names another backup.
  const keepFocus = useFocusOnRemoval(
    () => document.getElementById(recheckId) ?? loose.current?.querySelector("button") ?? receiptLine.current,
  );
  const recheck = async (pressed: HTMLButtonElement) => {
    if (retry.checking) return;
    setRechecked(false);
    const result = await retry.start();
    if (result === "superseded") return;
    if (result === "failed") return say(`We couldn’t read ${world.name}’s last restore again just now.`);
    const now = restoreView(requests.current(world.id));
    const still = waitingWords(world.name, now);
    if (still) {
      setRechecked(true);
      say(still);
    } else if (now.last && document.activeElement !== pressed) say(receiptWords(world.name, now.last).lead);
  };

  const recheckButton = waiting && !failed && (
    <button
      id={recheckId}
      ref={keepFocus}
      className="quiet-button"
      type="button"
      aria-disabled={retry.checking || undefined}
      data-busy={retry.checking || undefined}
      onClick={(e) => void recheck(e.currentTarget)}
    >
      {retry.checking ? "Checking…" : "Check for a result"}
      <span className="visually-hidden"> of {world.name}’s restore</span>
    </button>
  );
  // The page's own status reads this out.
  const recheckedLine = rechecked && waiting && (
    <p className="mc-rechecked" aria-hidden="true">
      {waiting}
    </p>
  );

  const records: { backup: string; record: ReactNode }[] = [];
  if (last) {
    records.push({
      backup: last.backup.name,
      record: (
        <RestoreRecord key="receipt" id={receiptId} words={receiptWords(world.name, last)} lineRef={receiptLine}>
          {last.outcome === "accepted" && !unsure && (
            <a ref={link} className="mcx-next" href="/minecraft">
              Check progress on the Launcher
            </a>
          )}
          {!unsure && recheckButton}
          {!unsure && recheckedLine}
        </RestoreRecord>
      ),
    });
  }
  if (unsure) {
    records.push({
      backup: unsure.name,
      record: (
        <RestoreRecord key="unsure" words={unsureWords(world.name, unsure)} lineRef={unsureLine}>
          <a ref={link} className="mcx-next" href="/minecraft">
            Open the Launcher
          </a>
          {recheckButton}
          {recheckedLine}
        </RestoreRecord>
      ),
    });
  }

  return {
    view,
    records,
    retry,
    failed,
    // Holds the records whose backups the list isn't showing.
    loose,
    receiptId,
    // The line that answers a restore just sent.
    newest: () => unsureLine.current ?? receiptLine.current,
    // What holds focus among the records, to give it back once they move.
    focused: () => [receiptLine, unsureLine, link].find((r) => r.current && r.current === document.activeElement),
  };
}

function RestoreRecord({
  id,
  words: { lead, notes },
  lineRef,
  children,
}: {
  id?: string;
  words: { lead: string; notes: string[] };
  lineRef: Ref<HTMLParagraphElement>;
  children: ReactNode;
}) {
  return (
    <div className="mcx-record">
      <p ref={lineRef} id={id} className="mcx-said" tabIndex={-1}>
        {lead}
        {notes.map((note) => (
          <span key={note} className="mcx-restore-note">
            {" "}
            {note}
          </span>
        ))}
      </p>
      {children}
    </div>
  );
}
