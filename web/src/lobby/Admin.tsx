import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { changePlayer, EDITION, nameProblem, playerOutcome, type Edition, type Player } from "../minecraft/adminTools";
import { register, useFocusNext } from "../minecraft/focusNext";
import { SignOut } from "../SignOut";
import { ToolFooter } from "../ToolChrome";
import { TOOLS } from "../tools";
import {
  addedLine,
  addMember,
  addOutcome,
  ALLOWLIST_NEEDED,
  ALLOWLIST_STAYS,
  checkedNote,
  emailProblem,
  getRoster,
  grantOutcome,
  invitedWithoutPlayer,
  inviteText,
  lastHereLine,
  leavesPlayerOnAllowlist,
  listedAs,
  lobbyAdminLine,
  MINECRAFT,
  offersAllowlist,
  otherGrants,
  OWN_GRANT,
  placeFor,
  playerLabel,
  removeMember,
  removeOutcome,
  removeQuestion,
  rowsOf,
  setGrant,
  signOutMember,
  signOutOutcome,
  toolGroups,
  toolName,
  unsureNote,
  type Answer,
  type InviteEmail,
  type Member,
  type Pending,
  type Place,
  type Roster,
} from "./members";
import { SiteCard } from "./SiteCard";

// Lobby Admin (.impeccable/surfaces/web-src-viplobby-tsx.md, "Lobby Admin, 2026-11-15"):
// the Owner's screen for who can sign in and which Tools each Member can
// open, for Members with the lobby-admin grant. It arrives as a checking
// state with nothing private in it; the Members appear only once the site
// has confirmed the grant. It uses Minecraft Admin's cards and rows.
//
// For someone who also holds minecraft-admin, a Member given Minecraft
// Launcher can have their player put on the Minecraft allowlist through
// Minecraft Admin's route (#100). The site keeps no player name, so taking
// a player off the allowlist stays on Minecraft Admin.

type View =
  | { kind: "checking" }
  | { kind: "signed-out" }
  | { kind: "denied" }
  | { kind: "access-failed"; retrying: boolean; retried?: boolean }
  // doubt: a change the page couldn't confirm, kept until the list can be
  // read again.
  | { kind: "unavailable"; retrying: boolean; retried?: boolean; doubt?: Pending }
  | { kind: "roster"; roster: Roster };

// What the last change to the list did, and where that is said.
type Said = { at: Place; text: ReactNode } | null;

// What the last add did, said against the list's rows at the time (rows),
// with the row of a Member it found already listed (row), the line to send
// a new Member (invite) and their player's trip to the allowlist (player).
type Added = { email: string; rows: string; text: string; row?: string; player?: ReactNode; invite?: string };

const GROUPS = toolGroups(TOOLS);
const KNOWN = TOOLS.map((t) => t.id);

// A Member's row is named by its address line, whose id is its place in the
// list, so no address goes into an id, a link or a log.
const rowId = (i: number) => `la-member-${i}`;
const rowOf = (r: Roster, email: string) => {
  const i = r.members.findIndex((m) => m.email === email);
  return i < 0 ? undefined : rowId(i);
};

const STILL_NO_ACCESS = "Checked just now. We still couldn’t check your access.";
const STILL_UNAVAILABLE = "Checked just now. We still can’t load the Members.";
const COPY_FAILED = "Copying didn’t work here. The invite is selected above, so you can copy it yourself.";

const COPIED_MS = 4000;

