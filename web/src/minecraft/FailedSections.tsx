import { useCallback, useContext, useId, useReducer, useRef, type ReactNode } from "react";
import { afterFailure, FailureReport, failuresLine, NO_FAILURES, retryFailed, useFailedRead, type Failures, type Retry } from "./failedReads";
import { useFocusNext } from "./focusNext";
import { useShownAgain } from "./useShownAgain";

type Mods = { retryMods?: Retry["start"] };

export function FailedSections({ retryMods, children }: Mods & { children: ReactNode }) {
  const [failures, report] = useReducer(afterFailure, NO_FAILURES);
  return (
    <FailureReport value={report}>
      <RetryNotice failures={failures} retryMods={retryMods} />
      {children}
    </FailureReport>
  );
}

export function RetryNotice({ failures, retryMods }: Mods & { failures: Failures }) {
  const report = useContext(FailureReport)!;
  useFailedRead("mods", retryMods);
  const { reads, offered, checking, loaded } = failures;
  const waiting = checking || [...reads.values()].every((read) => read.busy);
  const line = failuresLine(failures);
  const lineId = useId();
  const status = useRef<HTMLParagraphElement>(null);
  const focusNext = useFocusNext();

  const keepFocus = useCallback(
    (button: HTMLButtonElement | null) => {
      if (!button) return;
      return () => {
        if (document.activeElement === button) focusNext(() => status.current);
      };
    },
    [focusNext],
  );

  useShownAgain(() => {
    if (document.activeElement !== status.current) report({ type: "clear" });
  });

  const retry = async () => {
    if (waiting) return;
    report({ type: "checking" });
    const loaded = await retryFailed(reads);
    report({ type: "checked", loaded });
  };

  return (
    <div className="mca-failed">
      <div id={lineId}>
        {offered && !loaded && line && <p>{line}</p>}
        <p ref={status} className="mcx-said" role="status" tabIndex={-1}>
          {loaded && line}
        </p>
      </div>
      {offered && (
        <button
          ref={keepFocus}
          id="retry-failed"
          className="tactile tactile-small"
          type="button"
          aria-describedby={lineId}
          aria-disabled={waiting || undefined}
          data-busy={checking || undefined}
          onClick={() => void retry()}
        >
          {checking ? "Checking…" : "Retry failed sections"}
        </button>
      )}
    </div>
  );
}
