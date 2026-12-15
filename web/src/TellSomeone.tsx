import { useEffect, useRef, useState } from "react";
import {
  deliverTell,
  supportsWebShare,
  tellButtonLabel,
  tellMessage,
  tellOutcomeText,
  tellPageUrl,
  type TellChannel,
  type TellEnv,
  type TellOutcome,
  type TellTarget,
} from "./tell";

function browserEnv(): TellEnv {
  if (typeof navigator === "undefined") return {};
  const env: TellEnv = {};
  if (typeof navigator.share === "function") env.share = navigator.share.bind(navigator);
  if (typeof navigator.canShare === "function") env.canShare = navigator.canShare.bind(navigator);
  try {
    const clipboard = navigator.clipboard;
    if (typeof clipboard?.writeText === "function") env.writeClipboard = clipboard.writeText.bind(clipboard);
  } catch {
    // A browser that blocks access to the clipboard may still allow sharing.
  }
  return env;
}

const IDLE: TellOutcome = { kind: "idle" };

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
    const selection = window.getSelection();
    if (!line || !selection) return;
    const range = document.createRange();
    range.selectNodeContents(line);
    selection.removeAllRanges();
    selection.addRange(range);
  }, [outcome]);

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
