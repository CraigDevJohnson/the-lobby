import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { Confirm } from "../Confirm";
import { shareURL, type Problem, type ShareAction, type ShareSettings, type WishList } from "./api";

const confirmations = {
  replace: {
    ask: {
      question: "Replace the link? The current link stops working right away. Purchase marks stay.",
      keep: "Keep this link",
      confirm: "Replace link",
      waiting: "Replacing…",
    },
    done: "Link replaced. Send the new one to anyone who should still have it.",
  },
  revoke: {
    ask: {
      question:
        "Turn off sharing? The current link stops working right away. The note choices reset, so sharing again starts with notes hidden. Purchase marks stay.",
      keep: "Keep sharing on",
      confirm: "Turn off sharing",
      waiting: "Turning off…",
    },
    done: "Sharing is off.",
  },
};

type Confirming = keyof typeof confirmations;
// Select puts the reader on the link: after sharing starts, or when a copy
// fails and they need to copy it themselves.
type Result = { ok: boolean; message: string; select?: boolean };

function WhoSees({ list, settings: { showNotes, showListNotes } }: { list: WishList; settings: ShareSettings }) {
  return (
    <details className="wish-share-about">
      <summary>What the link shows</summary>
      <p>The link shows these details for the active list.</p>
      <ul>
        <li>the name {list.name}</li>
        <li>the active wishes’ titles, quantities, product links, and pictures</li>
        <li>tags (Occasion, Priority, Category, and Budget)</li>
        <li>when each active wish was added</li>
        <li>any external wish lists linked on the list</li>
        <li>how many of each active wish are marked purchased, with no buyer names</li>
      </ul>
      <p>Each picture loads from the site that hosts it. That site sees the internet address of whoever opens the list, and their browser may send it a cookie that site set earlier. It isn’t told which list.</p>
      <p>
        List notes are {showListNotes ? "visible" : "hidden"} on the link.
        {" "}Individual wish notes are {showNotes ? "visible" : "hidden"}.
      </p>
      <p>Received stays private to list editors.</p>
      <p>They can mark wishes purchased. They can’t edit this list or see other lists.</p>
      {list.kind === "personal" && (
        <p>Purchase marks stay hidden from you while you’re signed in. Opening the link signed out shows them.</p>
      )}
      {list.kind === "managed" && <p>{list.name} would see purchase marks by opening the link.</p>}
    </details>
  );
}

const off: ShareSettings = { showNotes: false, showListNotes: false };

