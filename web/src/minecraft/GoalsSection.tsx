import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useLatestRead } from "../useLatestRead";
import { getGoal } from "./goalsApi";
import { useFocusNext } from "./focusNext";
import {
  afterRead,
  announcement,
  barWidth,
  boardNote,
  dueLine,
  expireGoal,
  GOAL_UNREADABLE,
  goalTitle,
  LAMPS,
  leftLine,
  litLamps,
  PROGRESS_UNAVAILABLE,
  reached,
  rowLabel,
  stopLine,
  stopped,
  totalLine,
  unitLine,
  watchGoalDeadline,
  type Goal,
  type GoalView,
  type Progress,
  type Row,
} from "./goals";
import { cardId, type World } from "./logic";

// Keep score requests independent of status checks so a slow reading never
// blocks the World controls. See .impeccable/surfaces/route-minecraft.md.
type LostAccess = (why: "signed-out" | "denied") => void;

export function GoalsSection({ worlds, onLost, say }: { worlds: World[]; onLost: LostAccess; say: (text: string) => void }) {
  // Which cards have something to show, so the section is there only then.
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const report = useCallback((id: string, visible: boolean) => setShown((s) => (s[id] === visible ? s : { ...s, [id]: visible })), []);
  const listed = worlds.filter((w): w is World & { id: string } => !!w.id);
  if (listed.length === 0) return null;
  const any = listed.some((w) => shown[w.id] === true);
  return (
    <section className="mc-goals" aria-labelledby="goals-title" hidden={!any}>
      <h2 id="goals-title" className="mc-goals-title">
        Family goals
      </h2>
      <div className="mc-goals-grid">
        {listed.map((w) => (
          <GoalCard key={w.id} world={w} onLost={onLost} onShown={report} say={say} />
        ))}
      </div>
    </section>
  );
}

function GoalCard({
  world,
  onLost,
  onShown,
  say,
}: {
  world: World & { id: string };
  onLost: LostAccess;
  onShown: (id: string, visible: boolean) => void;
  say: (text: string) => void;
}) {
  const id = world.id;
  const titleId = useId();
  const [view, setView] = useState<GoalView>({ kind: "loading" });
  const retryButton = useRef<HTMLButtonElement>(null);
  const resumeRetry = useRef<"reveal" | "stay" | null>(null);
  const focusNext = useFocusNext();
  const worldId = cardId(world);
  const [retrying, setRetrying] = useState(false);
  // Only the newest answer is shown. Loss of access always ends the view.
  const goalRead = useLatestRead();
  const lost = useRef(false);
  const said = useRef("");

  const load = useCallback(async () => {
    if (lost.current) return;
    const signal = goalRead.start();
    const read = await getGoal(id, signal);
    if (read.kind === "lost") {
      lost.current = true;
      goalRead.cancel();
      setView((prev) => afterRead(prev, read));
      onLost(read.why);
      return;
    }
    if (signal.aborted) return;
    const button = retryButton.current;
    if (button && document.activeElement === button) {
      const { top, bottom } = button.getBoundingClientRect();
      resumeRetry.current = bottom > 0 && top < window.innerHeight ? "reveal" : "stay";
    }
    const now = Date.now();
    setView((prev) => expireGoal(afterRead(prev, read), now));
  }, [id, onLost, goalRead]);

  useEffect(() => {
    void load();
  }, [load]);

  const before = useRef(world.state);
  useEffect(() => {
    if (stopped(before.current, world.state)) void load();
    before.current = world.state;
  }, [world.state, load]);

  // A Member can lose access or an admin can hide the leaderboard while
  // the page is in the background. Recheck before showing names again.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void load();
      } else {
        resumeRetry.current = retryButton.current === document.activeElement ? "stay" : null;
        goalRead.cancel();
        setView({ kind: "loading" });
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load, goalRead]);

  const cutoff = view.kind === "goal" && !view.goal.ended ? view.goal.endsAt : null;
  useEffect(
    () => watchGoalDeadline(cutoff, (now) => {
      setView((prev) => expireGoal(prev, now));
      void load();
    }),
    [cutoff, load],
  );

  useEffect(() => {
    onShown(id, view.kind === "goal" || view.kind === "failed");
    const resume = resumeRetry.current;
    if (!resume || view.kind === "loading") return;
    resumeRetry.current = null;
    if (view.kind === "lost") return;
    focusNext(
      () => {
        if (document.activeElement !== document.body) return null;
        return retryButton.current ?? document.getElementById(titleId)
          ?? document.getElementById(worldId)?.querySelector<HTMLElement>(".mc-state");
      },
      (target) => {
        target.focus({ preventScroll: true });
        if (resume === "reveal") target.scrollIntoView({ block: "nearest" });
      },
    );
  }, [id, view, onShown, focusNext, titleId, worldId]);

  useEffect(() => {
    if (view.kind !== "goal") return;
    const text = announcement(world.name, view.goal, view.progress);
    if (said.current && said.current !== text) say(text);
    said.current = text;
  }, [view, world.name, say]);

  const again = async () => {
    if (retrying) return;
    setRetrying(true);
    await load();
    setRetrying(false);
  };
  const retry = (
    <button
      ref={retryButton}
      className="quiet-button mcg-retry"
      type="button"
      aria-disabled={retrying || undefined}
      data-busy={retrying || undefined}
      onClick={retrying ? undefined : () => void again()}
    >
      {retrying ? "Checking…" : "Try again"}<span className="visually-hidden"> for {world.name}’s goal</span>
    </button>
  );

  if (view.kind === "failed")
    return (
      <article className="mcg" data-world={id} aria-label={`${world.name} family goal`}>
        <h3 className="mcg-world">{world.name}</h3>
        <div className="mcg-body">
          <p role="status">{GOAL_UNREADABLE}</p>
          {retry}
        </div>
      </article>
    );
  if (view.kind !== "goal") return null;

  const { goal, progress } = view;
  return (
    <article className="mcg" data-world={id} aria-labelledby={titleId}>
      <h3 className="mcg-world">{world.name}</h3>
      <div className="mcg-hero">
        <h4 id={titleId} className="mcg-title" tabIndex={-1}>
          {goalTitle(goal.counter, goal.target)}
        </h4>
        <p className="mcg-due">{dueLine(goal)}</p>
        {progress.kind === "ok" ? (
          <Meter name={world.name} goal={goal} total={progress.total} />
        ) : (
          <div className="mcg-unavailable">
            <p role="status">{PROGRESS_UNAVAILABLE}</p>
            {retry}
          </div>
        )}
      </div>
      {progress.kind === "ok" && (
        <div className="mcg-ranks">
          <Board goal={goal} progress={progress} />
          <p className="mcg-stamp">
            <ClockGlyph />
            <span>{stopLine(progress.takenAt, world.name, goal.ended)}</span>
          </p>
        </div>
      )}
    </article>
  );
}

