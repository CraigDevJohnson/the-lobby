import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useLatestRead } from "../useLatestRead";
import { changePlayer, playerOutcome, type Player } from "../minecraft/adminTools";
import { ROOM, useFocusNext, useShowNext } from "../minecraft/focusNext";
import { DeniedHelp } from "../DeniedHelp";
import { SignOut } from "../SignOut";
import { ToolFooter } from "../ToolChrome";
import {
  ADDED,
  addMember,
  addOutcome,
  ALLOWLIST_NEEDED,
  ALLOWLIST_STAYS,
  asksForPlayer,
  checkedNote,
  comesAlong,
  doubtNote,
  emailInvite,
  getRoster,
  grantOutcome,
  invitedWithoutPlayer,
  inviteOutcome,
  inviteText,
  isListed,
  isRemoving,
  normalEmail,
  offersAllowlist,
  offersBoxes,
  offersInvite,
  offersSignOut,
  outcomeSaid,
  playerMayStay,
  removable,
  removeMember,
  removeOutcome,
  rowsOf,
  seenIn,
  selectedAfter,
  setGrant,
  signOutMember,
  signOutOutcome,
  staysInDoubt,
  stillSaid,
  toolName,
  type Answer,
  type CopyStep,
  type InviteEmail,
  type Member,
  type Pending,
  type Roster,
  type Waiting,
} from "./members";
import { Invite, NO_INVITE, type Added } from "./Invite";
import { Members, NO_DRAFT, type Asking, type Said } from "./MemberList";
import { OnMinecraftAdmin, rowOf } from "./parts";
import { choicesOf, FOUNDRY, mayWrite } from "./recap";
import { RecapCard } from "./RecapCard";
import { SiteCard } from "./SiteCard";
import { useHeld } from "./useHeld";
import {
  addedOver,
  failed,
  isCurrent,
  isStale,
  READ_AGAIN,
  shownOver,
  STALE,
  stillWords,
  troubled,
  troubleOf,
  troubleWords,
  type View,
} from "./view";
import { Identity } from "../Identity";
import { OWNER, type Form, type Group } from "../recapGroup/group";
import { useGroup } from "../recapGroup/useGroup";

// Lobby Admin (.impeccable/surfaces/route-lobby-admin.md):
// the Owner's screen for who can sign in and which Tools each Member can
// open, for Members with the lobby-admin grant. It arrives as a checking
// state with nothing private in it; the Members appear only once the site
// has confirmed the grant. It uses Minecraft Admin's cards and rows.
//
// For someone who also holds minecraft-admin, a Member given Minecraft can
// have their player put on the Minecraft allowlist through Minecraft Admin's
// route (#100). The site keeps no player name, so taking
// a player off the allowlist stays on Minecraft Admin.
//
// The Foundry recap card names the group that reads the recap and its writer
// (#402). Taking Foundry from the writer, or removing them, takes down the
// card they published, so their row says so and asks first.
//
// A read of the Members that fails before any list takes the page, with the
// Site card under it. One that fails over a list keeps the list under a
// notice with Retry, and holds every change until a read works (#509).

// What a newer list must still offer in a row for its question to stay.
const STANDS: Record<Asking["kind"], (r: Roster, email: string) => boolean> = {
  remove: removable,
  "sign-out": offersSignOut,
  allowlist: offersBoxes,
  foundry: (r, email) => offersBoxes(r, email) && r.members.some((m) => m.email === email && m.tools.includes(FOUNDRY)),
};

// answers says whether p is the change that a answers yes to.
const answers = (p: Waiting, a: Asking) =>
  "email" in p &&
  p.email === a.email &&
  (a.kind === "foundry" ? p.kind === "grant" && p.tool === FOUNDRY : p.kind === a.kind);