export function ShareWishList({ list, busy, onChange, onClose }: {
  list: WishList;
  busy: boolean;
  onChange: (action: ShareAction, settings: ShareSettings) => Promise<Problem | null>;
  onClose: () => void;
}) {
  const heading = useId();
  const field = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const address = useRef<HTMLInputElement>(null);
  const question = useRef<HTMLParagraphElement>(null);
  const askers = useRef<Record<Confirming, HTMLButtonElement | null>>({ replace: null, revoke: null });
  // The control whose question got the safe answer, so focus goes back to it.
  const kept = useRef<Confirming | null>(null);
  const failure = useRef<HTMLParagraphElement>(null);
  const [draft, setDraft] = useState(off);
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  // The question's own answer is on its way, not a note choice's.
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const { share } = list;
  const settings: ShareSettings = share ?? draft;
  const url = share && shareURL(window.location.origin, share.token);
  useEffect(() => { title.current?.focus(); }, []);
  useEffect(() => {
    if (confirming) question.current?.focus();
    else if (kept.current) askers.current[kept.current]?.focus();
    kept.current = null;
  }, [confirming]);
  useEffect(() => {
    if (result?.select) {
      address.current?.focus();
      address.current?.select();
    } else if (result && !result.ok) {
      failure.current?.focus();
    }
  }, [result, url]);

  function settle() {
    setConfirming(null);
    title.current?.focus();
  }

  function keep() {
    if (sending) return;
    kept.current = confirming;
    setConfirming(null);
  }

  // Escape gives the safe answer from anywhere in the panel, not only from
  // inside the question, which answers it first when focus is there.
  function keepOnEscape(event: KeyboardEvent<HTMLElement>) {
    if (!confirming || event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    keep();
  }

  async function change(action: ShareAction, next: ShareSettings, done: string) {
    if (busy) return;
    setResult(null);
    setSending(action !== "update");
    const problem = await onChange(action, next);
    setSending(false);
    if (action !== "update" && (problem || action !== "enable")) settle();
    if (action === "revoke" && !problem) setDraft(off);
    if (!problem) setResult({ ok: true, message: done, select: action === "enable" });
    else if (problem.code === "conflict") setResult({ ok: false, message: "This list changed. Check these settings, then try again." });
    else setResult({ ok: false, message: "We couldn’t change sharing. Check these settings, then try again." });
  }

  async function copy(url: string) {
    setResult(null);
    try {
      await navigator.clipboard.writeText(url);
      setResult({ ok: true, message: "Link copied." });
    } catch {
      setResult({ ok: false, message: "Copying didn’t work here. The link is selected so you can copy it yourself.", select: true });
    }
  }

  function toggle(next: ShareSettings, done: string) {
    if (busy) return;
    if (!share) setDraft(next);
    else void change("update", next, done);
  }

  return (
    <section className="wish-editor wish-share" aria-labelledby={heading} onKeyDown={keepOnEscape}>
      <h3 id={heading} ref={title} tabIndex={-1}>{share ? "Sharing is on" : "Share this list"}</h3>
      {url ? (
        <div className="wish-share-link">
          <label htmlFor={field}>Share link</label>
          <input id={field} ref={address} type="text" readOnly value={url} onFocus={(event) => event.target.select()} />
          <button className="tactile tactile-small" type="button" onClick={() => void copy(url)}>Copy link</button>
        </div>
      ) : (
        <p>Sharing is off. Only family with Wish Lists access can see this list.</p>
      )}
      <p className="wish-status" role="status">{result?.ok && result.message}</p>
      <p ref={failure} className="wish-problem" role="alert" tabIndex={-1}>{result && !result.ok && result.message}</p>
      <label className="wish-check">
        <input
          type="checkbox"
          checked={settings.showListNotes}
          aria-disabled={busy || undefined}
          onChange={(event) => {
            const next = { ...settings, showListNotes: event.target.checked };
            toggle(next, next.showListNotes ? "The link now shows list notes." : "The link now hides list notes.");
          }}
        />
        Include list notes
      </label>
      <label className="wish-check">
        <input
          type="checkbox"
          checked={settings.showNotes}
          aria-disabled={busy || undefined}
          onChange={(event) => {
            const next = { ...settings, showNotes: event.target.checked };
            toggle(next, next.showNotes ? "The link now shows wish notes." : "The link now hides wish notes.");
          }}
        />
        Include wish notes
      </label>
      {share && confirming && (
        <Confirm
          {...confirmations[confirming].ask}
          pending={sending}
          held={busy && "confirm"}
          onKeep={keep}
          onConfirm={() => void change(confirming, settings, confirmations[confirming].done)}
          questionRef={question}
        />
      )}
      {share && !confirming && (
        <div className="wish-actions">
          <button ref={(el) => { askers.current.replace = el; }} className="quiet-button" type="button" onClick={() => setConfirming("replace")}>Replace link</button>
          <button ref={(el) => { askers.current.revoke = el; }} className="quiet-button" type="button" onClick={() => setConfirming("revoke")}>Turn off sharing</button>
          <button className="quiet-button" type="button" onClick={onClose}>Done</button>
        </div>
      )}
      {!share && (
        <div className="wish-actions">
          <button
            className="tactile tactile-small"
            type="button"
            aria-disabled={busy || undefined}
            data-busy={busy || undefined}
            onClick={() => void change("enable", draft, "Sharing is on. Copy the link to send it.")}
          >
            Turn on sharing
          </button>
          <button className="quiet-button" type="button" onClick={onClose}>Cancel</button>
        </div>
      )}
      <WhoSees list={list} settings={settings} />
    </section>
  );
}
