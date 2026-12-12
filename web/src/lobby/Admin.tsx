import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { changePlayer, EDITION, nameProblem, playerOutcome, type Edition, type Player } from "../minecraft/adminTools";
import { register, useFocusNext } from "../minecraft/focusNext";
import { Confirm } from "../Confirm";
import { DeniedHelp } from "../DeniedHelp";
import { SignOut } from "../SignOut";
import { ToolFooter } from "../ToolChrome";
import { TOOLS } from "../tools";
import {
  addedLine,
  addMember,
  addOutcome,
  emailProblem,
  getRoster,
  grantOutcome,
  inviteText,
  lastHereLine,
  MINECRAFT,
  offersAllowlist,
  otherGrants,
  OWN_GRANT,
  playerLabel,
  removeMember,
  removeOutcome,
  setGrant,
  signOutAsk,
  signOutMember,
  signOutOutcome,
  unsureNote,
  type Answer,
  type InviteEmail,
  type Member,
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
  // note: a change the page couldn't confirm, kept until the list can be
  // read again.
  | { kind: "unavailable"; retrying: boolean; retried?: boolean; note?: string }
  | { kind: "roster"; roster: Roster };

// The one change on its way, so every control waits for it, and which
// control it came from.
type Pending =
  | { kind: "grant"; email: string; tool: string; granted: boolean }
  | { kind: "remove"; email: string }
  | { kind: "sign-out"; email: string }
  // An add, with its player's trip to the allowlist when one was typed.
  | { kind: "add" }
  // A row's player on its way to the allowlist.
  | { kind: "allowlist"; email: string };

// The one question the Members list asks before it acts, and which row asks
// it: to remove the Member or to sign them out. A new one takes the last
// one's place.
type Asking = { kind: "remove" | "sign-out"; email: string };

const GRANTS = TOOLS.map((t) => ({ id: t.id, name: t.name }));
const KNOWN = GRANTS.map((g) => g.id);
const nameOf = (id: string) => GRANTS.find((g) => g.id === id)?.name ?? id;

const STILL_NO_ACCESS = "Checked just now. We still couldn’t check your access.";
const STILL_UNAVAILABLE = "Checked just now. We still can’t load the Members.";
const COPY_FAILED = "Copying didn’t work here. The invite is selected above, so you can copy it yourself.";

const COPIED_MS = 4000;

export function LobbyAdmin() {
  const [view, setView] = useState<View>({ kind: "checking" });
  const [pending, setPending] = useState<Pending | null>(null);
  // What the last change to the list did, and what the last add did.
  const [listSaid, setListSaid] = useState<React.ReactNode>("");
  const [added, setAdded] = useState<{ email: string; text: string; player?: string; invite?: string } | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  // The address just given Minecraft Launcher whose row asks for their
  // player, until it is answered or another change starts. It is its own
  // question, so one on another row doesn't take a half-typed name with it.
  const [offering, setOffering] = useState("");
  // Today, as of the newest list, so "last here" is said against the
  // reader's own calendar; nothing reads it before the first list.
  const [now, setNow] = useState(() => new Date(0));
  const latest = useRef(0);
  const problemTitle = useRef<HTMLParagraphElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const listStatus = useRef<HTMLParagraphElement>(null);
  // Said aloud only: a Retry that came back with the same problem.
  const [said, setSaid] = useState("");

  // show puts the newest answer on screen; an older one arriving late is
  // dropped. A refusal leaves the view as it is.
  const show = useCallback((answer: Answer, id: number) => {
    if (id !== latest.current) return false;
    switch (answer.kind) {
      case "roster":
        setView({ kind: "roster", roster: answer.roster });
        setNow(new Date());
        break;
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

  // Retry keeps focus where it is and says so when nothing changed; when
  // the Members come back, focus goes to the page's first heading.
  const retry = useCallback(async () => {
    if ((view.kind !== "access-failed" && view.kind !== "unavailable") || view.retrying) return;
    const kind = view.kind;
    const note = view.kind === "unavailable" ? view.note : undefined;
    setView({ kind, retrying: true, note });
    setSaid("");
    const { answer, shown } = await load();
    if (shown && answer.kind === kind) {
      setView({ kind, retrying: false, retried: true, note });
      requestAnimationFrame(() => setSaid(kind === "access-failed" ? STILL_NO_ACCESS : STILL_UNAVAILABLE));
    }
    else if (shown) requestAnimationFrame(() => (problemTitle.current ?? title.current)?.focus());
  }, [view, load]);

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
      else setListSaid("");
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
      const { answer: reread, shown } = await load();
      setPending(null);
      if (shown && reread.kind === "unavailable" && code === "unavailable") {
        setView({ kind: "unavailable", retrying: false, note: unsureNote(p.kind === "add") });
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
    const said = grantOutcome(m.email, nameOf(tool), granted, code);
    if (code !== "" || tool !== MINECRAFT || !allowlist) setListSaid(said);
    else if (granted) {
      setListSaid(said);
      setAsking((a) => (a?.email === m.email ? null : a));
      setOffering(m.email);
    } else {
      // The site never knew their player, so it can't take them off.
      setListSaid(
        <>
          {said} If their player is on the allowlist, it stays there until you remove it on{" "}
          <a href="/minecraft/admin">Minecraft Admin</a>.
        </>,
      );
    }
  };

  // putOnAllowlist sends a Member's player to the allowlist and keeps
  // nothing. It is the one change on its way until the answer, which the
  // site waits up to 23 seconds for while a world is running.
  const putOnAllowlist = async (m: Member, p: Player) => {
    if (pending) return;
    setPending({ kind: "allowlist", email: m.email });
    setListSaid("");
    const code = await changePlayer("add", p);
    setPending(null);
    setOffering("");
    setListSaid(playerOutcome("add", p, code, "elsewhere"));
    // The question and its buttons are gone, so focus goes to what happened.
    requestAnimationFrame(() => listStatus.current?.focus());
  };

  const remove = async (m: Member) => {
    const code = await change({ kind: "remove", email: m.email }, () => removeMember(m.email));
    if (code === "busy") return;
    setAsking(null);
    if (code === "") setAdded((a) => (a?.email === m.email ? null : a));
    setListSaid(removeOutcome(m.email, code));
    // The row and its buttons are gone, so focus goes to what happened.
    requestAnimationFrame(() => listStatus.current?.focus());
  };

  const signOut = async (m: Member, self: boolean) => {
    const code = await change({ kind: "sign-out", email: m.email }, () => signOutMember(m.email));
    if (code === "busy") return;
    setAsking(null);
    setListSaid(signOutOutcome(m.email, self, code));
    // The question and its buttons are gone, so focus goes to what happened.
    requestAnimationFrame(() => listStatus.current?.focus());
  };

  // add adds a Member and then, only once they are one, sends their player
  // to the allowlist, so both are the one change and Add Member waits for
  // them together. The site emails the new Member their invite where it
  // can; the line to copy is shown whatever it says about that.
  const add = async (email: string, tools: string[], player?: Player) => {
    const typed = email.trim().toLowerCase();
    let joined = "";
    let refused = false;
    let emailed: InviteEmail | undefined;
    const code = await change({ kind: "add" }, async () => {
      const answer = await addMember(typed, tools);
      if (answer.kind === "roster") emailed = answer.invite;
      if (answer.kind === "roster" && player) {
        const said = await changePlayer("add", player);
        refused = said !== "";
        joined = playerOutcome("add", player, said, "elsewhere");
      }
      return answer;
    });
    if (code === "busy") return false;
    setAdded({
      email: typed,
      text: addOutcome(typed, code, emailed),
      player: joined || undefined,
      invite: code === "" ? inviteText(window.location.origin, typed) : undefined,
    });
    // A name the allowlist didn't take is asked for again in their row.
    if (code === "" && refused) setOffering(typed);
    return code === "";
  };

  // Sign out is there from the start, so the header doesn't shift when the
  // first answer lands; only a signed-out answer takes it away.
  const member = view.kind !== "signed-out";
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
            <DeniedHelp />
          </Problem>
        )}

        {(view.kind === "access-failed" || view.kind === "unavailable") && (
          <Problem
            titleRef={problemTitle}
            title={view.kind === "access-failed" ? "We couldn’t check your access." : "We can’t load the Members right now."}
            detail={
              view.kind === "access-failed"
                ? "This doesn’t mean your access has changed."
                : view.note
                  ? `${view.note} Retry to see what the site has.`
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

        {view.kind === "roster" && (
          <>
            <Members
              roster={view.roster}
              now={now}
              pending={pending}
              asking={asking}
              offering={offering}
              said={listSaid}
              statusRef={listStatus}
              onGrant={(m, tool, granted) => void grant(m, tool, granted)}
              onAsk={setAsking}
              onRemove={(m) => void remove(m)}
              onSignOut={(m, self) => void signOut(m, self)}
              onAllowlist={(m, p) => void putOnAllowlist(m, p)}
              onNotNow={() => setOffering("")}
            />
            <Invite
              pending={pending}
              added={added}
              allowlist={allowlist}
              onAdd={add}
              onTyped={() => setAdded(null)}
            />
            <SiteCard />
          </>
        )}

        <p className="visually-hidden" role="status">
          {said}
        </p>
      </main>

      <ToolFooter />
    </div>
  );
}

function Members({
  roster,
  now,
  pending,
  asking,
  offering,
  said,
  statusRef,
  onGrant,
  onAsk,
  onRemove,
  onSignOut,
  onAllowlist,
  onNotNow,
}: {
  roster: Roster;
  now: Date;
  pending: Pending | null;
  asking: Asking | null;
  offering: string;
  said: React.ReactNode;
  statusRef: React.RefObject<HTMLParagraphElement | null>;
  onGrant: (m: Member, tool: string, granted: boolean) => void;
  onAsk: (asking: Asking | null) => void;
  onRemove: (m: Member) => void;
  onSignOut: (m: Member, self: boolean) => void;
  onAllowlist: (m: Member, p: Player) => void;
  onNotNow: () => void;
}) {
  const busy = pending !== null || undefined;
  const question = useRef<HTMLParagraphElement>(null);
  // The Remove and sign-out buttons that ask, by the question they open.
  const askers = useRef(new Map<string, HTMLButtonElement>());
  const launchers = useRef(new Map<string, HTMLInputElement>());
  const focusNext = useFocusNext();
  const asker = (a: Asking) => `${a.kind} ${a.email}`;

  // Remove and the sign-outs ask first, and the question takes focus; the
  // safe answer, or Escape, puts it back on the button that asked.
  const ask = (a: Asking) => {
    if (pending) return;
    onAsk(a);
    focusNext(() => question.current);
  };

  const keep = (a: Asking) => {
    if (pending) return;
    onAsk(null);
    focusNext(() => askers.current.get(asker(a)));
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
        Everyone who can sign in to {window.location.host}, which keeps its own list. A change counts from the
        Member’s next page.
      </p>
      {roster.members.length === 0 ? (
        <p className="mcx-quiet">Nobody is a Member yet.</p>
      ) : (
        <ul className="mcx-list" role="list">
          {roster.members.map((m) => {
            const self = m.email === roster.you;
            const extra = otherGrants(m, KNOWN);
            const added = addedLine(m, now);
            const leaving = pending?.kind === "remove" && pending.email === m.email;
            const signingOut = pending?.kind === "sign-out" && pending.email === m.email;
            // The sign-out question goes if a newer list shows nothing left to sign out.
            const canSignOut = self ? m.devices > 1 : m.devices > 0;
            const asks = asking?.email === m.email && (asking.kind === "remove" || canSignOut) ? asking : null;
            const offered = offering === m.email;
            return (
              <li key={m.email} className="mcx-item la-member">
                <div className="la-who">
                  <p className="mcx-name">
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

                <fieldset className="la-tools">
                  <legend className="la-tools-label">
                    Tools<span className="visually-hidden"> {m.email} can open</span>
                  </legend>
                  <div className="la-tool-grid">
                    {GRANTS.map((g) => {
                      const mine = self && g.id === OWN_GRANT;
                      const asking = pending?.kind === "grant" && pending.email === m.email && pending.tool === g.id;
                      const on = asking ? pending.granted : m.tools.includes(g.id);
                      return (
                        <label key={g.id} className="la-tool" data-mine={mine || undefined}>
                          <input
                            ref={g.id === MINECRAFT ? register(launchers.current, m.email) : undefined}
                            type="checkbox"
                            checked={on}
                            aria-disabled={mine || busy || undefined}
                            data-busy={asking || undefined}
                            aria-describedby={mine ? `la-own-${g.id}` : undefined}
                            onChange={() => {
                              if (!pending && !mine) onGrant(m, g.id, !on);
                            }}
                          />
                          {g.name}
                        </label>
                      );
                    })}
                  </div>
                  {self && (
                    <p id={`la-own-${OWN_GRANT}`} className="la-note">
                      Your own Lobby Admin stays on, so you can’t lock yourself out.
                    </p>
                  )}
                  {extra.length > 0 && <p className="la-note">Also holds {extra.join(", ")}, which this page doesn’t offer.</p>}
                </fieldset>

                <div className="la-acts" data-confirm={asks || offered ? true : undefined}>
                  {asks?.kind === "remove" ? (
                    <Confirm
                      className="mcx-confirm"
                      question={`Remove ${m.email}? Their Tools, calendar link and saved teams go too.`}
                      keep="Keep"
                      confirm="Yes, remove"
                      waiting="Removing…"
                      pending={leaving}
                      held={pending !== null && "both"}
                      onKeep={() => keep(asks)}
                      onConfirm={() => onRemove(m)}
                      questionRef={question}
                    />
                  ) : asks?.kind === "sign-out" ? (
                    <Confirm
                      className="mcx-confirm"
                      {...signOutAsk(m.email, self)}
                      waiting="Signing out…"
                      pending={signingOut}
                      held={pending !== null && "both"}
                      onKeep={() => keep(asks)}
                      onConfirm={() => onSignOut(m, self)}
                      questionRef={question}
                    />
                  ) : offered ? (
                    <AllowlistAsk
                      pending={pending}
                      onAdd={(p) => onAllowlist(m, p)}
                      onNotNow={() => notNow(m.email)}
                      onKeyDown={onEscape(() => notNow(m.email))}
                    />
                  ) : (
                    <>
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
                      {!self && (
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
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p ref={statusRef} className="mcx-said" role="status" tabIndex={-1}>
        {said}
      </p>
    </section>
  );
}

// The question a Member's row asks once they can open Minecraft Launcher:
// their player, for the allowlist. Not now, or Escape, closes it and sends
// nothing.
function AllowlistAsk({
  pending,
  onAdd,
  onNotNow,
  onKeyDown,
}: {
  pending: Pending | null;
  onAdd: (p: Player) => void;
  onNotNow: () => void;
  onKeyDown: (e: KeyboardEvent) => void;
}) {
  const [edition, setEdition] = useState<Edition>("java");
  const [name, setName] = useState("");
  const [problem, setProblem] = useState("");
  const ask = useId();
  const busy = pending !== null || undefined;
  const sending = pending?.kind === "allowlist";

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pending) return;
    const typed = name.trim();
    const p = nameProblem(edition, typed);
    setProblem("");
    // Cleared first, so pressing Add to allowlist again says it again.
    if (p) requestAnimationFrame(() => setProblem(p));
    else onAdd({ edition, name: typed });
  };

  return (
    <form className="la-ask" aria-labelledby={ask} onSubmit={submit} onKeyDown={onKeyDown} noValidate>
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
  added: { text: string; player?: string; invite?: string } | null;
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
      <h2 id="la-invite-title" className="mcx-title">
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
        <fieldset className="la-tools">
          <legend className="la-tools-label">Tools</legend>
          <div className="la-tool-grid">
            {GRANTS.map((g) => (
              <label key={g.id} className="la-tool">
                <input
                  type="checkbox"
                  checked={tools.includes(g.id)}
                  aria-disabled={adding || undefined}
                  onChange={(e) => {
                    if (adding) return;
                    const on = e.target.checked;
                    setTools((t) => (on ? [...t, g.id] : t.filter((x) => x !== g.id)));
                  }}
                />
                {g.name}
              </label>
            ))}
          </div>
        </fieldset>
        {asking && (
          <fieldset className="la-tools la-player">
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
        <p role="status">{added?.text}</p>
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
