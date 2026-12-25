import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type Ref } from "react";
import { Confirm } from "../Confirm";
import { useFocusNext } from "./focusNext";
import { Bar, ClockGlyph, Retry } from "./GoalsSection";
import { HoldPlace } from "./HoldPlace";
import type { World } from "./logic";
import { cardOf, noteBoard, NOTHING, type Card, type NotesView, type Outcome } from "./noteBoard";
import { ageLine, NO_NOTE, NOTES_UNCHECKED, NOTES_UNREADABLE, REPLACES, roomLine, started, WHERE_HINT, type Field } from "./notes";
import { useShownAgain } from "./useShownAgain";

// Pass the Build, a trial (#246): one short note per World for its next
// player. It has its own requests, so a slow or failed note never holds up a
// World's controls. See .impeccable/surfaces/route-minecraft.md.

// The most Worlds the site reads notes for at once.
const MOST = 8;

type Board = ReturnType<typeof noteBoard>;

const inView = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.bottom > 0 && r.top < window.innerHeight;
};

// Keys that move nothing: one held down, and Shift and its like alone.
const idle = (e: Event) => e instanceof KeyboardEvent && (e.repeat || ["Shift", "Control", "Alt", "Meta", "CapsLock"].includes(e.key));

// onLost must not change.
export function NotesSection({ worlds, onLost, say }: { worlds: World[]; onLost: (why: "signed-out" | "denied") => void; say: (text: string) => void }) {
  const [view, setView] = useState<NotesView>(NOTHING);
  const [now, setNow] = useState(Date.now);
  const section = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  // What had focus here as the last change came in, its World, and whether the
  // Member was looking at it. It is kept while the section is gone and focus
  // is nowhere, as when another Member's notes are on their way.
  const had = useRef<{ el: Element; world: string | undefined; seen: boolean } | null>(null);
  const [board] = useState(() =>
    noteBoard((next) => {
      const el = document.activeElement;
      if (el && section.current?.contains(el)) had.current = { el, world: el.closest<HTMLElement>("[data-world]")?.dataset.world, seen: inView(el) };
      else if (el !== document.body) had.current = null;
      setView(next);
    }, onLost),
  );

  // A press, a key or a scroll while the section is gone says the Member is
  // looking elsewhere, so the focus that comes back doesn't scroll the page.
  useEffect(() => {
    const on = (e: Event) => {
      if (had.current && !section.current && !idle(e)) had.current.seen = false;
    };
    const says = ["pointerdown", "keydown", "wheel", "touchmove"] as const;
    for (const type of says) document.addEventListener(type, on, { capture: true, passive: true });
    return () => {
      for (const type of says) document.removeEventListener(type, on, { capture: true });
    };
  }, []);

  const listed = worlds.filter((w): w is World & { id: string } => !!w.id).slice(0, MOST);
  const ids = listed.map((w) => w.id).join(" ");
  useEffect(() => {
    void board.list(ids ? ids.split(" ") : []);
  }, [board, ids]);
  useShownAgain(() => {
    setNow(Date.now());
    void board.reread();
  });

  const cards = listed.flatMap((w) => {
    const card = cardOf(view.cards, w.id);
    return card ? [{ world: w, card }] : [];
  });
  const shown = cards.length > 0 || view.failed;
  useEffect(() => {
    if (!shown) return;
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [shown]);

  // When the control in use goes with a change, focus goes to its card's
  // Leave the next note, or to the section's title. The page scrolls to it
  // only when the Member was looking at the control that went.
  useLayoutEffect(() => {
    const was = had.current;
    if (!was) return;
    const lost = !was.el.isConnected && document.activeElement === document.body;
    if (lost && !section.current) return;
    had.current = null;
    if (!lost) return;
    const card = section.current?.querySelector(`[data-world="${was.world}"]`);
    (card?.querySelector<HTMLElement>(".mcn-open") ?? title.current)?.focus({ preventScroll: !was.seen });
  });

  return (
    <>
      <HoldPlace on={[view]} among=".mc-workspace h2" />
      {shown && (
        <section ref={section} className="mc-notes" aria-labelledby="notes-title">
          <h2 ref={title} id="notes-title" className="mc-goals-title" tabIndex={-1}>
            Pass the Build
          </h2>
          <p className="mcn-lead">Say what you changed, so the next player can carry on.</p>
          {view.failed && (
            <div className="mcn-failed">
              <p role="status">{cards.length ? NOTES_UNCHECKED : NOTES_UNREADABLE}</p>
              <Retry retrying={view.retrying} onClick={() => void board.retry()} />
            </div>
          )}
          {cards.length > 0 && (
            <div className="mc-goals-grid">
              {cards.map(({ world, card }) => (
                <NoteCard key={world.id} id={world.id} name={world.name} card={card} now={now} board={board} say={say} />
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}

function NoteCard({ id, name, card, now, board, say }: { id: string; name: string; card: Card; now: number; board: Board; say: (text: string) => void }) {
  const { entry, draft, asking, busy, problem } = card;
  const { note } = entry;
  const article = useRef<HTMLElement>(null);
  const changed = useRef<HTMLTextAreaElement>(null);
  const next = useRef<HTMLTextAreaElement>(null);
  const form = useRef<HTMLParagraphElement>(null);
  const newer = useRef<HTMLParagraphElement>(null);
  const question = useRef<HTMLParagraphElement>(null);
  const withdraw = useRef<HTMLButtonElement>(null);
  const focusNext = useFocusNext();
  const replaces = useId();

  // A press that came to nothing puts focus on why, unless the Member has
  // gone on to something else.
  const land = (outcome: Outcome, done: string) => {
    if (outcome === "done") return say(done);
    if (outcome && article.current?.contains(document.activeElement)) focusNext(() => ({ changed, next, form, newer })[outcome].current);
  };
  const leave = async (e: FormEvent) => {
    e.preventDefault();
    land(await board.leave(id), `Your note is on ${name}.`);
  };
  const takeBack = async () => land(await board.withdraw(id), `You withdrew your note from ${name}.`);

  const why = problem?.at === "form" && (
    <p ref={form} className="mcx-error mcn-problem" role="alert" tabIndex={-1}>
      {problem.message}
    </p>
  );
  const field = (at: Field, label: string, rows: number, ref: Ref<HTMLTextAreaElement>, hint?: string) => (
    <NoteField
      ref={ref}
      label={label}
      hint={hint}
      rows={rows}
      value={draft?.[at] ?? ""}
      room={roomLine(at, draft?.[at] ?? "")}
      problem={problem?.at === at ? problem.message : null}
      readOnly={busy !== null}
      onChange={(typed) => board.edit(id, at, typed)}
    />
  );

  return (
    <article ref={article} className="mcg mcn" data-world={id} aria-label={`${name} Build note`}>
      <Bar name={name} kind="Build note" />
      <div className="mcn-body">
        {note ? (
          <>
            <p className="mcn-changed" dir="auto">
              {note.changed}
            </p>
            {note.next && (
              <div className="mcn-next">
                <h4>Next step</h4>
                <p dir="auto">{note.next}</p>
              </div>
            )}
            <p className="mcg-stamp">
              <ClockGlyph />
              <time dateTime={new Date(note.writtenAt).toISOString()}>{ageLine(note, now)}</time>
            </p>
          </>
        ) : (
          <p>{NO_NOTE}</p>
        )}

        {draft && (
          <form className="mcn-form" aria-label={`Next note on ${name}`} onSubmit={(e) => void leave(e)} noValidate>
            {card.newer && (
              <p ref={newer} className="mcx-error mcn-problem" role="alert" tabIndex={-1}>
                {card.newer}
              </p>
            )}
            {note && (
              <p id={replaces} className="mcn-hint">
                {REPLACES}
              </p>
            )}
            {field("changed", "What changed", 3, changed, WHERE_HINT)}
            {field("next", "Next step (optional)", 2, next)}
            {why}
            <div className="mcn-acts">
              <button className="tactile tactile-small" type="submit" aria-describedby={note ? replaces : undefined} aria-disabled={busy ? true : undefined} data-busy={busy || undefined}>
                {busy ? "Leaving…" : card.newer && note ? "Leave mine instead" : "Leave note"}
              </button>
              <button className="quiet-button" type="button" aria-disabled={busy ? true : undefined} onClick={() => board.discard(id)}>
                {started(draft) ? "Discard draft" : "Cancel"}
              </button>
            </div>
          </form>
        )}

        {!draft && why}
        {!draft && asking && (
          <Confirm
            question={`Withdraw your note from ${name}? The next player won’t see it.`}
            keep="Keep it"
            confirm="Withdraw"
            waiting="Withdrawing…"
            pending={busy !== null}
            onKeep={() => {
              board.ask(id, false);
              focusNext(() => withdraw.current);
            }}
            onConfirm={() => void takeBack()}
            questionRef={question}
          />
        )}
        {!draft && !asking && (
          <div className="mcn-acts">
            <button
              className="quiet-button mcn-open"
              type="button"
              onClick={() => {
                board.write(id);
                focusNext(() => changed.current);
              }}
            >
              {note ? "Leave the next note" : "Leave the first note"}
              <span className="visually-hidden"> on {name}</span>
            </button>
            {note?.mine && (
              <button
                ref={withdraw}
                className="quiet-button"
                type="button"
                onClick={() => {
                  board.ask(id, true);
                  focusNext(() => question.current);
                }}
              >
                Withdraw<span className="visually-hidden"> your note from {name}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

function NoteField({
  ref,
  label,
  hint,
  rows,
  value,
  room,
  problem,
  readOnly,
  onChange,
}: {
  ref: Ref<HTMLTextAreaElement>;
  label: string;
  hint?: string;
  rows: number;
  value: string;
  room: string;
  problem: string | null;
  readOnly: boolean;
  onChange: (typed: string) => void;
}) {
  const id = useId();
  return (
    <div className="mcn-field">
      <label className="mca-find-label" htmlFor={id}>
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="mcn-hint">
          {hint}
        </p>
      )}
      <textarea
        ref={ref}
        id={id}
        rows={rows}
        dir="auto"
        value={value}
        readOnly={readOnly}
        aria-invalid={problem ? true : undefined}
        aria-describedby={[hint && `${id}-hint`, problem && `${id}-problem`, `${id}-room`].filter(Boolean).join(" ")}
        onChange={(e) => onChange(e.target.value)}
      />
      {problem && (
        <p id={`${id}-problem`} className="mcx-error" role="alert">
          {problem}
        </p>
      )}
      <p id={`${id}-room`} className="mcn-room">
        {room}
      </p>
    </div>
  );
}
