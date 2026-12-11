import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { nameProblem, type Edition, type Player } from "../minecraft/adminTools";
import { register, useFocusNext } from "../minecraft/focusNext";
import { TOOLS } from "../tools";
import {
  addedLine,
  isListed,
  lastHereLine,
  lobbyAdminLine,
  otherGrants,
  OWN_GRANT,
  removeQuestion,
  type Member,
  type Pending,
  type Roster,
} from "./members";
import { Jump, PlayerFields, rowId, ToolBoxes } from "./parts";

// What the last change did, about the Member with that address. It is said
// in their row while the list has one, and under the list once it doesn't.
// focus: it replaces what was pressed, so it takes focus instead of being
// read out where it appears.
export type Said = { email: string; text: ReactNode; focus: boolean } | null;

// What has been typed in the question for a Member's player, and what the
// allowlist or the name's own rule said was wrong with it.
export type Draft = { edition: Edition; name: string; problem: string };
export const NO_DRAFT: Draft = { edition: "java", name: "", problem: "" };

// The one question the list asks, in one Member's row.
export type Asking = { kind: "remove"; email: string } | ({ kind: "allowlist"; email: string } & Draft);

const KNOWN = TOOLS.map((t) => t.id);

export function Members({
  roster,
  now,
  pending,
  asking,
  said,
  listLine,
  rowLines,
  onGrant,
  onAsk,
  onRemove,
  onSignOut,
  onAllowlist,
}: {
  roster: Roster;
  now: Date;
  pending: Pending | null;
  asking: Asking | null;
  said: Said;
  listLine: React.RefObject<HTMLParagraphElement | null>;
  rowLines: Map<string, HTMLParagraphElement>;
  onGrant: (m: Member, tool: string, granted: boolean) => void;
  onAsk: (a: Asking | null) => void;
  onRemove: (m: Member) => void;
  onSignOut: (m: Member, self: boolean) => void;
  onAllowlist: (m: Member, p: Player) => void;
}) {
  const busy = pending !== null || undefined;
  const removeQuestionLine = useRef<HTMLSpanElement>(null);
  const removeButtons = useRef(new Map<string, HTMLButtonElement>());
  const launchers = useRef(new Map<string, HTMLInputElement>());
  const focusNext = useFocusNext();

  // Remove asks first, and the question takes focus; Keep, or Escape, puts
  // it back on Remove.
  const ask = (email: string) => {
    if (pending) return;
    onAsk({ kind: "remove", email });
    focusNext(() => removeQuestionLine.current);
  };

  const keep = (email: string) => {
    if (pending) return;
    onAsk(null);
    focusNext(() => removeButtons.current.get(email));
  };

  // Not now puts focus back on the Minecraft Launcher tick that asked.
  const notNow = (email: string) => {
    if (pending) return;
    onAsk(null);
    focusNext(() => launchers.current.get(email));
  };

  const onEscape = (close: () => void) => (e: KeyboardEvent) => {
    if (e.key !== "Escape" || pending) return;
    e.preventDefault();
    close();
  };

  return (
    <section className="mcx la-members" aria-labelledby="la-members-title">
      <h2 id="la-members-title" className="mcx-title">
        Members
      </h2>
      <p className="mcx-lead">
        Everyone who can sign in here, you first and then A to Z. A change takes effect the next time they open a page.
      </p>
      <p className="la-jump">
        <Jump to="la-invite-title">Invite a Member</Jump>
      </p>
      {roster.members.length === 0 ? (
        <p className="mcx-quiet">Nobody is a Member yet.</p>
      ) : (
        <ul className="mcx-list" role="list">
          {roster.members.map((m, i) => {
            const self = m.email === roster.you;
            const extra = otherGrants(m, KNOWN);
            const added = addedLine(m, now);
            const leaving = pending?.kind === "remove" && pending.email === m.email;
            const signingOut = pending?.kind === "sign-out" && pending.email === m.email;
            const granting = pending?.kind === "grant" && pending.email === m.email ? pending : null;
            const question = asking?.email === m.email ? asking : null;
            const canSignOut = self ? m.devices > 1 : m.devices > 0;
            // Removing someone who holds Lobby Admin would take it from them,
            // which only the Owner command does.
            const canRemove = !self && !m.tools.includes(OWN_GRANT);
            const here = said?.email === m.email ? said : null;
            // The row's plain actions come right after who it is, as they sit
            // beside it; the question one of them asks, and what the last
            // change did, come after the Tools, where they show.
            return (
              <li key={m.email} className="mcx-item la-member" aria-labelledby={rowId(i)}>
                <div className="la-who">
                  <p id={rowId(i)} className="mcx-name" tabIndex={-1}>
                    {m.email}
                    {self && (
                      <>
                        {" "}
                        <span className="mcx-tag la-you">You</span>
                      </>
                    )}
                  </p>
                  <p className="la-meta">
                    {added && `${added} · `}
                    {lastHereLine(m, now)}
                  </p>
                </div>

                {!question && (canSignOut || canRemove) && (
                  <div className="la-acts">
                    {canSignOut && (
                      <button
                        className="quiet-button"
                        type="button"
                        aria-disabled={busy}
                        data-busy={signingOut || undefined}
                        onClick={() => !pending && onSignOut(m, self)}
                      >
                        {signingOut ? "Signing out…" : self ? "Sign out my other devices" : "Sign out everywhere"}
                        {!self && <span className="visually-hidden"> for {m.email}</span>}
                      </button>
                    )}
                    {canRemove && (
                      <button
                        ref={register(removeButtons.current, m.email)}
                        className="quiet-button"
                        type="button"
                        aria-disabled={busy}
                        onClick={() => ask(m.email)}
                      >
                        Remove<span className="visually-hidden"> {m.email}</span>
                      </button>
                    )}
                  </div>
                )}

                <div className="la-tools">
                  <ToolBoxes
                    who={m.email}
                    checked={(tool) => (granting?.tool === tool ? granting.granted : m.tools.includes(tool))}
                    busy={pending !== null}
                    sending={granting?.tool}
                    onToggle={(tool, on) => onGrant(m, tool, on)}
                    launcher={register(launchers.current, m.email)}
                  />
                  {m.tools.includes(OWN_GRANT) && <p className="la-note">{lobbyAdminLine(self)}</p>}
                  {extra.length > 0 && <p className="la-note">Also holds {extra.join(", ")}, which this page doesn’t offer.</p>}
                </div>

                {question?.kind === "remove" && (
                  <div className="la-asking">
                    <span className="mcx-confirm" onKeyDown={onEscape(() => keep(m.email))}>
                      <span ref={removeQuestionLine} className="mcx-confirm-question" tabIndex={-1}>
                        {removeQuestion(m.email)}
                      </span>
                      <button
                        className="quiet-button"
                        type="button"
                        aria-disabled={busy}
                        data-busy={leaving || undefined}
                        onClick={() => !pending && onRemove(m)}
                      >
                        {leaving ? "Removing…" : "Yes, remove"}
                      </button>
                      <button className="quiet-button" type="button" aria-disabled={busy} onClick={() => keep(m.email)}>
                        Keep
                      </button>
                    </span>
                  </div>
                )}
                {question?.kind === "allowlist" && (
                  <div className="la-asking">
                    <AllowlistAsk
                      draft={question}
                      pending={pending}
                      onDraft={(d) => onAsk({ ...question, ...d })}
                      onAdd={(p) => onAllowlist(m, p)}
                      onNotNow={() => notNow(m.email)}
                      onKeyDown={onEscape(() => notNow(m.email))}
                    />
                  </div>
                )}

                {/* What a grant did is read out where it appears, and focus
                    stays on its box; what replaced a pressed control takes
                    focus instead. Empty, neither takes room. */}
                <p className="mcx-said la-said" role="status">
                  {here && !here.focus ? here.text : null}
                </p>
                <p ref={register(rowLines, m.email)} className="mcx-said la-said" tabIndex={-1}>
                  {here?.focus ? here.text : null}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      <p ref={listLine} className="mcx-said" tabIndex={-1}>
        {said && !isListed(roster, said.email) ? said.text : null}
      </p>
    </section>
  );
}

// The question a Member's row asks once they can open Minecraft Launcher:
// their player, for the allowlist. It stays, with what was typed, until the
// player is on the allowlist, Not now or Escape closes it, or another change
// starts. What was typed is kept above it, so it comes back with the row
// after the list was away. What the allowlist refused is said under the name.
function AllowlistAsk({
  draft,
  pending,
  onDraft,
  onAdd,
  onNotNow,
  onKeyDown,
}: {
  draft: Draft;
  pending: Pending | null;
  onDraft: (d: Draft) => void;
  onAdd: (p: Player) => void;
  onNotNow: () => void;
  onKeyDown: (e: KeyboardEvent) => void;
}) {
  const ask = useId();
  const busy = pending !== null || undefined;
  const sending = pending?.kind === "allowlist";

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pending) return;
    const name = draft.name.trim();
    const problem = nameProblem(draft.edition, name);
    onDraft({ ...draft, problem: "" });
    // Cleared first, so pressing Add to allowlist again says it again.
    if (problem) requestAnimationFrame(() => onDraft({ ...draft, problem }));
    else onAdd({ edition: draft.edition, name });
  };

  return (
    <form className="la-ask" aria-labelledby={ask} onSubmit={submit} onKeyDown={onKeyDown} noValidate>
      <p id={ask} className="la-ask-line">
        Add their player name to the allowlist?
      </p>
      <PlayerFields
        edition={draft.edition}
        name={draft.name}
        problem={draft.problem}
        optional={false}
        busy={sending}
        onEdition={(edition) => onDraft({ ...draft, edition, problem: "" })}
        onName={(name) => onDraft({ ...draft, name, problem: "" })}
      />
      <span className="mcx-confirm">
        <button className="quiet-button" type="submit" aria-disabled={busy} data-busy={sending || undefined}>
          {sending ? "Adding…" : "Add to allowlist"}
        </button>
        <button className="quiet-button" type="button" aria-disabled={busy} onClick={onNotNow}>
          Not now
        </button>
      </span>
    </form>
  );
}
