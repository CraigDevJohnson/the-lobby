import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
} from "react";
import { useLatestRead } from "../useLatestRead";
import { cancelPageReads } from "../pageReads";
import { Confirm } from "../Confirm";
import { DeniedHelp } from "../DeniedHelp";
import { SignOut } from "../SignOut";
import { ToolFooter } from "../ToolChrome";
import { BACK_TO_ADMIN } from "./adminNav";
import { getStatus, startWorld, stopWorld, type Problem, type StatusAnswer, type WorldAnswer } from "./api";
import { StatusGlyph } from "./art";
import { Settle, useRise } from "./BoardMotion";
import { GoalsSection } from "./GoalsSection";
import { NotesSection } from "./NotesSection";
import { DeviceTabs, JoinSteps, useDevice, WorldValues, type Device } from "./Join";
import {
  allUnconfirmed,
  announcements,
  ANSWERED,
  canStart,
  canStop,
  cardId,
  describe,
  hasDetails,
  lead,
  pageTitle,
  pollDelay,
  RECHECKED,
  RECHECKED_ALL,
  refusalMessage,
  SLOW_START,
  SLOW_START_MS,
  STILL_NO_ACCESS,
  STILL_UNAVAILABLE,
  unconfirmed,
  UNNAMED,
  worldKey,
  type Description,
  type Refusal,
  type World,
} from "./logic";
import { variants, type Variant } from "./plot";
import { WorldPlot } from "./WorldPlot";
import { Identity } from "../Identity";

// The Minecraft Launcher (.impeccable/surfaces/route-minecraft.md, "The board", in
// the block motif of DESIGN.md): which worlds are up, start the one I want,
// how do I connect on my device. Each world runs on its own server and gets
// its own column in the board, holding its plot (the small drawn place that
// is that world's own), its state, its Start or Stop and its
// address for the device chosen across the board's top; the joining steps
// below are shared. The page arrives as a checking state with nothing
// private in it; the worlds, their status and addresses appear only once
// the site has confirmed the Member's minecraft grant.

// "unavailable" is a status check that got no answer before the page had any
// world to show, so there is nothing to show as unconfirmed either.
type View =
  | { kind: "checking" }
  | { kind: "signed-out" }
  | { kind: "denied" }
  | { kind: Retryable; retrying: boolean; retried?: boolean }
  | { kind: "not-configured" }
  | { kind: "worlds"; worlds: World[] };

// The problems a Member can ask about again from the page, and what it says.
type Retryable = "access-failed" | "unavailable";
const RETRYABLE: Record<Retryable, { title: string; detail: string; retry: string; still: string }> = {
  "access-failed": {
    title: "We couldn’t check your access.",
    detail: "This doesn’t mean your access has changed.",
    retry: "Retry",
    still: STILL_NO_ACCESS,
  },
  unavailable: {
    title: "We can’t confirm the server status.",
    detail: "The Minecraft server didn’t answer, so there’s nothing to start or join here yet. This page keeps checking.",
    retry: "Check again",
    still: STILL_UNAVAILABLE,
  },
};

// What the page is doing about a world's Start or Stop, apart from what the
// world says. "confirming": Stop was pressed and the card is asking whether
// they mean it; nothing has been sent. "asking": the request is on its way.
// "refused": the backend would not stop it, for the reason given, and
// nothing changed. "unsure": the request may or may not have reached the
// server, so the card offers a status check, never the same request again.
type Action = "start" | "stop";
type Request =
  | { kind: "idle" }
  | { kind: "confirming" }
  | { kind: "asking"; of: Action }
  | { kind: "refused"; message: string }
  | { kind: "unsure"; of: Action };

const IDLE: Request = { kind: "idle" };

// The key of the board's own Check status again, which no world's id can be.
const BOARD = "*";

// Focus moves the page makes don't scroll it, unless the control the Member
// was using went while they looked at it and its replacement is out of view.
const focusHere = (el: HTMLElement | null | undefined, scroll = false) => el?.focus({ preventScroll: !scroll });

const inView = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.bottom > 0 && r.top < window.innerHeight;
};

