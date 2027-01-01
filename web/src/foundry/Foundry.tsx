import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { useLatestRead } from "../useLatestRead";
import { cancelPageReads } from "../pageReads";
import { Confirm } from "../Confirm";
import { DeniedHelp } from "../DeniedHelp";
import { SignOut } from "../SignOut";
import { TellSomeone } from "../TellSomeone";
import { ToolFooter } from "../ToolChrome";
import { useShownAgain } from "../minecraft/useShownAgain";
import { foundryAccess, getStatus, keepServerOn, startServer, stopServer, type Access } from "./api";
import { Tabletop } from "./art";
import {
  address,
  ADMIN_LOST,
  afterAnswer,
  announcement,
  askingMessage,
  availability,
  canTellFoundry,
  caveat,
  control,
  describe,
  EMPTY,
  forget,
  hostTimes,
  IDLE,
  KEEP_ON,
  KEEP_ON_ASKING,
  keepOnFailedMessage,
  keptOnMessage,
  key,
  noGameOpen,
  noLink,
  openIsPrimary,
  pageTitle,
  playerPicture,
  pollDelay,
  rechecked,
  refusalNotice,
  refusalSaid,
  segments,
  STALE_MS,
  STILL_NO_ACCESS,
  STOP_CONFIRM,
  STOP_KEEP,
  stopQuestion,
  take,
  unsureMessage,
  when,
  type Answer,
  type Availability,
  type Change,
  type ChangeAnswer,
  type Control,
  type HostTime,
  type HostTimes,
  type Picture,
  type Request,
} from "./logic";
import { StatusMark } from "./marks";
import { GroupParty } from "./PartySection";
import { GroupRecap } from "./RecapSections";
import { Identity } from "../Identity";

// Status and joining share one page. The admin grant changes only the
// status card. The group's recap has its own access check and request.
type View =
  | { kind: "checking"; member: boolean }
  | { kind: "signed-out" }
  | { kind: "denied" }
  | { kind: "access-failed"; retrying: boolean; retried?: boolean }
  | { kind: "not-configured" }
  | { kind: "foundry" };

function problem(a: Answer): View {
  switch (a.kind) {
    case "signed-out":
    case "denied":
    case "not-configured":
      return { kind: a.kind };
    default:
      return { kind: "access-failed", retrying: false };
  }
}

// Focus moves the page makes don't scroll it, unless the control the Member
// was using went while they looked at it and its replacement is out of view.
const focusHere = (el: HTMLElement | null | undefined, scroll = false) => el?.focus({ preventScroll: !scroll });

const inView = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.bottom > 0 && r.top < window.innerHeight;
};

// How long the line after Check again or Retry stays: it speaks of the check
// just made, and would soon read as news about a later one.
const RECHECKED_MS = 10_000;

// How long a tab coming back waits for its own check before showing an old
// state as possibly out of date. A quick answer lands first, so the card
// doesn't flash "out of date" on its way to the same state.
const RETURN_GRACE_MS = 2000;

