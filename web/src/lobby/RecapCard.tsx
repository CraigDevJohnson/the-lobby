import { AdminIcon } from "../AdminIcon";
import { useId, useRef, type FormEvent } from "react";
import { Confirm } from "../Confirm";
import { useFocusNext } from "../minecraft/focusNext";
import type { Roster } from "./members";
import { differs, formOf, NAME_LIMIT, placeNote, saveQuestion, standingLine, unreadLine, writerNote, type Form, type Group } from "./recap";
import type { Recap } from "./useRecap";

const STILL_UNREAD = "Checked just now. We still couldn’t read the group.";

// The Foundry recap card on Lobby Admin (#402, ADR 0023): the group that
// reads the "Previously on…" card, who is in it and who writes it. It shows
// nothing of the card itself. It reads by itself, as the Site card does, and
// is one line and Check again when it can't.
export function RecapCard({
  recap,
  roster,
  held,
  saving,
  onSave,
}: {
  recap: Recap;
  roster: Roster;
  // Something is on its way, so every control waits, and saving when it is
  // this card's save.
  held: boolean;
  saving: boolean;
  onSave: (form: Form) => void;
}) {
  const { group, said, refs } = recap;
  return (
    <section ref={refs.card} className="mcx la-recap" aria-labelledby="la-recap-title">
      <h2 ref={refs.title} id="la-recap-title" className="mcx-title" tabIndex={-1}>
        <AdminIcon name="recap" />Foundry recap
      </h2>
      <p className="mcx-lead">One group reads a recap card on the Foundry page, and one Member writes it there.</p>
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
      {group && <GroupForm group={group} recap={recap} roster={roster} held={held} saving={saving} onSave={onSave} />}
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
    </section>
  );
}

function GroupForm({
  group,
  recap,
  roster,
  held,
  saving,
  onSave,
}: {
  group: Group;
  recap: Recap;
  roster: Roster;
  held: boolean;
  saving: boolean;
  onSave: (form: Form) => void;
}) {
  const id = useId();
  const question = useRef<HTMLParagraphElement>(null);
  const save = useRef<HTMLButtonElement>(null);
  const focusNext = useFocusNext();
  const form = formOf(group, recap.edits, roster);
  const why = writerNote(form, roster);
  // A save goes against the newest answer, so it waits for one on its way.
  const waits = held || recap.reading;
  const off = waits || !differs(group, form, roster);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (off) return;
    if (saveQuestion(group, form)) {
      recap.setAsking(true);
      focusNext(() => question.current);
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
        {roster.members.map((m) => {
          const note = placeNote(m);
          const on = form.members.includes(m.email);
          return (
            <label key={m.email} className="la-tool">
              <input
                type="checkbox"
                checked={on}
                aria-disabled={held || undefined}
                onChange={() => {
                  if (!held) recap.edit({ places: new Map(recap.edits.places).set(m.email, !on) });
                }}
              />
              <span className="la-place">
                {m.email} {note && <small>{note}</small>}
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
          {roster.members.map((m) => (
            <option key={m.email} value={m.email}>
              {m.email}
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
          question={saveQuestion(group, form) || "Save the group? Nothing is taken down or deleted now."}
          keep="Don’t save"
          confirm="Yes, save group"
          waiting="Saving…"
          pending={saving}
          held={waits && "both"}
          onKeep={() => {
            recap.setAsking(false);
            focusNext(() => save.current);
          }}
          onConfirm={() => onSave(form)}
          questionRef={question}
        />
      ) : (
        <button ref={save} className="quiet-button" type="submit" aria-disabled={off || undefined} data-busy={saving || undefined}>
          {saving ? "Saving…" : "Save group"}
        </button>
      )}
    </form>
  );
}
