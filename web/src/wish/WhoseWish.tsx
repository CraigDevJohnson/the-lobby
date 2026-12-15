import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { WishList } from "./api";
import { drawGame, roundView, type Game } from "./game";
import { WishImage } from "./WishImage";
import "./game.css";

type Play = Game & { index: number; revealed: boolean };

export function WhoseWish({ lists, disabled }: { lists: WishList[]; disabled: boolean }) {
  const [play, setPlay] = useState<Play | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const exit = useRef<HTMLButtonElement>(null);
  const action = useRef<HTMLButtonElement>(null);
  const index = play?.index;
  useLayoutEffect(() => {
    if (index === undefined || !dialog.current) return;
    if (!dialog.current.open) dialog.current.showModal();
    dialog.current.scrollTop = 0;
    (action.current ?? exit.current)?.focus({ preventScroll: true });
  }, [index]);

  function start() {
    setPlay({ ...drawGame(lists, Math.random), index: 0, revealed: false });
  }

  const total = play?.rounds.length ?? 0;
  const round = play?.rounds[play.index];
  const view = play && round ? roundView(round, play.revealed) : null;
  const last = play && play.index + 1 === total;
  const label = last ? "Finish" : "Next";

  function advance() {
    if (!play || !round) start();
    else if (!play.revealed) setPlay({ ...play, revealed: true });
    else setPlay({ ...play, index: play.index + 1, revealed: false });
  }

  function keyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.repeat && ["Enter", " ", "ArrowRight"].includes(event.key)) {
      event.preventDefault();
      return;
    }
    if (!play || !round) return;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      if (play.revealed) advance();
    } else if (event.key === " " && event.target === dialog.current) {
      event.preventDefault();
      if (!play.revealed) advance();
    }
  }

  return (
    <>
      <button ref={opener} className="quiet-button" type="button" disabled={disabled} aria-haspopup="dialog" onClick={start}>
        <svg className="wish-game-play-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <path d="M3 2 14 8 3 14Z" />
        </svg>
        Play Whose wish?
      </button>
      {play && (
        <dialog
          ref={dialog}
          className="wish-game"
          aria-label="Whose wish?"
          aria-describedby="wish-game-round"
          onKeyDown={keyDown}
          onClose={() => {
            setPlay(null);
            opener.current?.focus();
          }}
        >
          <div className="wish-game-bar">
            {view ? (
              <div className="wish-game-count">
                <span>{`Round ${play.index + 1} of ${total}`}</span>
                <span className="wish-game-lights" aria-hidden="true">
                  {play.rounds.map((_, i) => <i key={i} data-lit={i <= play.index || undefined} />)}
                </span>
              </div>
            ) : <span>Whose wish?</span>}
            <button ref={exit} className="quiet-button" type="button" onClick={() => dialog.current?.close()}>
              Exit game <kbd aria-hidden="true">Esc</kbd>
            </button>
          </div>
          <div className="wish-game-stage" id="wish-game-round" aria-live="polite" aria-atomic="true">
            <svg className="wish-game-bow" viewBox="0 0 240 80" aria-hidden="true" fill="var(--card)" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round">
              {play.revealed || (!view && total > 0) ? (
                <path fill="var(--custard)" d="M120 4Q126 30 150 36Q126 42 120 68Q114 42 90 36Q114 30 120 4ZM56 31Q59 48 76 51Q59 54 56 71Q53 54 36 51Q53 48 56 31ZM184 31Q187 48 204 51Q187 54 184 71Q181 54 164 51Q181 48 184 31Z" />
              ) : (
                <>
                  <path d="M120 79C82 76 42 63 52 32S106 35 120 79ZM120 79C158 76 198 63 188 32S134 35 120 79Z" />
                  <path d="M82 50Q95 54 106 70M158 50Q145 54 134 70M105 79V68a15 15 0 0 1 30 0v11" fill="var(--seafoam)" />
                  <path d="M16 56l15 6M34 28l6 10M224 56l-15 6M206 28l-6 10" />
                </>
              )}
            </svg>
            <div className="wish-game-box">
              {view?.image && <WishImage src={view.image} />}
              <h2 className="wish-game-title" data-long={view && view.title.length > 42 ? true : undefined}>
                {view ? view.title : total ? "That’s the game!" : "No wishes yet"}
              </h2>
            </div>
            {view ? (
              <p className="wish-game-answer" data-revealed={play.revealed || undefined} data-long={view.name && view.name.length > 24 ? true : undefined}>
                {view.name ?? "Whose wish?"}
              </p>
            ) : !total && <p>Add a wish with a title to a family list to play.</p>}
          </div>
          {total > 0 && (
            <div className="wish-game-controls">
              {view && (
                <p>
                  {!play.revealed && "Guess out loud. "}
                  {!play.revealed && play.index === 0 && "Anyone with a list counts. "}
                  <span className="wish-game-key">
                    {play.revealed
                      ? <><kbd>→</kbd> {last ? "to finish" : "for the next wish"}</>
                      : <><kbd>Space</kbd> to reveal</>}
                  </span>
                </p>
              )}
              <button ref={action} type="button" className="tactile tactile-hero" onClick={advance}>
                {!view ? "Play again" : play.revealed ? label : "Reveal"}
              </button>
              {play.index === 0 && play.note && <p className="wish-game-short">{play.note}</p>}
            </div>
          )}
        </dialog>
      )}
    </>
  );
}
