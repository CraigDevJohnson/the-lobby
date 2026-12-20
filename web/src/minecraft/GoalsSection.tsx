import { useCallback, useEffect, useId, useRef, useState } from "react";
import { getGoal } from "./goalsApi";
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
  type Goal,
  type GoalView,
  type Progress,
  type Row,
} from "./goals";
import type { World } from "./logic";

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
  const [retrying, setRetrying] = useState(false);
  // Every read gets the next number, and only the newest read's answer is
  // shown. An answer that access is gone is the exception: it is final, and
  // nothing read before or after can show anything again.
  const latest = useRef(0);
  const lost = useRef(false);
  const said = useRef("");

  const load = useCallback(async () => {
    if (lost.current) return;
    const mine = ++latest.current;
    const read = await getGoal(id);
    if (read.kind === "lost") {
      lost.current = true;
      latest.current++;
      setView((prev) => afterRead(prev, read));
      onLost(read.why);
      return;
    }
    if (mine !== latest.current) return;
    const now = Date.now();
    setView((prev) => expireGoal(afterRead(prev, read), now));
  }, [id, onLost]);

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
        ++latest.current;
        setView({ kind: "loading" });
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  const cutoff = view.kind === "goal" && !view.goal.ended ? view.goal.endsAt : null;
  useEffect(() => {
    if (!cutoff) return;
    let timer = 0;
    const check = () => {
      const now = Date.now();
      const remaining = Date.parse(cutoff) - now;
      if (remaining > 0) {
        // Long goals exceed the browser's maximum timer delay.
        timer = window.setTimeout(check, Math.min(remaining, 2_147_483_647));
        return;
      }
      setView((prev) => expireGoal(prev, now));
      void load();
    };
    check();
    return () => window.clearTimeout(timer);
  }, [cutoff, load]);

  useEffect(() => {
    onShown(id, view.kind === "goal" || view.kind === "failed");
  }, [id, view.kind, onShown]);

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

  if (view.kind === "failed")
    return (
      <article className="mcg" data-world={id} aria-label={`${world.name} family goal`}>
        <Bar name={world.name} />
        <div className="mcg-body">
          <p role="status">{GOAL_UNREADABLE}</p>
          <Retry retrying={retrying} onClick={() => void again()} />
        </div>
      </article>
    );
  if (view.kind !== "goal") return null;

  const { goal, progress } = view;
  return (
    <article className="mcg" data-world={id} aria-labelledby={titleId}>
      <Bar name={world.name} />
      <div className="mcg-hero">
        <h4 id={titleId} className="mcg-title">
          {goalTitle(goal.counter, goal.target)}
        </h4>
        <p className="mcg-due">{dueLine(goal)}</p>
        {progress.kind === "ok" ? (
          <Meter name={world.name} goal={goal} total={progress.total} />
        ) : (
          <div className="mcg-unavailable">
            <p role="status">{PROGRESS_UNAVAILABLE}</p>
            <Retry retrying={retrying} onClick={() => void again()} />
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

function Bar({ name }: { name: string }) {
  return (
    <div className="mcg-bar">
      <h3 className="mcg-world">{name}</h3>
      <span className="mcg-kind" aria-hidden="true">
        Family goal
      </span>
    </div>
  );
}

function Retry({ retrying, onClick }: { retrying: boolean; onClick: () => void }) {
  return (
    <button
      className="quiet-button mcg-retry"
      type="button"
      aria-disabled={retrying || undefined}
      data-busy={retrying || undefined}
      onClick={retrying ? undefined : onClick}
    >
      {retrying ? "Checking…" : "Try again"}
    </button>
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