export function LobbyAdmin({ signedIn }: { signedIn: boolean }) {
  // What the page shows. A press answered after a read has failed finds the
  // list out of date here (viewNow), before the render that holds the controls.
  const [view, viewNow, setView] = useHeld<View>({ kind: "checking" });
  const [pending, setPending] = useState<Waiting | null>(null);
  const [said, saying, setSaid] = useHeld<Said>(null);
  const [added, addedNow, setAdded] = useHeld<Added | null>(null);
  // The invite's draft, held here as the recap's edits are, so it comes back
  // with the form after the list was away.
  const [draft, setDraft] = useState(NO_INVITE);
  // The one place whose invite line is selected after a copy that failed.
  const [selected, setSelected] = useState<string | null>(null);
  // The question one row asks: Remove's, a sign-out's, whether to take
  // Foundry from the recap's writer, or their player for the allowlist with
  // what has been typed. Opening one closes any other.
  const [asking, askingNow, setAsking] = useHeld<Asking | null>(null);
  // A change the page couldn't confirm and couldn't read the list after
  // (staysInDoubt). The problem panel and the notice over a list name it,
  // reads that fail keep it, and the next list shown says what it was.
  const [doubt, doubted, hold] = useHeld<Pending | null>(null);
  // Today, as of the newest list, so "last here" is said against the
  // reader's own calendar; nothing reads it before the first list.
  const [now, setNow] = useState(() => new Date(0));
  // Said aloud only: what a Retry found, when nothing else says it.
  const [rechecked, setRechecked] = useState("");
  // The newest read or change, whose answer is the only one shown.
  const latest = useRef(0);
  // Whether a change or a Retry is on its way, from the moment it starts.
  // Nothing reads the Members meanwhile but what it reads itself, so no
  // other answer takes the place of the one it waits for.
  const waiting = useRef(false);
  // Whether the page was shown again while one was on its way, and nothing
  // has read the Members since: they are read once it is done.
  const missed = useRef(false);
  // The list on screen, so a new one can tell whether a Member came or went.
  const shown = useRef<Roster | null>(null);
  const problemTitle = useRef<HTMLParagraphElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const listLine = useRef<HTMLParagraphElement>(null);
  const rowLines = useRef(new Map<string, HTMLParagraphElement>());
  const inviters = useRef(new Map<string, HTMLDivElement>());
  const question = useRef<HTMLDivElement>(null);
  const result = useRef<HTMLDivElement>(null);
  const focusNext = useFocusNext();
  // A row's question as it opens, and the result of an add that worked, each
  // come into view whole (#519): on a phone a question's answers opened under
  // the window, and a new Member's row pushed the add's result down the page.
  // It is asked for after any focus has moved, so it is what the window shows.
  const showNext = useShowNext(ROOM);
  const recap = useGroup(OWNER);
  const { follow: followRecap, forget: forgetRecap } = recap;

  // land moves focus once the render has landed. An outcome takes it when
  // it replaces what was pressed (focus), and under the list, where the row
  // it was about has gone. Otherwise focus stays, unless what had it went
  // with the render, or is a row's action that a question has just hidden:
  // then it goes to the problem's title, to the address line of the row it
  // was in, or to the page's title, whichever is there first.
  const land = useCallback(
    (outcome?: { email: string; focus: boolean }) => {
      const had = document.activeElement;
      const home = had?.closest(".la-member")?.querySelector<HTMLElement>(".mcx-name");
      focusNext(() => {
        const row = outcome && rowLines.current.get(outcome.email);
        const line = outcome && (row ? (outcome.focus ? row : null) : listLine.current);
        if (line) return line;
        const lost = had instanceof HTMLElement && had !== document.body && (!had.isConnected || !!had.closest("[data-asking]"));
        return lost ? (problemTitle.current ?? (home?.isConnected ? home : title.current)) : null;
      });
    },
    [focusNext],
  );

  // listed says whether the list on screen, the one a change answered with
  // or read after it, has a row for email, where what it did is said.
  const listed = (email: string) => !!shown.current && isListed(shown.current, email);

  // say puts what a change did in that Member's row, or under the list when
  // no row has their address (Members works out which). focus says it
  // replaces what was pressed. It holds while their row stays as the list
  // the change answered with has it, which is the one on screen by now. Said
  // after a read that failed, it waits for a list (shownOver), and focus goes
  // where it does when nothing is said. waits is false for words that say
  // nothing of the list.
  const say = useCallback(
    (email: string, text: ReactNode, focus: boolean, asks = false, waits = isStale(viewNow.current)) => {
      setSaid({ email, text, focus, seen: shown.current && seenIn(shown.current, email), asks, waits });
      land(waits ? undefined : { email, focus });
    },
    [land, setSaid, viewNow],
  );

  // follow keeps what the page says and asks while a new list agrees with
  // it: an outcome while that Member's row is as the change left it
  // (stillSaid), Remove's question while the row can still be removed, a
  // sign-out's while the row has something left to sign out, and one about
  // their player or Foundry while the row has its boxes. A row's invite
  // buttons go once its Member is signed in on a device or is being removed.
  // What goes hands focus on first, so focus never falls to the page: to that
  // Member's address line while the new list keeps their row, or else to the
  // page's title.
  const follow = useCallback(
    (next: Roster) => {
      const s = saying.current;
      const kept = stillSaid(s, next);
      const a = askingNow.current;
      const open = a && STANDS[a.kind](next, a.email) ? a : null;
      const focused = document.activeElement;
      const inviter = [...inviters.current].find(([, box]) => box.contains(focused))?.[0];
      const leaving =
        s && !kept && (focused === rowLines.current.get(s.email) || focused === listLine.current)
          ? s.email
          : a && !open && question.current?.contains(focused)
            ? a.email
            : inviter !== undefined && !offersInvite(next, inviter)
              ? inviter
              : null;
      if (leaving !== null) {
        const row = shown.current && isListed(next, leaving) ? rowOf(shown.current, leaving) : undefined;
        ((row && document.getElementById(row)) || title.current)?.focus();
      }
      // next is a list that was read, so what waited for one shows from now on.
      setSaid(kept?.waits ? { ...kept, waits: false } : kept);
      setAsking(open);
    },
    [askingNow, saying, setAsking, setSaid],
  );

  // show puts the newest answer on screen; an older one arriving late is
  // dropped. A list keeps what the page says and asks as far as it agrees
  // (follow), and ends what the last add said once a Member has come or
  // gone. A list after a change in doubt says what it was. The recap's group
  // is read again after each list, so after each change the page makes to the
  // Members. A read that failed leaves a list on screen where it is (failed).
  // Signed out or without Lobby Admin, the page says nothing about the
  // Members, so a change in doubt is dropped, and so is everything said about
  // them.
  const show = useCallback(
    (answer: Answer, id: number) => {
      if (id !== latest.current) return false;
      // What the last Retry found is said about the answer before this one.
      setRechecked("");
      if (answer.kind === "roster") follow(answer.roster);
      land();
      switch (answer.kind) {
        case "roster": {
          const before = shown.current;
          shown.current = answer.roster;
          setView({ kind: "roster", roster: answer.roster });
          setNow(new Date());
          const a = addedNow.current;
          if (!before || rowsOf(before) !== rowsOf(answer.roster)) {
            setAdded(null);
            setSelected(null);
          } else if (a?.waits) {
            setAdded({ ...a, waits: false });
          }
          followRecap(choicesOf(answer.roster));
          const d = doubted.current;
          if (d) {
            hold(null);
            say(d.email, checkedNote(d), true);
          }
          break;
        }
        case "access-failed":
        case "unavailable":
          setView(failed(viewNow.current, answer.kind));
          break;
        case "signed-out":
        case "denied":
          hold(null);
          setSaid(null);
          setAdded(null);
          setDraft(NO_INVITE);
          forgetRecap();
          setView({ kind: answer.kind });
          break;
      }
      return true;
    },
    [addedNow, follow, followRecap, forgetRecap, hold, land, say, setAdded, setSaid, setView, viewNow],
  );

  const rosterRead = useLatestRead();
  const load = useCallback(async () => {
    const id = ++latest.current;
    missed.current = false;
    const answer = await getRoster(rosterRead.start());
    return { answer, on: show(answer, id) };
  }, [rosterRead, show]);

  useEffect(() => {
    void load();
  }, [load]);

  // A page shown again, from another tab or from the browser's history,
  // reads the Members again, or once a change or a Retry on its way is done.
  useEffect(() => {
    const again = () => {
      if (document.visibilityState !== "visible") return;
      if (waiting.current) missed.current = true;
      else void load();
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

  const trouble = troubleOf(view);
  // The list on screen may be out of date, so every change waits.
  const stale = isStale(view);

  // The notice comes into view from its start as it arrives, unless all of it
  // already shows, since the Owner may be far down the list, where the
  // controls only dim. Focus stays where it is.
  useEffect(() => {
    const notice = stale && problemTitle.current?.closest(".lobby-problem");
    if (!notice) return;
    const { top, bottom } = notice.getBoundingClientRect();
    if (top < 0 || bottom > window.innerHeight) notice.scrollIntoView({ block: "start" });
  }, [stale]);

  // Retry says so, and keeps focus on it, when nothing changed. Otherwise
  // show and say move focus to what is there now. Over a list, where the
  // notice going is all there is to see, it says that the list was read,
  // unless the line about a change in doubt does.
  const retry = async () => {
    if (!trouble || waiting.current) return;
    const kind = trouble.kind;
    const quiet = stale && !doubted.current;
    waiting.current = true;
    setView(troubled(viewNow.current, { kind, retrying: true }));
    setRechecked("");
    const { answer, on } = await load();
    const id = latest.current;
    done();
    if (!on) return;
    // Said in the next frame, unless a newer read or a change has started:
    // its answer is the one the page is about by then.
    const tell = (words: string) =>
      requestAnimationFrame(() => {
        if (latest.current === id) setRechecked(words);
      });
    if (answer.kind === kind) {
      setView(troubled(viewNow.current, { kind, retrying: false, retried: true }));
      tell(stillWords(kind));
    } else if (answer.kind === "roster" && quiet) {
      tell(READ_AGAIN);
    }
  };

  // begin makes p the one change on its way, unless one already is or the
  // list is not as the site last gave it (isCurrent), as of now: a press may
  // be answered after the read that failed, from a render before it. Every
  // control waits for it,
  // no read starts until it is done, and a read already on its way is dropped
  // when it answers, so no list replaces the one the change is about. It ends
  // what the last change said. The question p answers stays open; any other
  // closes.
  const begin = (p: Waiting) => {
    if (waiting.current || !isCurrent(viewNow.current)) return false;
    waiting.current = true;
    latest.current++;
    rosterRead.cancel();
    setPending(p);
    if (p.kind === "add") setAdded(null);
    setSaid(null);
    const a = askingNow.current;
    setAsking(a && answers(p, a) ? a : null);
    return true;
  };

  // done ends the wait for a change or a Retry, and reads the Members if
  // the page was shown again meanwhile (missed).
  const done = () => {
    waiting.current = false;
    if (missed.current) void load();
  };

  const end = () => {
    setPending(null);
    done();
  };

  // change sends one change and shows the list it answers with. A refusal
  // or an answer the page can't read is followed by a fresh read, so the
  // page never shows something the table doesn't have; when the change was
  // left unconfirmed and that read shows no list either, the page holds the
  // change in doubt. It answers what the caller says about the change: the
  // code, "busy" when another change is on its way, or null when the page
  // says nothing about it (outcomeSaid).
  const change = async (p: Pending, send: () => Promise<Answer>) => {
    if (!begin(p)) return "busy";
    const id = latest.current;
    const answer = await send();
    if (answer.kind !== "refused" && answer.kind !== "unavailable") {
      // Shown before end, since a read end starts is newer and would drop it.
      show(answer, id);
      end();
      const code = answer.kind === "roster" ? "" : answer.kind;
      return outcomeSaid(code, answer.kind) ? code : null;
    }
    const code = answer.kind === "refused" ? answer.code : "unavailable";
    const { answer: reread, on } = await load();
    end();
    if (on && staysInDoubt(code, reread.kind)) hold(p);
    return outcomeSaid(code, reread.kind) ? code : null;
  };

  const allowlist = view.kind === "roster" && offersAllowlist(view.roster);

  const outcome = (text: string, p: Pending, m: Member, code: string): ReactNode =>
    playerMayStay(p, m, allowlist, code) ? (
      <>
        {text} <OnMinecraftAdmin lead={ALLOWLIST_STAYS} linked={allowlist} />
      </>
    ) : (
      text
    );

  // recapFor answers the recap's group for a question about m. The writer and
  // Foundry Admins can save and publish at any time, so when m may be one the
  // group is read again first, as the one thing on its way. A read of the
  // Members may fail meanwhile, so what follows asks begin or ask.
  const recapFor = async (m: Member, tool?: string): Promise<Group | null> => {
    const known = recap.group ?? null;
    if (waiting.current || !isCurrent(viewNow.current) || !mayWrite(known, m)) return known;
    waiting.current = true;
    setPending({ kind: "look", email: m.email, tool });
    const got = await recap.read();
    end();
    return got;
  };

  // ask opens a row's question, keeps what is typed in the open one, or
  // closes it, and answers whether it did. None opens unless the list is as
  // the site last gave it, since its answer would wait.
  const ask = (a: Asking | null) => {
    const open = askingNow.current;
    const typed =
      a?.kind === "allowlist" && open?.kind === "allowlist" && open.email === a.email && viewNow.current.kind === "roster";
    if (a && !typed && !isCurrent(viewNow.current)) return false;
    setAsking(a);
    if (a && !typed) showNext(() => question.current);
    return true;
  };

  // saveGroup saves the recap's group as the one change on its way. A save
  // the site refused may follow a change to the Members made elsewhere, so the
  // list is read again too. One that was lost says nothing about the list.
  const saveGroup = async (form: Form) => {
    if (!begin({ kind: "recap" })) return;
    const why = await recap.save(form);
    end();
    if (why && why !== "unsure") void load();
  };

  // A grant is said in the row, where its box keeps focus, or takes focus
  // when a question about it was answered, or when the box went because the
  // Member is being removed. A Member who can open Minecraft now is asked for
  // their player (asksForPlayer), and the row says that the question follows
  // while it is open.
  const grant = async (m: Member, tool: string, granted: boolean) => {
    const p: Pending = { kind: "grant", email: m.email, tool, granted };
    const a = askingNow.current;
    const asked = !!a && answers(p, a);
    const code = await change(p, () => setGrant(m.email, tool, granted));
    if (code === "busy") return;
    if (asked) setAsking(null);
    if (code === null) return;
    const along = comesAlong(m, tool, granted);
    const text = grantOutcome(m.email, tool, granted, code, listed(m.email), along && toolName(along));
    const asks = asksForPlayer(tool, granted, along, allowlist, code);
    const boxGone = !!shown.current && !offersBoxes(shown.current, m.email);
    say(m.email, outcome(text, p, m, code), asked || boxGone, asks);
    if (asks) {
      setAsking({ kind: "allowlist", email: m.email, ...NO_DRAFT });
      showNext(() => question.current);
    }
  };

  // putOnAllowlist sends a Member's player to the allowlist, as the one
  // change on its way, until the answer, which the site waits up to 23
  // seconds for while a world is running. Once the player is on, the
  // question closes and its row says so; otherwise the question stays,
  // with what was typed, and says what went wrong under it.
  const putOnAllowlist = async (m: Member, player: Player) => {
    if (!begin({ kind: "allowlist", email: m.email })) return;
    const code = await changePlayer("add", player);
    end();
    const text = playerOutcome("add", player, code, "elsewhere");
    if (code === "") {
      setAsking(null);
      say(m.email, text, true);
    } else {
      const a = askingNow.current;
      setAsking(a?.kind === "allowlist" && a.email === m.email ? { ...a, problem: text } : a);
    }
  };

  const remove = async (m: Member) => {
    const p: Pending = { kind: "remove", email: m.email };
    const code = await change(p, () => removeMember(m.email));
    if (code === "busy") return;
    setAsking(null);
    if (code === null) return;
    say(m.email, outcome(removeOutcome(m.email, code, listed(m.email)), p, m, code), true);
  };

  const signOut = async (m: Member, self: boolean) => {
    const code = await change({ kind: "sign-out", email: m.email, self }, () => signOutMember(m.email));
    if (code === "busy") return;
    setAsking(null);
    if (code === null) return;
    const removing = !!shown.current && isRemoving(shown.current, m.email);
    say(m.email, signOutOutcome(m.email, self, code, listed(m.email), removing), true);
  };

  // emailAgain emails a Member their invite again. What came of it is said
  // where it was pressed: in the add's result while that shows their invite,
  // or else in their row. The button keeps focus either way. Its words are
  // about the email alone, so they don't wait for a list, but for a Member
  // the site no longer has: those say which by the list (inviteOutcome).
  const emailAgain = async (email: string) => {
    const result = () => (addedNow.current?.invitee === email ? addedNow.current : null);
    let emailed: InviteEmail | undefined;
    const code = await change({ kind: "invite", email, added: !!result() }, async () => {
      const a = result();
      // Said first, so the same outcome is read out again after it.
      if (a) setAdded({ ...a, text: `Emailing the invite to ${email}…` });
      const answer = await emailInvite(email);
      if (answer.kind === "roster") emailed = answer.invite;
      return answer;
    });
    if (code === "busy") return;
    const a = result();
    if (code === null) {
      if (a) setAdded(null);
      return;
    }
    const text = inviteOutcome(email, code, listed(email), emailed);
    const waits = code === "not_member" && isStale(viewNow.current);
    if (a) setAdded({ ...a, text, waits });
    else say(email, text, false, false, waits);
  };

  // add adds a Member and then, only once they are one, sends their player
  // to the allowlist, so both are the one change and Add Member waits for
  // them together. The site emails the new Member their invite where it
  // can; the line to copy is shown whatever it says about that. An address
  // already listed is answered here, and the site isn't asked.
  const add = async (raw: string, tools: string[], player?: Player) => {
    const email = normalEmail(raw);
    const v = viewNow.current;
    if (!isCurrent(v)) return false;
    if (v.kind === "roster" && isListed(v.roster, email)) {
      const again: Added = { text: addOutcome(email, "already_member"), listed: email };
      // Cleared first, so pressing Add Member again says it again.
      setAdded(null);
      requestAnimationFrame(() => setAdded(again));
      return false;
    }
    let joined = "";
    let refused = false;
    let emailed: InviteEmail | undefined;
    const code = await change({ kind: "add", email }, async () => {
      const answer = await addMember(email, tools);
      if (answer.kind === "roster") emailed = answer.invite;
      if (answer.kind === "roster" && player) {
        const listed = await changePlayer("add", player);
        refused = listed !== "";
        joined = playerOutcome("add", player, listed, "elsewhere");
      }
      return answer;
    });
    if (code === "busy" || code === null) return false;
    setAdded({
      text: addOutcome(email, code, emailed),
      listed: code === "already_member" ? email : undefined,
      player:
        joined ||
        (invitedWithoutPlayer(tools, player, allowlist, code) ? <OnMinecraftAdmin lead={ALLOWLIST_NEEDED} linked /> : undefined),
      invite: code === "" ? inviteText(window.location.origin, email) : undefined,
      invitee: code === "" ? email : undefined,
      waits: isStale(viewNow.current),
    });
    // A name the allowlist didn't take is asked for again in their row, as
    // it was typed; Invite a Member says what went wrong. The result is what
    // comes into view, not that question.
    if (code === "" && refused && player) setAsking({ kind: "allowlist", email, ...NO_DRAFT, ...player });
    if (code === "") showNext(() => result.current);
    return code === "";
  };

  // What a copy said about a selected line goes with the place that said it:
  // a row's Copy invite, the add's result, or the list itself.
  const hasPlace =
    selected === null || (view.kind === "roster" && (selected === ADDED ? !!added?.invite : offersInvite(view.roster, selected)));
  if (!hasPlace) setSelected(null);
  const copying = (place: string, step: CopyStep) => setSelected((s) => selectedAfter(s, place, step));

  // Closing a Member's row ends what it said, which would open it again.
  // Words that still wait for a list (shownOver) weren't said yet, so they stay.
  const closed = (email: string) => {
    if (shownOver(viewNow.current, saying.current)?.email === email) setSaid(null);
    setSelected((s) => (s === email ? null : s));
  };

  const member = view.kind === "checking" ? signedIn : view.kind !== "signed-out";
  // The lead says what the page is for, to the Owner and to a Visitor about
  // to sign in; a problem says what's wrong instead.
  const showLead = view.kind === "checking" || view.kind === "roster" || view.kind === "signed-out";
  // The problem panel and the notice over a list name a change in doubt.
  const unsure = doubt ? doubtNote(doubt) : "";
  const held = pending ?? (stale ? STALE : null);

  return (
    <div className="page lobby-admin">
      <header className="page-header">
        <div className="page-header-inner">
          <Identity member={member} />
          {member && (
            <nav className="la-header-nav" aria-label="Account and Cabinets">
              <a className="page-back" href="/vip">
                Back to Cabinets
              </a>
              <SignOut />
            </nav>
          )}
        </div>
      </header>

      <main className="la-main" aria-busy={view.kind === "checking" ? true : undefined}>
        <h1 ref={title} className="la-title" tabIndex={-1}>
          Lobby Admin
        </h1>
        {showLead && (
          <p className="la-lead">Who can sign in to The Lobby, and which Cabinets each Member can open.</p>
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
          <Problem titleRef={problemTitle} title="You don’t have access to Lobby Admin.">
            <DeniedHelp />
          </Problem>
        )}

        {trouble && (
          <Problem titleRef={problemTitle} {...troubleWords(trouble.kind, stale, unsure)}>
            <button
              className="tactile tactile-small"
              type="button"
              aria-disabled={trouble.retrying ? true : undefined}
              data-busy={trouble.retrying || undefined}
              onClick={() => void retry()}
            >
              {trouble.retrying ? "Checking…" : "Retry"}
            </button>
            {trouble.retried && !trouble.retrying && (
              <p className="la-rechecked" aria-hidden="true">{stillWords(trouble.kind)}</p>
            )}
          </Problem>
        )}
        {/* Without a list, the Site card stays under the problem, so the Owner
            can tell whether the trouble is the site or a Tool. With one, it
            is in its place beside the list. */}
        {trouble && !stale && <SiteCard />}

        {view.kind === "roster" && (
          <div className="la-board">
            <Members
              roster={view.roster}
              now={now}
              pending={held}
              asking={asking}
              recap={recap.group ?? null}
              said={shownOver(view, said)}
              invited={added?.invitee}
              selected={selected}
              listLine={listLine}
              rowLines={rowLines.current}
              inviters={inviters.current}
              question={question}
              onGrant={(m, tool, granted) => void grant(m, tool, granted)}
              onAsk={ask}
              onRecap={recapFor}
              onRemove={(m) => void remove(m)}
              onSignOut={(m, self) => void signOut(m, self)}
              onAllowlist={(m, player) => void putOnAllowlist(m, player)}
              onEmail={(email) => void emailAgain(email)}
              onCopy={copying}
              onClose={closed}
            />
            <div className="la-side">
              <Invite
                roster={view.roster}
                pending={held}
                draft={draft}
                added={addedOver(view, added)}
                allowlist={allowlist}
                selected={selected === ADDED}
                result={result}
                onDraft={setDraft}
                onCopy={(step) => copying(ADDED, step)}
                onAdd={add}
                onEmail={(email) => void emailAgain(email)}
                onTyped={() => {
                  setAdded(null);
                  setSaid(null);
                }}
              />
              <RecapCard
                recap={recap}
                choices={choicesOf(view.roster)}
                held={pending !== null}
                stale={stale}
                saving={pending?.kind === "recap"}
                onSave={(form) => void saveGroup(form)}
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
