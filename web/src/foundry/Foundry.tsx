import { useCallback, useEffect, useRef, useState } from "react";
import { useLatestRead } from "../useLatestRead";
import { cancelPageReads } from "../pageReads";
import { Confirm } from "../Confirm";
import { DeniedHelp } from "../DeniedHelp";
import { SignOut } from "../SignOut";
import { TellSomeone } from "../TellSomeone";
import { ToolFooter } from "../ToolChrome";
import { getStatus, holdsFoundryAdmin, startServer, stopServer } from "./api";
import { Tabletop } from "./art";
import {
  address,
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
  key,
  noGameOpen,
  noLink,
  openIsPrimary,
  pageTitle,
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
  type Picture,
  type Request,
} from "./logic";
import { StatusMark } from "./marks";
import { RecapSections, useRecap } from "./RecapSections";
import { Identity } from "../Identity";

// Foundry (.impeccable/surfaces/route-foundry.md): invited players check whether
// Foundry is up, then open it and finish joining inside Foundry. Check
// availability sits on the left and Join in Foundry on the right, stacked in
// that order on phones. The page arrives with both sections in place and the
// status card checking, with nothing private in it; the status and the join
// link appear only once the site has confirmed the Member's foundry grant.
//
// Foundry Admin (the brief's "Foundry Admin, 2026-11-14") is the same status
// card at /foundry/admin for Members with the foundry-admin grant, and the
// only place that starts or stops Foundry: its card offers Start Foundry
// while it is confirmed stopped and Stop Foundry while its server is
// confirmed on (the brief's "Start and stop" section); a stop is sent only
// after the Member answers its question. The player page offers neither.
//
// The player page also shows a group its recap, after both sections and by a
// request of its own (the brief's "The recap, 2026-12-25").

type View =
  | { kind: "checking" }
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

export const FoundryAdmin = () => <Foundry admin />;

// Foundry Admin's Denied panel offers the player page to a Member who can
// open it.
const PLAYER_PAGE = { grant: "foundry", href: "/foundry", label: "Go to Foundry" };

