import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Confirm } from "../Confirm";
import { holdDraft } from "../minecraft/draftGuard";
import { useShownAgain } from "../minecraft/useShownAgain";
import { when } from "./logic";
import {
  canPublish,
  canWithdraw,
  charactersLeft,
  endedWords,
  LABELS,
  localDay,
  MAX_TEXT,
  NOT_LOADED,
  NOT_WRITTEN,
  offersPublish,
  publishLabel,
  saveLine,
  sessionLine,
  standingLines,
  START,
  TEXTS,
  UNREAD,
  unsaved,
  WITHDRAW_CONFIRM,
  WITHDRAW_KEEP,
  WITHDRAW_QUESTION,
  type Card,
  type Desk,
  type Part,
  type Recap,
  type Writer,
} from "./recap";
import { createRecapRequests, type RecapRequests } from "./recapRequests";

// The recap on the player page (.impeccable/surfaces/route-foundry.md, "The
// recap, 2026-12-25"). The group's card comes after Join in Foundry, and the
// group's writer writes it below. A Member with no card and nothing to write
// gets nothing here, not even a heading.

// useRecap reads the recap beside the status and holds it for the page. on is
// false on Foundry Admin, which has no recap and asks for none.
export function useRecap(on: boolean): { recap: Recap; requests: RecapRequests } {
  const [recap, setRecap] = useState(START);
  const [requests] = useState(() => createRecapRequests(setRecap));

  useEffect(() => {
    if (!on) return;
    void requests.read();
    return requests.stop;
  }, [on, requests]);

  useShownAgain(() => {
    if (on) void requests.read();
  });

  const holds = unsaved(recap);
  useEffect(() => (holds ? holdDraft() : undefined), [holds]);

  return { recap, requests };
}

export function RecapSections({ recap, requests }: { recap: Recap; requests: RecapRequests }) {
  const { players, writer, said } = recap;
  if (players.kind === "none" && writer.kind === "none") return null;
  return (
    <>
      {players.kind !== "none" && (
        <section className="fd-recap" aria-labelledby="recap-title">
          <h2 id="recap-title" className="fd-section-title">
            Previously on…
          </h2>
          {players.kind === "card" ? <RecapCard card={players.card} /> : <p className="fd-recap-note">{NOT_LOADED}</p>}
        </section>
      )}
      {writer.kind === "ended" && <Ended unsaved={writer.unsaved} />}
      {(writer.kind === "open" || writer.kind === "unread") && <Writing writer={writer} requests={requests} />}
      {/* The page's own status region is replaced by each status
          announcement, so the recap speaks through this one. */}
      <p className="visually-hidden" role="status">
        {said}
      </p>
    </>
  );
}

