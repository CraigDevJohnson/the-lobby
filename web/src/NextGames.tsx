import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { getMyCalendar, loadTeam } from "./soccer/api";
import { fieldName, gameWhen } from "./soccer/logic";
import { anyGone, dayText, sidesText, weekChecker, weekView, whyNot, type WeekCheck, type WeekReads } from "./soccer/week";

// The reads Let's Plan Soccer's own page makes: the Member's Remembered
// teams, which need the Tool's grant, and one Team's schedule.
const READS: WeekReads = {
  saved: async (signal) => (await getMyCalendar(signal)).teams,
  games: async (teamID, signal) => (await loadTeam(teamID, signal)).games,
};

// Next games on the Let's Plan Soccer tile (#241): one press reads the
// Member's Remembered teams and shows their games on the next seven Boise
// dates. Nothing is asked for before the press, and nothing is written.
//
// The VIP Lobby renders this only for a Member who holds the grant, keyed by
// their address. So a sign-out, another Member, the grant taken away or a
// failed access check unmounts it: the reads stop, and no answer still on its
// way has anywhere to put a result back.
export function NextGames() {
  const [checker] = useState(() => weekChecker(READS));
  const check = useSyncExternalStore(checker.subscribe, checker.get, checker.get);
  const opener = useRef<HTMLButtonElement>(null);

  useEffect(() => () => checker.clear(), [checker]);

  return (
    <>
      <button ref={opener} className="quiet-button tool-card-more" type="button" aria-haspopup="dialog" onClick={checker.check}>
        Next games
      </button>
      {check.kind !== "idle" &&
        // Outside the cabinet, whose script reads every key and click inside a tile.
        createPortal(
          <WeekSheet
            check={check}
            onRetry={checker.retry}
            onClose={() => {
              checker.clear();
              opener.current?.focus();
            }}
          />,
          document.body,
        )}
    </>
  );
}

function WeekSheet({
  check,
  onRetry,
  onClose,
}: {
  check: Exclude<WeekCheck, { kind: "idle" }>;
  onRetry: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  // The week is worked out from the check and the clock each time it is drawn.
  const now = new Date();
  const { outcome, says, week } = weekView(check, now);

  // Focus goes to the title, so a screen reader starts at "Next games" and
  // then hears the status below it once, when the answer is in.
  useLayoutEffect(() => {
    if (!dialog.current || dialog.current.open) return;
    dialog.current.showModal();
    title.current?.focus({ preventScroll: true });
  }, []);

  // Retry goes away while its read is out, so focus goes back to the title first.
  const retry = () => {
    title.current?.focus({ preventScroll: true });
    onRetry();
  };

  // A press on the backdrop lands on the dialog itself: its content fills it.
  const pressedOutside = (e: MouseEvent<HTMLDialogElement>) => {
    if (e.target === dialog.current) dialog.current.close();
  };

  return (
    <dialog ref={dialog} className="week-sheet" aria-labelledby="week-title" onClose={onClose} onClick={pressedOutside}>
      <div className="week-sheet-body">
        <div className="week-head">
          <h2 id="week-title" ref={title} tabIndex={-1}>
            Next games
          </h2>
          <button className="quiet-button" type="button" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>

        <p className="week-says" role="status" data-outcome={outcome}>
          {outcome === "checking" && (
            <span className="lobby-status-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
          )}
          {says}
        </p>

        {outcome === "unread" && (
          <button className="quiet-button week-action" type="button" onClick={retry}>
            Retry
          </button>
        )}

        {outcome === "no-teams" && (
          <>
            <p>Remember a Team in Let’s Plan Soccer and its next games show here.</p>
            <a className="quiet-button week-action" href="/soccer">
              Open Let’s Plan Soccer
            </a>
          </>
        )}

        {week.failed.length > 0 && (
          <div className="week-unread">
            <ul>
              {week.failed.map((team) => (
                <li key={team.id}>
                  <strong>{team.name}</strong>
                  {team.read.state === "failed" && ` ${whyNot(team.read.problem)}`}
                </li>
              ))}
            </ul>
            <button className="quiet-button week-action" type="button" onClick={retry}>
              Retry
              <span className="visually-hidden"> {week.failed.map((team) => team.name).join(", ")}</span>
            </button>
            {anyGone(week.failed) && (
              <a className="quiet-button week-action" href="/soccer">
                Open Let’s Plan Soccer
              </a>
            )}
          </div>
        )}

        {week.days.length > 0 && (
          <>
            <ol className="week-days">
              {week.days.map((day) => (
                <li key={day.date}>
                  <h3 className="week-day">{dayText(day.date, now)}</h3>
                  <ul className="week-games">
                    {day.games.map((game) => (
                      <li key={game.id} className="week-game">
                        <span className="week-kickoff">{gameWhen(game.start)?.time}</span>
                        <span className="week-field">{fieldName(game.field)}</span>
                        <span className="week-sides">{sidesText(game)}</span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
            <p className="week-zone">Kickoffs are in Boise time.</p>
          </>
        )}
      </div>
    </dialog>
  );
}
