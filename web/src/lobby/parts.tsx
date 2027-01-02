import { useId, type ReactNode, type Ref } from "react";
import { EDITION, type Edition } from "../minecraft/adminTools";
import { includedBy, TOOLS } from "../tools";
import { MINECRAFT, playerLabel, PUBLIC_NOTE, PUBLIC_TOOL, staysTicked, toolGroups, type Roster } from "./members";

// The pieces Lobby Admin's Members and Invite a Member share.

const GROUPS = toolGroups(TOOLS);

// A Member's row is named by its address line, whose id is its place in the
// list, so no address goes into an id, a link or a log.
export const rowId = (i: number) => `la-member-${i}`;
export const rowOf = (r: Roster, email: string) => {
  const i = r.members.findIndex((m) => m.email === email);
  return i < 0 ? undefined : rowId(i);
};

// An in-page link that moves focus, not only the view, to what it names, and
// leaves the page's address as it was.
export function Jump({ to, children }: { to: string; children: ReactNode }) {
  return (
    <a
      href={`#${to}`}
      onClick={(e) => {
        const target = document.getElementById(to);
        if (!target) return;
        e.preventDefault();
        target.focus();
      }}
    >
      {children}
    </a>
  );
}

// A line that ends by naming Minecraft Admin, where a player is taken off or
// put on the allowlist, linked for someone who can open it.
export function OnMinecraftAdmin({ lead, linked }: { lead: string; linked: boolean }) {
  return (
    <>
      {lead} {linked ? <a href="/minecraft/admin">Minecraft Admin</a> : "Minecraft Admin"}.
    </>
  );
}

// The same groups of boxes appear in a Member's row and in the invite.
// A ticked Tool that comes with another one ticked can't be unticked, and a
// line under its section says why. The public Tool has a note under its box.
export function ToolBoxes({
  who,
  checked,
  busy,
  sending,
  onToggle,
  box,
}: {
  who?: string;
  checked: (tool: string) => boolean;
  // Another change is on its way, so every box waits.
  busy: boolean;
  // The box whose change is on its way.
  sending?: string;
  onToggle: (tool: string, on: boolean) => void;
  // Keeps each Tool's box, so focus can go back to the one that asked.
  box?: (tool: string) => (el: HTMLInputElement | null) => void;
}) {
  const notes = useId();
  const held = TOOLS.filter((t) => checked(t.id)).map((t) => t.id);
  const lockedBy = (id: string) => (held.includes(id) ? includedBy(id, held) : undefined);
  return GROUPS.map((g) => (
    <fieldset key={g.title} className="la-group">
      <legend className="la-tools-label">
        {g.title}
        {who && <span className="visually-hidden"> for {who}</span>}
      </legend>
      <div className="la-tool-grid">
        {g.tools.map((t) => {
          const on = checked(t.id);
          const locked = lockedBy(t.id) !== undefined;
          const noted = t.id === PUBLIC_TOOL;
          const describedBy = [noted && `${notes}-public`, locked && `${notes}-${t.id}`].filter(Boolean).join(" ");
          const label = (
            <label key={t.id} className="la-tool" data-locked={locked || undefined}>
              <input
                ref={box?.(t.id)}
                type="checkbox"
                checked={on}
                aria-disabled={busy || locked || undefined}
                aria-describedby={describedBy || undefined}
                data-busy={sending === t.id || undefined}
                onChange={() => {
                  if (!busy && !locked) onToggle(t.id, !on);
                }}
              />
              {t.name}
            </label>
          );
          if (!noted) return label;
          return (
            <div key={t.id} className="la-tool-noted">
              {label}
              <p id={`${notes}-public`} className="la-note">
                {PUBLIC_NOTE}
              </p>
            </div>
          );
        })}
        {g.tools.map((t) => {
          const by = lockedBy(t.id);
          return (
            by && (
              <p key={t.id} id={`${notes}-${t.id}`} className="la-note">
                {t.id === MINECRAFT
                  ? `${t.name} comes with ${by.name}, so it stays ticked.`
                  : staysTicked(t.name, by.name)}
              </p>
            )
          );
        })}
      </div>
    </fieldset>
  ));
}

// A player's edition and name, as Minecraft Admin's Players card asks for
// them, with what is wrong with the name under it. While busy, the request
// that carries them is on its way, so they stay as sent. input: the name's
// field, for a form that moves focus to it.
export function PlayerFields({
  edition,
  name,
  problem,
  optional,
  busy,
  onEdition,
  onName,
  input,
}: {
  edition: Edition;
  name: string;
  problem: string;
  optional: boolean;
  busy: boolean;
  onEdition: (e: Edition) => void;
  onName: (name: string) => void;
  input?: Ref<HTMLInputElement>;
}) {
  const field = useId();
  return (
    <>
      <fieldset className="mcx-edition">
        <legend className="mca-find-label">Edition</legend>
        {(["java", "bedrock"] as const).map((e) => (
          <label key={e}>
            <input
              type="radio"
              name={`${field}-edition`}
              checked={edition === e}
              aria-disabled={busy || undefined}
              onChange={() => !busy && onEdition(e)}
            />
            {EDITION[e]}
          </label>
        ))}
      </fieldset>
      <label className="mca-search la-player-name" htmlFor={field}>
        <span className="mca-find-label">{playerLabel(edition, optional)}</span>
        <input
          ref={input}
          id={field}
          type="text"
          value={name}
          readOnly={busy}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          maxLength={32}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? `${field}-problem` : undefined}
          onChange={(e) => onName(e.target.value)}
        />
      </label>
      {problem && (
        <p id={`${field}-problem`} className="la-problem-line" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}
