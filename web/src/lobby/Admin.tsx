import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { changePlayer, playerOutcome, type Player } from "../minecraft/adminTools";
import { useFocusNext } from "../minecraft/focusNext";
import { SignOut } from "../SignOut";
import { ToolFooter } from "../ToolChrome";
import {
  addMember,
  addOutcome,
  ALLOWLIST_NEEDED,
  ALLOWLIST_STAYS,
  checkedNote,
  getRoster,
  grantOutcome,
  invitedWithoutPlayer,
  inviteText,
  leavesPlayerOnAllowlist,
  listedAs,
  MINECRAFT,
  offersAllowlist,
  placeFor,
  removeMember,
  removeOutcome,
  rowsOf,
  setGrant,
  signOutMember,
  signOutOutcome,
  toolName,
  unsureNote,
  type Answer,
  type InviteEmail,
  type Member,
  type Pending,
  type Place,
  type Roster,
} from "./members";
import { Invite, type Added } from "./Invite";
import { Members, type Said } from "./MemberList";
import { OnMinecraftAdmin, rowOf } from "./parts";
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

const STILL_NO_ACCESS = "Checked just now. We still couldn’t check your access.";
const STILL_UNAVAILABLE = "Checked just now. We still can’t load the Members.";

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