export function Foundry({ admin = false }: { admin?: boolean }) {
  const [view, setView] = useState<View>({ kind: "checking" });
  const [picture, setPicture] = useState<Picture>(EMPTY);
  const [request, setRequest] = useState<Request>(IDLE);
  // This browser's clock as of the newest answer, or of the moment a
  // confirmed state went stale; nothing reads it before the first answer.
  const [now, setNow] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  // Check again came back with the status already on screen.
  const [outcome, setOutcome] = useState("");
  const [said, setSaid] = useState("");
  // The player page points a Member who holds foundry-admin to Foundry Admin
  // while Foundry is stopped. Learned once; any doubt leaves the link out.
  const [canStart, setCanStart] = useState(false);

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

  const say = useCallback((text: string) => {
    if (!text) return;
    setSaid("");
    requestAnimationFrame(() => setSaid(text));
  }, []);

  // noteFocus remembers what has focus before the card may change shape. If
  // it goes (a control the new state no longer offers, or the whole workspace
  // when access is gone), focus moves to the problem that replaced it, or to
  // the status.
  const noteFocus = useCallback(() => {
    const active = document.activeElement;
    hadFocus.current = active && active !== document.body ? { el: active, seen: inView(active) } : null;
  }, []);

  // apply puts an answer on screen. Only the newest call may: an older answer
  // arriving late must not undo a newer one. `lead` is said before whatever
  // the answer changed, in one announcement, so neither cuts the other off;
  // it is said even when the answer is about access.
  const apply = useCallback(
    (answer: Answer, id: number, lead = "") => {
      if (id !== latest.current) return;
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
    [admin, noteFocus, say],
  );

  // check also says whether its answer is the one on screen, as a newer call
  // may have overtaken it.
  const statusRead = useLatestRead();
  const check = useCallback(async () => {
    const id = ++latest.current;
    const answer = await getStatus(admin, statusRead.start());
    apply(answer, id);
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

  // First load.
  useEffect(() => {
    void check();
  }, [check]);

  const { recap, requests } = useRecap(!admin);

  useEffect(() => {
    if (admin) return;
    const request = new AbortController();
    void holdsFoundryAdmin(request.signal).then((yes) => {
      if (!request.signal.aborted) setCanStart(yes);
    });
    return () => request.abort();
  }, [admin]);

  const avail = view.kind === "foundry" ? availability(picture, now) : null;
  const delay = avail ? pollDelay(avail) : 0;
  const hasLink = picture.link !== null;
  // The change the status card offers for what is on screen, if any. Only
  // Foundry Admin offers one.
  const offered = admin ? control(avail) : null;
  // Where a player who may start Foundry can do it, while it is stopped.
  const startElsewhere = canStart && avail?.kind === "confirmed" && avail.reading.state === "stopped";

  // Keep asking while the page is visible: often while Foundry is on its way
  // up or down, about once a minute otherwise. A hidden page stops asking and
  // checks again as soon as it is shown. Asking pauses while Check again, a
  // start or a stop is on its way, so its own answer is the one that lands.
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
      void check();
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

  useEffect(() => () => window.clearTimeout(grace.current), []);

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
  // waits while a start or stop is on its way, as the page's own rechecks
  // do, so the change's answer is the one that lands.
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

  // settle puts a change's answer on screen. A refusal changes nothing, but
  // it says Foundry is somewhere the card may not show yet, so the page
  // checks at once, still asking, so nothing else is sent or checked until
  // that answer lands. The notice is written from what the check shows and
  // said with it. No readable answer leaves the page unsure whether the
  // request arrived, so it offers a check instead.
  const settle = useCallback(
    async (of: Change, answer: ChangeAnswer, id: number) => {
      if (answer.kind === "refused") {
        const checkId = ++latest.current;
        const status = await getStatus(admin, statusRead.start());
        const reason = refusalSaid(answer);
        // The stop's question goes with a refused stop. If focus was still
        // in it and Stop Foundry is still offered, focus goes back there;
        // if the control went, to the state line, as for any control an
        // answer takes away. Focus the Member moved elsewhere stays put.
        const refocus = (after: Availability | null) => {
          if (of !== "stop" || control(after) !== "stop") return;
          if (!document.activeElement?.closest(".fd-confirm")) return;
          focusNext.current = "stop";
          hadFocus.current = null;
        };
        if (checkId !== latest.current) {
          noteFocus();
          refocus(shown.current);
          setRequest({ kind: "refused", message: reason });
          say(reason);
          return;
        }
        const at = Date.now();
        const next = take(current.current, status, at, admin);
        const after = next && availability(next, at);
        const notice = refusalNotice(answer, after, status.kind === "status" ? status.status.agent : undefined);
        apply(status, checkId, notice || reason);
        refocus(after);
        // After apply, whose own update would take a refusal's notice away.
        setRequest(notice ? { kind: "refused", message: notice } : IDLE);
        return;
      }
      const unsure = answer.kind === "unavailable";
      setRequest(unsure ? { kind: "unsure", of } : IDLE);
      apply(answer, id);
      // The meaning line says the page can't tell whether the request
      // arrived; a screen reader hears the same, not a failed check.
      if (unsure && id === latest.current) say(unsureMessage(of));
    },
    [admin, apply, noteFocus, say, statusRead],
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
    if (refreshing) return;
    setOutcome("");
    focusNext.current = "question";
    setRequest({ kind: "confirming" });
  }, [refreshing]);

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

  // Sign out is there from the start, so the header doesn't shift when the
  // first answer lands; only a signed-out answer takes it away.
  const member = view.kind !== "signed-out";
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
            <nav className="fd-header-nav" aria-label="Account and Tools">
              <a className="page-back" href="/">
                Back to Tools
              </a>
              <SignOut />
            </nav>
          )}
        </div>
      </header>

      <main className={admin ? "fd-main fd-admin" : "fd-main"} aria-busy={view.kind === "checking" ? true : undefined}>
        <h1 className="fd-title">{admin ? "Foundry Admin" : "Foundry"}</h1>
        {showLead && (
          <p className="fd-lead">
            {admin
              ? "Start Foundry before a game and stop it when everyone is done."
              : "See whether Foundry is up, then open it to join your game."}
          </p>
        )}

        <noscript>
          <p className="fd-problem-inline">
            {admin
              ? "Foundry Admin needs JavaScript to check whether Foundry is up and to start or stop it."
              : "Foundry’s page needs JavaScript to check whether Foundry is up."}
          </p>
        </noscript>

        {view.kind === "signed-out" && (
          <Problem
            titleRef={problemTitle}
            title={admin ? "Sign in to use Foundry Admin." : "Sign in to use Foundry."}
            detail={
              admin
                ? "You’ll come back here after signing in."
                : "It’s for players Craig has invited. You’ll come back here after signing in."
            }
          >
            <a className="tactile tactile-small" href={admin ? "/signin?next=/foundry/admin" : "/signin?next=/foundry"}>
              Sign in
            </a>
          </Problem>
        )}

        {view.kind === "denied" && (
          <Problem titleRef={problemTitle} title="You don’t have access to this Tool.">
            <DeniedHelp instead={admin ? PLAYER_PAGE : undefined} />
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
            <a className="tactile tactile-small" href="/">
              Back to Tools
            </a>
          </Problem>
        )}

        {(view.kind === "checking" || avail) && (
          <>
            <div className="fd-workspace">
              <CheckAvailability
                admin={admin}
                avail={avail}
                hasLink={hasLink}
                now={now}
                refreshing={refreshing}
                outcome={outcome}
                onRefresh={refresh}
                statusRef={statusLine}
                offered={offered}
                startElsewhere={startElsewhere}
                request={request}
                onStart={start}
                onConfirmStop={confirmStop}
                onStop={stop}
                onKeep={keepRunning}
                stopRef={stopButton}
                questionRef={question}
              />
              {admin ? <Players waiting={noGameOpen(avail)} /> : <Join avail={avail} link={avail ? picture.link : null} />}
            </div>
            <RecapSections recap={recap} requests={requests} />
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

// Check availability: the state in large letters beside its mark, when it
// was checked, what it means, the one change that fits the state, and Check
// again. It keeps its place whatever the state, and until the first answer
// it says it is checking, with room kept for what the answer brings. On the
// player page, a Member who may start Foundry finds a link to Foundry Admin
// under the meaning line while it is stopped.
function CheckAvailability({
  admin,
  avail,
  hasLink,
  now,
  refreshing,
  outcome,
  onRefresh,
  statusRef,
  offered,
  startElsewhere,
  request,
  onStart,
  onConfirmStop,
  onStop,
  onKeep,
  stopRef,
  questionRef,
}: {
  admin: boolean;
  avail: Availability | null;
  hasLink: boolean;
  now: number;
  refreshing: boolean;
  outcome: string;
  onRefresh: () => void;
  statusRef: React.RefObject<HTMLParagraphElement | null>;
  offered: Control;
  startElsewhere: boolean;
  request: Request;
  onStart: () => void;
  onConfirmStop: () => void;
  onStop: () => void;
  onKeep: () => void;
  stopRef: React.RefObject<HTMLButtonElement | null>;
  questionRef: React.RefObject<HTMLParagraphElement | null>;
}) {
  // Foundry Admin's clock shows seconds, so checks a few seconds apart read apart.
  const d = avail && describe(avail, hasLink, (at) => when(at, now, undefined, undefined, admin), admin);
  // While a start or stop is on its way, Check again waits for its answer.
  const waiting = request.kind === "asking";
  // While a change is on its way, or when one got no answer, the meaning
  // line says so instead; the state's own words stay as the backend last
  // confirmed them.
  const message = !d
    ? ""
    : request.kind === "asking"
      ? askingMessage(request.of)
      : request.kind === "unsure" && avail?.kind !== "confirmed"
        ? unsureMessage(request.of)
        : d.message;
  return (
    <section className="fd-check" aria-labelledby="check-title">
      <h2 id="check-title" className="fd-section-title">
        {!admin && (
          <span className="tool-step" aria-hidden="true">
            1
          </span>
        )}
        {admin ? "Start and stop" : "Check availability"}
      </h2>
      <div className="fd-card">
        <div className="fd-tabletop">
          <Tabletop lit={d?.lit ?? false} />
        </div>
        {d ? (
          <>
            <p ref={statusRef} className="fd-state" tabIndex={-1}>
              <StatusMark mark={d.mark} stale={d.stale} />
              <span className="fd-state-words">{d.label}</span>
            </p>
            <p className="fd-when">
              <time dateTime={new Date(d.at).toISOString()}>{d.when}</time>
            </p>
            <p className="fd-message">{message}</p>
            {admin && avail && <HostTimes avail={avail} now={now} />}
            {startElsewhere && (
              <a className="fd-admin-link" href="/foundry/admin">
                Start it in Foundry Admin
              </a>
            )}
          </>
        ) : (
          <>
            <p className="fd-state fd-state-checking" role="status">
              <span className="fd-mark fd-mark-checking">
                <Dots />
              </span>
              <span className="fd-state-words">Checking Foundry…</span>
            </p>
            <div className={admin ? "fd-answer-pending fd-answer-pending-admin" : "fd-answer-pending"} />
          </>
        )}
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
        {outcome && !refreshing && <p className="fd-rechecked" aria-hidden="true">{outcome}</p>}
      </div>
    </section>
  );
}

// On Foundry Admin, when the host came on and when it will stop by itself.
// The page's clock moves only with an answer, so the stop's time passing on
// screen takes its line away here.
function HostTimes({ avail, now }: { avail: Availability; now: number }) {
  const [passed, setPassed] = useState(0);
  const { onSince, stopsBy } = hostTimes(avail, Math.max(now, passed));
  const due = stopsBy?.at;
  useEffect(() => {
    if (due === undefined) return;
    const t = window.setTimeout(() => setPassed(Date.now()), due - Date.now() + 1);
    return () => window.clearTimeout(t);
  }, [due]);
  if (!onSince && !stopsBy) return null;
  return (
    <div className="fd-host-times">
      {[onSince, stopsBy].map(
        (line) =>
          line && (
            <p key={line.text}>
              <time dateTime={new Date(line.at).toISOString()}>{line.text}</time>
            </p>
          ),
      )}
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
// still be answered with Keep it running.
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
          aria-disabled={refreshing || undefined}
          onClick={refreshing ? undefined : onConfirmStop}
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

// Join in Foundry: the way in, which a failed check never takes away, and
// what happens next inside Foundry. Choosing it never touches the server.
// Until the first answer, Open Foundry's place is kept empty.
function Join({ avail, link }: { avail: Availability | null; link: string | null }) {
  const waiting = noGameOpen(avail);
  const primary = avail ? openIsPrimary(avail) : false;
  const note = avail && link ? caveat(avail) : "";
  const canTell = canTellFoundry(avail);
  return (
    <section className="fd-join" aria-labelledby="join-title">
      <h2 id="join-title" className="fd-section-title">
        <span className="tool-step" aria-hidden="true">2</span>
        Join in Foundry
      </h2>

      {!avail ? (
        <div className="fd-open-area fd-open-pending" />
      ) : waiting ? (
        <p className="fd-no-link">
          The join link will appear here when a game opens. If you’re expecting one, message&nbsp;Craig.
        </p>
      ) : link ? (
        <div className="fd-open-area">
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
        </div>
      ) : (
        <>
          <p className="fd-no-link">{noLink(avail)}</p>
          {canTell && <TellSomeone className="fd-tell" target={{ kind: "foundry" }} pagePath="/foundry" />}
        </>
      )}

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
    </section>
  );
}

// Foundry Admin's second section: where players go, as one quiet line.
// Joining stays on the player page, so the two pages never offer the same
// thing.
function Players({ waiting }: { waiting: boolean }) {
  return (
    <section className="fd-players" aria-labelledby="players-title">
      <h2 id="players-title" className="fd-section-title">
        For players
      </h2>
      <p>
        Players see this status on <a href="/foundry">Foundry’s page</a>
        {waiting ? " and can check again there." : " and open Foundry from there."} They can’t start or stop it.
      </p>
    </section>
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
