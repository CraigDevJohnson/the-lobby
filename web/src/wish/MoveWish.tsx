import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import type { Problem, Wish, WishList } from "./api";
import { moveSharing, selectedDestination, type MoveChoice, type MoveDestination } from "./edit";
import { ListName } from "./WishCollection";

const moveProblems: Record<string, string> = {
  conflict: "A list changed. Review the updated lists and choose again.",
  list_full: "That list is full. Choose another list or make room first.",
  wish_on_list: "That list already has this wish. Choose another list.",
  not_editable: "You can’t edit both lists anymore.",
};

type Selection = { kind: "picked"; choice: MoveChoice } | Problem;

export function MoveWish({ source, wish, destinations, saving, onMove, onCancel }: {
  source: WishList;
  wish: Wish;
  destinations: MoveDestination[];
  saving: boolean;
  onMove: (to: WishList) => Promise<Problem | null>;
  onCancel: () => void;
}) {
  const heading = useId();
  const notice = useId();
  const [selection, setSelection] = useState<Selection | null>(null);
  const first = useRef<HTMLInputElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const firstOpen = destinations.find((option) => !option.unavailable);
  const choice = selection?.kind === "picked" ? selection.choice : null;
  const to = selectedDestination(source, destinations, choice);
  const problem = selection?.kind === "problem"
    ? moveProblems[selection.code] ?? "We couldn’t confirm the move. Check both lists before trying again."
    : choice && !to ? moveProblems.conflict : "";

  useEffect(() => {
    (first.current ?? cancel.current)?.focus();
  }, []);
  useEffect(() => {
    if (problem) alert.current?.focus();
  }, [problem, selection]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !to) return;
    const refused = await onMove(to);
    if (refused) setSelection(refused);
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
      <h3 id={heading}>Move “{wish.title}”</h3>
      <fieldset aria-describedby={notice}>
        <legend>Choose a list</legend>
        {destinations.map((option) => {
          const { list, unavailable } = option;
          return (
            <label key={list.id} className="wish-check wish-destination">
              <input
                ref={option === firstOpen ? first : undefined}
                type="radio"
                name="destination"
                value={list.id}
                checked={to?.id === list.id}
                disabled={Boolean(unavailable)}
                aria-disabled={saving || undefined}
                onChange={() => {
                  if (saving) return;
                  const choice = { id: list.id, revision: list.revision, sourceRevision: source.revision };
                  setSelection({ kind: "picked", choice });
                }}
              />
              <span className="wish-person-label">
                <ListName list={list} />
                {unavailable && <strong>{unavailable}</strong>}
              </span>
            </label>
          );
        })}
      </fieldset>
      <p id={notice}>
        {firstOpen
          ? "The wish moves to the end of the new list. Any purchase marks and holds on it will be cleared."
          : "None of these lists can take this wish right now."}
      </p>
      <p role="status">{to && moveSharing(wish, source, to)}</p>
      {problem && <p ref={alert} className="wish-problem" role="alert" tabIndex={-1}>{problem}</p>}
      <div className="wish-actions">
        <button className="tactile tactile-small" type="submit" disabled={!to} aria-disabled={saving || undefined}>
          {saving ? "Moving…" : "Move wish"}
        </button>
        <button ref={cancel} className="quiet-button" type="button" aria-disabled={saving || undefined} onClick={() => { if (!saving) onCancel(); }}>
          Cancel
        </button>
      </div>
    </form>
  );
}
