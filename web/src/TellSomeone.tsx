import { useEffect, useRef, useState } from "react";
import {
  browserEnv,
  deliverTell,
  supportsWebShare,
  tellButtonLabel,
  tellMessage,
  tellOutcomeText,
  tellPageUrl,
  type TellChannel,
  type TellOutcome,
  type TellTarget,
} from "./tell";

const IDLE: TellOutcome = { kind: "idle" };

// A page has only one selection, even when several Worlds offer Copy.
export function selectForCopy(line: HTMLElement, onMove?: () => void) {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(line);
  selection.removeAllRanges();
  selection.addRange(range);
  if (!onMove) return;
  const moved = () => {
    if (!selection.isCollapsed && !line.contains(selection.anchorNode)) onMove();
  };
  document.addEventListener("selectionchange", moved);
  return () => document.removeEventListener("selectionchange", moved);
}

export function TellSomeone({
  target,
  pagePath,
  context,
  className,
  initialChannel,
}: {
  target: TellTarget;
  pagePath: "/minecraft" | "/foundry";
  context?: string;
  className?: string;
  initialChannel?: TellChannel;
}) {
  const [includeAddress, setIncludeAddress] = useState(false);
  const [channel, setChannel] = useState<TellChannel>(initialChannel ?? "copy");
  const [feedback, setFeedback] = useState<{ message: string; outcome: TellOutcome } | null>(null);
  const pending = useRef(false);
  const fallbackRef = useRef<HTMLParagraphElement>(null);
  const pageUrl = tellPageUrl(typeof window === "undefined" ? "" : window.location.origin, pagePath);
  const message = tellMessage(target, pageUrl, includeAddress);
  const label = tellButtonLabel(channel, context);

  // Keep the first browser render identical to the prerendered page.
  useEffect(() => {
    if (initialChannel === undefined && supportsWebShare(browserEnv())) setChannel("share");
  }, [initialChannel]);

  // Even a late clipboard answer belongs only to the message that was sent.
  if (feedback && feedback.message !== message) setFeedback(null);
  const outcome = feedback?.outcome ?? IDLE;
  useEffect(() => {
    if (outcome.kind === "copied") {
      const timer = window.setTimeout(() => setFeedback(null), 4000);
      return () => window.clearTimeout(timer);
    }
    if (outcome.kind !== "copy-failed") return;
    const line = fallbackRef.current;
    if (line) return selectForCopy(line, target.kind === "world" ? () => setFeedback(null) : undefined);
  }, [outcome, target.kind]);

  const tell = async () => {
    if (pending.current) return;
    pending.current = true;
    setFeedback(null);
    try {
      const result = await deliverTell(message, channel, browserEnv());
      setChannel(result.channel);
      setFeedback({ message, outcome: result.outcome });
    } finally {
      pending.current = false;
    }
  };

  return (
    <div className={className ? `tell-someone ${className}` : "tell-someone"}>
      {target.address?.trim() && (
        <label className="tell-check">
          <input
            type="checkbox"
            aria-label={context ? `Include the address, ${context}` : undefined}
            checked={includeAddress}
            onChange={(e) => setIncludeAddress(e.target.checked)}
          />
          Include the address
        </label>
      )}
      <button type="button" className="quiet-button tell-action" aria-label={label.ariaLabel} onClick={tell}>
        {label.text}
      </button>
      <p className="tell-outcome" role="status">{tellOutcomeText(outcome)}</p>
      {outcome.kind === "copy-failed" && (
        <p ref={fallbackRef} className="tell-fallback">{outcome.message}</p>
      )}
    </div>
  );
}
