import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Confirm } from "../Confirm";
import type { Lost, World } from "./adminTools";
import { clearGoal, getSettings, saveGoal, type Change } from "./goalsApi";
import {
  addDays,
  check,
  counterNote,
  countersFor,
  goalAt,
  MAX_DAYS_AHEAD,
  restartLine,
  restarts,
  saveLabel,
  startingForm,
  summary,
  today,
  watchGoalDeadline,
  type Form,
  type Settings,
} from "./goals.ts";
import { useShownAgain } from "./AdminToolsPanel";
import { useMedia } from "./useMedia";

// Minecraft Admin's Goals section: one goal for each World, with its
// activity, target, last day and whether the family sees who contributed.
// It needs the minecraft-admin grant only. It never reads or shows scores,
// so what it says about a goal is the settings alone. The site decides what
// is allowed; the form says most mistakes before anything is sent.

const UNREADABLE = "We can’t load this World’s goal right now.";
const UNSURE = "We couldn’t confirm that change. The goal shown is what the site has now.";

const lostCode = (why: "signed-out" | "denied"): Lost => (why === "signed-out" ? "signed_out" : "no_access");

export function AdminGoals({ worlds, onLost }: { worlds: readonly World[] | null; onLost: (code: Lost) => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  return (
    <section className="mcx" aria-labelledby="goals">
      <h2 ref={title} id="goals" className="mcx-title" tabIndex={-1}>
        Goals
      </h2>
      <p className="mcx-lead">
        Set a goal for the family to reach together in a world. Players see the family’s progress on the Minecraft page, and
        the leaderboard of usernames only if you leave it on.
      </p>
      {worlds === null && <p className="mcx-quiet">The worlds are listed once the mods load.</p>}
      {worlds?.length === 0 && <p className="mcx-quiet">No worlds are listed yet.</p>}
      {worlds?.map((w) => (
        <GoalForm key={w.id} world={w} onLost={onLost} />
      ))}
    </section>
  );
}

type Reading = { kind: "loading" } | { kind: "failed" } | { kind: "settings"; settings: Settings };

function GoalForm({ world, onLost }: { world: World; onLost: (code: Lost) => void }) {
  const ids = useId();
  const narrow = useMedia("(max-width: 24rem)");
  const [reading, setReading] = useState<Reading>({ kind: "loading" });
  const [form, setForm] = useState<Form>(() => startingForm(null));
  const [problem, setProblem] = useState<{ field: "target" | "endDate" | "form"; message: string } | null>(null);
  const [asking, setAsking] = useState<"restart" | "clear" | null>(null);
  const [busy, setBusy] = useState<"save" | "clear" | null>(null);
  const [said, setSaid] = useState("");
  const dirty = useRef(false);
  const latest = useRef(0);

  // load reads the goal's settings. The newest read wins. The form takes the
  // goal it reads unless the admin has started editing it.
  const load = useCallback(
    async (reset = false) => {
      const id = ++latest.current;
      const got = await getSettings(world.id);
      if (got.kind === "lost") return onLost(lostCode(got.why));
      // The form and its revision must always come from the same read.
      if (id !== latest.current || (!reset && dirty.current)) return;
      if (got.kind === "failed") {
        setReading((r) => (r.kind === "settings" ? r : { kind: "failed" }));
        return;
      }
      setReading({ kind: "settings", settings: got.settings });
      dirty.current = false;
      setForm(startingForm(got.settings.goal));
    },
    [world.id, onLost],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useShownAgain(() => {
    if (!busy && !asking) void load();
  });

  const say = (text: string) => {
    setSaid("");
    requestAnimationFrame(() => setSaid(text));
  };

  const edit = (next: Partial<Form>) => {
    dirty.current = true;
    setForm((f) => ({ ...f, ...next }));
    setProblem(null);
    setAsking(null);
    setSaid("");
  };

  const landed = (answer: Change, done: string) => {
    ++latest.current;
    if (answer.kind === "lost") return onLost(lostCode(answer.why));
    if (answer.kind === "saved") {
      dirty.current = false;
      setReading({ kind: "settings", settings: answer.settings });
      setForm(startingForm(answer.settings.goal));
      setProblem(null);
      return say(done);
    }
    if (answer.kind === "refused") {
      setProblem({ field: "form", message: answer.message });
      return say("");
    }
    // A conflict or an answer that can't be read: show what the site has.
    dirty.current = false;
    setReading({ kind: "loading" });
    say(answer.kind === "conflict" ? answer.message : UNSURE);
    void load(true);
  };

  const [observedAt, setObservedAt] = useState(Date.now);
  const goal = goalAt(reading.kind === "settings" ? reading.settings.goal : null, observedAt);
  const cutoff = goal && !goal.ended ? goal.endsAt : null;
  useEffect(
    () => watchGoalDeadline(cutoff, (now) => {
      setObservedAt(now);
      setAsking(null);
    }),
    [cutoff],
  );
  const revision = reading.kind === "settings" ? reading.settings.revision : 0;

  const send = async () => {
    const now = Date.now();
    if (goalAt(goal, now) !== goal) {
      setObservedAt(now);
      setAsking(null);
      return setProblem({ field: "form", message: "This goal just ended. Review the new goal before starting it." });
    }
    const checked = check(form, goal);
    if (!checked.ok) {
      setAsking(null);
      return setProblem({ field: checked.field, message: checked.message });
    }
    setBusy("save");
    const answer = await saveGoal({
      world: world.id,
      counter: form.counter,
      target: checked.target,
      endDate: form.endDate,
      leaderboard: form.leaderboard,
      restartEnded: goal?.ended ?? false,
      revision,
    });
    setBusy(null);
    setAsking(null);
    landed(answer, restarts(goal, form) ? `A new goal started in ${world.name}.` : `The goal in ${world.name} was saved.`);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || reading.kind !== "settings") return;
    const checked = check(form, goal);
    if (!checked.ok) return setProblem({ field: checked.field, message: checked.message });
    // Replacing a goal still running throws its progress away, so it asks.
    if (goal && !goal.ended && restarts(goal, form)) return setAsking("restart");
    void send();
  };

  const remove = async () => {
    setBusy("clear");
    const answer = await clearGoal(world.id, revision);
    setBusy(null);
    setAsking(null);
    landed(answer, `The goal in ${world.name} was cleared.`);
  };

  const first = today();
  const nameId = `${ids}-counter`;
  const noteId = `${ids}-note`;
  const offered = countersFor(world.id);
  const note = counterNote(form.counter);
  const targetId = `${ids}-target`;
  const dayId = `${ids}-day`;
  const boardId = `${ids}-board`;
  const targetProblem = problem?.field === "target" ? problem.message : "";
  const dayProblem = problem?.field === "endDate" ? problem.message : "";
  const formProblem = problem?.field === "form" ? problem.message : "";
  const off = busy !== null;

  return (
    <div className="mcx-world mcg-admin">
      <h3 className="mcx-world-name">{world.name}</h3>

      {reading.kind === "loading" && <p className="mcx-quiet">Loading the goal…</p>}
      {reading.kind === "failed" && (
        <div className="mcx-unread">
          <p role="alert">{UNREADABLE}</p>
          <button className="quiet-button" type="button" onClick={() => void load(true)}>
            Try again
          </button>
        </div>
      )}

      {reading.kind === "settings" && (
        <>
          <p className="mcg-current">{summary(goal)}</p>
          <form className="mcg-form" aria-label={`${world.name} goal`} onSubmit={submit} noValidate>
            {narrow ? (
              <fieldset className="mcx-edition mcg-counters" disabled={off} aria-describedby={note ? noteId : undefined}>
                <legend className="mca-find-label">What counts</legend>
                {offered.map((c) => (
                  <label key={c.id}>
                    <input
                      type="radio"
                      name={nameId}
                      value={c.id}
                      checked={form.counter === c.id}
                      onChange={() => edit({ counter: c.id })}
                    />
                    {c.label}
                  </label>
                ))}
              </fieldset>
            ) : (
              <label className="mcx-pick mcg-field" htmlFor={nameId}>
                <span className="mca-find-label">What counts</span>
                <select
                  id={nameId}
                  value={form.counter}
                  aria-disabled={off || undefined}
                  aria-describedby={note ? noteId : undefined}
                  onChange={(e) => {
                    const choice = offered.find((c) => c.id === e.target.value);
                    if (!off && choice) edit({ counter: choice.id });
                  }}
                >
                  {offered.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="mca-search mcg-field" htmlFor={targetId}>
              <span className="mca-find-label">Target</span>
              <input
                id={targetId}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={form.target}
                readOnly={off}
                aria-invalid={targetProblem ? true : undefined}
                aria-describedby={targetProblem ? `${targetId}-problem` : undefined}
                onChange={(e) => edit({ target: e.target.value })}
              />
              {targetProblem && (
                <span id={`${targetId}-problem`} className="mcx-error" role="alert">
                  {targetProblem}
                </span>
              )}
            </label>

            <label className="mca-search mcg-field" htmlFor={dayId}>
              <span className="mca-find-label">Last day (Boise time)</span>
              <input
                id={dayId}
                type="date"
                value={form.endDate}
                min={first}
                max={addDays(first, MAX_DAYS_AHEAD)}
                readOnly={off}
                aria-invalid={dayProblem ? true : undefined}
                aria-describedby={dayProblem ? `${dayId}-problem` : undefined}
                onChange={(e) => edit({ endDate: e.target.value })}
              />
              {dayProblem && (
                <span id={`${dayId}-problem`} className="mcx-error" role="alert">
                  {dayProblem}
                </span>
              )}
            </label>

            <div className="mcg-check">
              <input
                id={boardId}
                type="checkbox"
                checked={form.leaderboard}
                aria-describedby={`${boardId}-hint`}
                aria-disabled={off || undefined}
                onChange={(e) => !off && edit({ leaderboard: e.target.checked })}
              />
              <div>
                <label htmlFor={boardId}>Show who contributed</label>
                <p id={`${boardId}-hint`} className="mcg-hint">
                  Signed-in members with Minecraft access see player usernames and scores. Off shows only the family total.
                </p>
              </div>
            </div>

            {note && (
              <p id={noteId} className="mcg-restart">
                {note}
              </p>
            )}

            <p className="mcg-restart">{restartLine(goal, form, world.name)}</p>

            {formProblem && (
              <p className="mcx-error" role="alert">
                {formProblem}
              </p>
            )}

            {asking === "restart" ? (
              <Confirm
                className="mcg-ask"
                question={`Start a new goal in ${world.name}? The goal now running stops counting.`}
                keep="Keep it"
                confirm="Yes, start new"
                waiting="Starting…"
                pending={busy === "save"}
                onKeep={() => setAsking(null)}
                onConfirm={() => void send()}
              />
            ) : asking === "clear" ? (
              <Confirm
                className="mcg-ask"
                question={`Clear the goal in ${world.name}? Players no longer see it.`}
                keep="Keep it"
                confirm="Yes, clear"
                waiting="Clearing…"
                pending={busy === "clear"}
                onKeep={() => setAsking(null)}
                onConfirm={() => void remove()}
              />
            ) : (
              <div className="mcg-actions">
                <button className="tactile tactile-small" type="submit" aria-disabled={off || undefined} data-busy={busy === "save" || undefined}>
                  {busy === "save" ? "Saving…" : saveLabel(goal, form)}
                </button>
                {goal && (
                  <button
                    className="quiet-button"
                    type="button"
                    aria-disabled={off || undefined}
                    onClick={() => {
                      if (off) return;
                      ++latest.current;
                      setAsking("clear");
                    }}
                  >
                    Clear goal
                    <span className="visually-hidden"> in {world.name}</span>
                  </button>
                )}
              </div>
            )}
          </form>
        </>
      )}

      <p className="mcx-said" role="status">
        {said}
      </p>
    </div>
  );
}
