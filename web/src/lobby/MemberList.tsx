import { AdminIcon } from "../AdminIcon";
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { DisclosureMark } from "../minecraft/AdminSection";
import { nameProblem, type Edition, type Player } from "../minecraft/adminTools";
import { register, useFocusNext } from "../minecraft/focusNext";
import { Confirm } from "../Confirm";
import { TOOLS } from "../tools";
import {
  accessLine,
  addedLine,
  inviteText,
  isListed,
  lastHereLine,
  lobbyAdminLine,
  MINECRAFT,
  offersBoxes,
  offersInvite,
  offersSignOut,
  openedBy,
  otherGrants,
  OWN_GRANT,
  removable,
  QUESTION_FOLLOWS,
  removeQuestion,
  removingLine,
  rowState,
  rowsOf,
  signOutAsk,
  type CopyStep,
  type Member,
  type Roster,
  type RowState,
  type Seen,
  type Waiting,
} from "./members";
import { CopyInvite, EmailInvite } from "./CopyInvite";
import { Jump, PlayerFields, rowId, ToolBoxes } from "./parts";
import type { Group } from "../recapGroup/group";
import { FOUNDRY, foundryAsk, removalEnds, takesCardDown, writerLine } from "./recap";

// What the last change did, about the Member with that address. It is said
// in their row while the list has one, and under the list once it doesn't.
// focus: it replaces what was pressed, so it takes focus instead of being
// read out where it appears. seen: their row as the change left it, which
// it holds for (stillSaid).
// asks: the change opened the player question, which the line says while
// that question is open.
// waits: it was said after a read that failed, so it shows once a list is
// read (shownOver).
export type Said = { email: string; text: ReactNode; focus: boolean; seen: Seen; asks?: boolean; waits?: boolean } | null;

// What has been typed in the question for a Member's player, and what the
// allowlist or the name's own rule said was wrong with it.
export type Draft = { edition: Edition; name: string; problem: string };
export const NO_DRAFT: Draft = { edition: "java", name: "", problem: "" };

// The one question the list asks, in one Member's row: whether to remove
// them, sign them out or take Foundry from the recap's writer, or their
// player for the allowlist.
type Asks = { kind: "remove" | "sign-out" | "foundry"; email: string };
export type Asking = Asks | ({ kind: "allowlist"; email: string } & Draft);

const KNOWN = TOOLS.map((t) => t.id);

