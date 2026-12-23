import { useCallback, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { Confirm } from "../Confirm";
import { AdminSection, WorldHeading } from "./AdminSection";
import { holdDraft } from "./draftGuard";
import { useFocusNext } from "./focusNext";
import type { Lost, World } from "./adminTools";
import { clearGoal, getSettings, saveGoal, type Change } from "./goalsApi";
import {
  addDays,
  AUDIENCE,
  check,
  closedProblems,
  counterNote,
  countersFor,
  editDraft,
  goalAt,
  goalDetails,
  goalTitle,
  hasChanges,
  lastDayLine,
  ledgerLine,
  MAX_DAYS_AHEAD,
  problemsIn,
  recheck,
  replacementQuestion,
  restartLine,
  restarts,
  reviewDraft,
  saveLabel,
  startingForm,
  today,
  watchGoalDeadline,
  type Draft,
  type Field,
  type Form,
  type Problems,
  type Settings,
} from "./goals.ts";
import type { LedgerSetting } from "./mods";
import { useMedia } from "./useMedia";
import { useShownAgain } from "./useShownAgain";

const lostCode = (why: "signed-out" | "denied"): Lost => (why === "signed-out" ? "signed_out" : "no_access");

export type Ledger = { nextStart: LedgerSetting; revealSwitch: () => void };

type Props = { worlds: readonly World[] | null; ledger: Ledger; onLost: (code: Lost) => void };

export function AdminGoals({ worlds, ledger, onLost }: Props) {
  const [active, setActive] = useState<string | null>(null);
  return (
    <AdminSection id="goals" lead="Set one family goal per world. Progress updates on the Launcher when that world stops.">
      {worlds === null && <p className="mcx-quiet">Loading the worlds…</p>}
      {worlds?.length === 0 && (
        <p className="mcx-quiet">
          No worlds are listed yet.
          <a className="mcx-next" href="#retry-mods">Go to Retry in Mods</a>
        </p>
      )}
      {worlds?.map((world) => (
        <GoalRow
          key={world.id}
          world={world}
          ledger={ledger}
          onLost={onLost}
          open={active === world.id}
          onOpen={() => setActive(world.id)}
          onClose={() => setActive((id) => (id === world.id ? null : id))}
        />
      ))}
    </AdminSection>
  );
}

// Mouse focus changes on press. Moving the next control before release
// can cost the user that click. Keyboard navigation needs no delay.
function useFieldBlur(edited: boolean, check: () => void) {
  const press = useRef<"down" | "left" | null>(null);
  const checkAfterClick = useEffectEvent(check);
  useEffect(() => {
    if (!edited) return;
    let timer = 0;
    const down = (e: MouseEvent) => {
      // A native select can consume the release in its own menu.
      press.current = e.target instanceof HTMLSelectElement ? null : "down";
    };
    const up = () => {
      if (press.current === "left") timer = window.setTimeout(checkAfterClick);
      press.current = null;
    };
    const ends = ["mouseup", "dragend", "contextmenu"] as const;
    window.addEventListener("mousedown", down, true);
    for (const end of ends) window.addEventListener(end, up, true);
    return () => {
      window.clearTimeout(timer);
      press.current = null;
      window.removeEventListener("mousedown", down, true);
      for (const end of ends) window.removeEventListener(end, up, true);
    };
  }, [edited]);

  return () => {
    if (press.current) press.current = "left";
    else check();
  };
}

type RowProps = {
  world: World;
  ledger: Ledger;
  onLost: Props["onLost"];
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
};

function GoalRow({ world, ledger, onLost, open, onOpen, onClose }: RowProps) {
  const ids = useId();
  const narrow = useMedia("(max-width: 24rem)");
  const [settings, setSettings] = useState<Settings | null>(null);
  const [read, setRead] = useState<"loading" | "ready" | "failed" | "retrying">("loading");
  const [draft, setDraft] = useState<Draft | null>(null);
  const changed = draft !== null && draft.revision !== settings?.revision;
  const dirty = changed || (draft !== null && hasChanges(draft));
  const [problems, setProblems] = useState<Problems>({});
  const [asking, setAsking] = useState<"restart" | "clear" | null>(null);
  const [busy, setBusy] = useState<"save" | "clear" | null>(null);
  const [said, setSaid] = useState("");
  const latest = useRef(0);
  const focusNext = useFocusNext();
  const toggle = useRef<HTMLButtonElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  const editor = useRef<HTMLFormElement>(null);
  const question = useRef<HTMLParagraphElement>(null);
  const save = useRef<HTMLButtonElement>(null);
  const clear = useRef<HTMLButtonElement>(null);
  const target = useRef<HTMLInputElement>(null);
  const day = useRef<HTMLInputElement>(null);
  const audience = useRef<HTMLInputElement>(null);
  const error = useRef<HTMLParagraphElement>(null);

  const dropDraft = () => {
    setDraft(null);
    setProblems({});
  };

  const load = useCallback(async (manual = false) => {
    const id = ++latest.current;
    if (manual) {
      setRead("retrying");
      setSaid(`Checking the goal in ${world.name}…`);
    }
    const got = await getSettings(world.id);
    if (got.kind === "lost") return onLost(lostCode(got.why));
    if (id !== latest.current) return;
    if (got.kind === "failed") {
      setRead("failed");
      setSaid(manual ? `Checked just now. We still can’t load the goal in ${world.name}.` : `We couldn’t load the goal in ${world.name}.`);
      return;
    }
    if (retry.current && retry.current === document.activeElement) focusNext(() => toggle.current);
    setSettings(got.settings);
    setRead("ready");
    setSaid(manual ? `Checked the goal in ${world.name}.` : "");
  }, [world.id, world.name, onLost, focusNext]);

  useEffect(() => {
    void load();
  }, [load]);

  useShownAgain(() => {
    if (!busy && !asking && read !== "retrying") void load();
  });

  useEffect(() => {
    if (!open) {
      setAsking(null);
      if (!dirty) dropDraft();
    }
  }, [open, dirty]);

  useEffect(() => (dirty ? holdDraft() : undefined), [dirty]);

  const [observedAt, setObservedAt] = useState(Date.now);
  const goal = goalAt(settings?.goal ?? null, observedAt);
  const cutoff = goal && !goal.ended ? goal.endsAt : null;
  useEffect(
    () => watchGoalDeadline(cutoff, (now) => {
      setObservedAt(now);
      if (asking === "restart" && !busy) {
        const here = question.current?.parentElement?.contains(document.activeElement);
        setAsking(null);
        if (here) focusNext(() => save.current);
      }
    }),
    [cutoff, asking, busy, focusNext],
  );

  const form = draft?.form ?? startingForm(goal);
  const edit = (next: Partial<Form>) => {
    if (busy || !settings) return;
    const edited = editDraft(draft, settings, next);
    setDraft(edited);
    setProblems(recheck(problems, next, edited, goal));
    setAsking(null);
    if (read === "ready") setSaid("");
  };

  const leave = useFieldBlur(!!draft?.edited.length, () => {
    const inputs = { target, endDate: day };
    const left = draft?.edited.filter((field) => inputs[field].current !== document.activeElement) ?? [];
    const found = problemsIn(left, form, goal);
    // What is already shown may be the site's own answer, so it stays.
    if (Object.keys(found).length > 0) setProblems((shown) => ({ ...found, ...shown }));
  });

  const openEditor = () => {
    onOpen();
    if (read === "ready") setSaid("");
    focusNext(() => editor.current?.querySelector<HTMLElement>("select, input:checked"));
  };

  const close = () => {
    onClose();
    focusNext(() => toggle.current);
  };

  const discard = () => {
    dropDraft();
    if (read === "ready") setSaid(`Discarded changes in ${world.name}.`);
    close();
  };

  const focusProblem = (field: Field | "form") => {
    const fields = { target, endDate: day, leaderboard: audience, form: error };
    focusNext(() => fields[field].current);
  };

  const landed = (answer: Change, done: string) => {
    setBusy(null);
    setAsking(null);
    if (answer.kind === "lost") return onLost(lostCode(answer.why));
    const here = editor.current?.contains(document.activeElement) ?? false;
    if (answer.kind === "saved") {
      dropDraft();
      setSettings(answer.settings);
      setSaid(done);
      if (here) focusNext(() => toggle.current);
      onClose();
      return;
    }
    if (answer.kind === "refused") {
      let field: Field | "form" = "form";
      if (answer.code === "bad_target") field = "target";
      if (answer.code === "bad_end_date" || answer.code === "deadline_too_late") field = "endDate";
      setProblems((shown) => ({ ...shown, [field]: answer.message }));
      if (here) focusProblem(field);
      return;
    }
    if (here) focusProblem("form");
    setProblems((shown) => ({
      ...shown,
      form: answer.kind === "conflict"
        ? "The goal changed. Review the saved settings before trying again."
        : "We couldn’t confirm the change. Check the saved settings before trying again.",
    }));
    setRead("loading");
    void load();
  };

  const ask = (action: "restart" | "clear") => {
    ++latest.current;
    setProblems((shown) => ({ ...shown, form: undefined }));
    setSaid("");
    setAsking(action);
    focusNext(() => question.current);
  };

  const keep = () => {
    focusNext(() => (asking === "clear" ? clear.current : save.current));
    setAsking(null);
  };

  const off = busy !== null;
  const blocked = off || read !== "ready" || changed;
  const send = async (confirmed = false) => {
    if (!settings || blocked) return;
    const now = Date.now();
    if (goalAt(goal, now) !== goal) {
      setObservedAt(now);
      setAsking(null);
      setProblems((shown) => ({ ...shown, form: "This goal just ended. Review the new goal before starting it." }));
      return focusProblem("form");
    }
    const checked = check(form, goal);
    if (!checked.ok) {
      setAsking(null);
      setProblems(checked.problems);
      return focusProblem(checked.first);
    }
    if (!confirmed && goal && !goal.ended && restarts(goal, form)) return ask("restart");
    ++latest.current;
    setBusy("save");
    setSaid("");
    setProblems({});
    const answer = await saveGoal({
      world: world.id,
      counter: form.counter,
      target: checked.target,
      endDate: form.endDate,
      leaderboard: checked.leaderboard,
      restartEnded: goal?.ended ?? false,
      revision: draft?.revision ?? settings.revision,
    });
    landed(answer, restarts(goal, form) ? `A new goal started in ${world.name}.` : `The goal in ${world.name} was saved.`);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!asking) void send();
  };

  const remove = async () => {
    if (!settings || blocked) return;
    setBusy("clear");
    const answer = await clearGoal(world.id, settings.revision);
    landed(answer, `The goal in ${world.name} was cleared.`);
  };

  const first = today();
  const nameId = `${ids}-counter`;
  const noteId = `${ids}-note`;
  const offered = countersFor(world.id);
  const note = counterNote(form.counter);
  const ledgerId = `${ids}-ledger`;
  const needsLedger = form.counter === "blocks_placed";
  const described = [note && noteId, needsLedger && ledgerId].filter(Boolean).join(" ") || undefined;
  const hints = (
    <>
      {note && <p id={noteId} className="mcg-hint">{note}</p>}
      {needsLedger && <p id={ledgerId} className="mcg-hint" role="status">{ledgerLine[ledger.nextStart]}</p>}
      {needsLedger && ledger.nextStart === "off" && (
        <a
          className="mcx-next"
          href="#mods"
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            ledger.revealSwitch();
          }}
        >
          Go to Ledger in Mods
        </a>
      )}
    </>
  );
  const targetId = `${ids}-target`;
  const dayId = `${ids}-day`;
  const boardId = `${ids}-board`;
  const { target: targetProblem, endDate: dayProblem, leaderboard: boardProblem, form: formProblem } = problems;
  const action = open ? "Close" : dirty ? "Resume" : goal ? "Edit goal" : "Set goal";

  return (
    <div className="mcx-world mcg-admin">
      <div className="mcg-summary">
        <div>
          <WorldHeading name={world.name} scope="goal" />
          {settings && !goal && <p className="mcg-hint">No goal set</p>}
        </div>
        {settings && (
          <button
            ref={toggle}
            className="quiet-button"
            type="button"
            aria-expanded={open}
            aria-controls={open ? ids : undefined}
            onClick={open ? onClose : openEditor}
          >
            {action}<span className="visually-hidden">{open || dirty ? ` ${world.name} goal editor` : ` in ${world.name}`}</span>
          </button>
        )}
      </div>
      {goal && (
        <>
          <p className="mcg-current">{goalTitle(goal.counter, goal.target)}</p>
          <p className="mcg-hint">{goalDetails(goal)}</p>
        </>
      )}
      {dirty && <p className="mcg-unsaved">Unsaved changes. Save before leaving this page.</p>}
      {read === "loading" && <p className="mcx-quiet">Checking the goal…</p>}
      {(read === "failed" || read === "retrying") && (
        <div className="mcx-unread" data-stale={settings ? true : undefined}>
          {settings && <p>The saved settings shown may be out of date.</p>}
          <button
            ref={retry}
            className="quiet-button"
            type="button"
            aria-disabled={read === "retrying" || undefined}
            onClick={() => read === "failed" && void load(true)}
          >
            {read === "retrying" ? "Checking…" : "Retry"}<span className="visually-hidden"> for {world.name}</span>
          </button>
        </div>
      )}
      <p className="mcx-said" role="status">
        {!open && busy ? (busy === "clear" ? "Clearing the goal…" : "Saving the goal…") : said}
      </p>
      {!open && closedProblems(problems).map((line) => <p key={line} className="mcx-error" role="alert">{line}</p>)}
      {settings && open && (
        <form id={ids} ref={editor} className="mcg-form" aria-label={`${world.name} goal`} onSubmit={submit} noValidate>
          {narrow ? (
            <fieldset className="mcx-edition mcg-counters" aria-disabled={off || undefined} aria-describedby={described}>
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
              {hints}
            </fieldset>
          ) : (
            <div className="mcx-pick mcg-field">
              <label className="mca-find-label" htmlFor={nameId}>What counts</label>
              <select
                id={nameId}
                value={form.counter}
                aria-disabled={off || undefined}
                aria-describedby={described}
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
              {hints}
            </div>
          )}

          <div className="mca-search mcg-field">
            <label className="mca-find-label" htmlFor={targetId}>Target</label>
            <input
              id={targetId}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              ref={target}
              value={form.target}
              readOnly={off}
              aria-invalid={targetProblem ? true : undefined}
              aria-describedby={targetProblem ? `${targetId}-problem` : undefined}
              onChange={(e) => edit({ target: e.target.value })}
              onBlur={leave}
            />
            {targetProblem && (
              <span id={`${targetId}-problem`} className="mcx-error" role="alert">
                {targetProblem}
              </span>
            )}
          </div>

          <div className="mca-search mcg-field">
            <label className="mca-find-label" htmlFor={dayId}>Last day (Boise time)</label>
            <input
              ref={day}
              id={dayId}
              type="date"
              value={form.endDate}
              min={first}
              max={addDays(first, MAX_DAYS_AHEAD)}
              readOnly={off}
              aria-invalid={dayProblem ? true : undefined}
              aria-describedby={dayProblem ? `${dayId}-problem` : `${dayId}-ends`}
              onChange={(e) => edit({ endDate: e.target.value })}
              onBlur={leave}
            />
            {dayProblem ? (
              <span id={`${dayId}-problem`} className="mcx-error" role="alert">
                {dayProblem}
              </span>
            ) : (
              <span id={`${dayId}-ends`} className="mcg-hint mcg-ends">
                {lastDayLine(form, goal)}
              </span>
            )}
          </div>

          <fieldset className="mcx-edition mcg-board" aria-disabled={off || undefined} aria-describedby={boardProblem ? boardId : undefined}>
            <legend className="mca-find-label">
              What can signed-in Members with Minecraft access see?{!goal && " Choose one."}
            </legend>
            <label>
              <input
                ref={audience}
                type="radio"
                name={boardId}
                checked={form.leaderboard === false}
                aria-invalid={boardProblem ? true : undefined}
                aria-describedby={boardProblem ? boardId : undefined}
                onChange={() => edit({ leaderboard: false })}
              />
              {AUDIENCE.total}
            </label>
            <label>
              <input type="radio" name={boardId} checked={form.leaderboard === true} onChange={() => edit({ leaderboard: true })} />
              {AUDIENCE.scores}
            </label>
            {boardProblem && <p id={boardId} className="mcx-error" role="alert">{boardProblem}</p>}
          </fieldset>

          <p className="mcg-restart">{restartLine(goal, form, world.name)}</p>

          {formProblem && (
            <p ref={error} className="mcx-error" role="alert" tabIndex={-1}>
              {formProblem}
            </p>
          )}

          {changed && !formProblem && (
            <p className="mcx-error" role="alert">
              The saved goal changed while you were editing. Compare it with your draft before continuing.
            </p>
          )}

          {asking && goal ? (
            <Confirm
              className="mcg-ask"
              questionRef={question}
              question={asking === "restart"
                ? replacementQuestion(goal, form, world.name)
                : `Clear “${goalTitle(goal.counter, goal.target)}” in ${world.name}? Players no longer see it.${dirty ? " This also discards your draft." : ""}`}
              keep={asking === "restart" ? "Keep current goal" : "Keep goal"}
              confirm={asking === "restart" ? "Yes, replace goal" : "Yes, clear goal"}
              waiting={asking === "restart" ? "Starting…" : "Clearing…"}
              pending={off}
              onKeep={keep}
              onConfirm={() => (asking === "restart" ? void send(true) : void remove())}
            />
          ) : (
            <div className="mcg-actions">
              {changed ? (
                <button
                  key="review"
                  className="quiet-button"
                  type="button"
                  disabled={read !== "ready"}
                  onClick={() => {
                    const reviewed = reviewDraft(draft, settings);
                    setDraft(reviewed);
                    setProblems(recheck(problems, reviewed.form, reviewed, goal));
                    setSaid("Kept your edits and updated the other settings. Review them before saving.");
                    focusNext(() => save.current);
                  }}
                >
                  Keep editing my draft
                </button>
              ) : (
                <button
                  key="save"
                  ref={save}
                  className="tactile tactile-small"
                  type="submit"
                  aria-disabled={blocked || undefined}
                  data-busy={busy === "save" || undefined}
                >
                  {busy === "save" ? "Saving…" : saveLabel(goal, form)}
                </button>
              )}
              {dirty ? (
                <button key="discard" className="quiet-button" type="button" disabled={off} onClick={discard}>
                  Discard changes
                </button>
              ) : (
                <button key="close" className="quiet-button" type="button" onClick={close}>
                  Close<span className="visually-hidden"> {world.name} goal editor</span>
                </button>
              )}
              {goal && !changed && (
                <button
                  ref={clear}
                  className="quiet-button"
                  type="button"
                  aria-disabled={blocked || undefined}
                  onClick={() => !blocked && ask("clear")}
                >
                  Clear goal
                  <span className="visually-hidden"> in {world.name}</span>
                </button>
              )}
            </div>
          )}
        </form>
      )}
    </div>
  );
}
