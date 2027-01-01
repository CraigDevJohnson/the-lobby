import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { browserEnv, deliverTell } from "../tell";
import type { CopyStep, Waiting } from "./members";

const COPY_FAILED = "Copying didn’t work here. The invite is selected above, so you can copy it yourself.";

const COPIED_MS = 4000;

// Copy invite and what comes of it, for the line to send one Member. Where
// the clipboard can't be written, the line is selected for the Owner to copy
// themselves and the page says so. shown: the line stands above the button
// always (the add's result) rather than only once copying has failed (a
// row's). who: whose invite it is, for assistive technology where the name
// isn't on screen. list: the list it stands in (rowsOf); when that changes,
// "Copied" ends and the button stays, so focus does too. selected: this is
// the one place whose line is selected after a copy that failed, which the
// page holds and onCopy tells it of (selectedAfter). box: the whole of it, so
// the page can tell when focus is inside. children: what else can be done
// with the invite, beside the button (EmailInvite).
export function CopyInvite({
  text,
  who,
  shown,
  list,
  selected,
  onCopy,
  box,
  children,
}: {
  text: string;
  who?: string;
  shown?: boolean;
  list?: string;
  selected: boolean;
  onCopy: (step: CopyStep) => void;
  box?: Ref<HTMLDivElement>;
  children?: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const line = useRef<HTMLParagraphElement>(null);
  const [saidFor, setSaidFor] = useState(list);
  if (saidFor !== list) {
    setSaidFor(list);
    setCopied(false);
  }

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), COPIED_MS);
    return () => window.clearTimeout(t);
  }, [copied]);

  useEffect(() => {
    if (!selected) return;
    const selection = window.getSelection();
    if (!line.current || !selection) return;
    const range = document.createRange();
    range.selectNodeContents(line.current);
    selection.removeAllRanges();
    selection.addRange(range);
  }, [selected]);

  // After another press here, this place says nothing for a frame, so that
  // the same words are read out again when they come back.
  const [hushed, setHushed] = useState(false);
  useEffect(() => {
    if (!hushed) return;
    const frame = requestAnimationFrame(() => setHushed(false));
    return () => cancelAnimationFrame(frame);
  }, [hushed]);

  const copy = async () => {
    if (selected || copied) setHushed(true);
    setCopied(false);
    onCopy("pressed");
    const { outcome } = await deliverTell(text, "copy", browserEnv());
    const done = outcome.kind === "copied";
    setCopied(done);
    onCopy(done ? "copied" : "failed");
  };

  return (
    <div ref={box} className="la-copy">
      {(shown || selected) && (
        <p ref={line} className="la-invite-text">
          {text}
        </p>
      )}
      <div className="la-copy-acts">
        <button className="quiet-button" type="button" onClick={() => void copy()}>
          {copied ? "Copied" : "Copy invite"}
          {who && <span className="visually-hidden"> for {who}</span>}
        </button>
        {children}
      </div>
      {/* The button's "Copied" is what shows, so "Invite copied." is read
          out and takes no room. */}
      <p role="status" className={copied ? "visually-hidden" : undefined}>
        {hushed ? "" : copied ? "Invite copied." : selected ? COPY_FAILED : ""}
      </p>
    </div>
  );
}

// Email invite, beside Copy invite where the site sends email: the invite
// email again, to the address the Member signs in with. The page says what
// came of it, so it keeps its place and focus while the email is on its way.
export function EmailInvite({
  who,
  pending,
  onEmail,
}: {
  who: string;
  pending: Waiting | null;
  onEmail: (email: string) => void;
}) {
  const sending = pending?.kind === "invite" && pending.email === who;
  return (
    <button
      className="quiet-button"
      type="button"
      aria-disabled={pending !== null || undefined}
      data-busy={sending || undefined}
      onClick={() => onEmail(who)}
    >
      {sending ? "Sending…" : "Email invite"}
      <span className="visually-hidden"> to {who}</span>
    </button>
  );
}
