import { type FormEvent, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { limit, type Answer, type Candidates, type Problem, type WishList } from "./api";

export function ListEditors({ list, saving, onLoad, onSave, onCancel }: {
  list: WishList;
  saving: boolean;
  onLoad: (signal: AbortSignal) => Promise<Answer<Candidates>>;
  onSave: (revision: number, emails: string[]) => Promise<Problem | null>;
  onCancel: () => void;
}) {
  const heading = useId();
  const about = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  // Who can be chosen, or null while the site is asked.
  const [answer, setAnswer] = useState<Answer<Candidates> | null>(null);
  const [reads, setReads] = useState(1);
  // Who is ticked, once the first answer says who edits now. A later one,
  // after a save that didn't land, leaves the ticks as they are.
  const [ticked, setTicked] = useState<ReadonlySet<string> | null>(null);
  const [refusal, setRefusal] = useState("");
  const members = answer?.kind === "ok" ? answer.value.members : [];
  const chosen = members.map((member) => member.email).filter((email) => ticked?.has(email));
  const problem = answer?.kind === "problem" ? "We couldn’t read who can edit this list. Try again." : refusal;

  useEffect(() => { title.current?.focus(); }, []);
  useEffect(() => {
    if (problem) alert.current?.focus();
  }, [problem]);
  const load = useEffectEvent(onLoad);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).then((read) => {
      if (controller.signal.aborted) return;
      setAnswer(read);
      if (read.kind === "ok") {
        setTicked((was) => was ?? new Set(read.value.members.filter((member) => member.assigned).map((member) => member.email)));
      }
    });
    return () => controller.abort();
  }, [reads]);

  function readAgain() {
    setAnswer(null);
    setReads((n) => n + 1);
  }

  function tick(email: string, on: boolean) {
    if (saving) return;
    const next = new Set(ticked);
    if (on) next.add(email);
    else next.delete(email);
    setTicked(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || answer?.kind !== "ok") return;
    setRefusal("");
    const refused = await onSave(answer.value.revision, chosen);
    if (!refused) return;
    setRefusal(refused.code === "conflict"
      ? "This list changed. Check who’s chosen, then save again."
      : "We couldn’t save the editors. Check who’s chosen, then try again.");
    readAgain();
  }

  return (
    <form
      className="wish-editor wish-transfer"
      aria-labelledby={heading}
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !saving) onCancel();
      }}
    >
      <h3 id={heading} ref={title} tabIndex={-1}>Editors of {list.name}’s list</h3>
      <p id={about}>
        Editors can change this list, share it, and move wishes to and from it. Only you can remove it or choose its
        editors. Editors see the names of each other’s wish lists, never an email address.
      </p>
      {problem && <p ref={alert} className="wish-problem" role="alert" tabIndex={-1}>{problem}</p>}
      <p role="status">
        {!answer && "Checking who can edit this list…"}
        {answer?.kind === "ok" && members.length === 0 && "Nobody else has Wish Lists access yet."}
      </p>
      {members.length > 0 && (
        <fieldset aria-describedby={about}>
          <legend>Choose up to {limit.editors} people with Wish Lists access</legend>
          {members.map(({ email, name }) => {
            const on = chosen.includes(email);
            return (
              <label key={email} className="wish-check wish-destination">
                <input
                  type="checkbox"
                  checked={on}
                  disabled={!on && chosen.length >= limit.editors}
                  aria-disabled={saving || undefined}
                  onChange={(event) => tick(email, event.target.checked)}
                />
                <span className="wish-person-label">
                  <span>{name ?? email}</span>
                  <small>{name ? email : "No list yet"}</small>
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
      <div className="wish-actions">
        {answer?.kind === "problem" ? (
          <button
            className="tactile tactile-small"
            type="button"
            onClick={() => {
              readAgain();
              title.current?.focus();
            }}
          >
            Retry
          </button>
        ) : (
          <button className="tactile tactile-small" type="submit" disabled={!answer} aria-disabled={saving || undefined}>
            {saving ? "Saving…" : "Save editors"}
          </button>
        )}
        <button className="quiet-button" type="button" aria-disabled={saving || undefined} onClick={() => { if (!saving) onCancel(); }}>
          Cancel
        </button>
      </div>
    </form>
  );
}