// The card players get. The writer's preview is this same card, drawn from
// the saved draft.
export function RecapCard({ card }: { card: Card }) {
  return (
    <div className="fd-card fd-recap-card">
      <p className="fd-recap-session">{sessionLine(card, localDay(new Date()))}</p>
      <dl className="fd-recap-parts">
        {TEXTS.map((part) => (
          <div key={part}>
            <dt>{LABELS[part]}</dt>
            <dd>{card[part] || NOT_WRITTEN}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

// useFocusOnChange moves focus in the commit where a control changed shape, to
// what find returns. It leaves focus alone when the writer has gone on to
// something outside area, such as the form.
function useFocusOnChange<T>(state: T, area: RefObject<HTMLElement | null>, find: (before: T) => HTMLElement | null) {
  const last = useRef(state);
  useLayoutEffect(() => {
    const before = last.current;
    if (before === state) return;
    last.current = state;
    // The body has focus when the control that held it went.
    const active = document.activeElement;
    if (active && active !== document.body && !area.current?.contains(active)) return;
    find(before)?.focus();
  });
}

function Ended({ unsaved }: { unsaved: boolean }) {
  const note = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    if (document.activeElement === document.body) note.current?.focus({ preventScroll: true });
  }, []);
  return (
    <p ref={note} className="fd-recap-note fd-recap-ended" tabIndex={-1}>
      {endedWords(unsaved)}
    </p>
  );
}

function Writing({ writer, requests }: { writer: Extract<Writer, { kind: "open" | "unread" }>; requests: RecapRequests }) {
  const section = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const asked = writer.kind === "unread" && writer.checking;
  useFocusOnChange(asked, section, (before) => (before && writer.kind === "open" ? title.current : null));

  return (
    <section ref={section} className="fd-recap" aria-labelledby="recap-write-title">
      <h2 ref={title} id="recap-write-title" className="fd-section-title" tabIndex={-1}>
        Write the recap
      </h2>
      <p className="fd-recap-note">
        Only you see this part, as the writer for your group. Players get the card after you publish it and lose it when
        you withdraw it.
      </p>
      {writer.kind === "open" ? (
        <div className="fd-recap-desk">
          <DraftForm desk={writer} requests={requests} />
          <div className="fd-recap-preview">
            <h3 className="fd-recap-subtitle">What your group will see</h3>
            <RecapCard card={writer.draft.card} />
            <Publishing desk={writer} requests={requests} />
          </div>
        </div>
      ) : (
        <div className="fd-recap-unread">
          <p>{UNREAD}</p>
          <TryAgain busy={writer.checking} waiting="Trying…" onPress={requests.check}>
            Try again
          </TryAgain>
        </div>
      )}
    </section>
  );
}

function DraftForm({ desk: { form, save }, requests }: { desk: Desk; requests: RecapRequests }) {
  const saving = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLParagraphElement>(null);
  const again = save.kind === "saving" && save.again;
  const control = save.kind === "conflict" ? "choice" : again || save.kind === "failed" ? "again" : "none";
  useFocusOnChange(control, saving, (before) => (before === "none" ? null : line.current));

  const field = (part: Part) => ({
    id: `recap-${part}`,
    value: form[part],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => requests.edit(part, e.target.value),
  });
  const label = (part: Part) => <label htmlFor={`recap-${part}`}>{LABELS[part]}</label>;

  return (
    <div className="fd-recap-form">
      <div className="fd-recap-field">
        {label("session")}
        <input {...field("session")} type="text" inputMode="numeric" autoComplete="off" />
      </div>
      <div className="fd-recap-field">
        {label("played_on")}
        <input {...field("played_on")} type="date" max="9999-12-31" />
      </div>
      {TEXTS.map((part) => {
        const left = charactersLeft(form[part]);
        return (
          <div key={part} className="fd-recap-field fd-recap-text">
            {label(part)}
            <textarea {...field(part)} rows={3} maxLength={MAX_TEXT} />
            {left && <p className="fd-recap-left">{left}</p>}
          </div>
        );
      })}
      <div ref={saving} className="fd-recap-save">
        <p ref={line} tabIndex={-1}>
          {saveLine(save)}
        </p>
        {control === "again" && (
          <TryAgain busy={again} waiting="Saving…" onPress={requests.saveAgain}>
            Try again
          </TryAgain>
        )}
        {control === "choice" && (
          <div className="fd-recap-actions">
            <button className="quiet-button" type="button" onClick={requests.useSaved}>
              Use the saved draft
            </button>
            <button className="quiet-button" type="button" onClick={requests.keepForm}>
              Save my words over it
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// Publishing says where the card stands and offers what can be done about it.
// Withdraw asks in place first, as Stop Foundry does.
function Publishing({ desk, requests }: { desk: Desk; requests: RecapRequests }) {
  const { draft, step } = desk;
  const area = useRef<HTMLDivElement>(null);
  const standing = useRef<HTMLParagraphElement>(null);
  const withdraw = useRef<HTMLButtonElement>(null);
  const question = useRef<HTMLParagraphElement>(null);
  useFocusOnChange(step.kind, area, (before) => {
    if (step.kind === "sending") return null;
    if (step.kind === "asking") return question.current;
    return (before === "asking" && withdraw.current) || standing.current;
  });

  const publishing = step.kind === "sending" && step.of === "publish";
  const withdrawing = step.kind === "sending" && step.of === "withdraw";
  const publishOff = !canPublish(desk);
  const withdrawOff = !canWithdraw(desk);
  const now = Date.now();

  return (
    <div ref={area} className="fd-recap-publishing">
      <p ref={standing} className="fd-recap-standing" tabIndex={-1}>
        {standingLines(desk, (at) => when(at, now)).join(" ")}
      </p>
      {step.kind === "lost" ? (
        <TryAgain busy={step.checking} waiting="Checking…" onPress={requests.check}>
          Check the recap
        </TryAgain>
      ) : step.kind === "asking" || withdrawing ? (
        <Confirm
          question={WITHDRAW_QUESTION}
          keep={WITHDRAW_KEEP}
          confirm={WITHDRAW_CONFIRM}
          waiting="Withdrawing…"
          pending={withdrawing}
          held={withdrawOff && "confirm"}
          onKeep={requests.keepCard}
          onConfirm={requests.withdraw}
          questionRef={question}
        />
      ) : (
        <div className="fd-recap-actions">
          {offersPublish(desk) && (
            <button
              className="quiet-button"
              type="button"
              aria-disabled={publishOff || undefined}
              data-busy={publishing || undefined}
              onClick={publishOff ? undefined : requests.publish}
            >
              {publishing ? "Publishing…" : publishLabel(draft)}
            </button>
          )}
          {draft.standing.kind === "published" && (
            <button
              ref={withdraw}
              className="quiet-button"
              type="button"
              aria-disabled={withdrawOff || undefined}
              onClick={withdrawOff ? undefined : requests.ask}
            >
              Withdraw
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function TryAgain({
  busy,
  waiting,
  onPress,
  children,
}: {
  busy: boolean;
  waiting: string;
  onPress: () => void;
  children: string;
}) {
  return (
    <button
      className="quiet-button"
      type="button"
      aria-disabled={busy || undefined}
      data-busy={busy || undefined}
      onClick={busy ? undefined : onPress}
    >
      {busy ? waiting : children}
    </button>
  );
}