// The family's total against the target, as words and as a bar of lamps.
function Meter({ name, goal, total }: { name: string; goal: Goal; total: number }) {
  const lit = litLamps(total, goal.target);
  return (
    <>
      <p className="mcg-numbers">
        <strong>{totalLine(total, goal.target)}</strong>
        <span data-reached={reached(total, goal.target) || undefined}>{leftLine(total, goal.target, goal.ended)}</span>
      </p>
      <div
        className="mcg-lamps"
        role="progressbar"
        aria-label={`${name} family progress`}
        aria-valuemin={0}
        aria-valuemax={goal.target}
        aria-valuenow={Math.min(total, goal.target)}
        aria-valuetext={totalLine(total, goal.target)}
      >
        {Array.from({ length: LAMPS }, (_, i) => (
          <b key={i} data-lit={i < lit || undefined} />
        ))}
      </div>
    </>
  );
}

// The contributors, or the one line that says why there are none to show.
function Board({ goal, progress }: { goal: Goal; progress: Extract<Progress, { kind: "ok" }> }) {
  const note = boardNote(goal, progress.total, progress.rows);
  if (note) return <p className="mcg-note">{note}</p>;
  const rows: Row[] = progress.rows ?? [];
  const top = rows[0]?.score ?? 0;
  return (
    <>
      <h4 className="mcg-board-title">Leaderboard</h4>
      <p className="mcg-unit">{unitLine(goal.counter)}</p>
      <ol className="mcg-list" aria-label="Contributors">
        {rows.map((r) => (
          <li key={`${r.edition}:${r.name.toLowerCase()}`} aria-label={rowLabel(r)}>
            <span className="mcg-place" data-first={r.rank === 1 || undefined} aria-hidden="true">
              {r.rank}
            </span>
            <bdi className="mcg-name" aria-hidden="true">
              {r.name}
            </bdi>
            <span className="mcg-track" aria-hidden="true">
              <span style={{ width: `${barWidth(r.score, top)}%` }} />
            </span>
            <span className="mcg-score" aria-hidden="true">
              {r.score.toLocaleString("en-US")}
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}

function ClockGlyph() {
  return (
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <circle cx="10" cy="10" r="8" />
      <path d="M10 5v5l3 2" />
    </svg>
  );
}
