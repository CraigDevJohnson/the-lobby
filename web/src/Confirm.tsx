import { useId, type KeyboardEvent, type ReactNode, type Ref } from "react";

// The question a destructive control asks in its own place before anything
// is sent. It is a group named by its question. The safe answer comes
// first and stays the quiet button; the irreversible answer comes second in
// the Ink face. Escape gives the safe answer. While the irreversible answer
// is on its way both answers stay focusable and take no press.
export function Confirm({
  className,
  question,
  keep,
  confirm,
  waiting,
  pending,
  held = false,
  onKeep,
  onConfirm,
  questionRef,
  keepRef,
  confirmRef,
}: {
  // A row's own layout, where the question doesn't stack over its answers.
  className?: string;
  question: ReactNode;
  keep: string;
  confirm: string;
  // What the irreversible answer reads while it is on its way.
  waiting: string;
  pending: boolean;
  // Another request is on its way first: it holds back the irreversible
  // answer, or both.
  held?: "confirm" | "both" | false;
  onKeep: () => void;
  onConfirm: () => void;
  questionRef?: Ref<HTMLParagraphElement>;
  keepRef?: Ref<HTMLButtonElement>;
  confirmRef?: Ref<HTMLButtonElement>;
}) {
  const id = useId();
  const keepOff = pending || held === "both";
  const confirmOff = pending || held !== false;

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || keepOff) return;
    e.preventDefault();
    onKeep();
  };

  return (
    <div className={className ? `confirm ${className}` : "confirm"} role="group" aria-labelledby={id} onKeyDown={onKey}>
      <p ref={questionRef} id={id} className="confirm-question" tabIndex={-1}>
        {question}
      </p>
      <div className="confirm-answers">
        <button
          ref={keepRef}
          className="quiet-button"
          type="button"
          aria-disabled={keepOff || undefined}
          onClick={keepOff ? undefined : onKeep}
        >
          {keep}
        </button>
        <button
          ref={confirmRef}
          className="quiet-button ink-button"
          type="button"
          aria-disabled={confirmOff || undefined}
          data-busy={pending || undefined}
          onClick={confirmOff ? undefined : onConfirm}
        >
          {pending ? waiting : confirm}
        </button>
      </div>
    </div>
  );
}
