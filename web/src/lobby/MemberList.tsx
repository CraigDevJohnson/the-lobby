import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { nameProblem, type Edition, type Player } from "../minecraft/adminTools";
import { register, useFocusNext } from "../minecraft/focusNext";
import { TOOLS } from "../tools";
import {
  addedLine,
  lastHereLine,
  lobbyAdminLine,
  otherGrants,
  OWN_GRANT,
  removeQuestion,
  type Member,
  type Pending,
  type Place,
  type Roster,
} from "./members";
import { Jump, PlayerFields, rowId, ToolBoxes } from "./parts";

// What the last change to the list did, and where that is said.
export type Said = { at: Place; text: ReactNode } | null;

const KNOWN = TOOLS.map((t) => t.id);

export function Members({
  roster,
  now,
  pending,
  removing,
  offering,
  said,
  listStatus,
  rowStatus,
  onGrant,
  onAskRemove,
  onRemove,
  onSignOut,
  onAllowlist,
  onNotNow,
}: {
  roster: Roster;
  now: Date;
  pending: Pending | null;
  removing: string;
  offering: string;
  said: Said;
  listStatus: React.RefObject<HTMLParagraphElement | null>;
  rowStatus: Map<string, HTMLParagraphElement>;
  onGrant: (m: Member, tool: string, granted: boolean) => void;
  onAskRemove: (email: string) => void;
  onRemove: (m: Member) => void;
  onSignOut: (m: Member, self: boolean) => void;
  onAllowlist: (m: Member, p: Player) => Promise<string>;
  onNotNow: () => void;
}) {
  const busy = pending !== null || undefined;
  const question = useRef<HTMLSpanElement>(null);
  const removeButtons = useRef(new Map<string, HTMLButtonElement>());
  const launchers = useRef(new Map<string, HTMLInputElement>());
  const focusNext = useFocusNext();

  // Remove asks first, and the question takes focus; Keep, or Escape, puts
  // it back on Remove.
  const ask = (email: string) => {
    if (pending) return;
    onAskRemove(email);
    focusNext(() => question.current);
  };

  const keep = (email: string) => {
    if (pending) return;
    onAskRemove("");
    focusNext(() => removeButtons.current.get(email));
  };

  // Not now puts focus back on the Minecraft Launcher tick that asked.
  const notNow = (email: string) => {
    if (pending) return;
    onNotNow();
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
            const asking = removing === m.email || offering === m.email;
            const canSignOut = self ? m.devices > 1 : m.devices > 0;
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

                {!asking && (canSignOut || !self) && (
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
                    {!self && (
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

                {removing === m.email ? (
                  <div className="la-asking">
                    <span className="mcx-confirm" onKeyDown={onEscape(() => keep(m.email))}>
                      <span ref={question} className="mcx-confirm-question" tabIndex={-1}>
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
                ) : (
                  offering === m.email && (
                    <div className="la-asking">
                      <AllowlistAsk
                        pending={pending}
                        onAdd={(p) => onAllowlist(m, p)}
                        onNotNow={() => notNow(m.email)}
                        onKeyDown={onEscape(() => notNow(m.email))}
                      />
                    </div>
                  )
                )}

                <p ref={register(rowStatus, m.email)} className="mcx-said la-said" role="status" tabIndex={-1}>
                  {said?.at.kind === "row" && said.at.email === m.email ? said.text : null}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      <p ref={listStatus} className="mcx-said" role="status" tabIndex={-1}>
        {said?.at.kind === "list" ? said.text : null}
      </p>
    </section>
  );
}

// The question a Member's row asks once they can open Minecraft Launcher:
// their player, for the allowlist. It stays, with what was typed, until the
// player is on the allowlist, Not now or Escape closes it, or another change
// starts. What the allowlist refused is said under the name.
function AllowlistAsk({
  pending,
  onAdd,
  onNotNow,
  onKeyDown,
}: {
  pending: Pending | null;
  // Sends the player; answers what went wrong, or nothing once they're on.
  onAdd: (p: Player) => Promise<string>;
  onNotNow: () => void;
  onKeyDown: (e: KeyboardEvent) => void;
}) {
  const [edition, setEdition] = useState<Edition>("java");
  const [name, setName] = useState("");
  const [problem, setProblem] = useState("");
  const ask = useId();
  const busy = pending !== null || undefined;
  const sending = pending?.kind === "allowlist";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pending) return;
    const typed = name.trim();
    const p = nameProblem(edition, typed);
    setProblem("");
    // Cleared first, so pressing Add to allowlist again says it again.
    if (p) requestAnimationFrame(() => setProblem(p));
    else {
      const refused = await onAdd({ edition, name: typed });
      if (refused) setProblem(refused);
    }
  };

  return (
    <form className="la-ask" aria-labelledby={ask} onSubmit={(e) => void submit(e)} onKeyDown={onKeyDown} noValidate>
      <p id={ask} className="la-ask-line">
        Add their player name to the allowlist?
      </p>
      <PlayerFields
        edition={edition}
        name={name}
        problem={problem}
        optional={false}
        busy={sending}
        onEdition={(e) => {
          setEdition(e);
          setProblem("");
        }}
        onName={(n) => {
          setName(n);
          setProblem("");
        }}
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
