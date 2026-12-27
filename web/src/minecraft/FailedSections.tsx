import { focusSharedControl } from "./adminNav";
import { useContext, useId, useReducer, useRef, type ComponentProps, type ReactNode } from "react";
import { WERE_NO_WORLDS, type WorldsRead } from "./adminTools";
import { afterFailure, FailureReport, failuresLine, NO_FAILURES, retryFailed, useFailedRead, type Failures, type Retry } from "./failedReads";
import { useFocusOnRemoval } from "./focusNext";
import { HoldPlace } from "./HoldPlace";
import { useAdminRefresh } from "./launcherAccess";

export function RetryButton({ what, checking, ...button }: { what: string; checking: boolean } & ComponentProps<"button">) {
  return (
    <button
      className="quiet-button"
      type="button"
      aria-disabled={checking || undefined}
      data-busy={checking || undefined}
      {...button}
    >
      {checking ? `Checking ${what}…` : `Retry ${what}`}
    </button>
  );
}

export function WorldsUnread({ section, found }: { section: "goals" | "backups"; found: WorldsRead }) {
  const keepFocus = useFocusOnRemoval(() => document.getElementById(section));
  if (found !== "unavailable" && found !== "was-empty") return null;
  return (
    <p className="mcx-quiet">
      {found === "unavailable" ? "We can’t load the worlds right now." : WERE_NO_WORLDS}
      <a ref={keepFocus} className="mcx-next" href="#retry-failed" onClick={focusSharedControl}>Go to Retry failed sections</a>
    </p>
  );
}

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
  const keepFocus = useFocusOnRemoval(() => status.current?.textContent ? status.current : document.getElementById("sections"));

  useAdminRefresh(() => {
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
      <HoldPlace on={[offered, line]} />
      <div id={lineId}>
        {!loaded && line && <p role="status">{line}</p>}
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