export function LobbyAdmin() {
  const [view, setView] = useState<View>({ kind: "checking" });
  const [pending, setPending] = useState<Pending | null>(null);
  // What the last change to the list did, and what the last add did.
  const [said, setSaid] = useState<Said>(null);
  const [added, setAdded] = useState<Added | null>(null);
  // The address whose Remove is asking first.
  const [removing, setRemoving] = useState("");
  // The address just given Minecraft Launcher whose row asks for their
  // player, until it is answered or another change starts.
  const [offering, setOffering] = useState("");
  // Today, as of the newest list, so "last here" is said against the
  // reader's own calendar; nothing reads it before the first list.
  const [now, setNow] = useState(() => new Date(0));
  const latest = useRef(0);
  // The list on screen, as soon as it is shown, so an outcome said right
  // after a change finds its place in the list that change answered with.
  const shown = useRef<Roster | null>(null);
  const problemTitle = useRef<HTMLParagraphElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const listStatus = useRef<HTMLParagraphElement>(null);
  const rowStatus = useRef(new Map<string, HTMLParagraphElement>());
  const focusNext = useFocusNext();
  // Said aloud only: a Retry that came back with the same problem.
  const [rechecked, setRechecked] = useState("");

  // show puts the newest answer on screen; an older one arriving late is
  // dropped. A refusal leaves the view as it is. An outcome said in a row
  // the new list no longer has moves under the list, and what an add said
  // goes once a Member has come or gone, so it never describes a list that
  // isn't on screen.
  const show = useCallback((answer: Answer, id: number) => {
    if (id !== latest.current) return false;
    switch (answer.kind) {
      case "roster": {
        const rows = rowsOf(answer.roster);
        shown.current = answer.roster;
        setView({ kind: "roster", roster: answer.roster });
        setSaid((s) => s && (s.at.kind === "row" ? { ...s, at: placeFor(answer.roster, s.at.email) } : s));
        setAdded((a) => (a?.rows === rows ? a : null));
        setNow(new Date());
        break;
      }
      case "access-failed":
      case "unavailable":
        setView({ kind: answer.kind, retrying: false });
        break;
      case "signed-out":
      case "denied":
        setView({ kind: answer.kind });
        break;
    }
    return true;
  }, []);

  // say puts what a change did in that Member's row, or under the list once
  // the row is gone, and returns where.
  const say = useCallback((email: string, text: ReactNode) => {
    const at = placeFor(shown.current, email);
    setSaid({ at, text });
    return at;
  }, []);

  // focusSaid moves focus to the line that says what happened, once it is
  // on screen.
  const focusSaid = useCallback(
    (at: Place) => focusNext(() => (at.kind === "row" ? rowStatus.current.get(at.email) : listStatus.current)),
    [focusNext],
  );

  const load = useCallback(async () => {
    const id = ++latest.current;
    const answer = await getRoster();
    return { answer, shown: show(answer, id) };
  }, [show]);

  useEffect(() => {
    void load();
  }, [load]);

  // A page shown again, from another tab or from the browser's history,
  // reads the Members again, unless a change is on its way.
  const changing = useRef(false);
  changing.current = pending !== null;
  useEffect(() => {
    const again = () => {
      if (document.visibilityState === "visible" && !changing.current) void load();
    };
    const restored = (e: PageTransitionEvent) => {
      if (e.persisted) again();
    };
    document.addEventListener("visibilitychange", again);
    window.addEventListener("pageshow", restored);
    return () => {
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("pageshow", restored);
    };
  }, [load]);

  useEffect(() => {
    document.title = "Lobby Admin · The Lobby";
  }, []);

  // Retry keeps focus where it is and says so when nothing changed. When
  // the Members come back after a change in doubt, the page says, in that
  // Member's row or under the list, that the list shows what the site has,
  // and focus goes there; otherwise to the page's first heading.
  const retry = useCallback(async () => {
    if ((view.kind !== "access-failed" && view.kind !== "unavailable") || view.retrying) return;
    const kind = view.kind;
    const doubt = view.kind === "unavailable" ? view.doubt : undefined;
    setView({ kind, retrying: true, doubt });
    setRechecked("");
    const { answer, shown: on } = await load();
    if (on && answer.kind === kind) {
      setView({ kind, retrying: false, retried: true, doubt });
      requestAnimationFrame(() => setRechecked(kind === "access-failed" ? STILL_NO_ACCESS : STILL_UNAVAILABLE));
    } else if (on && answer.kind === "roster" && doubt) focusSaid(say(doubt.email, checkedNote(doubt)));
    else if (on) requestAnimationFrame(() => (problemTitle.current ?? title.current)?.focus());
  }, [view, load, say, focusSaid]);

  // change sends one change and shows the list it answers with. A refusal
  // or an answer the page can't read is followed by a fresh read, so the
  // page never shows something the table doesn't have; if that read fails
  // too, the page says it can't tell whether the change was made.
  const change = useCallback(
    async (p: Pending, send: () => Promise<Answer>) => {
      if (pending) return "busy";
      setPending(p);
      setOffering("");
      if (p.kind === "add") setAdded(null);
      else setSaid(null);
      const id = ++latest.current;
      const answer = await send();
      if (answer.kind === "roster") {
        setPending(null);
        show(answer, id);
        return "";
      }
      if (answer.kind !== "refused" && answer.kind !== "unavailable") {
        setPending(null);
        show(answer, id);
        return answer.kind;
      }
      const code = answer.kind === "refused" ? answer.code : "unavailable";
      const { answer: reread, shown: on } = await load();
      setPending(null);
      if (on && reread.kind === "unavailable" && code === "unavailable") {
        setView({ kind: "unavailable", retrying: false, doubt: p });
      }
      return code;
    },
    [pending, show, load],
  );

  // Only someone who can change the allowlist is offered it.
  const allowlist = view.kind === "roster" && offersAllowlist(view.roster);

  const grant = async (m: Member, tool: string, granted: boolean) => {
    const code = await change({ kind: "grant", email: m.email, tool, granted }, () => setGrant(m.email, tool, granted));
    if (code === "busy") return;
    const text = grantOutcome(m.email, toolName(tool), granted, code);
    if (code !== "" || tool !== MINECRAFT || !allowlist) say(m.email, text);
    else if (granted) {
      say(m.email, text);
      // The row asks one question at a time.
      setRemoving((r) => (r === m.email ? "" : r));
      setOffering(m.email);
    } else {
      // The site never knew their player, so it can't take them off.
      say(
        m.email,
        <>
          {text} <OnMinecraftAdmin lead={ALLOWLIST_STAYS} linked />
        </>,
      );
    }
  };

  // putOnAllowlist sends a Member's player to the allowlist and keeps
  // nothing. It is the one change on its way until the answer, which the
  // site waits up to 23 seconds for while a world is running. Once the
  // player is on, the question closes and its row says so; otherwise the
  // question stays, with what was typed, and answers with the problem.
  const putOnAllowlist = async (m: Member, p: Player) => {
    if (pending) return "";
    setPending({ kind: "allowlist", email: m.email });
    setSaid(null);
    const code = await changePlayer("add", p);
    setPending(null);
    const text = playerOutcome("add", p, code, false);
    if (code !== "") return text;
    setOffering("");
    // The question and its buttons are gone, so focus goes to what happened.
    focusSaid(say(m.email, text));
    return "";
  };

  const remove = async (m: Member) => {
    const code = await change({ kind: "remove", email: m.email }, () => removeMember(m.email));
    if (code === "busy") return;
    setRemoving("");
    const text = removeOutcome(m.email, code);
    // The question and its buttons are gone, and the row with them once
    // the removal went through, so focus goes to what happened.
    focusSaid(
      say(
        m.email,
        leavesPlayerOnAllowlist(m, code) ? (
          <>
            {text} <OnMinecraftAdmin lead={ALLOWLIST_STAYS} linked={allowlist} />
          </>
        ) : (
          text
        ),
      ),
    );
  };

  const signOut = async (m: Member, self: boolean) => {
    const code = await change({ kind: "sign-out", email: m.email, self }, () => signOutMember(m.email));
    if (code === "busy") return;
    focusSaid(say(m.email, signOutOutcome(m.email, self, code)));
  };

  // add adds a Member and then, only once they are one, sends their player
  // to the allowlist, so both are the one change and Add Member waits for
  // them together. The site emails the new Member their invite where it
  // can; the line to copy is shown whatever it says about that. An address
  // already listed is answered here, with a link to its row, and the site
  // isn't asked.
  const add = async (email: string, tools: string[], player?: Player) => {
    const typed = email.trim().toLowerCase();
    const before = shown.current;
    if (before && listedAs(before, typed)) {
      const said = { email: typed, rows: rowsOf(before), text: addOutcome(typed, "already_member"), row: rowOf(before, typed) };
      // Cleared first, so pressing Add Member again says it again.
      setAdded(null);
      requestAnimationFrame(() => setAdded(said));
      return false;
    }
    let joined = "";
    let refused = false;
    let emailed: InviteEmail | undefined;
    const code = await change({ kind: "add", email: typed }, async () => {
      const answer = await addMember(typed, tools);
      if (answer.kind === "roster") emailed = answer.invite;
      if (answer.kind === "roster" && player) {
        const said = await changePlayer("add", player);
        refused = said !== "";
        joined = playerOutcome("add", player, said, false);
      }
      return answer;
    });
    if (code === "busy") return false;
    const after = shown.current;
    setAdded({
      email: typed,
      rows: after ? rowsOf(after) : "",
      text: addOutcome(typed, code, emailed),
      row: code === "already_member" && after ? rowOf(after, typed) : undefined,
      player:
        joined ||
        (invitedWithoutPlayer(tools, player, allowlist, code) ? (
          <OnMinecraftAdmin lead={ALLOWLIST_NEEDED} linked />
        ) : undefined),
      invite: code === "" ? inviteText(window.location.origin, typed) : undefined,
    });
    // A name the allowlist didn't take is asked for again in their row.
    if (code === "" && refused) setOffering(typed);
    return code === "";
  };

  const member = view.kind !== "checking" && view.kind !== "signed-out";
  // The lead says what the page is for, to the Owner and to a Visitor about
  // to sign in; a problem says what's wrong instead.
  const showLead = view.kind === "checking" || view.kind === "roster" || view.kind === "signed-out";

  return (
    <div className="page lobby-admin">
      <header className="page-header">
        <div className="page-header-inner">
          <a className="identity identity-compact" href="/">
            The Lobby
          </a>
          <nav className="la-header-nav" aria-label="Account and Tools">
            {view.kind !== "signed-out" && (
              <a className="page-back" href="/">
                Back to Tools
              </a>
            )}
            {member && <SignOut />}
          </nav>
        </div>
      </header>

      <main className="la-main" aria-busy={view.kind === "checking" ? true : undefined}>
        <h1 ref={title} className="la-title" tabIndex={-1}>
          Lobby Admin
        </h1>
        {showLead && (
          <p className="la-lead">Who can sign in to The Lobby, and which Tools each Member can open.</p>
        )}

        <noscript>
          <p className="la-problem-inline">Lobby Admin needs JavaScript to load and change the Members.</p>
        </noscript>

        {view.kind === "checking" && (
          <p className="lobby-status la-checking" role="status">
            <span className="lobby-status-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            Checking your access…
          </p>
        )}

        {view.kind === "signed-out" && (
          <Problem
            titleRef={problemTitle}
            title="Sign in to use Lobby Admin."
            detail="You’ll come back here after signing in."
          >
            <a className="tactile tactile-small" href="/signin?next=/lobby/admin">
              Sign in
            </a>
          </Problem>
        )}

        {view.kind === "denied" && (
          <Problem titleRef={problemTitle} title="You don’t have access to this Tool.">
            <a className="tactile tactile-small" href="/">
              Back to Tools
            </a>
          </Problem>
        )}

        {(view.kind === "access-failed" || view.kind === "unavailable") && (
          <Problem
            titleRef={problemTitle}
            title={view.kind === "access-failed" ? "We couldn’t check your access." : "We can’t load the Members right now."}
            detail={
              view.kind === "access-failed"
                ? "This doesn’t mean your access has changed."
                : view.doubt
                  ? `${unsureNote(view.doubt)} Retry to see what the site has.`
                  : "Nothing has been changed."
            }
          >
            <button
              className="tactile tactile-small"
              type="button"
              aria-disabled={view.retrying ? true : undefined}
              data-busy={view.retrying || undefined}
              onClick={() => void retry()}
            >
              {view.retrying ? "Checking…" : "Retry"}
            </button>
            {view.retried && !view.retrying && (
              <p className="la-rechecked">{view.kind === "access-failed" ? STILL_NO_ACCESS : STILL_UNAVAILABLE}</p>
            )}
          </Problem>
        )}
        {/* The Site card stays under these problems, so the Owner can tell
            whether the trouble is the site or a Tool. */}
        {(view.kind === "access-failed" || view.kind === "unavailable") && <SiteCard />}

        {view.kind === "roster" && (
          <div className="la-board">
            <Members
              roster={view.roster}
              now={now}
              pending={pending}
              removing={removing}
              offering={offering}
              said={said}
              listStatus={listStatus}
              rowStatus={rowStatus.current}
              onGrant={(m, tool, granted) => void grant(m, tool, granted)}
              onAskRemove={setRemoving}
              onRemove={(m) => void remove(m)}
              onSignOut={(m, self) => void signOut(m, self)}
              onAllowlist={putOnAllowlist}
              onNotNow={() => setOffering("")}
            />
            <div className="la-side">
              <Invite
                pending={pending}
                added={added}
                allowlist={allowlist}
                onAdd={add}
                onTyped={() => setAdded(null)}
              />
              <SiteCard />
            </div>
          </div>
        )}

        <p className="visually-hidden" role="status">
          {rechecked}
        </p>
      </main>

      <ToolFooter />
    </div>
  );
}