// A ready world's name in the lead goes to its card: the card's top comes
// into view and focus lands on its state, so what follows in the card (Copy
// address) is next.
function toCard(e: MouseEvent<HTMLAnchorElement>) {
  const card = document.getElementById(e.currentTarget.hash.slice(1));
  const line = card?.querySelector<HTMLElement>(".mc-state");
  if (!card || !line) return;
  e.preventDefault();
  card.scrollIntoView({ block: "start" });
  focusHere(line);
}

// The world a page element belongs to, read from its card.
const cardOf = (el: Element | null) => el?.closest("[data-world]")?.getAttribute("data-world") ?? null;

// A world's name in the page's sentences, or none for the one server of a
// backend that lists no worlds, which the page calls "the server".
const named = (w: World) => (w.id ? w.name : undefined);

export function Launcher() {
  const [view, setView] = useState<View>({ kind: "checking" });
  // Each world's request, by its key; a world not listed is idle.
  const [requests, setRequests] = useState<Record<string, Request>>({});
  // The card whose Check status again is on its way, and the card where it
  // came back with the same unconfirmed answer.
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const [rechecked, setRechecked] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  // The host waves once each time a world becomes ready while the page is
  // open, never on arrival at a world that was already ready.
  const [waves, setWaves] = useState(0);
  // Goes up with every status answer the page shows. A plot whose world is on
  // its way up or down answers each one with a beat, so the only thing that
  // moves while a world starts is the page hearing back.
  const [beats, setBeats] = useState(0);
  // The device choice, shared by the tabs, each world's values and the steps.
  const { device, choose } = useDevice();

  const current = useRef<World[] | null>(null);
  const pending = useRef(requests);
  pending.current = requests;
  // Every call gets the next number. A status check covers every world; a
  // start or stop covers one. An answer is shown only if no newer call has
  // covered its world since, so an older answer arriving late never undoes
  // a newer one.
  const seq = useRef(0);
  const lastCheck = useRef(0);
  const lastFor = useRef<Record<string, number>>({});
  // Starts and stops on their way. A status check waits for them, so it
  // never reads a world from before its request and replaces the answer.
  const sending = useRef(new Set<Promise<unknown>>());
  const send = useCallback(<T,>(request: Promise<T>) => {
    sending.current.add(request);
    void request.finally(() => sending.current.delete(request));
    return request;
  }, []);

  const statusLines = useRef(new Map<string, HTMLParagraphElement>());
  const stopButtons = useRef(new Map<string, HTMLButtonElement>());
  const questions = useRef(new Map<string, HTMLParagraphElement>());
  const problemTitle = useRef<HTMLParagraphElement>(null);
  // The page is showing that the first status check got no answer.
  const noAnswer = useRef(false);
  // What had focus as an answer was applied, whether it was in view, and
  // which card it was in.
  const hadFocus = useRef<{ el: Element; seen: boolean; key: string | null } | null>(null);
  // Where focus goes when a card's Stop control changes shape, if anywhere.
  const focusNext = useRef<{ key: string; to: "question" | "stop" } | null>(null);

  const say = useCallback((text: string) => {
    if (!text) return;
    setSaid("");
    requestAnimationFrame(() => setSaid(text));
  }, []);

  const setRequest = useCallback((key: string, r: Request) => setRequests((all) => ({ ...all, [key]: r })), []);

  // If what has focus is about to go (Start, Stop, anything in a stop
  // question, or the whole page of worlds when access is gone), focus moves
  // to the state it changed, or to the problem that replaced it, rather than
  // falling to the page.
  const rememberFocus = useCallback((key: string | null) => {
    const active = document.activeElement;
    hadFocus.current =
      active && active !== document.body ? { el: active, seen: inView(active), key: cardOf(active) ?? key } : null;
  }, []);

  // Signed out, no access, no server, or no status before any world was
  // shown: nothing private stays on screen, and no answer still on its way
  // can put it back.
  const showProblem = useCallback((answer: Problem) => {
    if (answer.kind === "signed-out" || answer.kind === "denied") cancelPageReads();
    const id = ++seq.current;
    lastCheck.current = id;
    for (const key of Object.keys(lastFor.current)) lastFor.current[key] = id;
    current.current = null;
    noAnswer.current = answer.kind === "unavailable";
    setView(
      answer.kind === "access-failed" || answer.kind === "unavailable"
        ? { kind: answer.kind, retrying: false }
        : { kind: answer.kind },
    );
  }, []);

  const lostAccess = useCallback((kind: "signed-out" | "denied") => {
    rememberFocus(null);
    showProblem({ kind });
  }, [rememberFocus, showProblem]);

  // show puts worlds on screen. A refusal was true when it was given; a
  // later answer about its world is newer, so it goes, and a stop question
  // goes with a world that is no longer ready.
  const show = useCallback(
    (worlds: World[], changed: (key: string) => boolean) => {
      const before = current.current;
      current.current = worlds;
      setView({ kind: "worlds", worlds });
      setBeats((n) => n + 1);
      setRequests((all) => {
        let next = all;
        for (const w of worlds) {
          const key = worldKey(w);
          const r = all[key];
          if (!r || !changed(key)) continue;
          if (r.kind === "refused" || (r.kind === "confirming" && !canStop(w.state))) next = { ...next, [key]: IDLE };
        }
        return next;
      });
      const was = (w: World) => before?.find((b) => worldKey(b) === worldKey(w))?.state;
      if (worlds.some((w) => changed(worldKey(w)) && was(w) && was(w) !== "ready" && w.state === "ready"))
        setWaves((n) => n + 1);
      // Worlds that take the place of "no answer" are always said, even
      // when each is merely stopped, which a first arrival leaves unsaid.
      const answered = noAnswer.current;
      noAnswer.current = false;
      say(
        announcements(
          worlds.filter((w) => changed(worldKey(w))).map((w) => ({ before: was(w), after: w, world: named(w) })),
        ) || (answered ? ANSWERED : ""),
      );
    },
    [say],
  );

  // applyCheck shows a status check's answer: every world, except one that
  // a start or stop has covered since the check was sent. It says whether
  // the answer was shown, as a newer call may have overtaken it.
  const applyCheck = useCallback(
    (answer: StatusAnswer, id: number) => {
      if (id !== lastCheck.current) return false;
      rememberFocus(null);
      setRechecked(null);
      const before = current.current;
      let fresh: World[];
      if (answer.kind === "worlds") fresh = answer.worlds;
      else if (answer.kind === "unavailable" && before) fresh = allUnconfirmed(before);
      else {
        showProblem(answer);
        return true;
      }
      const newer = (key: string) => (lastFor.current[key] ?? 0) > id;
      const worlds = fresh.map((w) => (newer(worldKey(w)) && before?.find((b) => worldKey(b) === worldKey(w))) || w);
      show(worlds, (key) => !newer(key));
      return true;
    },
    [show, rememberFocus, showProblem],
  );

  // applyWorld shows a start's or stop's answer in the card of the world it
  // was sent for, unless a newer call has covered that world.
  const applyWorld = useCallback(
    (key: string, answer: Exclude<WorldAnswer, { kind: "refused" }>, id: number) => {
      if (lastFor.current[key] !== id || lastCheck.current > id) return;
      rememberFocus(key);
      setRechecked(null);
      if (answer.kind !== "status" && answer.kind !== "unavailable") return showProblem(answer);
      const before = current.current ?? [];
      const prev = before.find((w) => worldKey(w) === key) ?? null;
      const status = answer.kind === "status" ? answer.status : prev && unconfirmed(prev);
      // No answer about a world the page no longer shows: nothing to show.
      if (!status) return;
      // The answer is that one world's status. It keeps the world's id, and
      // its name when the answer gives none.
      const world: World = {
        ...status,
        name: status.name === UNNAMED && prev ? prev.name : status.name,
        ...(key ? { id: key } : {}),
      };
      const worlds = prev ? before.map((w) => (worldKey(w) === key ? world : w)) : [...before, world];
      show(worlds, (k) => k === key);
    },
    [show, rememberFocus, showProblem],
  );

  // check also says whether its answer was shown. It is sent once no start
  // or stop is on its way.
  const statusRead = useLatestRead();
  const check = useCallback(async () => {
    while (sending.current.size) await Promise.allSettled(sending.current);
    const id = ++seq.current;
    lastCheck.current = id;
    const answer = await getStatus(statusRead.start());
    return { answer, shown: applyCheck(answer, id) };
  }, [applyCheck, statusRead]);

  // First load.
  useEffect(() => {
    void check();
  }, [check]);

  const worlds = view.kind === "worlds" ? view.worlds : null;
  // A backend that lists no worlds has one server, which the page calls
  // "the server" and whose values it labels as the server's.
  const listsWorlds = !!worlds?.some((w) => w.id);
  // When no world is confirmed, one Check status again serves the board,
  // rather than the same button in every column.
  const checkBoard = !!worlds && worlds.length > 1 && worlds.every((w) => w.state === "unknown");
  // Side by side, the worlds stand in rows of up to three, evened out: four
  // make two rows of two. The last world spans what its row has left.
  const count = worlds?.length ?? 0;
  const columns = Math.ceil(count / Math.ceil(count / 3)) || 1;
  const columnsLeft = columns - ((count - 1) % columns);
  // A world the page has no drawing for is told apart by its flag, which
  // comes from its id and from the worlds listed before it.
  const ids = worlds?.map((w) => w.id ?? "").join(" ") ?? "";
  const flags = useMemo(() => variants(ids ? ids.split(" ") : []), [ids]);

  // Keep asking while the page is visible: often while any world is on its
  // way somewhere, rarely otherwise. A hidden page stops asking and checks
  // again when it is shown. Polling never moves focus or the device choice.
  // It pauses while a Start, Stop or Check status again is on its way: a
  // check that crossed the request would be the newer call and replace the
  // request's own answer, perhaps with the state from before it. With no
  // status at all yet it keeps asking too, rarely, and pauses for Check
  // again. Each answer is a new view, so the next check counts from it.
  const busy =
    Object.values(requests).some((r) => r.kind === "asking") ||
    refreshing !== null ||
    (view.kind === "unavailable" && view.retrying);
  useEffect(() => {
    if ((view.kind !== "worlds" && view.kind !== "unavailable") || busy) return;
    const delay = pollDelay(view.kind === "worlds" ? view.worlds : []);
    let timer = 0;
    const schedule = () => {
      window.clearTimeout(timer);
      if (document.visibilityState === "visible") timer = window.setTimeout(() => void check(), delay);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
      else window.clearTimeout(timer);
    };
    schedule();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [view, busy, check]);

  useEffect(() => {
    const had = hadFocus.current;
    hadFocus.current = null;
    if (!had || had.el.isConnected) return;
    const line = (had.key !== null && statusLines.current.get(had.key)) || statusLines.current.values().next().value;
    focusHere(line ?? problemTitle.current, had.seen);
  });

  // Opening a stop question puts focus on it; leaving it without a stop puts
  // focus back on that world's Stop.
  useEffect(() => {
    const next = focusNext.current;
    focusNext.current = null;
    if (next) focusHere((next.to === "question" ? questions : stopButtons).current.get(next.key));
  });

  // The tab's title leads with the state, for a Member waiting in another tab.
  useEffect(() => {
    document.title = pageTitle(worlds);
  }, [worlds]);

  // A world the backend no longer has: the page says so and reads the list
  // again, which takes its card away.
  const gone = useCallback(
    (key: string, refusal: Refusal) => {
      setRequest(key, IDLE);
      say(refusalMessage(refusal));
      void check();
    },
    [setRequest, say, check],
  );

  const start = useCallback(
    async (w: World) => {
      const key = worldKey(w);
      if (pending.current[key]?.kind === "asking") return;
      setRequest(key, { kind: "asking", of: "start" });
      say(w.id ? `Asking ${w.name} to start.` : "Asking the server to start.");
      const id = ++seq.current;
      lastFor.current[key] = id;
      const answer = await send(startWorld(w.id));
      if (answer.kind === "refused") return gone(key, answer);
      // The start may have reached the server even though no answer came back.
      setRequest(key, answer.kind === "unavailable" ? { kind: "unsure", of: "start" } : IDLE);
      applyWorld(key, answer, id);
    },
    [setRequest, say, gone, applyWorld, send],
  );

  // Stop asks first; nothing is sent until the question's Stop is pressed.
  const confirmStop = useCallback(
    (key: string) => {
      focusNext.current = { key, to: "question" };
      setRequest(key, { kind: "confirming" });
    },
    [setRequest],
  );

  const keepPlaying = useCallback(
    (key: string) => {
      focusNext.current = { key, to: "stop" };
      setRequest(key, IDLE);
    },
    [setRequest],
  );

  const stop = useCallback(
    async (w: World) => {
      const key = worldKey(w);
      if (pending.current[key]?.kind === "asking") return;
      setRequest(key, { kind: "asking", of: "stop" });
      say(w.id ? `Asking ${w.name} to stop.` : "Asking the server to stop.");
      const id = ++seq.current;
      lastFor.current[key] = id;
      const answer = await send(stopWorld(w.id));
      if (answer.kind === "refused") {
        if (answer.code === "unknown_world") return gone(key, answer);
        if (w.idleStopAt !== undefined) {
          applyWorld(key, { kind: "status", status: { ...w, idleStopAt: undefined } }, id);
        }
        const message = refusalMessage(answer, named(w));
        focusNext.current = { key, to: "stop" };
        setRequest(key, { kind: "refused", message });
        say(message);
        return;
      }
      // The stop may have reached the server even though no answer came back.
      setRequest(key, answer.kind === "unavailable" ? { kind: "unsure", of: "stop" } : IDLE);
      applyWorld(key, answer, id);
    },
    [setRequest, say, gone, applyWorld, send],
  );

  // Check status again stays where it is while it asks, so focus stays on it,
  // and an answer that changed nothing is still said and shown in its card.
  const refresh = useCallback(
    async (key: string) => {
      if (refreshing !== null) return;
      setRefreshing(key);
      // What the check is about: its card's world, or every world for the
      // board's.
      const state = () =>
        (current.current ?? [])
          .filter((w) => key === BOARD || worldKey(w) === key)
          .map((w) => w.state)
          .join(" ");
      const before = state();
      const { answer, shown } = await check();
      setRefreshing(null);
      // An answer that was overtaken says nothing about what is on screen.
      if (!shown) return;
      // Confirmed again: no card is left unsure of its last request.
      if (answer.kind === "worlds")
        setRequests((all) =>
          Object.fromEntries(Object.entries(all).map(([k, r]) => [k, r.kind === "unsure" ? IDLE : r])),
        );
      if ((answer.kind === "worlds" || answer.kind === "unavailable") && state() === before) {
        // A card's check that left no world confirmed is the board's now.
        const now = current.current ?? [];
        const board = key === BOARD || (now.length > 1 && now.every((w) => w.state === "unknown"));
        setRechecked(board ? BOARD : key);
        say(board ? RECHECKED_ALL : RECHECKED);
      }
    },
    [refreshing, check, say],
  );

  // Retry and Check again likewise keep focus, and say and show it when the
  // problem is still there.
  const retry = useCallback(async () => {
    if ((view.kind !== "access-failed" && view.kind !== "unavailable") || view.retrying) return;
    const { kind } = view;
    setView({ kind, retrying: true });
    const { answer, shown } = await check();
    if (shown && answer.kind === kind) {
      setView((v) => (v.kind === kind ? { ...v, retried: true } : v));
      say(RETRYABLE[kind].still);
    }
  }, [view, check, say]);

  // Sign out is there from the start, so the header doesn't shift when the
  // first answer lands; only a signed-out answer takes it away.
  const member = view.kind !== "signed-out";
  // The lead says what to do now. Until access is confirmed it only says
  // what the page is for, and a Member who can't use the Launcher sees the
  // problem in its place.
  const showLead = view.kind === "checking" || view.kind === "signed-out" || view.kind === "worlds";

  return (
    <div className="page minecraft">
      <header className="page-header">
        <div className="page-header-inner">
          <Identity member={member} />
          {view.kind !== "signed-out" && (
            <nav className="mc-header-nav" aria-label="Account and Tools">
              <a className="page-back" href="/">
                Back to Tools
              </a>
              {member && <SignOut />}
            </nav>
          )}
        </div>
      </header>

      <main className="mc-main" aria-busy={view.kind === "checking" ? true : undefined}>
        <h1 className="mc-title">Minecraft Launcher</h1>
        {/* The lead settles to its new height when its words change how it
            wraps, so the board under it never jumps a line. It is a new
            paragraph once the worlds are in, so nothing moves as they arrive. */}
        {showLead && (
          <Settle key={worlds ? "worlds" : "arriving"} as="p" className="mc-lead" box>
            {lead(worlds).map((part) =>
              typeof part === "string" ? (
                part
              ) : (
                <a key={part.href} href={part.href} onClick={toCard}>
                  {part.world}
                </a>
              ),
            )}
            {worlds &&
              (listsWorlds ? " Empty worlds turn themselves off after a while." : " An empty server turns itself off after a while.")}
          </Settle>
        )}

        <noscript>
          <p className="mc-problem-inline">The Minecraft Launcher needs JavaScript to check the server and start it.</p>
        </noscript>

        {view.kind === "checking" && (
          <p className="lobby-status mc-checking" role="status">
            <Dots />
            Checking your access…
          </p>
        )}

        {view.kind === "signed-out" && (
          <ProblemPanel
            titleRef={problemTitle}
            title="Sign in to use the Minecraft Launcher."
            detail="It’s for Members Craig has invited. You’ll come back here after signing in."
          >
            <a className="tactile tactile-small" href="/signin?next=/minecraft">
              Sign in
            </a>
          </ProblemPanel>
        )}

        {view.kind === "denied" && (
          <ProblemPanel titleRef={problemTitle} title="You don’t have access to this Tool.">
            <DeniedHelp instead={BACK_TO_ADMIN} />
          </ProblemPanel>
        )}

        {(view.kind === "access-failed" || view.kind === "unavailable") && (
          <ProblemPanel titleRef={problemTitle} title={RETRYABLE[view.kind].title} detail={RETRYABLE[view.kind].detail}>
            <button
              className="tactile tactile-small"
              type="button"
              aria-disabled={view.retrying ? true : undefined}
              data-busy={view.retrying || undefined}
              onClick={retry}
            >
              {view.retrying ? "Checking…" : RETRYABLE[view.kind].retry}
            </button>
            {view.retried && !view.retrying && <p className="mc-rechecked" aria-hidden="true">{RETRYABLE[view.kind].still}</p>}
          </ProblemPanel>
        )}

        {view.kind === "not-configured" && (
          <ProblemPanel
            titleRef={problemTitle}
            title="The Minecraft server isn’t available here yet."
            detail="No server is set up for the Launcher, so there’s nothing to start or join from this page."
          >
            <a className="tactile tactile-small" href="/">
              Back to Tools
            </a>
          </ProblemPanel>
        )}

        {worlds && (
          <div className="mc-workspace">
            {/* The board: the device choice across its navy top bar, then a
                column per world, each with its state, its one action and its
                address, lined up with its neighbours'. Its rows settle when a
                world's state, a Stop question or the device changes what they
                hold: the board's own rows where the worlds stand side by
                side, each world's where they stack. */}
            <div className="mc-board">
              <div className="mc-board-bar">
                <DeviceTabs device={device} choose={choose} />
              </div>
              {checkBoard && (
                <div className="mc-board-check">
                  <button
                    className="quiet-button mc-refresh"
                    type="button"
                    aria-disabled={refreshing !== null ? true : undefined}
                    data-busy={refreshing !== null || undefined}
                    onClick={refreshing !== null ? undefined : () => void refresh(BOARD)}
                  >
                    {refreshing !== null ? "Checking status…" : "Check status again"}
                  </button>
                  {rechecked !== null && refreshing === null && <p className="mc-rechecked" aria-hidden="true">{RECHECKED_ALL}</p>}
                </div>
              )}
              <Settle
                className="mc-worlds"
                within=".mc-server"
                style={{ "--mc-columns": columns } as CSSProperties}
              >
                {worlds.map((w, i) => {
                  const key = worldKey(w);
                  return (
                    <WorldCard
                      key={key}
                      world={w}
                      request={requests[key] ?? IDLE}
                      refreshing={refreshing === key}
                      anyRefreshing={refreshing !== null}
                      rechecked={rechecked === key}
                      boardChecks={checkBoard}
                      say={say}
                      onStart={() => void start(w)}
                      onConfirmStop={() => confirmStop(key)}
                      onStop={() => void stop(w)}
                      onKeepPlaying={() => keepPlaying(key)}
                      onRefresh={() => void refresh(key)}
                      statusRef={register(statusLines.current, key)}
                      stopRef={register(stopButtons.current, key)}
                      questionRef={register(questions.current, key)}
                      device={device}
                      named={listsWorlds}
                      beat={beats}
                      variant={w.id ? flags.get(w.id) : undefined}
                      order={i}
                      span={i === count - 1 ? columnsLeft : 1}
                    />
                  );
                })}
              </Settle>
            </div>
            {/* Each World's family goal and Build note, read apart from the
                status checks: access lost there ends the page of worlds here
                too. */}
            <GoalsSection worlds={worlds} onLost={lostAccess} say={say} />
            <NotesSection worlds={worlds} onLost={lostAccess} say={say} />
            <Settle as="section" className="mc-guide" aria-labelledby="join-title">
              <h2 id="join-title" className="mc-guide-title">
                Join from your device
              </h2>
              <JoinSteps worlds={worlds} device={device} choose={choose} />
            </Settle>
          </div>
        )}

        <p className="visually-hidden" role="status">
          {said}
        </p>
      </main>

      {/* The host stands on the terrace's landing, under the board. */}
      <ToolFooter waveKey={waves} />
    </div>
  );
}

// register keeps a card's element in a map by the card's key, for the focus
// moves above.
function register<E extends HTMLElement>(map: Map<string, E>, key: string) {
  return (el: E | null) => {
    if (el) map.set(key, el);
    else map.delete(key);
  };
}

// A world's column in the board: its plot, its name, the state in
// large letters, the one action that fits it, and its connection values. It
// keeps its place as the world moves from stopped to starting to ready. Stop
// asks before it acts: the question and its two answers take its place, and
// a refusal sits above it as a notice. Stop and the question's answers are
// quiet, so a column has one custard control: Start while the world is
// stopped, Copy address once it is ready.
function WorldCard({
  world,
  request,
  refreshing,
  anyRefreshing,
  rechecked,
  boardChecks,
  say,
  onStart,
  onConfirmStop,
  onStop,
  onKeepPlaying,
  onRefresh,
  statusRef,
  stopRef,
  questionRef,
  device,
  named: listed,
  beat,
  variant,
  order,
  span,
}: {
  world: World;
  request: Request;
  // This card's Check status again is on its way, or any card's is: one
  // status check serves every card, so the others wait for it.
  refreshing: boolean;
  anyRefreshing: boolean;
  rechecked: boolean;
  // The board's own Check status again stands in for this card's.
  boardChecks: boolean;
  say: (text: string) => void;
  onStart: () => void;
  onConfirmStop: () => void;
  onStop: () => void;
  onKeepPlaying: () => void;
  onRefresh: () => void;
  statusRef: (el: HTMLParagraphElement | null) => void;
  stopRef: (el: HTMLButtonElement | null) => void;
  questionRef: (el: HTMLParagraphElement | null) => void;
  // The chosen device, and whether the backend lists worlds by name.
  device: Device;
  named: boolean;
  // What the world's plot needs: the count of status answers, the flag of a
  // world with no drawing of its own, and its place on the board.
  beat: number;
  variant: Variant | undefined;
  order: number;
  // How many of its row's columns the world takes, side by side.
  span: number;
}) {
  const name = named(world);
  const state = world.state;
  const described = describe(world, name);
  const slow = useSlowStart(state === "starting", say);
  // Goes up each time this world's address is copied while it is ready.
  const [flare, setFlare] = useState(0);

  const asking = request.kind === "asking" && request.of === "start";
  const stopping = request.kind === "asking" && request.of === "stop";
  // The request the card could not confirm, once the state is shown as
  // unconfirmed.
  const unsure = request.kind === "unsure" && state === "unknown" ? request.of : null;
  // Start is there while the world can be started. It stays in place,
  // unavailable, while this page's own start is on its way, so a second tap
  // does nothing and focus is not lost; once the world says it is starting
  // there is nothing to press. A world someone else started never shows it.
  const showStart = !unsure && (canStart(state) || asking);
  const showStop = !unsure && canStop(state);
  const confirming = showStop && (request.kind === "confirming" || stopping);
  // The Stop control and the question's irreversible answer name the same thing.
  const stopLabel = name ? `Stop ${name}` : "Stop server";
  // While the start is on its way the state already reads as starting, so
  // the words never contradict the button beside them.
  const shown: Pick<Description, "label" | "mark"> =
    asking && state !== "starting" ? { label: "Starting", mark: "busy" } : described;
  const message = unsure
    ? `We couldn’t tell whether ${name ?? "the server"} got the ${unsure} request. Check its status before trying again.`
    : asking && state !== "starting"
      ? `Asking ${name ?? "the server"} to start…`
      : described.message;
  // At Ready the joining help says what to do, unless there is nothing to
  // join with yet.
  const showMessage = unsure !== null || state !== "ready" || !hasDetails(world.connection);
  const id = cardId(world);
  // Start rises onto its base when the world can be started again while the
  // page is open, as Copy address does when it turns ready.
  const startButton = useRef<HTMLButtonElement>(null);
  useRise(startButton, showStart && !asking);

  return (
    <section
      id={id}
      className="mc-server"
      data-world={worldKey(world)}
      aria-labelledby={`${id}-title`}
      style={span > 1 ? ({ "--mc-span": span } as CSSProperties) : undefined}
    >
      <div className="mc-server-head">
        {/* The plot draws the state the words show: once Start is pressed it is
            already starting, as the label is. */}
        <WorldPlot
          id={world.id}
          name={world.name}
          state={asking ? "starting" : state}
          beat={beat}
          flare={flare}
          variant={variant}
          order={order}
        />
        <h2 id={`${id}-title`} className="mc-server-name">
          {world.name}
        </h2>
      </div>
      <div className="mc-server-status">
        <p ref={statusRef} className="mc-state" tabIndex={-1}>
          <StatusGlyph mark={shown.mark} />
          <span className="mc-state-words">{shown.label}</span>
        </p>
        {showMessage && <p className="mc-message">{message}</p>}
        {described.idleMessage && <p className="mc-message">{described.idleMessage}</p>}
      </div>

      <div className="mc-server-act">
        {showStart && (
          <button
            ref={startButton}
            className="tactile mc-start"
            type="button"
            aria-disabled={asking ? true : undefined}
            data-busy={asking || undefined}
            onClick={asking ? undefined : onStart}
          >
            {asking
              ? "Starting…"
              : state === "failed"
                ? name
                  ? `Try starting ${name} again`
                  : "Try starting again"
                : name
                  ? `Start ${name}`
                  : "Start server"}
          </button>
        )}

        {showStop && !confirming && request.kind === "refused" && <p className="mc-refused">{request.message}</p>}
        {showStop && !confirming && (
          <button ref={stopRef} className="quiet-button mc-stop" type="button" onClick={onConfirmStop}>
            {stopLabel}
          </button>
        )}
        {confirming && (
          <Confirm
            question={
              name
                ? `Stop ${name}? It stops only if nobody is playing in it.`
                : "Stop the server? It stops only if nobody is playing on it."
            }
            keep="Keep playing"
            confirm={stopLabel}
            waiting="Stopping…"
            pending={stopping}
            onKeep={onKeepPlaying}
            onConfirm={onStop}
            questionRef={questionRef}
            confirmRef={stopRef}
          />
        )}

        {(state === "unknown" || unsure) && !boardChecks && (
          <>
            <button
              className="quiet-button mc-refresh"
              type="button"
              aria-disabled={anyRefreshing ? true : undefined}
              data-busy={refreshing || undefined}
              onClick={anyRefreshing ? undefined : onRefresh}
            >
              {refreshing ? "Checking status…" : "Check status again"}
            </button>
            {rechecked && !refreshing && <p className="mc-rechecked" aria-hidden="true">{RECHECKED}</p>}
          </>
        )}

        {state === "starting" && slow && <p className="mc-note">{SLOW_START}</p>}
      </div>

      <div className="mc-server-join">
        <WorldValues world={world} device={device} named={listed} onCopied={() => setFlare((n) => n + 1)} />
      </div>
    </section>
  );
}

// useSlowStart measures from when this card first saw its world starting,
// and the note is read out once when it appears.
function useSlowStart(starting: boolean, say: (text: string) => void) {
  const [since, setSince] = useState<number | null>(null);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!starting) {
      setSince(null);
      setSlow(false);
      return;
    }
    setSince((s) => s ?? Date.now());
  }, [starting]);
  useEffect(() => {
    if (since === null) return;
    const t = window.setTimeout(() => setSlow(true), Math.max(0, since + SLOW_START_MS - Date.now()));
    return () => window.clearTimeout(t);
  }, [since]);
  useEffect(() => {
    if (slow) say(SLOW_START);
  }, [slow, say]);
  return slow;
}

// A problem in place of the worlds. Only what went wrong is the alert, so a
// control below it changing its label is never read out as a new alert.
function ProblemPanel({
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
      <div className="mc-problem-says" role="alert">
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
