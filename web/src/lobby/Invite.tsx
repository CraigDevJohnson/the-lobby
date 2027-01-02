import { AdminIcon } from "../AdminIcon";
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { nameProblem, type Edition, type Player } from "../minecraft/adminTools";
import { ROOM, showWhole } from "../minecraft/focusNext";
import { emailProblem, MINECRAFT, type CopyStep, type Roster, type Waiting } from "./members";
import { withIncluded } from "../tools";
import { CopyInvite, EmailInvite } from "./CopyInvite";
import { Jump, PlayerFields, rowOf, ToolBoxes } from "./parts";

// What the last add did (text), with the address it found already a Member
// (listed), the line to send a new Member (invite) and their player's trip
// to the allowlist (player). invitee is the address the invite is for.
// waits is Said's.
export type Added = { text: string; listed?: string; player?: ReactNode; invite?: string; invitee?: string; waits?: boolean };

// What has been typed and ticked in the form. The page holds it, so it comes
// back with the form after the list was away.
export type InviteDraft = { email: string; ticked: string[]; edition: Edition; name: string };
export const NO_INVITE: InviteDraft = { email: "", ticked: [], edition: "java", name: "" };

export function Invite({
  roster,
  pending,
  draft,
  added,
  allowlist,
  selected,
  onDraft,
  onAdd,
  onTyped,
  onEmail,
  onCopy,
}: {
  roster: Roster;
  pending: Waiting | null;
  draft: InviteDraft;
  added: Added | null;
  allowlist: boolean;
  // Whether the add's result is the place whose invite line is selected.
  selected: boolean;
  onDraft: (d: InviteDraft) => void;
  onAdd: (email: string, tools: string[], player?: Player) => Promise<boolean>;
  onTyped: () => void;
  onEmail: (email: string) => void;
  onCopy: (step: CopyStep) => void;
}) {
  const { email, ticked, edition, name } = draft;
  // What Add Member gives: the boxes ticked and the Tools that come with them.
  // Unticking an admin Tool here takes back what it brought, since nothing is
  // saved yet.
  const tools = withIncluded(ticked);
  const [problem, setProblem] = useState("");
  const [nameSaid, setNameSaid] = useState("");
  const field = useId();
  const addressField = useRef<HTMLInputElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const result = useRef<HTMLDivElement>(null);
  const adding = pending?.kind === "add";
  // The player is asked for, and sent, only while Minecraft is ticked.
  const asking = allowlist && tools.includes(MINECRAFT);
  const row = added?.listed ? rowOf(roster, added.listed) : undefined;

  // A new Member's row opens over the form while the cards stack, and pushes
  // the result down the page. So the result of an add that worked comes into
  // view whole, with its invite and Copy invite. Focus stays on Add Member.
  const invite = added?.invite;
  useLayoutEffect(() => {
    if (invite && result.current) showWhole(result.current, ROOM);
  }, [invite]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pending) return;
    const typed = asking ? name.trim() : "";
    const p = emailProblem(email);
    const q = typed ? nameProblem(edition, typed) : "";
    setProblem("");
    setNameSaid("");
    if (p || q) {
      // Focus goes to the first field with a problem, then what is wrong is
      // said. Cleared first, so pressing Add Member again says it again.
      (p ? addressField : nameField).current?.focus();
      requestAnimationFrame(() => {
        setProblem(p);
        setNameSaid(q);
      });
      return;
    }
    if (await onAdd(email, tools, typed ? { edition, name: typed } : undefined)) onDraft(NO_INVITE);
  };

  return (
    <section className="mcx la-invite" aria-labelledby="la-invite-title">
      <h2 id="la-invite-title" className="mcx-title" tabIndex={-1}>
        <AdminIcon name="invite" />Invite a Member
      </h2>
      <p className="mcx-lead">Their email address is how they sign in. Tick the Cabinets they can open; you can change them later.</p>
      <form className="la-add" onSubmit={(e) => void submit(e)} noValidate>
        <label className="mca-search la-email" htmlFor={field}>
          <span className="mca-find-label">Email address</span>
          <input
            ref={addressField}
            id={field}
            type="email"
            value={email}
            readOnly={adding}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={254}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? `${field}-problem` : undefined}
            onChange={(e) => {
              onDraft({ ...draft, email: e.target.value });
              setProblem("");
              if (added) onTyped();
            }}
          />
        </label>
        {problem && (
          <p id={`${field}-problem`} className="la-problem-line" role="alert">
            {problem}
          </p>
        )}
        <div className="la-tools">
          <ToolBoxes
            checked={(tool) => tools.includes(tool)}
            busy={adding}
            onToggle={(tool, on) => onDraft({ ...draft, ticked: on ? [...ticked, tool] : ticked.filter((x) => x !== tool) })}
          />
        </div>
        {asking && (
          <fieldset className="la-player">
            <legend className="la-tools-label">Minecraft player</legend>
            <PlayerFields
              edition={edition}
              name={name}
              problem={nameSaid}
              optional
              busy={adding}
              input={nameField}
              onEdition={(e) => {
                onDraft({ ...draft, edition: e });
                setNameSaid("");
              }}
              onName={(n) => {
                onDraft({ ...draft, name: n });
                setNameSaid("");
                if (added) onTyped();
              }}
            />
          </fieldset>
        )}
        <button
          className="tactile tactile-small"
          type="submit"
          aria-disabled={pending !== null || undefined}
          data-busy={adding || undefined}
        >
          {adding ? "Adding…" : "Add Member"}
        </button>
      </form>
      {/* Only the outcomes are read out; the invite itself is read where it
          stands, after "Send them this:". */}
      <div ref={result} className="la-added">
        <p role="status">
          {added?.text}
          {row && (
            <>
              {" "}
              <Jump to={row}>Go to their row</Jump>
            </>
          )}
        </p>
        {added?.invite && (
          <CopyInvite key={added.invite} text={added.invite} shown selected={selected} onCopy={onCopy}>
            {roster.sendsEmail && added.invitee && <EmailInvite who={added.invitee} pending={pending} onEmail={onEmail} />}
          </CopyInvite>
        )}
        <p role="status">{added?.player}</p>
      </div>
    </section>
  );
}
