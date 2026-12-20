import { useCallback, useEffect, useId, useRef, useState } from "react";
import { getGoal } from "./goalsApi";
import {
  afterRead,
  announcement,
  barWidth,
  boardNote,
  dueLine,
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

// The family goals under the board (.impeccable/surfaces/route-minecraft.md,
// "Family goals"): one card for each World that has a goal, with the family's
// progress as a bar of lamps and, when the goal shows it, the contributors.
// A card asks the site once when it arrives, again when its World finishes
// a stop (the only time the numbers can move), and when asked, and never
// with the status checks, so a slow or failed read changes nothing about
// Start, Stop, Copy address or joining. A World with no goal draws nothing,
// and a section with no card is not there.

const AGAIN_AFTER = 5 * 60_000;

export function GoalsSection({ worlds, onLost, say }: { worlds: World[]; onLost: () => void; say: (text: string) => void }) {
  // Which cards have something to show, so the section is there only then.
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const report = useCallback((id: string, visible: boolean) => setShown((s) => (s[id] === visible ? s : { ...s, [id]: visible })), []);
  const listed = worlds.filter((w): w is World & { id: string } => !!w.id);
  if (listed.length === 0) return null;
  const any = listed.some((w) => shown[w.id]);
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
  onLost: () => void;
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
  const lastRead = useRef(Date.now());
  // The page passes a new function on every draw, and a read that followed
  // it would run again at each status check.
  const lostNow = useRef(onLost);
  lostNow.current = onLost;
  const said = useRef("");

  const load = useCallback(async () => {
    if (lost.current) return;
    const mine = ++latest.current;
    const read = await getGoal(id);
    lastRead.current = Date.now();
    if (read.kind === "lost") {
      lost.current = true;
      latest.current++;
      setView((prev) => afterRead(prev, read));
      lostNow.current();
      return;
    }
    if (mine !== latest.current) return;
    setView((prev) => afterRead(prev, read));
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  // A stop finishing is when the numbers can have moved.
  const before = useRef(world.state);
  useEffect(() => {
    if (stopped(before.current, world.state)) void load();
    before.current = world.state;
  }, [world.state, load]);

  // A page left open in a background tab reads again when it is shown, if
  // the last read was a while ago.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - lastRead.current > AGAIN_AFTER) void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  useEffect(() => {
    onShown(id, view.kind === "goal" || view.kind === "failed");
  }, [id, view.kind, onShown]);

  // What changes after the first reading is said, once.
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
        <span data-reached={reached(total, goal.target) || undefined}>{leftLine(total, goal.target)}</span>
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
