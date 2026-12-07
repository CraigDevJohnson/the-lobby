import { useEffect, useId, useRef, useState } from "react";
import { shareURL, type Problem, type ShareAction, type WishList } from "./api";

const confirmations = {
  replace: {
    question: "Replace the link? The current link stops working right away. Purchase marks stay.",
    action: "Replace link",
    done: "Link replaced. Send the new one to anyone who should still have it.",
  },
  revoke: {
    question: "Turn off sharing? The current link stops working right away. Purchase marks stay.",
    action: "Turn off sharing",
    done: "Sharing is off.",
  },
};

type Confirming = keyof typeof confirmations;
type Result = { ok: boolean; message: string };

function WhoSees({ list, notes }: { list: WishList; notes: boolean }) {
  return (
    <>
      <p>The link shows these details for the active list.</p>
      <ul>
        <li>the name {list.name}</li>
        <li>the active wishes’ titles and product links</li>
        <li>tags (Occasion, Priority, Category, and Budget)</li>
        <li>which wishes are marked purchased, without who bought them</li>
        {notes && <li>notes on active wishes</li>}
      </ul>
      {!notes && <p>Notes stay hidden unless you include them.</p>}
      <p>Received stays private to list editors.</p>
      <p>They can mark wishes purchased. They can’t edit this list or see other lists.</p>
      {list.kind === "personal" && (
        <p>Purchase marks stay hidden from you while you’re signed in. Opening the link signed out shows them.</p>
      )}
      {list.kind === "managed" && <p>{list.name} would see purchase marks by opening the link.</p>}
    </>
  );
}

export function ShareWishList({ list, busy, onChange, onClose }: {
  list: WishList;
  busy: boolean;
  onChange: (action: ShareAction, showNotes: boolean) => Promise<Problem | null>;
  onClose: () => void;
}) {
  const heading = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const address = useRef<HTMLInputElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const [draftNotes, setDraftNotes] = useState(false);
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const { share } = list;
  const showNotes = share ? share.showNotes : draftNotes;
  useEffect(() => { title.current?.focus(); }, []);
  useEffect(() => { if (confirming) cancel.current?.focus(); }, [confirming]);

  function settle() {
    setConfirming(null);
    title.current?.focus();
  }

  async function change(action: ShareAction, notes: boolean, done: string) {
    if (busy) return;
    setResult(null);
    const problem = await onChange(action, notes);
    if (action !== "update") settle();
    if (action === "revoke" && !problem) setDraftNotes(false);
    if (!problem) setResult({ ok: true, message: done });
    else if (problem.code === "conflict") setResult({ ok: false, message: "This list changed. Check these settings, then try again." });
    else setResult({ ok: false, message: "We couldn’t change sharing. Check these settings, then try again." });
  }

  async function copy(url: string) {
    setResult(null);
    try {
      await navigator.clipboard.writeText(url);
      setResult({ ok: true, message: "Link copied." });
    } catch {
      address.current?.focus();
      address.current?.select();
      setResult({ ok: false, message: "Copying didn’t work here. The link is selected so you can copy it yourself." });
    }
  }

  return (
    <section className="wish-editor wish-share" aria-labelledby={heading}>
      <h3 id={heading} ref={title} tabIndex={-1}>{share ? "Sharing is on" : "Share this list"}</h3>
      {!share && <p>Sharing is off. Only family with Wish Lists access can see this list.</p>}
      <WhoSees list={list} notes={showNotes} />
      <label className="wish-check">
        <input
          type="checkbox"
          checked={showNotes}
          aria-disabled={busy || undefined}
          onChange={(event) => {
            const notes = event.target.checked;
            if (!share) setDraftNotes(notes);
            else void change("update", notes, notes ? "The link now shows notes." : "The link now hides notes.");
          }}
        />
        Include notes
      </label>
      {share && (
        <label>
          Share link
          <input
            ref={address}
            type="text"
            readOnly
            value={shareURL(window.location.origin, share.token)}
            onFocus={(event) => event.target.select()}
          />
        </label>
      )}
      {share && confirming && <p className="wish-problem">{confirmations[confirming].question}</p>}
      {share && confirming && (
        <div className="wish-actions">
          <button
            className="tactile tactile-small"
            type="button"
            disabled={busy}
            onClick={() => void change(confirming, share.showNotes, confirmations[confirming].done)}
          >
            {confirmations[confirming].action}
          </button>
          <button ref={cancel} className="quiet-button" type="button" onClick={settle}>Cancel</button>
        </div>
      )}
      {share && !confirming && (
        <div className="wish-actions">
          <button className="tactile tactile-small" type="button" onClick={() => void copy(shareURL(window.location.origin, share.token))}>Copy link</button>
          <button className="quiet-button" type="button" onClick={() => setConfirming("replace")}>Replace link</button>
          <button className="quiet-button" type="button" onClick={() => setConfirming("revoke")}>Turn off sharing</button>
          <button className="quiet-button" type="button" onClick={onClose}>Done</button>
        </div>
      )}
      {!share && (
        <div className="wish-actions">
          <button
            className="tactile tactile-small"
            type="button"
            disabled={busy}
            onClick={() => void change("enable", draftNotes, "Sharing is on. Copy the link to send it.")}
          >
            Turn on sharing
          </button>
          <button className="quiet-button" type="button" onClick={onClose}>Cancel</button>
        </div>
      )}
      <p className="wish-status" role="status">{result?.ok && result.message}</p>
      <p className="wish-problem" role="alert">{result && !result.ok && result.message}</p>
    </section>
  );
}