export function Members({
  roster,
  now,
  pending,
  asking,
  recap,
  said,
  invited,
  selected,
  listLine,
  rowLines,
  inviters,
  question: questionRef,
  onGrant,
  onAsk,
  onRecap,
  onRemove,
  onSignOut,
  onAllowlist,
  onEmail,
  onCopy,
  onClose,
}: {
  roster: Roster;
  now: Date;
  pending: Waiting | null;
  asking: Asking | null;
  // The Foundry recap's group, or null while the page can't tell.
  recap: Group | null;
  said: Said;
  // The Member whose invite the add's result is showing, with its own Copy
  // invite, so their row offers no second one.
  invited: string | undefined;
  // The one place whose invite line is selected (selectedAfter).
  selected: string | null;
  listLine: React.RefObject<HTMLParagraphElement | null>;
  rowLines: Map<string, HTMLParagraphElement>;
  // The rows' invite buttons, each row's in its box, so the page can tell
  // which has focus.
  inviters: Map<string, HTMLDivElement>;
  // The open question, so the page can tell whether focus is in it, and
  // bring it into view.
  question: React.RefObject<HTMLDivElement | null>;
  onGrant: (m: Member, tool: string, granted: boolean) => void;
  // Answers whether the question opened, or closed.
  onAsk: (a: Asking | null) => boolean;
  // Answers the recap's group as it is now, for a question about this Member,
  // whose tool is to be taken or who is to be removed.
  onRecap: (m: Member, tool?: string) => Promise<Group | null>;
  onRemove: (m: Member) => void;
  onSignOut: (m: Member, self: boolean) => void;
  onAllowlist: (m: Member, p: Player) => void;
  onEmail: (email: string) => void;
  onCopy: (email: string, step: CopyStep) => void;
  // Change access closed this Member's row, so what it said ends.
  onClose: (email: string) => void;
}) {
  const busy = pending !== null || undefined;
  // The Members whose rows stay open until Change access closes them.
  const news = { pending, invited, asking, said, selected };
  const [held, setOpened] = useState<ReadonlySet<string>>(new Set());
  const opened = openedBy(held, roster, news);
  if (opened !== held) setOpened(opened);
  const questionLine = useRef<HTMLParagraphElement>(null);
  // The Remove and sign-out buttons, by the question each asks.
  const askers = useRef(new Map<string, HTMLButtonElement>());
  const boxes = useRef(new Map<string, HTMLInputElement>());
  const focusNext = useFocusNext();
  const asker = (a: Asks) => `${a.kind} ${a.email}`;

  // Remove and the sign-outs ask first, and the question takes focus; the
  // safe answer, or Escape, puts it back on the button that asked. A question
  // that a tick asked puts it back on that Tool's box. Where that control has
  // gone, it goes to the row's address line (row i), which is there while the
  // row is. The page brings the whole question into view (onAsk), so focus
  // moves nothing itself.
  const ask = (a: Asks) => {
    if (pending) return;
    if (onAsk(a)) focusNext(() => questionLine.current, (line) => line.focus({ preventScroll: true }));
  };

  // Remove, and the tick that takes Foundry, ask about the recap as the site
  // has it now. The tick is sent at once when no card comes down with it.
  const askRemove = async (m: Member) => {
    if (pending) return;
    await onRecap(m);
    ask({ kind: "remove", email: m.email });
  };
  const toggle = async (m: Member, tool: string, on: boolean) => {
    const asks = tool === FOUNDRY && !on && takesCardDown(await onRecap(m, tool), m.email);
    if (asks) ask({ kind: "foundry", email: m.email });
    else onGrant(m, tool, on);
  };

  const boxOf = (tool: string, email: string) => `${tool} ${email}`;
  const putBack = (asked: Map<string, HTMLElement>, key: string, i: number) => {
    if (pending) return;
    onAsk(null);
    focusNext(() => asked.get(key) ?? document.getElementById(rowId(i)));
  };
  const keep = (a: Asks, i: number) => putBack(askers.current, asker(a), i);
  const backToBox = (tool: string, email: string, i: number) => putBack(boxes.current, boxOf(tool, email), i);

  // Change access keeps focus, which Safari doesn't give a button that is
  // clicked, and the controls that go with the row's may have had it.
  const change = (email: string, state: RowState, button: HTMLButtonElement) => {
    if (state === "locked") return;
    button.focus({ preventScroll: true });
    if (state === "closed") return setOpened(new Set([...opened, email]));
    setOpened(new Set([...opened].filter((each) => each !== email)));
    onClose(email);
  };

  const onEscape = (close: () => void) => (e: KeyboardEvent) => {
    if (e.key !== "Escape" || pending) return;
    e.preventDefault();
    close();
  };

  return (
    <section className="mcx la-members" aria-labelledby="la-members-title">
      <h2 id="la-members-title" className="mcx-title">
        <AdminIcon name="members" />Members
      </h2>
      <p className="mcx-lead">
        Everyone who can sign in here, you first and then A to Z. Ticking a box saves straight away, and they see the change the
        next time they open a page.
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
            const looking = pending?.kind === "look" && pending.email === m.email ? pending : null;
            const question = asking?.email === m.email ? asking : null;
            const canSignOut = offersSignOut(roster, m.email);
            const canRemove = removable(roster, m.email);
            const canInvite = m.email !== invited && offersInvite(roster, m.email);
            // A Member being removed has no boxes, so nothing to open.
            const state = offersBoxes(roster, m.email) ? rowState(m.email, opened, news) : null;
            const open = state !== null && state !== "closed";
            const here = said?.email === m.email ? said : null;
            const follows = here?.asks && question?.kind === "allowlist" && <span className="visually-hidden"> {QUESTION_FOLLOWS}</span>;
            // In the order on screen: who it is and what they can open, Change
            // access, what that opens, then the question the row asks and what
            // the last change did.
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
                  {state ? (
                    <>
                      <p className="la-note">{accessLine(m)}</p>
                      {m.tools.includes(OWN_GRANT) && <p className="la-note">{lobbyAdminLine(self)}</p>}
                      {recap?.writer === m.email && <p className="la-note">{writerLine(self)}</p>}
                      {extra.length > 0 && <p className="la-note">Also holds {extra.join(", ")}, which this page doesn’t offer.</p>}
                    </>
                  ) : (
                    <p className="la-note">{removingLine(m)}</p>
                  )}
                </div>

                {state && (
                  <button
                    className="mcx-toggle"
                    type="button"
                    aria-expanded={open}
                    aria-disabled={state === "locked" || undefined}
                    onClick={(e) => change(m.email, state, e.currentTarget)}
                  >
                    <DisclosureMark />
                    Change access<span className="visually-hidden"> for {m.email}</span>
                  </button>
                )}

                {open && (
                  <div className="la-tools">
                    <ToolBoxes
                      who={m.email}
                      checked={(tool) => (granting?.tool === tool ? granting.granted : m.tools.includes(tool))}
                      busy={pending !== null}
                      sending={granting?.tool ?? looking?.tool}
                      onToggle={(tool, on) => void toggle(m, tool, on)}
                      box={(tool) => register(boxes.current, boxOf(tool, m.email))}
                    />
                  </div>
                )}

                {open && canInvite && (
                  <CopyInvite
                    text={inviteText(window.location.origin, m.email)}
                    who={m.email}
                    list={rowsOf(roster)}
                    selected={selected === m.email}
                    onCopy={(step) => onCopy(m.email, step)}
                    box={register(inviters, m.email)}
                  >
                    {roster.sendsEmail && <EmailInvite who={m.email} pending={pending} onEmail={onEmail} />}
                  </CopyInvite>
                )}

                {/* While the row asks, its actions are there for focus to go
                    back to, unseen and out of reach. */}
                {(open || !state) && (canSignOut || canRemove) && (
                  <div className="la-acts" data-asking={question ? true : undefined}>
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
                        data-busy={(looking && !looking.tool) || undefined}
                        onClick={() => void askRemove(m)}
                      >
                        Remove<span className="visually-hidden"> {m.email}</span>
                      </button>
                    )}
                  </div>
                )}

                {/* The site never names a Member being removed as the recap's
                    writer, so the page can't tell what finishing their removal
                    takes from it. */}
                {question?.kind === "remove" && (
                  <div ref={questionRef} className="la-asking">
                    <Confirm
                      className="mcx-confirm"
                      question={removeQuestion(m.email, removalEnds(m.removing ? null : recap, m))}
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
                {question?.kind === "foundry" && (
                  <div ref={questionRef} className="la-asking">
                    <Confirm
                      className="mcx-confirm"
                      {...foundryAsk(recap, m.email, self)}
                      waiting="Taking…"
                      pending={granting?.tool === FOUNDRY}
                      held={pending !== null && "both"}
                      onKeep={() => backToBox(FOUNDRY, m.email, i)}
                      onConfirm={() => onGrant(m, FOUNDRY, false)}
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
                      onNotNow={() => backToBox(MINECRAFT, m.email, i)}
                      onKeyDown={onEscape(() => backToBox(MINECRAFT, m.email, i))}
                    />
                  </div>
                )}

                {/* What a grant did is read out where it appears, and focus
                    stays on its box; what replaced a pressed control takes
                    focus instead. Empty, neither takes room. */}
                <p className="mcx-said la-said" role="status">
                  {here && !here.focus ? here.text : null}
                  {here && !here.focus && follows}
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

// The question a Member's row asks once they can open Minecraft:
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
  pending: Waiting | null;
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
