import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { nameProblem, type Edition, type Player } from "../minecraft/adminTools";
import { register, useFocusNext } from "../minecraft/focusNext";
import { Confirm } from "../Confirm";
import { TOOLS } from "../tools";
import {
  addedLine,
  inviteText,
  isListed,
  lastHereLine,
  lobbyAdminLine,
  offersInvite,
  offersSignOut,
  otherGrants,
  OWN_GRANT,
  removable,
  removeQuestion,
  rowsOf,
  signOutAsk,
  type Member,
  type Pending,
  type Roster,
  type Seen,
} from "./members";
import { CopyInvite, EmailInvite } from "./CopyInvite";
import { Jump, PlayerFields, rowId, ToolBoxes } from "./parts";

// What the last change did, about the Member with that address. It is said
// in their row while the list has one, and under the list once it doesn't.
// focus: it replaces what was pressed, so it takes focus instead of being
// read out where it appears. seen: their row as the change left it, which
// it holds for (stillSaid).
export type Said = { email: string; text: ReactNode; focus: boolean; seen: Seen } | null;

// What has been typed in the question for a Member's player, and what the
// allowlist or the name's own rule said was wrong with it.
export type Draft = { edition: Edition; name: string; problem: string };
export const NO_DRAFT: Draft = { edition: "java", name: "", problem: "" };

// The one question the list asks, in one Member's row: whether to remove
// them or sign them out, or their player for the allowlist.
type Asks = { kind: "remove" | "sign-out"; email: string };
export type Asking = Asks | ({ kind: "allowlist"; email: string } & Draft);

const KNOWN = TOOLS.map((t) => t.id);

export function Members({
  roster,
  now,
  pending,
  asking,
  said,
  invited,
  listLine,
  rowLines,
  inviters,
  question: questionRef,
  onGrant,
  onAsk,
  onRemove,
  onSignOut,
  onAllowlist,
  onEmail,
}: {
  roster: Roster;
  now: Date;
  pending: Pending | null;
  asking: Asking | null;
  said: Said;
  // The Member whose invite the add's result is showing, with its own Copy
  // invite, so their row offers no second one.
  invited: string | undefined;
  listLine: React.RefObject<HTMLParagraphElement | null>;
  rowLines: Map<string, HTMLParagraphElement>;
  // The rows' invite buttons, each row's in its box, so the page can tell
  // which has focus.
  inviters: Map<string, HTMLDivElement>;
  // The open question, so the page can tell whether focus is in it.
  question: React.RefObject<HTMLDivElement | null>;
  onGrant: (m: Member, tool: string, granted: boolean) => void;
  onAsk: (a: Asking | null) => void;
  onRemove: (m: Member) => void;
  onSignOut: (m: Member, self: boolean) => void;
  onAllowlist: (m: Member, p: Player) => void;
  onEmail: (email: string) => void;
}) {
  const busy = pending !== null || undefined;
  const questionLine = useRef<HTMLParagraphElement>(null);
  // The Remove and sign-out buttons, by the question each asks.
  const askers = useRef(new Map<string, HTMLButtonElement>());
  const launchers = useRef(new Map<string, HTMLInputElement>());
  const focusNext = useFocusNext();
  const asker = (a: Asks) => `${a.kind} ${a.email}`;

  // Remove and the sign-outs ask first, and the question takes focus; the
  // safe answer, or Escape, puts it back on the button that asked. Not now
  // puts it back on the Minecraft Launcher tick that asked. Where that
  // control has gone, it goes to the row's address line (row i), which is
  // there while the row is.
  const ask = (a: Asks) => {
    if (pending) return;
    onAsk(a);
    focusNext(() => questionLine.current);
  };

  const putBack = (asked: Map<string, HTMLElement>, key: string, i: number) => {
    if (pending) return;
    onAsk(null);
    focusNext(() => asked.get(key) ?? document.getElementById(rowId(i)));
  };
  const keep = (a: Asks, i: number) => putBack(askers.current, asker(a), i);
  const notNow = (email: string, i: number) => putBack(launchers.current, email, i);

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
            const canSignOut = offersSignOut(roster, m.email);
            const canRemove = removable(roster, m.email);
            const canInvite = m.email !== invited && offersInvite(roster, m.email);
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
                        ref={register(askers.current, asker({ kind: "sign-out", email: m.email }))}
                        className="quiet-button"
                        type="button"
                        aria-disabled={busy}
                        onClick={() => ask({ kind: "sign-out", email: m.email })}
                      >
                        {self ? "Sign out my other devices" : "Sign out everywhere"}
                        {!self && <span className="visually-hidden"> for {m.email}</span>}
                      </button>
                    )}
                    {canRemove && (
                      <button
                        ref={register(askers.current, asker({ kind: "remove", email: m.email }))}
                        className="quiet-button"
                        type="button"
                        aria-disabled={busy}
                        onClick={() => ask({ kind: "remove", email: m.email })}
                      >
                        Remove<span className="visually-hidden"> {m.email}</span>
                      </button>
                    )}
                  </div>
                )}

                {canInvite && (
                  <CopyInvite
                    text={inviteText(window.location.origin, m.email)}
                    who={m.email}
                    list={rowsOf(roster)}
                    box={register(inviters, m.email)}
                  >
                    {roster.sendsEmail && <EmailInvite who={m.email} pending={pending} onEmail={onEmail} />}
                  </CopyInvite>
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
                  <div ref={questionRef} className="la-asking">
                    <Confirm
                      className="mcx-confirm"
                      question={removeQuestion(m.email)}
                      keep="Keep"
                      confirm="Yes, remove"
                      waiting="Removing…"
                      pending={leaving}
                      held={pending !== null && "both"}
                      onKeep={() => keep(question, i)}
                      onConfirm={() => onRemove(m)}
                      questionRef={questionLine}
                    />
                  </div>
                )}
                {question?.kind === "sign-out" && (
                  <div ref={questionRef} className="la-asking">
                    <Confirm
                      className="mcx-confirm"
                      {...signOutAsk(m.email, self)}
                      waiting="Signing out…"
                      pending={signingOut}
                      held={pending !== null && "both"}
                      onKeep={() => keep(question, i)}
                      onConfirm={() => onSignOut(m, self)}
                      questionRef={questionLine}
                    />
                  </div>
                )}
                {question?.kind === "allowlist" && (
                  <div ref={questionRef} className="la-asking">
                    <AllowlistAsk
                      draft={question}
                      pending={pending}
                      onDraft={(d) => onAsk({ ...question, ...d })}
                      onAdd={(p) => onAllowlist(m, p)}
                      onNotNow={() => notNow(m.email, i)}
                      onKeyDown={onEscape(() => notNow(m.email, i))}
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
