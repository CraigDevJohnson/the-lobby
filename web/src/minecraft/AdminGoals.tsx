import { useCallback, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { Confirm } from "../Confirm";
import { AdminQuestion, AdminSection, WorldHeading } from "./AdminSection";
import { holdDraft } from "./draftGuard";
import { useFocusNext } from "./focusNext";
import { WERE_NO_WORLDS, type Lost, type World, type WorldsRead } from "./adminTools";
import { useFailedRead, useRetry, type RetryResult } from "./failedReads";
import { clearGoal, getSettings, saveGoal, type Change } from "./goalsApi";
import {
  addDays,
  AUDIENCE,
  audienceLine,
  check,
  clearQuestion,
  closedDraftLine,
  closedProblems,
  counterNote,
  countersFor,
  editDraft,
  GOAL_CHANGED,
  GOAL_LABELS,
  goalAt,
  goalDetails,
  goalTitle,
  hasChanges,
  keepPreview,
  keptLine,
  lastDayLine,
  lastStopLine,
  ledgerLine,
  MAX_DAYS_AHEAD,
  problemsIn,
  recheck,
  replacementQuestion,
  restartLine,
  restarts,
  reviewDraft,
  savedNow,
  saveLabel,
  startingForm,
  today,
  unreadLine,
  unsavedLine,
  watchGoalDeadline,
  type Draft,
  type Field,
  type Form,
  type Problems,
  type Reading,
  type Settings,
} from "./goals.ts";
import type { LedgerSetting } from "./mods";
import { useMedia } from "./useMedia";
import { useShownAgain } from "./useShownAgain";

const lostCode = (why: "signed-out" | "denied"): Lost => (why === "signed-out" ? "signed_out" : "no_access");

export type Ledger = { nextStart: LedgerSetting; revealSwitch: () => void };

type Props = {
  worlds: readonly World[];
  found: WorldsRead;
  ledger: Ledger;
  onLost: (code: Lost) => void;
};

export function AdminGoals({ worlds, found, ledger, onLost }: Props) {
  const [active, setActive] = useState<string | null>(null);
  return (
    <AdminSection id="goals" lead="Set one family goal per world. Progress updates on the Launcher when that world stops.">
      {found === "loading" && <p className="mcx-quiet">Loading the worlds…</p>}
      {found === "stale" && <p className="mcx-quiet">The world list may be out of date.</p>}
      {(found === "empty" || found === "was-empty") && (
        <p className="mcx-quiet">
          {found === "empty" ? "No worlds are listed yet." : WERE_NO_WORLDS}
          <a className="mcx-next" href="#retry-mods">Go to Retry in Mods</a>
        </p>
      )}
      {found === "unavailable" && (
        <p className="mcx-quiet">
          We can’t load the worlds right now.
          <a className="mcx-next" href="#retry-failed">Go to Retry failed sections</a>
        </p>
      )}
      {worlds.map((world) => (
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
  const [read, setRead] = useState<Reading>("loading");
  const [retriedHere, setRetriedHere] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const staleDraft = draft !== null && draft.revision !== settings?.revision;
  const dirty = staleDraft || (draft !== null && hasChanges(draft));
  const [writeConflict, setWriteConflict] = useState(false);
  const conflict = writeConflict || staleDraft;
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
  const reminder = useRef<HTMLParagraphElement>(null);
  const clear = useRef<HTMLButtonElement>(null);
  const target = useRef<HTMLInputElement>(null);
  const day = useRef<HTMLInputElement>(null);
  const audience = useRef<HTMLInputElement>(null);
  const error = useRef<HTMLParagraphElement>(null);

  const dropDraft = () => {
    setDraft(null);
    setProblems({});
    setWriteConflict(false);
  };

  // Mods can recover and rename the World. That must not read its goal again.
  const load = useCallback(async (): Promise<RetryResult> => {
    const id = ++latest.current;
    const got = await getSettings(world.id);
    if (got.kind === "lost") {
      onLost(lostCode(got.why));
      return "superseded";
    }
    if (id !== latest.current) return "superseded";
    if (got.kind === "failed") {
      setRead("failed");
      return "failed";
    }
    const active = document.activeElement;
    if (active && (active === retry.current || editor.current?.contains(active))) {
      focusNext(() => {
        if (active.isConnected) return;
        error.current?.scrollIntoView({ block: "center" });
        return error.current ?? toggle.current;
      });
    }
    setSettings(got.settings);
    setRead("ready");
    setRetriedHere(false);
    setSaid("");
    return "loaded";
  }, [world.id, onLost, focusNext]);

  const { checking, start } = useRetry(() => {
    setRead("retrying");
    return load();
  });
  const retryGoal = async () => {
    if (checking) return;
    setRetriedHere(true);
    if ((await start()) === "loaded") setSaid(`Checked the goal in ${world.name}.`);
  };
  const unread = read === "failed" || read === "retrying";
  const retryTogether = () => {
    if (!checking) setRetriedHere(false);
    return start();
  };
  useFailedRead("goals", unread ? retryTogether : undefined, !!busy || !!asking);

  useEffect(() => {
    void load();
  }, [load]);

  useShownAgain(() => {
    if (busy || asking || read === "retrying") return;
    if (conflict && read === "ready") setRead("loading");
    void (read === "failed" ? retryTogether() : load());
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
    if (read === "ready") {
      setSaid("");
      setWriteConflict(false);
    }
  };

  const leave = useFieldBlur(Boolean(draft?.edited.length), () => {
    const inputs = { target, endDate: day };
    const unchecked = draft?.edited.filter((field) => !problems[field] && inputs[field].current !== document.activeElement) ?? [];
    const found = problemsIn(unchecked, form, goal);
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
    if (answer.kind === "conflict") setWriteConflict(true);
    else setProblems((shown) => ({ ...shown, form: "We couldn’t confirm the change. Check the saved settings before trying again." }));
    setRead("loading");
    void load();
  };

  const ask = (action: "restart" | "clear") => {
    ++latest.current;
    setWriteConflict(false);
    setProblems((shown) => ({ ...shown, form: undefined }));
    setSaid("");
    setAsking(action);
    focusNext(() => question.current, "start");
  };

  const backToSave = () => {
    reminder.current?.scrollIntoView({ block: "nearest" });
    return save.current;
  };

  const keep = () => {
    focusNext(asking === "clear" ? () => clear.current : backToSave);
    setAsking(null);
  };

  const off = busy !== null;
  const blocked = off || read !== "ready" || staleDraft;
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
    setWriteConflict(false);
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
  const lastStop = lastStopLine(goal, form);
  const lastStopId = `${ids}-last-stop`;
  const described = [note && noteId, lastStop && lastStopId, needsLedger && ledgerId].filter(Boolean).join(" ") || undefined;
  const hints = (
    <>
      {note && <p id={noteId} className="mcg-hint">{note}</p>}
      {lastStop && <p id={lastStopId} className="mcg-hint">{lastStop}</p>}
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
  const boardNoteId = `${ids}-board-note`;
  const { target: targetProblem, endDate: dayProblem, leaderboard: boardProblem, form: formProblem } = problems;
  const saved = conflict ? savedNow(read, goal) : null;
  const reviewed = saved && staleDraft && settings ? reviewDraft(draft, settings) : null;
  const preview = reviewed ? keepPreview(form, reviewed, goal) : [];
  const submitLabel = saveLabel(goal, form);
  const keepId = `${ids}-keep`;
  const keptAudience = draft?.keptAfterConflict && !conflict && asking !== "clear" ? audienceLine(form) : null;
  const keptAudienceId = `${ids}-kept-audience`;
  const closedLines = closedProblems(problems);
  if (conflict) closedLines.push(GOAL_CHANGED);
  const retryButton = (
    <button
      ref={retry}
      className="quiet-button"
      type="button"
      aria-disabled={read === "retrying" || undefined}
      onClick={() => void retryGoal()}
    >
      {read === "retrying" ? "Checking…" : "Retry"}<span className="visually-hidden"> the goal in {world.name}</span>
    </button>
  );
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
      {dirty && (
        <p className="mcg-unsaved">
          {open ? unsavedLine(asking || blocked ? null : submitLabel) : closedDraftLine(form, goal)}
        </p>
      )}
      {read === "loading" && <p className="mcx-quiet">Checking the goal…{settings && " The saved settings shown may be out of date."}</p>}
      {unread && (
        <div className="mcx-unread" data-stale={settings ? true : undefined}>
          {settings && <p>The saved settings shown may be out of date.</p>}
          {!(open && conflict) && retryButton}
        </div>
      )}
      <p className="mcx-said" role="status">
        {!open && busy
          ? busy === "clear" ? "Clearing the goal…" : "Saving the goal…"
          : unread ? unreadLine(world.name, read, retriedHere) : said}
      </p>
      {!open && closedLines.map((line) => <p key={line} className="mcx-error mcg-problem" role="alert">{line}</p>)}
      {settings && open && (
        <form id={ids} ref={editor} className="mcg-form" aria-label={`${world.name} goal`} onSubmit={submit} noValidate>
          {narrow ? (
            <fieldset className="mcx-edition mcg-counters" aria-disabled={off || undefined} aria-describedby={described}>
              <legend className="mca-find-label">{GOAL_LABELS.counter}</legend>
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
              <label className="mca-find-label" htmlFor={nameId}>{GOAL_LABELS.counter}</label>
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
              {described && <div className="mcg-hints">{hints}</div>}
            </div>
          )}

          <div className="mca-search mcg-field">
            <label className="mca-find-label" htmlFor={targetId}>{GOAL_LABELS.target}</label>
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
          </div>
          {targetProblem && (
            <p id={`${targetId}-problem`} className="mcx-error mcg-problem mcg-target-problem" role="alert">
              {`${GOAL_LABELS.target}: ${targetProblem}`}
            </p>
          )}

          <div className="mca-search mcg-field">
            <label className="mca-find-label" htmlFor={dayId}>{GOAL_LABELS.endDate} (Boise time)</label>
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
              <span id={`${dayId}-problem`} className="mcx-error mcg-problem" role="alert">
                {dayProblem}
              </span>
            ) : (
              <span id={`${dayId}-ends`} className="mcg-hint mcg-ends">
                {lastDayLine(form, goal)}
              </span>
            )}
          </div>

          <fieldset className="mcx-edition mcg-board" aria-disabled={off || undefined} aria-describedby={boardProblem ? `${boardNoteId} ${boardId}` : boardNoteId}>
            <legend className="mca-find-label">{GOAL_LABELS.leaderboard}</legend>
            <p id={boardNoteId} className="mcg-hint">
              Only signed-in Members with Minecraft access see the goal on the Launcher.{!goal && " Choose one."}
            </p>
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
            {boardProblem && <p id={boardId} className="mcx-error mcg-problem" role="alert">{boardProblem}</p>}
          </fieldset>

          {asking !== "clear" && <p className="mcg-restart">{restartLine(goal, form, world.name)}</p>}

          {(formProblem || conflict) && (
            <div className="mcg-notice" data-conflict={conflict || undefined}>
              <p ref={error} className="mcx-error mcg-problem" role="alert" tabIndex={-1}>
                {formProblem ?? GOAL_CHANGED}
              </p>
              {conflict && (
                <>
                  <div role="status">
                    {saved && (
                      <>
                        {formProblem && <p className="mcg-hint">{GOAL_CHANGED}</p>}
                        <p className="mcg-current">{saved.title}</p>
                        {saved.details && <p className="mcg-hint">{saved.details}</p>}
                      </>
                    )}
                  </div>
                  {read === "loading" && <p className="mcg-hint">Checking what is saved now…</p>}
                  {unread && (
                    <>
                      <p className="mcg-hint">We couldn’t check the latest goal.</p>
                      {retryButton}
                    </>
                  )}
                  {reviewed && (
                    <div id={keepId} className="mcg-preview">
                      {preview.length > 0 ? (
                        <dl className="mcg-keep">
                          {preview.map(({ heading, lines }) => (
                            <div key={heading}>
                              <dt>{heading}</dt>
                              {lines.map((line) => <dd key={line}>{line}</dd>)}
                            </div>
                          ))}
                        </dl>
                      ) : (
                        <p className="mcg-hint">Your draft matches the saved goal.</p>
                      )}
                      <p className="mcg-hint">Keeping the draft won’t save it.</p>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {keptAudience && <p ref={reminder} id={keptAudienceId} className="mcg-kept">{keptAudience}</p>}

          {asking && goal ? (
            <Confirm
              className="mcg-ask"
              questionRef={question}
              question={
                <AdminQuestion
                  {...(asking === "restart" ? replacementQuestion(goal, form, world.name) : clearQuestion(goal, world.name, dirty))}
                />
              }
              keep={asking === "restart" ? "Keep current goal" : "Keep goal"}
              confirm={asking === "restart" ? "Yes, replace goal" : "Yes, clear goal"}
              waiting={asking === "restart" ? "Starting…" : "Clearing…"}
              pending={off}
              onKeep={keep}
              onConfirm={() => (asking === "restart" ? void send(true) : void remove())}
            />
          ) : (
            <div className="mcg-actions">
              {staleDraft ? (
                <button
                  key="review"
                  className="quiet-button"
                  type="button"
                  aria-disabled={!reviewed || undefined}
                  aria-describedby={reviewed ? keepId : undefined}
                  onClick={() => {
                    if (!reviewed) return;
                    setDraft({ ...reviewed, keptAfterConflict: true });
                    setProblems(recheck(problems, reviewed.form, reviewed, goal));
                    setWriteConflict(false);
                    setSaid(keptLine(goal));
                    focusNext(backToSave);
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
                  aria-describedby={keptAudience ? keptAudienceId : undefined}
                  data-busy={busy === "save" || undefined}
                >
                  {busy === "save" ? "Saving…" : submitLabel}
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
              {goal && !staleDraft && (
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
