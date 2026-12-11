import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { nameProblem, type Edition, type Player } from "../minecraft/adminTools";
import { emailProblem, MINECRAFT, type Pending, type Roster } from "./members";
import { Jump, PlayerFields, rowOf, ToolBoxes } from "./parts";

// What the last add did (text), with the address it found already a Member
// (listed), the line to send a new Member (invite) and their player's trip
// to the allowlist (player).
export type Added = { text: string; listed?: string; player?: ReactNode; invite?: string };

const COPY_FAILED = "Copying didn’t work here. The invite is selected above, so you can copy it yourself.";

const COPIED_MS = 4000;

export function Invite({
  roster,
  pending,
  added,
  allowlist,
  onAdd,
  onTyped,
}: {
  roster: Roster;
  pending: Pending | null;
  added: Added | null;
  allowlist: boolean;
  onAdd: (email: string, tools: string[], player?: Player) => Promise<boolean>;
  onTyped: () => void;
}) {
  const [email, setEmail] = useState("");
  const [tools, setTools] = useState<string[]>([]);
  const [problem, setProblem] = useState("");
  const [edition, setEdition] = useState<Edition>("java");
  const [name, setName] = useState("");
  const [nameSaid, setNameSaid] = useState("");
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
  const inviteLine = useRef<HTMLParagraphElement>(null);
  const field = useId();
  const adding = pending?.kind === "add";
  // The player is asked for, and sent, only while Minecraft Launcher is
  // ticked.
  const asking = allowlist && tools.includes(MINECRAFT);
  // The row of the Member an add found already listed, in the list on
  // screen now.
  const row = added?.listed ? rowOf(roster, added.listed) : undefined;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pending) return;
    const typed = asking ? name.trim() : "";
    const p = emailProblem(email);
    const q = typed ? nameProblem(edition, typed) : "";
    setProblem("");
    setNameSaid("");
    setCopied("idle");
    if (p || q) {
      // Cleared first, so pressing Add Member again says it again.
      requestAnimationFrame(() => {
        setProblem(p);
        setNameSaid(q);
      });
      return;
    }
    if (await onAdd(email, tools, typed ? { edition, name: typed } : undefined)) {
      setEmail("");
      setTools([]);
      setEdition("java");
      setName("");
    }
  };

  useEffect(() => {
    if (copied !== "copied") return;
    const t = window.setTimeout(() => setCopied("idle"), COPIED_MS);
    return () => window.clearTimeout(t);
  }, [copied]);

  // Where the clipboard can't be written, the invite is selected for the
  // Owner to copy themselves, and the page says so.
  const copy = async (text: string) => {
    setCopied("idle");
    try {
      await navigator.clipboard.writeText(text);
      setCopied("copied");
    } catch {
      setCopied("failed");
      const line = inviteLine.current;
      const selection = window.getSelection();
      if (!line || !selection) return;
      const range = document.createRange();
      range.selectNodeContents(line);
      selection.removeAllRanges();
      selection.addRange(range);
    }
  };

  return (
    <section className="mcx la-invite" aria-labelledby="la-invite-title">
      <h2 id="la-invite-title" className="mcx-title" tabIndex={-1}>
        Invite a Member
      </h2>
      <p className="mcx-lead">Their email address is how they sign in. Tick the Tools they can open; you can change them later.</p>
      <form className="la-add" onSubmit={(e) => void submit(e)} noValidate>
        <label className="mca-search la-email" htmlFor={field}>
          <span className="mca-find-label">Email address</span>
          <input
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
              setEmail(e.target.value);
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
            onToggle={(tool, on) => setTools((t) => (on ? [...t, tool] : t.filter((x) => x !== tool)))}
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
              onEdition={(e) => {
                setEdition(e);
                setNameSaid("");
              }}
              onName={(n) => {
                setName(n);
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
      <div className="la-added">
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
          <>
            <p ref={inviteLine} className="la-invite-text">
              {added.invite}
            </p>
            <button className="quiet-button" type="button" onClick={() => void copy(added.invite!)}>
              {copied === "copied" ? "Copied" : "Copy invite"}
            </button>
          </>
        )}
        <p role="status">{copied === "failed" && added?.invite ? COPY_FAILED : ""}</p>
        <p role="status">{added?.player}</p>
      </div>
    </section>
  );
}
