import { useEffect, useRef, useState } from "react";
import { browserEnv, deliverTell } from "../tell";

const COPY_FAILED = "Copying didn’t work here. The invite is selected above, so you can copy it yourself.";

const COPIED_MS = 4000;

// Copy invite and what comes of it, for the line to send one Member. Where
// the clipboard can't be written, the line is selected for the Owner to copy
// themselves and the page says so. shown: the line stands above the button
// always (the add's result) rather than only once copying has failed (a
// row's). who: whose invite it is, for assistive technology where the name
// isn't on screen. Its state is its own, so the caller gives it a new key
// when what it said no longer holds.
export function CopyInvite({ text, who, shown }: { text: string; who?: string; shown?: boolean }) {
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
  const line = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (copied !== "copied") return;
    const t = window.setTimeout(() => setCopied("idle"), COPIED_MS);
    return () => window.clearTimeout(t);
  }, [copied]);

  useEffect(() => {
    if (copied !== "failed") return;
    const selection = window.getSelection();
    if (!line.current || !selection) return;
    const range = document.createRange();
    range.selectNodeContents(line.current);
    selection.removeAllRanges();
    selection.addRange(range);
  }, [copied]);

  const copy = async () => {
    setCopied("idle");
    const { outcome } = await deliverTell(text, "copy", browserEnv());
    setCopied(outcome.kind === "copied" ? "copied" : "failed");
  };

  return (
    <div className="la-copy">
      {(shown || copied === "failed") && (
        <p ref={line} className="la-invite-text">
          {text}
        </p>
      )}
      <button className="quiet-button" type="button" onClick={() => void copy()}>
        {copied === "copied" ? "Copied" : "Copy invite"}
        {who && <span className="visually-hidden"> for {who}</span>}
      </button>
      <p role="status">{copied === "failed" ? COPY_FAILED : ""}</p>
    </div>
  );
}
