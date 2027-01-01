import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { madeAt, madeParts, sizeOf, type Archive, type Lost, type World } from "./adminTools";
import { useFailedRead, useRetry } from "./failedReads";
import { useFocusOnRemoval } from "./focusNext";
import {
  createRestoreRequests,
  receiptWords,
  refusalWords,
  restoreQuestion,
  restoreView,
  spokenWords,
  unsureWords,
  waitingWords,
  type ReceiptWords,
  type RestoreRequests,
  type Restores,
  type Review,
  type WorldRestore,
} from "./restores";
import { useAdminRefresh } from "./adminVisit";

export function usePageRestores(onLost: (code: Lost) => void) {
  const [restores, setRestores] = useState<Restores>(() => new Map());
  const [requests] = useState(() => createRestoreRequests(setRestores, onLost));
  return { restores, requests };
}

// How a backup's row names it: when it was made, over its size.
export function BackupName({ archive: { made, size }, newest = false }: { archive: Archive; newest?: boolean }) {
  return (
    <span className="mcx-name">
      {madeParts(made).map((part) => (
        <Fragment key={part}>
          <span className="mcx-made">{part}</span>{" "}
        </Fragment>
      ))}
      <span className="mcx-tag">
        {newest && <strong>Newest</strong>} {sizeOf(size)}
      </span>
    </span>
  );
}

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
export function ReviewRefusal({ world, review, launcher, lineRef, linkRef }: {
  world: string;
  review: Review;
  launcher: boolean;
  lineRef: Ref<HTMLParagraphElement>;
  linkRef: Ref<HTMLAnchorElement>;
}) {
  return (
    <p ref={lineRef} className="mcx-said" role="status" tabIndex={-1}>
      {review.step === "refused" && refusalWords(world, review.why, launcher)}
      {launcher && review.step === "refused" && review.why === "not_stopped" && (
        <a ref={linkRef} className="mcx-next" href="/minecraft">
          Open the Worlds tab
        </a>
      )}
    </p>
  );
}

type RecordProps = {
  world: World;
  restore: WorldRestore;
  requests: RestoreRequests;
  launcher: boolean;
  say: (text: string) => void;
};

function useReceiptCheck({ world, restore, requests, say }: RecordProps) {
  const [recheckedAt, setRecheckedAt] = useState<number | null>(null);
  const retry = useRetry(() => requests.read(world.id));
  useFailedRead("backups", restore.read.failed ? retry.start : undefined);
  useEffect(() => {
    void requests.read(world.id);
  }, [requests, world.id]);
  // In the commit that takes the section away, so no answer lands in between.
  useLayoutEffect(() => () => requests.leave(world.id), [requests, world.id]);
  useAdminRefresh(() => {
    setRecheckedAt(null);
    void retry.start();
  });

  const recheck = async (pressed: HTMLButtonElement) => {
    if (retry.checking) return;
    setRecheckedAt(null);
    const result = await retry.start();
    if (result === "superseded") return;
    if (result === "failed") return say(`We couldn’t read ${world.name}’s last restore again just now.`);
    const updated = requests.current(world.id);
    const now = restoreView(updated);
    const still = waitingWords(world.name, now);
    if (still) {
      setRecheckedAt(updated.read.at);
      say(still);
    } else if (now.last && document.activeElement !== pressed) say(spokenWords(receiptWords(world.name, now.last)));
  };
  return { retry, recheck, rechecked: recheckedAt === restore.read.at };
}

export function useRestoreRecords(props: RecordProps) {
  const { world, restore, launcher } = props;
  const { retry, recheck, rechecked } = useReceiptCheck(props);
  const receiptId = useId();
  const recheckId = useId();
  const summary = useRef<HTMLDivElement>(null);
  const receiptLine = useRef<HTMLParagraphElement>(null);
  const unsureLine = useRef<HTMLParagraphElement>(null);
  const link = useRef<HTMLAnchorElement>(null);
  const { failed } = restore.read;
  const view = restoreView(restore);
  const { last, unsure } = view;
  const waiting = waitingWords(world.name, view);
  const resultLine = () => unsureLine.current ?? receiptLine.current;
  const trackReceipt = useFocusOnRemoval(resultLine, receiptLine);
  const trackUnsure = useFocusOnRemoval(resultLine, unsureLine);
  const trackLink = useFocusOnRemoval(resultLine, link);
  const keepFocus = useFocusOnRemoval(
    () => document.getElementById(recheckId) ?? summary.current?.querySelector("button") ?? receiptLine.current,
  );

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
        <RestoreRecord key="receipt" id={receiptId} words={receiptWords(world.name, last)} lineRef={trackReceipt}>
          {launcher && last.outcome === "accepted" && !unsure && (
            <a ref={trackLink} className="mcx-next" href="/minecraft">
              Check progress on the Worlds tab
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
        <RestoreRecord key="unsure" words={unsureWords(world.name, unsure, launcher)} lineRef={trackUnsure}>
          {launcher && (
            <a ref={trackLink} className="mcx-next" href="/minecraft">
              Open the Worlds tab
            </a>
          )}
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
    summary,
    receiptId,
    resultLine,
    focused: () => [receiptLine, unsureLine, link].find((r) => r.current && r.current === document.activeElement),
  };
}

function RestoreRecord({
  id,
  words: { label, problem, lead, notes },
  lineRef,
  children,
}: {
  id?: string;
  words: ReceiptWords;
  lineRef: Ref<HTMLParagraphElement>;
  children: ReactNode;
}) {
  return (
    <div className="mcx-record">
      <p ref={lineRef} id={id} className="mcx-said" tabIndex={-1}>
        <strong className={problem ? "mcx-state mcg-problem" : "mcx-state"}>{label}</strong>{" "}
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