// An in-page link that moves focus, not only the view, to what it names, and
// leaves the page's address as it was.
function Jump({ to, children }: { to: string; children: ReactNode }) {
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
function OnMinecraftAdmin({ lead, linked }: { lead: string; linked: boolean }) {
  return (
    <>
      {lead} {linked ? <a href="/minecraft/admin">Minecraft Admin</a> : "Minecraft Admin"}.
    </>
  );
}

// The Tools' boxes in The VIP Lobby's sections, for a Member's row (named by
// who) or the invite. Lobby Admin has none: only the Owner command gives it.
function ToolBoxes({
  who,
  checked,
  busy,
  sending,
  onToggle,
  launcher,
}: {
  who?: string;
  checked: (tool: string) => boolean;
  // Another change is on its way, so every box waits.
  busy: boolean;
  // The box whose change is on its way.
  sending?: string;
  onToggle: (tool: string, on: boolean) => void;
  launcher?: (el: HTMLInputElement | null) => void;
}) {
  return GROUPS.map((g) => (
    <fieldset key={g.title} className="la-group">
      <legend className="la-tools-label">
        {g.title}
        {who && <span className="visually-hidden"> for {who}</span>}
      </legend>
      <div className="la-tool-grid">
        {g.tools.map((t) => {
          const on = checked(t.id);
          return (
            <label key={t.id} className="la-tool">
              <input
                ref={t.id === MINECRAFT ? launcher : undefined}
                type="checkbox"
                checked={on}
                aria-disabled={busy || undefined}
                data-busy={sending === t.id || undefined}
                onChange={() => {
                  if (!busy) onToggle(t.id, !on);
                }}
              />
              {t.name}
            </label>
          );
        })}
      </div>
    </fieldset>
  ));
}

function Members({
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

// A player's edition and name, as Minecraft Admin's Players card asks for
// them, with what is wrong with the name under it. While busy, the request
// that carries them is on its way, so they stay as sent.
function PlayerFields({
  edition,
  name,
  problem,
  optional,
  busy,
  onEdition,
  onName,
}: {
  edition: Edition;
  name: string;
  problem: string;
  optional: boolean;
  busy: boolean;
  onEdition: (e: Edition) => void;
  onName: (name: string) => void;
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

function Invite({
  pending,
  added,
  allowlist,
  onAdd,
  onTyped,
}: {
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
          {added?.row && (
            <>
              {" "}
              <Jump to={added.row}>Go to their row</Jump>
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

function Problem({
  title,
  detail,
  titleRef,
  children,
}: {
  title: string;
  detail?: string;
  titleRef: React.RefObject<HTMLParagraphElement | null>;
  children: React.ReactNode;
}) {
  return (
    <div className="lobby-problem">
      <div className="la-problem-says" role="alert">
        <p ref={titleRef} className="lobby-problem-title" tabIndex={-1}>
          {title}
        </p>
        {detail && <p>{detail}</p>}
      </div>
      {children}
    </div>
  );
}
