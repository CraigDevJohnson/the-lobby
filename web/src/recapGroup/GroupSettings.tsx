import { useId, useRef, type FormEvent } from "react";
import { Confirm } from "../Confirm";
import { useFocusNext } from "../minecraft/focusNext";
import { differs, formOf, NAME_LIMIT, placeNote, saveQuestion, standingLine, unreadLine, writerNote, type Choice, type Form, type Group } from "./group";
import type { GroupHeld } from "./useGroup";

const STILL_UNREAD = "Checked just now. We still couldn’t read the group.";

type Props = {
  recap: GroupHeld<Group>;
  // Who the form offers, in its order.
  choices: Choice[];
  // Something is on its way, so every control waits, and saving when it is
  // this form's save. waits holds back the save alone.
  held: boolean;
  saving: boolean;
  waits?: boolean;
  onSave: (form: Form) => void;
};

// The group's settings, under the title and the lead that each page gives
// them. They show nothing of the card itself. They read by themselves, and are
// one line and Check again when they can't.
export function GroupSettings({ recap, ...form }: Props) {
  const { group, said, refs } = recap;
  return (
    <>
      {group === undefined && <p className="mcx-quiet">Reading the group…</p>}
      {/* There before the first answer, so a first read that fails is read out. */}
      <div role="status">{group === null && <p className="mcx-quiet">{unreadLine(recap.owed)}</p>}</div>
      {group === null && (
        <button
          className="quiet-button la-again"
          type="button"
          aria-disabled={recap.reading || undefined}
          data-busy={recap.reading || undefined}
          onClick={() => void recap.again()}
        >
          {recap.reading ? "Checking…" : "Check again"}
        </button>
      )}
      {group && <GroupForm group={group} recap={recap} {...form} />}
      {/* What a save did is read out where it appears, unless it replaced the
          question, when it takes focus. */}
      <p className="mcx-said" role="status">
        {said && !said.focus ? said.text : null}
      </p>
      <p ref={refs.line} className="mcx-said" tabIndex={-1}>
        {said?.focus ? said.text : null}
      </p>
      <p className="mcx-said" role="alert">
        {recap.stillUnread && STILL_UNREAD}
      </p>
    </>
  );
}

function GroupForm({ group, recap, choices, held, saving, waits = false, onSave }: Props & { group: Group }) {
  const id = useId();
  const questionLine = useRef<HTMLParagraphElement>(null);
  const save = useRef<HTMLButtonElement>(null);
  const focusNext = useFocusNext();
  const form = formOf(group, recap.edits, choices);
  const why = writerNote(form, choices);
  const question = saveQuestion(group, form, choices, recap.by);
  // A save goes against the newest answer, so it waits for one on its way.
  const waiting = held || waits || recap.reading;
  const off = waiting || !differs(group, form, choices);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (off) return;
    if (question) {
      recap.setAsking(true);
      focusNext(() => questionLine.current);
    } else {
      onSave(form);
    }
  };

  return (
    <form className="la-add" onSubmit={submit} noValidate>
      <label className="mca-search la-email" htmlFor={`${id}-name`}>
        <span className="mca-find-label">Group name</span>
        <input
          id={`${id}-name`}
          type="text"
          value={form.name}
          readOnly={held}
          autoComplete="off"
          maxLength={NAME_LIMIT}
          onChange={(e) => recap.edit({ name: e.target.value })}
        />
      </label>
      <fieldset className="la-places">
        <legend className="la-tools-label">In the group</legend>
        {choices.map((c) => {
          const note = placeNote(c);
          const on = form.members.includes(c.email);
          return (
            <label key={c.email} className="la-tool">
              <input
                type="checkbox"
                checked={on}
                aria-disabled={held || undefined}
                onChange={() => {
                  if (!held) recap.edit({ places: new Map(recap.edits.places).set(c.email, !on) });
                }}
              />
              <span className="la-place">
                {c.email} {note && <small>{note}</small>}
              </span>
            </label>
          );
        })}
      </fieldset>
      <div className="mcx-pick la-writer">
        <label className="mca-find-label" htmlFor={`${id}-writer`}>
          Writer
        </label>
        <select
          id={`${id}-writer`}
          value={form.writer}
          aria-disabled={held || undefined}
          aria-describedby={why ? `${id}-why` : undefined}
          onChange={(e) => {
            if (!held) recap.edit({ writer: e.target.value });
          }}
        >
          <option value="">Nobody</option>
          {choices.map((c) => (
            <option key={c.email} value={c.email}>
              {c.email}
            </option>
          ))}
        </select>
        {why && (
          <p id={`${id}-why`} className="la-note">
            {why}
          </p>
        )}
      </div>
      <div className="mcx-pick la-writer">
        <label className="mca-find-label" htmlFor={`${id}-campaign`}>
          Campaign
        </label>
        <select
          id={`${id}-campaign`}
          value={form.campaign ?? ""}
          aria-disabled={held || undefined}
          onChange={(e) => {
            if (!held) recap.edit({ campaign: e.target.value || null });
          }}
        >
          <option value="">None</option>
          {group.campaigns.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <p className="la-standing">{standingLine(group)}</p>
      {recap.asking ? (
        <Confirm
          question={question || "Save the group? Nothing is taken down or deleted now."}
          keep="Don’t save"
          confirm="Yes, save group"
          waiting="Saving…"
          pending={saving}
          held={waiting && "both"}
          onKeep={() => {
            recap.setAsking(false);
            focusNext(() => save.current);
          }}
          onConfirm={() => onSave(form)}
          questionRef={questionLine}
        />
      ) : (
        <button ref={save} className="quiet-button" type="submit" aria-disabled={off || undefined} data-busy={saving || undefined}>
          {saving ? "Saving…" : "Save group"}
        </button>
      )}
    </form>
  );
}