export function Foundry({ signedIn }: { signedIn: boolean }) {
  const [visit, setVisit] = useState<{ held: Access; lost: boolean; recapFor?: string | null }>();
  const admin = visit?.held?.admin === true;
  const [view, setView] = useState<View>({ kind: "checking", member: signedIn });
  const [picture, setPicture] = useState<Picture>(EMPTY);
  const [request, setRequest] = useState<Request>(IDLE);
  // This browser's clock as of the newest answer, or of the moment a
  // confirmed state went stale; nothing reads it before the first answer.
  const [now, setNow] = useState(0);
  // When the idle stop's time last passed on screen.
  const [passed, setPassed] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  // Check again came back with the status already on screen.
  const [outcome, setOutcome] = useState("");
  const [said, setSaid] = useState("");

  const current = useRef<Picture>(EMPTY);
  const shown = useRef<Availability | null>(null);
  const latest = useRef(0);
  // The wait a tab coming back gives its own check (RETURN_GRACE_MS).
  const grace = useRef(0);
  const statusLine = useRef<HTMLParagraphElement>(null);
  const problemTitle = useRef<HTMLParagraphElement>(null);
  // Stop Foundry at rest, or the confirmation's stop: never both at once.
  const stopButton = useRef<HTMLButtonElement>(null);
  const question = useRef<HTMLParagraphElement>(null);
  // Where focus goes when the Stop control changes shape, if anywhere.
  const focusNext = useRef<"question" | "stop" | null>(null);
  // What had focus as an answer was applied, and whether it was in view.
  const hadFocus = useRef<{ el: Element; seen: boolean } | null>(null);

  // An unchanged status can still clear a notice. A queued announcement
  // from the previous grant must not put it back.
  const speech = useRef(0);
  const say = useCallback((text: string) => {
    cancelAnimationFrame(speech.current);
    setSaid("");
    if (text) speech.current = requestAnimationFrame(() => setSaid(text));
  }, []);

  // noteFocus remembers what has focus before the card may change shape. If
  // it goes (a control the new state no longer offers, or the whole workspace
  // when access is gone), focus moves to the problem that replaced it, or to
  // the status.
  const noteFocus = useCallback(() => {
    const active = document.activeElement;
    hadFocus.current = active && active !== document.body ? { el: active, seen: inView(active) } : null;
  }, []);

  const statusRead = useLatestRead();
  const [access] = useState(() => foundryAccess((held, previous) => {
    const changed = previous !== undefined && previous?.email !== held?.email;
    const lost = !changed && previous?.admin === true && held?.admin === false;
    if (changed || lost) {
      // Neither a late admin answer nor a failed player read may bring
      // the previous count, host times or stop question back.
      latest.current++;
      statusRead.cancel();
      window.clearTimeout(grace.current);
      noteFocus();
      setOutcome("");
      setRefreshing(false);
      setRequest(IDLE);
      if (changed) {
        cancelPageReads();
        setView({ kind: "checking", member: true });
        say("");
      }
      current.current = changed ? EMPTY : playerPicture(current.current);
      shown.current = availability(current.current, Date.now());
      setPicture(current.current);
    }
    // An inconclusive check takes the controls away, but says nothing
    // about who owns the unsaved draft.
    setVisit((last) => ({ held, lost, recapFor: held ? held.email : last?.recapFor }));
  }));

  // Only the newest answer may change the card. Say a refusal and the
  // resulting state together so neither cuts the other off.
  const apply = useCallback(
    (answer: Answer, id: number, lead = "") => {
      if (id !== latest.current) return;
      if (answer.kind === "admin-lost") {
        access.lost();
        return;
      }
      window.clearTimeout(grace.current);
      noteFocus();
      setOutcome("");
      const at = Date.now();
      const next = take(current.current, answer, at, admin);
      if (!next) {
        // Signed out, no access, or no backend: nothing about Foundry stays.
        // An access check that failed only hides it until Retry's answer.
        if (shown.current && (answer.kind === "signed-out" || answer.kind === "denied")) cancelPageReads();
        current.current = forget(current.current, answer);
        shown.current = null;
        setPicture(current.current);
        setView(problem(answer));
        say(lead);
        return;
      }
      const before = shown.current;
      const after = availability(next, at);
      current.current = next;
      shown.current = after;
      setPicture(next);
      setNow(at);
      setView({ kind: "foundry" });
      setRequest((r) => afterAnswer(r, after));
      say([lead, announcement(before, after, admin)].filter(Boolean).join(" "));
    },
    [access, admin, noteFocus, say],
  );

  // check also says whether its answer is the one on screen, as a newer call
  // may have overtaken it.
  const check = useCallback(async (lost = false) => {
    const id = ++latest.current;
    const answer = await getStatus(admin, statusRead.start());
    apply(answer, id, lost && answer.kind !== "denied" && answer.kind !== "signed-out" ? ADMIN_LOST : "");
    if (lost && id === latest.current && shown.current) setRequest({ kind: "refused", message: ADMIN_LOST });
    return { answer, shown: id === latest.current };
  }, [admin, apply, statusRead]);

  // age shows what the page can honestly say as of now, and says it if that
  // changed: a confirmed state nothing has confirmed again for a while reads
  // as possibly out of date.
  const age = useCallback(() => {
    // A state that aged offers no change, so a control may go with it.
    noteFocus();
    const at = Date.now();
    const after = availability(current.current, at);
    say(announcement(shown.current, after, admin));
    shown.current = after;
    setNow(at);
    // A refusal's notice was written for the state that just aged.
    setRequest((r) => (r.kind === "refused" ? IDLE : r));
  }, [admin, noteFocus, say]);

  useEffect(() => {
    void access.check();
    return access.cancel;
  }, [access]);
  useShownAgain(() => void access.check(true));

  // A return checks identity before status, even on a refusal panel.
  // Leave a change in flight to answer for itself if access is unchanged.
  const readVisit = useEffectEvent(() => {
    if (visit && request.kind !== "asking") void check(visit.lost);
  });
  useEffect(() => {
    readVisit();
  }, [visit]);

  const avail = view.kind === "foundry" ? availability(picture, now) : null;
  const delay = avail ? pollDelay(avail) : 0;
  const offered = admin ? control(avail) : null;

  // The page's clock moves only with an answer, so the idle stop's time
  // passing on screen takes its line, and the press beside it, away here.
  const times = admin && avail ? hostTimes(avail, Math.max(now, passed)) : null;
  const stopsAt = times?.stopsBy?.at;
  // A keep-on on its way keeps its button: the answer brings the line's next time.
  const keeping = request.kind === "asking" && request.of === "keep-on";
  useEffect(() => {
    if (stopsAt === undefined || keeping) return;
    const t = window.setTimeout(() => {
      noteFocus();
      setPassed(Date.now());
    }, stopsAt - Date.now() + 1);
    return () => window.clearTimeout(t);
  }, [stopsAt, keeping, noteFocus]);

  // Keep asking while the page is visible: often while Foundry is on its way
  // up or down, about once a minute otherwise. A hidden page stops asking and
  // checks again as soon as it is shown. Asking pauses while Check again, a
  // start, stop or keep-on is on its way, so its own answer is the one that
  // lands.
  const busy = refreshing || request.kind === "asking";
  useEffect(() => {
    if (view.kind !== "foundry" || busy) return;
    let timer = 0;
    if (document.visibilityState === "visible") timer = window.setTimeout(() => void check(), delay);
    const onVisible = () => {
      window.clearTimeout(timer);
      window.clearTimeout(grace.current);
      if (document.visibilityState !== "visible") return;
      // A state confirmed long ago reads as possibly out of date, and is
      // said so, as when it ages on screen, if the new answer is slow. The
      // answer that lands ends the wait, whichever check brought it.
      grace.current = window.setTimeout(age, RETURN_GRACE_MS);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [view.kind, picture, busy, delay, check, age]);

  // The stop's question belongs to a server that is on. When the state moves
  // on (another Member stopped it, say, or the check that confirmed it
  // aged), the question goes with it.
  useEffect(() => {
    if (offered === "stop") return;
    setRequest((r) => (r.kind === "confirming" ? IDLE : r));
  }, [offered]);

  // Opening the question puts focus on it; leaving it without a stop, or a
  // refused stop, puts focus back on Stop Foundry.
  useEffect(() => {
    const target =
      focusNext.current === "question" ? question.current : focusNext.current === "stop" ? stopButton.current : null;
    focusNext.current = null;
    focusHere(target);
  });

  // A confirmed state that nothing has confirmed again for a while is shown
  // as possibly out of date, and said so once. A hidden tab keeps what it
  // showed: coming back checks first, so the card doesn't turn out of date
  // and straight back.
  useEffect(() => {
    const last = picture.last;
    if (view.kind !== "foundry" || !last || picture.failedAt !== null) return;
    const due = last.receivedAt + STALE_MS - Date.now();
    if (due < 0) return;
    const t = window.setTimeout(() => {
      if (document.visibilityState === "visible") age();
    }, due + 1);
    return () => window.clearTimeout(t);
  }, [view.kind, picture, age]);

  useEffect(() => () => {
    window.clearTimeout(grace.current);
    cancelAnimationFrame(speech.current);
  }, []);

  useEffect(() => {
    if (!outcome) return;
    const t = window.setTimeout(() => setOutcome(""), RECHECKED_MS);
    return () => window.clearTimeout(t);
  }, [outcome]);

  // Retry's "Checked just now" goes when it would no longer be true.
  const retried = view.kind === "access-failed" && view.retried === true && !view.retrying;
  useEffect(() => {
    if (!retried) return;
    const t = window.setTimeout(
      () => setView((v) => (v.kind === "access-failed" ? { ...v, retried: false } : v)),
      RECHECKED_MS,
    );
    return () => window.clearTimeout(t);
  }, [retried]);

  useEffect(() => {
    const had = hadFocus.current;
    hadFocus.current = null;
    if (had && !had.el.isConnected) focusHere(statusLine.current ?? problemTitle.current, had.seen);
  });

  // The tab's title leads with the state, for a player waiting in another tab.
  useEffect(() => {
    document.title = pageTitle(avail, admin);
  }, [avail, admin]);

  // Check again stays where it is while it asks, so focus stays on it, and
  // an answer that left the status as it was is still said and shown. It
  // waits while a start, stop or keep-on is on its way, as the page's own
  // rechecks do, so that request's answer is the one that lands.
  const refresh = useCallback(async () => {
    if (refreshing || request.kind === "asking") return;
    setRefreshing(true);
    // A line from the last press goes now, so this answer's line gets its
    // own full time on screen.
    setOutcome("");
    const before = key(shown.current);
    const { shown: landed } = await check();
    setRefreshing(false);
    // An answer that was overtaken says nothing about what is on screen.
    if (!landed || !shown.current || key(shown.current) !== before) return;
    const text = rechecked(shown.current);
    setOutcome(text);
    say(text);
  }, [refreshing, request, check, say]);

  // What the card will show once an answer is applied, so that what is said
  // with the answer agrees with it.
  const shownWith = useCallback(
    (answer: Answer) => {
      const at = Date.now();
      const next = take(current.current, answer, at, admin);
      return next && availability(next, at);
    },
    [admin],
  );

  // What was asked didn't happen, so Foundry may be somewhere the card
  // doesn't show yet. The page checks at once, still asking, so nothing else
  // is sent or checked until that answer lands. The notice is written from
  // what it shows and said with it, or `otherwise` when there is no notice.
  const recheck = useCallback(
    async (
      write: (after: Availability | null, status: Answer) => string,
      otherwise = "",
      applied?: (after: Availability | null) => void,
    ) => {
      const id = ++latest.current;
      const status = await getStatus(admin, statusRead.start());
      if (id !== latest.current) return;
      if (status.kind === "admin-lost") {
        access.lost();
        return;
      }
      const after = shownWith(status);
      const notice = write(after, status);
      apply(status, id, notice || otherwise);
      applied?.(after);
      // After apply, whose own update would take a refusal's notice away.
      setRequest(notice ? { kind: "refused", message: notice } : IDLE);
    },
    [access, admin, apply, shownWith, statusRead],
  );

  // settle puts a change's answer on screen. A refusal changes nothing, but
  // it says Foundry is somewhere the card may not show yet, so the page
  // rechecks. No readable answer leaves the page unsure whether the request
  // arrived, so it offers a check instead.
  const settle = useCallback(
    async (of: Change, answer: ChangeAnswer, id: number) => {
      if (id !== latest.current) return;
      if (answer.kind === "refused") {
        // The stop's question goes with a refused stop. If focus was still
        // in it and Stop Foundry is still offered, focus goes back there;
        // if the control went, to the state line, as for any control an
        // answer takes away. Focus the Member moved elsewhere stays put.
        const refocus = (after: Availability | null) => {
          if (of !== "stop" || control(after) !== "stop") return;
          if (!document.activeElement?.closest(".fd-change")) return;
          focusNext.current = "stop";
          hadFocus.current = null;
        };
        await recheck(
          (after, status) => refusalNotice(answer, after, status.kind === "status" ? status.status.agent : undefined),
          refusalSaid(answer),
          refocus,
        );
        return;
      }
      const unsure = answer.kind === "unavailable";
      setRequest(unsure ? { kind: "unsure", of } : IDLE);
      apply(answer, id);
      // The meaning line says the page can't tell whether the request
      // arrived; a screen reader hears the same, not a failed check.
      if (unsure && id === latest.current) say(unsureMessage(of));
    },
    [apply, recheck, say],
  );

  // A start or a stop waits for Check again's answer, so it acts on the
  // state that answer shows.
  const start = useCallback(async () => {
    if (request.kind === "asking" || refreshing) return;
    setOutcome("");
    setRequest({ kind: "asking", of: "start" });
    say("Asking Foundry to start.");
    const id = ++latest.current;
    statusRead.cancel();
    await settle("start", await startServer(), id);
  }, [request, refreshing, settle, say, statusRead]);

  // Stop Foundry asks first; nothing is sent until the question is answered.
  const confirmStop = useCallback(() => {
    if (request.kind === "asking" || refreshing) return;
    setOutcome("");
    focusNext.current = "question";
    setRequest({ kind: "confirming" });
  }, [request, refreshing]);

  const keepRunning = useCallback(() => {
    focusNext.current = "stop";
    setRequest(IDLE);
  }, []);

  const stop = useCallback(async () => {
    if (request.kind === "asking" || refreshing) return;
    setOutcome("");
    setRequest({ kind: "asking", of: "stop" });
    say("Asking Foundry to stop.");
    const id = ++latest.current;
    statusRead.cancel();
    await settle("stop", await stopServer(), id);
  }, [request, refreshing, settle, say, statusRead]);

  // One press puts the idle stop off, with no question: it stops nothing. It
  // takes the request's one slot, so an open stop question goes. An answer
  // that can't say it worked gets one check, and focus stays on the control.
  const keepOn = useCallback(async () => {
    if (request.kind === "asking" || refreshing) return;
    // Focus may be in the stop question this press takes away.
    noteFocus();
    setOutcome("");
    setRequest({ kind: "asking", of: "keep-on" });
    const id = ++latest.current;
    statusRead.cancel();
    const answer = await keepServerOn();
    if (id !== latest.current) return;
    if (answer.kind === "unavailable") {
      await recheck((after) => keepOnFailedMessage(after, Date.now()));
      return;
    }
    const kept = answer.kind === "status" ? keptOnMessage(shownWith(answer), Date.now()) : "";
    setRequest(IDLE);
    apply(answer, id, kept);
  }, [request, refreshing, apply, noteFocus, recheck, shownWith, statusRead]);

  // Retry likewise keeps focus, and says and shows it when access still
  // can't be checked.
  const retryAccess = useCallback(async () => {
    if (view.kind === "access-failed" && view.retrying) return;
    setView({ kind: "access-failed", retrying: true });
    const { answer, shown: landed } = await check();
    if (landed && answer.kind === "access-failed") {
      setView((v) => (v.kind === "access-failed" ? { ...v, retried: true } : v));
      say(STILL_NO_ACCESS);
    }
  }, [view, check, say]);

  const member = view.kind === "checking" ? view.member : view.kind !== "signed-out";
  // The lead says what the page is for, to a Member and to a Visitor about
  // to sign in. A Member who can't use Foundry yet isn't told to open
  // anything; the problem says what's wrong.
  const showLead = view.kind === "checking" || view.kind === "foundry" || view.kind === "signed-out";

  return (
    <div className="page foundry">
      <header className="page-header">
        <div className="page-header-inner">
          <Identity member={member} />
          {member && (
            <nav className="fd-header-nav" aria-label="Account and Cabinets">
              <a className="page-back" href="/vip">
                Back to Cabinets
              </a>
              <SignOut />
            </nav>
          )}
        </div>
      </header>

      <main className="fd-main" aria-busy={view.kind === "checking" ? true : undefined}>
        <h1 className="fd-title">Foundry</h1>
        {showLead && <p className="fd-lead">See whether Foundry is up, then open it to join your game.</p>}

        <noscript>
          <p className="fd-problem-inline">Foundry’s page needs JavaScript to check whether Foundry is up.</p>
        </noscript>

        {view.kind === "signed-out" && (
          <Problem
            titleRef={problemTitle}
            title="Sign in to use Foundry."
            detail="It’s for players Craig has invited. You’ll come back here after signing in."
          >
            <a className="tactile tactile-small" href="/signin?next=/foundry">
              Sign in
            </a>
          </Problem>
        )}

        {view.kind === "denied" && (
          <Problem titleRef={problemTitle} title="You don’t have access to this Cabinet.">
            <DeniedHelp />
          </Problem>
        )}

        {view.kind === "access-failed" && (
          <Problem
            titleRef={problemTitle}
            title="We couldn’t check your access."
            detail="This doesn’t mean your access has changed."
          >
            <button
              className="tactile tactile-small"
              type="button"
              aria-disabled={view.retrying ? true : undefined}
              data-busy={view.retrying || undefined}
              onClick={retryAccess}
            >
              {view.retrying ? "Checking…" : "Retry"}
            </button>
            {view.retried && !view.retrying && <p className="fd-rechecked" aria-hidden="true">{STILL_NO_ACCESS}</p>}
          </Problem>
        )}

        {view.kind === "not-configured" && (
          <Problem
            titleRef={problemTitle}
            title="Foundry isn’t available here yet."
            detail="No Foundry server is set up for this site, so there’s nothing to check or open from this page."
          >
            <a className="tactile tactile-small" href="/vip">
              Back to Cabinets
            </a>
          </Problem>
        )}

        {(view.kind === "checking" || avail) && (
          <Stage
            admin={admin}
            avail={avail}
            link={avail ? picture.link : null}
            now={now}
            refreshing={refreshing}
            outcome={outcome}
            onRefresh={refresh}
            statusRef={statusLine}
            offered={offered}
            request={request}
            onStart={start}
            onConfirmStop={confirmStop}
            onStop={stop}
            onKeep={keepRunning}
            times={times}
            onKeepOn={keepOn}
            stopRef={stopButton}
            questionRef={question}
          />
        )}
        {visit && visit.held?.player !== false && view.kind !== "denied" && view.kind !== "signed-out" && (
          <>
            <GroupParty key={`party-${visit.recapFor ?? ""}`} visit={visit} visible={view.kind === "foundry"} />
            <GroupRecap key={visit.recapFor} visit={visit} visible={view.kind === "foundry"} />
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

function Stage({
  admin,
  avail,
  link,
  now,
  refreshing,
  outcome,
  onRefresh,
  statusRef,
  offered,
  request,
  onStart,
  onConfirmStop,
  onStop,
  onKeep,
  times,
  onKeepOn,
  stopRef,
  questionRef,
}: {
  admin: boolean;
  avail: Availability | null;
  link: string | null;
  now: number;
  refreshing: boolean;
  outcome: string;
  onRefresh: () => void;
  statusRef: React.RefObject<HTMLParagraphElement | null>;
  offered: Control;
  request: Request;
  onStart: () => void;
  onConfirmStop: () => void;
  onStop: () => void;
  onKeep: () => void;
  times: HostTimes | null;
  onKeepOn: () => void;
  stopRef: React.RefObject<HTMLButtonElement | null>;
  questionRef: React.RefObject<HTMLParagraphElement | null>;
}) {
  const d = avail && describe(avail, link !== null, (at) => when(at, now, undefined, undefined, admin), admin);
  // While a request is on its way, Check again waits for its answer.
  const waiting = request.kind === "asking";
  // While a start or stop is on its way, or when one got no answer, the
  // meaning line says so instead; the state's own words stay as the backend
  // last confirmed them. A keep-on says so on its own button.
  const message = !d
    ? ""
    : request.kind === "asking" && request.of !== "keep-on"
      ? askingMessage(request.of)
      : request.kind === "unsure" && avail?.kind !== "confirmed"
        ? unsureMessage(request.of)
        : d.message;
  return (
    <div className="fd-workspace">
      <div className="fd-tabletop">
        <Tabletop scene={d?.scene ?? null} />
      </div>
      <section className="fd-check" aria-labelledby="check-title">
        <h2 id="check-title" className="visually-hidden">
          <span className="tool-step" aria-hidden="true">1</span>
          Check availability
        </h2>
        <div className="fd-status">
          {d ? (
            <>
              <p ref={statusRef} className="fd-state" tabIndex={-1}>
                <StatusMark mark={d.mark} stale={d.stale} />
                <span className="fd-state-words">{d.label}</span>
              </p>
              <p className="fd-when">
                <time dateTime={new Date(d.at).toISOString()}>{d.when}</time>
              </p>
              {d.campaignLine && <p className="fd-campaign">{d.campaignLine}</p>}
              <p className="fd-message">{message}</p>
              {times && <HostLines times={times} request={request} refreshing={refreshing} onKeepOn={onKeepOn} />}
            </>
          ) : (
            <p className="fd-state" role="status">
              <span className="fd-mark fd-mark-checking">
                <Dots />
              </span>
              <span className="fd-state-words">Checking Foundry…</span>
            </p>
          )}
          <div className="fd-actions">
            {d && (offered || request.kind === "refused") && (
              <ChangeControls
                offered={offered}
                question={stopQuestion(avail)}
                request={request}
                refreshing={refreshing}
                onStart={onStart}
                onConfirmStop={onConfirmStop}
                onStop={onStop}
                onKeep={onKeep}
                stopRef={stopRef}
                questionRef={questionRef}
              />
            )}
            {/* Until the first answer, the card's own line says it is checking;
                Check again only waits, and reads as busy once it is pressed. */}
            <button
              className="quiet-button fd-again"
              type="button"
              aria-disabled={!d || refreshing || waiting ? true : undefined}
              data-busy={refreshing || undefined}
              onClick={d && !waiting ? onRefresh : undefined}
            >
              {refreshing ? "Checking…" : "Check again"}
            </button>
          </div>
        </div>
        {outcome && !refreshing && <p className="fd-rechecked" aria-hidden="true">{outcome}</p>}
      </section>
      <Join avail={avail} link={link} />
    </div>
  );
}

const timeLine = (line: HostTime) => (
  <p key={line.text}>
    <time dateTime={new Date(line.at).toISOString()}>{line.text}</time>
  </p>
);

// An admin's facts about the host. The press that puts the idle stop off sits
// beside the line that names it, outside that line's key, so it stays the same
// button, with its focus, when the time changes.
function HostLines({
  times,
  request,
  refreshing,
  onKeepOn,
}: {
  times: HostTimes;
  request: Request;
  refreshing: boolean;
  onKeepOn: () => void;
}) {
  const { connected, onSince, stopsBy, lastRun, stoppedBy } = times;
  const asking = request.kind === "asking" && request.of === "keep-on";
  const held = request.kind === "asking" || refreshing;
  if (!connected && !onSince && !stopsBy && !lastRun) return null;
  return (
    <div className="fd-host-times">
      {connected && <p>{connected}</p>}
      {onSince && timeLine(onSince)}
      {stopsBy && (
        <div className="fd-keep">
          {timeLine(stopsBy)}
          <button
            className="quiet-button fd-keep-button"
            type="button"
            aria-disabled={held || undefined}
            data-busy={asking || undefined}
            onClick={held ? undefined : onKeepOn}
          >
            {asking ? KEEP_ON_ASKING : KEEP_ON}
          </button>
        </div>
      )}
      {lastRun && <p>{lastRun}</p>}
      {stoppedBy && <p>{stoppedBy}</p>}
    </div>
  );
}

// The one change the state allows (.impeccable/surfaces/route-foundry.md, "Start and
// stop"). Start Foundry takes the custard face while Foundry is confirmed
// stopped, when Open Foundry has dropped to its quiet face, so one custard
// control stays the rule. Stop Foundry is quiet and asks before it acts: the
// question and its two answers take the button's place, and a refusal
// stands above the control as a notice, or alone when the check it
// prompted confirmed nothing and no control is offered. Pressing "Nobody is, stop" is the
// Member's confirmation that nobody is playing, which the site sends. While
// Check again asks, the change waits for its answer, but the question can
// still be answered with Keep it running. A keep-on holds Stop Foundry the
// same way, and its press takes an open question away.
function ChangeControls({
  offered,
  question,
  request,
  refreshing,
  onStart,
  onConfirmStop,
  onStop,
  onKeep,
  stopRef,
  questionRef,
}: {
  offered: Control;
  question: string;
  request: Request;
  refreshing: boolean;
  onStart: () => void;
  onConfirmStop: () => void;
  onStop: () => void;
  onKeep: () => void;
  stopRef: React.RefObject<HTMLButtonElement | null>;
  questionRef: React.RefObject<HTMLParagraphElement | null>;
}) {
  const starting = request.kind === "asking" && request.of === "start";
  const stopping = request.kind === "asking" && request.of === "stop";
  const confirming = offered === "stop" && (request.kind === "confirming" || stopping);
  const held = request.kind === "asking" || refreshing;

  return (
    <div className="fd-change">
      {!confirming && request.kind === "refused" && <p className="fd-refused">{request.message}</p>}
      {offered === "start" && (
        <button
          className="tactile fd-start"
          type="button"
          aria-disabled={starting || refreshing ? true : undefined}
          data-busy={starting || undefined}
          onClick={starting || refreshing ? undefined : onStart}
        >
          {starting ? "Starting…" : "Start Foundry"}
        </button>
      )}
      {offered === "stop" && !confirming && (
        <button
          ref={stopRef}
          className="quiet-button fd-stop"
          type="button"
          aria-disabled={held || undefined}
          onClick={held ? undefined : onConfirmStop}
        >
          Stop Foundry
        </button>
      )}
      {confirming && (
        <Confirm
          question={question}
          keep={STOP_KEEP}
          confirm={STOP_CONFIRM}
          waiting="Stopping…"
          pending={stopping}
          held={refreshing && "confirm"}
          onKeep={onKeep}
          onConfirm={onStop}
          questionRef={questionRef}
          confirmRef={stopRef}
        />
      )}
    </div>
  );
}

function Join({ avail, link }: { avail: Availability | null; link: string | null }) {
  const waiting = noGameOpen(avail);
  const primary = avail ? openIsPrimary(avail) : false;
  const note = avail && link ? caveat(avail) : "";
  const canTell = canTellFoundry(avail);
  return (
    <section className="fd-join" aria-labelledby="join-title">
      <h2 id="join-title" className="visually-hidden">
        <span className="tool-step" aria-hidden="true">2</span>
        Join in Foundry
      </h2>

      <div className="fd-open-area">
        {waiting ? (
          <p className="fd-no-link">
            The join link will appear here when a game opens. If you’re expecting one, message&nbsp;Craig.
          </p>
        ) : avail && link ? (
          <>
            <a className={primary ? "tactile fd-open" : "quiet-button fd-open"} href={link}>
              Open Foundry
            </a>
            {note && <p className="fd-caveat">{note}</p>}
            <p className="fd-address">
              {/* The line is seen in parts and read whole, as one piece. The
                  read copy comes first, so the seen line stays one run for a
                  selection. */}
              <span className="visually-hidden fd-address-whole">Opens {address(link)}</span>
              <span aria-hidden="true">
                Opens{" "}
                <span className="fd-host">
                  {segments(address(link)).map((part, i) => (
                    <span key={i} className="fd-seg">
                      {part}
                    </span>
                  ))}
                </span>
              </span>
            </p>
            {canTell && <TellSomeone className="fd-tell" target={{ kind: "foundry", address: link }} pagePath="/foundry" />}
          </>
        ) : avail ? (
          <>
            <p className="fd-no-link">{noLink(avail)}</p>
            {canTell && <TellSomeone className="fd-tell" target={{ kind: "foundry" }} pagePath="/foundry" />}
          </>
        ) : null}
      </div>
      <Steps waiting={waiting} />
    </section>
  );
}

function Steps({ waiting }: { waiting: boolean }) {
  return (
    <div className="fd-instructions">
      <h3 className="fd-steps-title">{waiting ? "When the game opens" : "In Foundry"}</h3>
      <ol className="fd-steps" role="list">
        <li>Choose your name from Foundry’s list of players.</li>
        <li>Enter your password, if you have one.</li>
        <li>Join the game.</li>
      </ol>
      <div className="fd-boundary">
        <p>Your Foundry name and password come from Craig, not from The Lobby.</p>
        {!waiting && (
          <p>
            If Foundry shows its setup screen instead of a list of players, no game is open yet. Message&nbsp;Craig.
          </p>
        )}
      </div>
    </div>
  );
}

// A problem in place of Foundry. Only what went wrong is the alert, so a
// control below it changing its label is never read out as a new alert.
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
      <div className="fd-problem-says" role="alert">
        <p ref={titleRef} className="lobby-problem-title" tabIndex={-1}>
          {title}
        </p>
        {detail && <p>{detail}</p>}
      </div>
      {children}
    </div>
  );
}

function Dots() {
  return (
    <span className="lobby-status-dots" aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}
