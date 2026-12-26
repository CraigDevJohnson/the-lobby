import { Fragment, useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cancelPageReads } from "../pageReads";
import { Confirm } from "../Confirm";
import { DeniedHelp } from "../DeniedHelp";
import { SignOut } from "../SignOut";
import { ToolFooter } from "../ToolChrome";
import {
  adminScene,
  afterMe,
  afterMods,
  CHANGED,
  changedSince,
  checkGrant,
  countLine,
  detailsLabel,
  differingVersions,
  enabledLists,
  findMods,
  firstSeen,
  getMods,
  launcherCue,
  LEDGER,
  ledgerSetting,
  LISTED,
  lostAnswer,
  modGrid,
  modsNotice,
  needsGrantCheck,
  NEW_TAB,
  NO_MODS,
  NO_WORLDS,
  NONE_FOUND,
  notOffered,
  stackUnder,
  START,
  switched,
  switchMod,
  unswitched,
  waitFor,
  type GrantAnswer,
  type AdminState,
  type Mod,
  type ModLine,
  type Settings,
  type ModWorld,
  type ModsAnswer,
} from "./mods";
import { STILL_NO_ACCESS } from "./logic";
import { arrivalSection, countsFit, FIND_KEYS, findModShortcut } from "./adminNav";
import { AdminSection, AdminTabs, DisclosureMark, usePanel } from "./AdminSection";
import { AdminTools } from "./AdminToolsPanel";
import { HoldPlace } from "./HoldPlace";
import { announcer } from "./announce";
import { FailedSections, RetryButton } from "./FailedSections";
import { useRetry, type RetryResult } from "./failedReads";
import { useShownAgain } from "./useShownAgain";
import { useLauncherAccess } from "./launcherAccess";
import { SLOW_AFTER, type Lost } from "./adminTools";
import { usePageRestores } from "./RestoreRecord";
import { beginSignOut, confirmSignOut, watchSignOut } from "./draftGuard";
import { useFocusNext, useFocusOnRemoval } from "./focusNext";
import { Identity } from "../Identity";

// Minecraft Admin (.impeccable/surfaces/route-minecraft.md, "Mods, 2026-11-10"): each
// world's mods, each switched on or off for that world from its next start,
// then family goals, players, operators and backups. It is for Members with the
// minecraft-admin grant. It comes with the Launcher's, except on a record
// saved before 2026-12-25 (#356). The page
// arrives as a checking state with nothing private in it; the sections
// appear only once the site has confirmed the grant, from the mods or from
// GET /api/me, whichever answers first. Until the mods answer, the Mods
// section says they are loading, and a failure to read them is kept to that
// section. It never says which world is running: the Launcher does that.

// A switch on its way: which world and mod, and the setting asked for.
type Pending = { world: string; mod: string; enabled: boolean; wait: string };

type SwitchNotice = { kind: "waiting" | "changed" | "failed"; world: string; mod: string; text: string };

// A switch's element id. An id can't hold ".", so two cells never share one.
const switchId = (world: string, mod: string) => `mod-${world}.${mod}`;

function focusSwitch(id: string) {
  const control = document.getElementById(id);
  if (!control?.matches(".mca-switch input")) return;
  control.scrollIntoView({ block: "center" });
  control.focus({ preventScroll: true, focusVisible: true });
}

const STILL_UNAVAILABLE = "Checked just now. We still can’t load the mods.";

// A sent sign-out can finish on the server even if this page never hears back.
const SLOW_SIGN_OUT =
  "You may already be signed out. Keep this page open and check The Lobby in a new tab.";

function AdminHeader({ signedOut }: { signedOut: boolean }) {
  const [leaving, setLeaving] = useState<"asking" | "confirmed" | "slow" | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const question = useRef<HTMLParagraphElement>(null);
  const focusNext = useFocusNext();

  const mayLeave = () => {
    if (beginSignOut()) return true;
    setLeaving("asking");
    focusNext(() => question.current);
    return false;
  };

  const keep = useCallback(() => {
    setLeaving(null);
    focusNext(() => button.current);
  }, [focusNext]);

  useEffect(() => {
    if (!leaving) return;
    return watchSignOut(() => {
      if (question.current?.parentElement?.contains(document.activeElement)) keep();
      else setLeaving(null);
    });
  }, [leaving, keep]);

  useEffect(() => {
    if (leaving !== "confirmed") return;
    const timer = window.setTimeout(() => setLeaving("slow"), SLOW_AFTER);
    return () => window.clearTimeout(timer);
  }, [leaving]);

  return (
    <header className="page-header">
      <div className="page-header-inner">
        <Identity member={!signedOut} />
        {!signedOut && (
          <nav className="mc-header-nav" aria-label="Account and Tools">
            <a className="page-back mca-back-to-tools" href="/">
              Back to Tools
            </a>
            <SignOut mayLeave={mayLeave} buttonRef={button} />
          </nav>
        )}
        {!signedOut && leaving && (
          <>
            <Confirm
              className="mcx-confirm mca-leave"
              questionRef={question}
              question="Sign out and discard unsaved goal changes?"
              keep="Stay signed in"
              confirm="Yes, sign out"
              waiting="Signing out…"
              pending={leaving !== "asking"}
              onKeep={keep}
              onConfirm={() => {
                setLeaving("confirmed");
                confirmSignOut();
                button.current?.form?.requestSubmit();
              }}
            />
            <p className="mca-leave-slow" role="status">{leaving === "slow" && SLOW_SIGN_OUT}</p>
          </>
        )}
      </div>
    </header>
  );
}

export function MinecraftAdmin() {
  const [state, setState] = useState<AdminState>(START);
  const [pending, setPending] = useState<Pending | null>(null);
  const [outcome, setOutcome] = useState<SwitchNotice | null>(null);
  // The setting each cell had when the page first showed it this visit. A
  // cell that differs from its own is marked "Changed this visit" until it
  // is switched back or the page reloads.
  const [first, setFirst] = useState<Settings | null>(null);
  const [said, setSaid] = useState("");
  const [retryUnchanged, setRetryUnchanged] = useState(false);
  const latest = useRef(0);
  const problemTitle = useRef<HTMLParagraphElement>(null);
  const modsTitle = useRef<HTMLHeadingElement>(null);
  const modGridHandle = useRef<ModGridHandle>(null);
  const focusNext = useFocusNext();
  const scene = adminScene(state);
  const { mods, known } = state;
  const granted = state.access === "granted";

  const [{ say, clear: hush }] = useState(() => announcer(setSaid));

  useLayoutEffect(() => {
    if (state.access !== "granted") hush();
  }, [state.access, hush]);

  // An answer can take away the control that had focus. From the Mods section
  // or a panel, focus then goes to the title of the panel that came, or else
  // to the Mods heading. The other sections keep focus among their own
  // controls, unless a panel took them too.
  const keepFocus = useCallback(() => {
    const control = document.activeElement;
    if (!control || control === document.body) return;
    const ours = control.closest(".mca-mods, main > .lobby-problem");
    focusNext(() => {
      if (document.activeElement !== document.body) return null;
      return ours || !modsTitle.current ? (problemTitle.current ?? modsTitle.current) : null;
    });
  }, [focusNext]);

  // show puts the newest answer on screen; an older one arriving late is
  // dropped.
  const show = useCallback((answer: ModsAnswer, id: number) => {
    if (id !== latest.current) return false;
    keepFocus();
    setState((s) => afterMods(s, answer));
    if (access.current === "granted" && (answer.kind === "signed-out" || answer.kind === "denied")) cancelPageReads();
    if (answer.kind === "mods") setFirst((f) => firstSeen(f, answer.worlds));
    setRetryUnchanged(false);
    return true;
  }, [keepFocus]);

  // Whether the grant is known, as the page last drew it.
  const access = useRef(state.access);
  access.current = state.access;

  // load reads the mods. While the grant isn't known, a mods answer that may
  // not be the site's own, such as an error page from in front of it, is
  // followed by one more read that checks the grant, so the sections that
  // don't need the mods still show when the site says the Member may see
  // them.
  const load = useCallback(async () => {
    const id = ++latest.current;
    let answer = await getMods();
    if (id === latest.current && needsGrantCheck(access.current, answer)) answer = await checkGrant();
    return { answer, shown: show(answer, id) };
  }, [show]);
  const { checking, start, drop } = useRetry(load);

  // overtake drops the answer of a mods read still on its way. Nothing may
  // join that read either: a Member who has signed in again and comes back
  // needs an answer the page will take.
  const overtake = useCallback(() => {
    drop();
    return ++latest.current;
  }, [drop]);

  // The site itself said the Member is signed out or has no access, so the
  // page takes it at once: its panel replaces the sections and takes focus,
  // and a mods read still on its way is dropped.
  const end = useCallback(
    (answer: ModsAnswer) => {
      overtake();
      if (access.current === "granted") {
        cancelPageReads();
        focusNext(() => problemTitle.current);
      } else keepFocus();
      setState((s) => afterMods(s, answer));
      setRetryUnchanged(false);
    },
    [overtake, focusNext, keepFocus],
  );

  // A section was answered signed out or no access. Reads sent together can
  // each say so, and only the first may take focus.
  const lost = useCallback(
    (code: Lost) => {
      if (access.current === "granted") end(lostAnswer(code));
    },
    [end],
  );

  const { restores, requests } = usePageRestores(lost);

  useEffect(() => {
    void start();
  }, [load]);

  // GET /api/me is answered by the site alone, so it settles the grant while
  // the backend is still reading the mods. Each return sends a new one, and
  // the lists still on their way from before it wait for its answer. When the
  // page opens it is asked for after the mods, so they never wait behind it.
  const heard = useCallback(
    (said: GrantAnswer) => {
      if (said === null || said === access.current) return;
      if (said !== "granted") return end({ kind: said });
      keepFocus();
      setState((s) => afterMe(s, said));
      setRetryUnchanged(false);
    },
    [end, keepFocus],
  );
  const launcher = useLauncherAccess(granted || state.access === "checking" || state.access === "access-failed", heard);
  const launcherNow = useRef(launcher);
  launcherNow.current = launcher;
  useLayoutEffect(() => {
    if (!launcher) hush("launcher");
  }, [launcher, hush]);

  // A page shown again, from another tab or from the browser's history,
  // reads the mods again, unless a switch is on its way. The other sections
  // read their own lists again.
  const switching = useRef(false);
  switching.current = pending !== null;
  useShownAgain(() => {
    if (switching.current) return;
    // Under a sign-in or no-access panel nothing asks GET /api/me, so a mods
    // read from an earlier return may be from before the Member signed in.
    if (!["granted", "checking", "access-failed"].includes(access.current)) overtake();
    void start();
  });

  useEffect(() => {
    document.title = "Minecraft Admin · The Lobby";
  }, []);

  // The first fragment may arrive before the grant check renders its heading.
  // History can restore scroll position without restoring keyboard focus.
  // The mods answer brings the switch a #mod- fragment names. Revisit it
  // unless the Member has done something since.
  const answered = mods !== null;
  const movedOn = useRef(false);
  useEffect(() => {
    if (!granted) return;
    const focusFragment = () => {
      const { hash } = window.location;
      if (hash.startsWith("#mod-")) {
        focusSwitch(hash.slice(1));
        return;
      }
      const id = arrivalSection(hash);
      const section = id && document.getElementById(id);
      if (!section) return;
      section.focus({ preventScroll: true });
      return section;
    };
    const focused = document.activeElement;
    const there = focused === document.body || focused?.id === arrivalSection(window.location.hash);
    if (there && !movedOn.current) focusFragment()?.scrollIntoView();
    movedOn.current = false;
    const follow = () => {
      movedOn.current = false;
      focusFragment()?.scrollIntoView();
    };
    const move = () => {
      movedOn.current = true;
    };
    const moves = answered ? [] : ["wheel", "touchmove", "pointerdown", "keydown"];
    window.addEventListener("hashchange", follow);
    for (const type of moves) window.addEventListener(type, move, { passive: true });
    return () => {
      window.removeEventListener("hashchange", follow);
      for (const type of moves) window.removeEventListener(type, move);
    };
  }, [granted, answered]);

  // Retry reads the mods again and keeps focus where it is, saying so when
  // nothing changed. When something else takes its place, focus goes to the
  // title of a panel that replaced the page, or else to the Mods heading,
  // unless the admin has moved on, and the page says so when the mods are
  // listed. A late answer that was dropped moves nothing.
  const again = async (pressed: HTMLElement) => {
    if (checking) return;
    const was = adminScene(state);
    const { answer, shown } = await start();
    if (!shown) return;
    const now = adminScene(afterMods(state, answer));
    if (now === was) {
      setRetryUnchanged(true);
      say(access.current === "access-failed" ? STILL_NO_ACCESS : was === "no-worlds" ? NO_WORLDS.still : STILL_UNAVAILABLE);
      return;
    }
    const waiting = document.activeElement === pressed;
    focusNext(() => (waiting || document.activeElement === document.body ? (problemTitle.current ?? modsTitle.current) : null));
    if (now === "grid") say(LISTED);
    else hush();
  };

  const retryMods = async (): Promise<RetryResult> => {
    const { answer, shown } = await start();
    if (!shown) return "superseded";
    if (afterMods(state, answer).access !== "granted") {
      focusNext(() => problemTitle.current);
      return "superseded";
    }
    return answer.kind === "mods" ? "loaded" : "failed";
  };

  const refreshAfterFailure = async (world: ModWorld, mod: Mod, reason: Parameters<typeof unswitched>[0]) => {
    const { answer, shown } = await load();
    setPending(null);
    setOutcome(null);
    if (!shown) return;
    if (answer.kind === "mods") {
      const text = unswitched(reason, mod.name);
      setOutcome({ kind: "failed", world: world.id, mod: mod.id, text });
      say(text);
    } else if (answer.kind === "unavailable" && reason === "unavailable") {
      const note = `We couldn’t tell whether ${mod.name} was switched in ${world.name}.`;
      setState((s) => ({ ...s, mods: { kind: "unavailable", note } }));
      say(note);
    }
  };

  const toggle = async (world: ModWorld, mod: Mod) => {
    if (pending) {
      if (pending.world === world.id && pending.mod === mod.id) return;
      setOutcome({ kind: "waiting", world: world.id, mod: mod.id, text: pending.wait });
      say(pending.wait);
      return;
    }
    const enabled = !mod.enabled;
    setPending({ world: world.id, mod: mod.id, enabled, wait: waitFor(world, mod) });
    setOutcome(null);
    const id = overtake();
    const answer = await switchMod(world.id, mod.id, enabled);
    // A section lost the grant while the switch was on its way.
    if (id !== latest.current) {
      setPending(null);
      setOutcome(null);
      return;
    }
    if (answer.kind === "refused" || answer.kind === "unavailable") {
      return refreshAfterFailure(world, mod, answer.kind === "refused" ? answer.code : "unavailable");
    }
    setPending(null);
    setOutcome(null);
    if (!show(answer, id) || answer.kind !== "mods") return;
    const now = answer.worlds.find((w) => w.id === world.id);
    const after = now?.mods.find((m) => m.id === mod.id);
    const text = now && after ? switched(now, after) : unswitched("unknown_mod", mod.name);
    setOutcome({ kind: after ? "changed" : "failed", world: world.id, mod: mod.id, text });
    if (!after) return say(text);
    const cue = launcherCue(launcherNow.current);
    say(`${text} ${cue.before}${cue.link}${cue.after}`, "launcher");
  };

  const retryButton = (tactile: boolean) => (
    <RetryButton
      id={tactile ? undefined : "retry-mods"}
      className={tactile ? "tactile tactile-small" : "quiet-button"}
      what={scene === "access-failed" ? "the access check" : "the mods"}
      checking={checking}
      onClick={(e) => void again(e.currentTarget)}
    />
  );

  const columns = mods?.kind === "listed" ? mods.worlds.length : 0;
  const skipToMods = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (modsTitle.current?.closest("[hidden]")) return;
    event.preventDefault();
    modsTitle.current?.focus();
  };

  return (
    <div
      className="page minecraft mc-admin"
      style={columns ? ({ "--worlds": columns } as React.CSSProperties) : undefined}
    >
      {granted && (
        <a className="mca-skip" href="#mods" onClick={skipToMods}>
          Skip to Mods
        </a>
      )}
      <AdminHeader signedOut={scene === "signed-out"} />

      <main className="mc-main" aria-busy={scene === "checking" ? true : undefined}>
        <HoldPlace on={[state]} />
        <h1 className="mc-title" tabIndex={-1}>
          Minecraft Admin
        </h1>
        {(scene === "checking" || scene === "signed-out" || granted) && (
          <p className="mc-lead mca-lead">
            <span className="mca-lead-full">Choose mods, set family goals, manage player access and restore backups.</span>
            <span className="mca-lead-short">Manage your worlds.</span>
          </p>
        )}

        <noscript>
          <p className="mc-problem-inline">Turn on JavaScript to use Minecraft Admin.</p>
        </noscript>

        {scene === "checking" && (
          <p className="lobby-status mc-checking" role="status">
            <span className="lobby-status-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            Checking your access…
          </p>
        )}

        {scene === "signed-out" && (
          <Problem
            titleRef={problemTitle}
            title="Sign in to use Minecraft Admin."
            detail="It’s for Members Craig has invited. You’ll come back here after signing in."
          >
            <a className="tactile tactile-small" href="/signin?next=/minecraft/admin">
              Sign in
            </a>
          </Problem>
        )}

        {scene === "denied" && (
          <Problem titleRef={problemTitle} title="You don’t have access to this Tool.">
            <DeniedHelp />
          </Problem>
        )}

        {scene === "not-configured" && (
          <Problem
            titleRef={problemTitle}
            title="The Minecraft server isn’t available here yet."
            detail="No server is set up for the Launcher, so there are no mods to switch from this page."
          >
            <a className="tactile tactile-small" href="/">
              Back to Tools
            </a>
          </Problem>
        )}

        {(scene === "access-failed" || scene === "unreachable") && (
          <Problem
            titleRef={problemTitle}
            title={scene === "access-failed" ? "We couldn’t check your access." : "We can’t load the mods right now."}
            detail={scene === "access-failed" ? "This doesn’t mean your access has changed." : "Nothing has been switched."}
          >
            {retryButton(true)}
            {retryUnchanged && !checking && (
              <p className="mc-rechecked" aria-hidden="true">{scene === "access-failed" ? STILL_NO_ACCESS : STILL_UNAVAILABLE}</p>
            )}
          </Problem>
        )}

        {granted && (
          <AdminTabs>
            <FailedSections retryMods={scene === "mods-unavailable" && !pending ? retryMods : undefined}>
              <AdminSection
                id="mods"
                lead="Changes apply the next time each world starts."
                titleRef={modsTitle}
                className="mca-mods"
              >
                {scene === "mods-loading" && <p className="mcx-quiet mca-mods-loading">Loading the mods…</p>}

                {scene === "mods-unavailable" && (
                  <Problem
                    titleRef={problemTitle}
                    className="mca-notice"
                    title="We can’t load the mods right now."
                    detail={modsNotice(mods)}
                  >
                    {retryButton(false)}
                    {retryUnchanged && !checking && <p className="mc-rechecked" aria-hidden="true">{STILL_UNAVAILABLE}</p>}
                  </Problem>
                )}

                {scene === "no-worlds" && (
                  <Problem titleRef={problemTitle} className="mca-notice" title={NO_WORLDS.title} detail={NO_WORLDS.detail} calm>
                    {retryButton(false)}
                    {retryUnchanged && !checking && <p className="mc-rechecked" aria-hidden="true">{NO_WORLDS.still}</p>}
                  </Problem>
                )}

                {scene === "no-mods" && (
                  <p className="mcx-quiet">
                    {NO_MODS.title} {NO_MODS.detail}
                  </p>
                )}

                {scene === "grid" && mods?.kind === "listed" && (
                  <ModGrid
                    ref={modGridHandle}
                    worlds={mods.worlds}
                    first={first}
                    pending={pending}
                    outcome={outcome}
                    launcher={launcher}
                    onDismiss={() => setOutcome(null)}
                    onToggle={(w, m) => void toggle(w, m)}
                  />
                )}
              </AdminSection>

              <AdminTools
                worlds={known}
                modsFailed={scene === "mods-unavailable"}
                launcher={launcher}
                ledger={{
                  nextStart: ledgerSetting(mods, pending),
                  revealSwitch: () => modGridHandle.current?.reveal(LEDGER.world, LEDGER.mod),
                }}
                onLost={lost}
                restores={restores}
                requests={requests}
                say={say}
              />
            </FailedSections>
          </AdminTabs>
        )}

        <p className="visually-hidden" role="status">
          {said}
        </p>
      </main>

      <ToolFooter />
    </div>
  );
}

type ModGridHandle = { reveal: (world: string, mod: string) => void };

// Past this many mods the grid offers a search.
const FIND_FROM = 6;

// The mods as one grid: a row per mod by name, a column per world, and a
// switch where that world offers the mod. A mod several worlds share is listed
// once, so its settings can be compared across worlds at a glance. The
// world headers stay in view while a long list scrolls. Where the window is
// too narrow for the columns each row becomes the mod's name over a line per
// world that offers it.
function ModGrid({
  ref,
  worlds,
  first,
  pending,
  outcome,
  launcher,
  onDismiss,
  onToggle,
}: {
  ref: React.Ref<ModGridHandle>;
  worlds: ModWorld[];
  first: Settings | null;
  pending: Pending | null;
  outcome: SwitchNotice | null;
  launcher: boolean;
  onDismiss: () => void;
  onToggle: (world: ModWorld, mod: Mod) => void;
}) {
  const { activate } = usePanel();
  const [query, setQuery] = useState("");
  const lines = useMemo(() => modGrid(worlds), [worlds]);
  const shown = useMemo(() => findMods(lines, query), [lines, query]);
  const finding = lines.length >= FIND_FROM;
  const hint = useId();
  const mac = navigator.platform.startsWith("Mac");

  const stacked = useStacked(worlds.length);
  // Each row's header is named by the mod's name alone, so moving across a
  // row says the name, not the version, link, summary or More with it.
  const names = useId();

  const search = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const notice = useRef<HTMLDivElement>(null);
  const noticeText = useRef<HTMLParagraphElement>(null);
  usePinnedCounts(grid, stacked);
  const cue = launcherCue(launcher);

  useLayoutEffect(() => {
    const control = document.activeElement;
    if (!notice.current || !control || !grid.current?.contains(control)) return;
    const box = control.getBoundingClientRect();
    const note = notice.current.getBoundingClientRect();
    if (box.bottom > note.top && box.top < note.bottom && box.right > note.left && box.left < note.right) {
      control.scrollIntoView({ block: "nearest" });
    }
  }, [outcome]);

  useEffect(() => {
    if (!finding) return;
    const onKey = (event: KeyboardEvent) => {
      if (!findModShortcut(event, mac) || !search.current) return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        if (target.isContentEditable || target.closest("input:not([role=switch]), textarea, select, [role=textbox]")) return;
      }
      event.preventDefault();
      activate("mods");
      search.current.focus({ preventScroll: true });
      search.current.select();
      search.current.scrollIntoView({ block: "center" });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [activate, finding, mac]);

  // A new search is a new question, so the last switch's note goes rather
  // than sit over rows it has nothing to do with.
  const refine = (q: string) => {
    setQuery(q);
    onDismiss();
  };

  const focusNext = useFocusNext();
  const trackCue = useFocusOnRemoval<HTMLAnchorElement>(() => noticeText.current);
  const reveal = (world: string, mod: string) => {
    activate("mods");
    const id = switchId(world, mod);
    if (!document.getElementById(id)) refine("");
    focusNext(() => {
      focusSwitch(id);
      return undefined;
    });
  };
  useImperativeHandle(ref, () => ({ reveal }));

  // Dismissing the note hands focus back to the switch it was about. If that
  // switch is gone, the search takes it, or failing that the first switch.
  const dismiss = () => {
    const back =
      (outcome && document.getElementById(switchId(outcome.world, outcome.mod))) ??
      search.current ??
      grid.current?.querySelector<HTMLElement>("input");
    onDismiss();
    back?.focus();
  };

  return (
    <div className="mca">
      {finding && (
        <div className="mca-find" role="search">
          <label className="mca-search">
            <span className="mca-find-label">
              Find a mod
              <kbd aria-hidden="true">{mac ? "Option+/" : FIND_KEYS}</kbd>
            </span>
            <input
              ref={search}
              aria-keyshortcuts={FIND_KEYS}
              type="search"
              value={query}
              placeholder="Name or what it does"
              aria-describedby={hint}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => refine(e.target.value)}
            />
          </label>
          <p id={hint} className="mcx-help">By name or what it does.</p>
          <p className="mca-count" aria-live="polite">
            {countLine({ total: lines.length, matching: shown.length, query })}
          </p>
        </div>
      )}

      {/* The way past the grid's many Tab stops: next after the search, so
          Alt+/ then Tab reaches it from any row. */}
      <a className="mca-past" href="#goals">
        Skip to Goals
      </a>

      {/* The table is built from divs so each row can share the card's
          columns. The two row groups are there for assistive technology only
          and make no box of their own, so the rows stay the grid's own. */}
      <div
        ref={grid}
        className="mca-grid"
        role="table"
        aria-label="Mods by world"
        data-stacked={stacked ? true : undefined}
      >
        <div className="mca-group" role="rowgroup">
          <div className="mca-head" role="row">
            <span className="mca-head-mod" role="columnheader">
              Mod
            </span>
            {worlds.map((w) => (
              <WorldHead key={w.id} world={w} worlds={worlds} lines={lines} onReveal={reveal} />
            ))}
          </div>
        </div>
        <div className="mca-group" role="rowgroup">
          {shown.map((line) => {
            const missing = notOffered(worlds.filter((_, i) => !line.cells[i]).map((w) => w.name));
            const nameId = `${names}-${line.id}`;
            const versions = differingVersions(worlds, line);
            return (
              <div key={line.id} className="mca-row" role="row">
                <div className="mca-mod" role="rowheader" aria-labelledby={nameId}>
                  <p className="mca-mod-name">
                    <span className="mca-mod-title">
                      <span id={nameId}>{line.name}</span>
                      {line.version && (
                        <>
                          {/* A no-break space and a word joiner keep the version with the name's last word. */}
                          {"\u00a0\u2060"}
                          <span className="mca-mod-version">{line.version}</span>
                        </>
                      )}
                    </span>
                    {line.source && (
                      <a className="mca-mod-page" href={line.source} target="_blank" rel="noopener noreferrer">
                        Mod page
                        <span className="visually-hidden"> for {line.name} ({NEW_TAB})</span>
                        {/* A word joiner, so the glyph never wraps away from the words. */}
                        {"\u2060"}
                        <NewTabGlyph />
                      </a>
                    )}
                  </p>
                  <ModDetails name={line.name} summary={line.summary} versions={versions} stacked={stacked} />
                </div>
                {worlds.map((w, i) => {
                  const m = line.cells[i];
                  return (
                    <div key={w.id} className={m ? "mca-cell" : "mca-cell mca-cell-absent"} role="cell">
                      <span className="mca-cell-world" aria-hidden="true">
                        {w.name}
                      </span>
                      {m ? (
                        <Switch
                          world={w}
                          mod={m}
                          changed={changedSince(first, w.id, m)}
                          pending={pending}
                          onToggle={() => onToggle(w, m)}
                        />
                      ) : (
                        // A quiet dash for the eye, so a sparse grid doesn't
                        // repeat the words in every cell; the words stay for
                        // assistive technology.
                        <span className="mca-absent">
                          <span className="mca-absent-mark" aria-hidden="true" />
                          <span className="visually-hidden">Not offered in {w.name}</span>
                        </span>
                      )}
                    </div>
                  );
                })}
                {/* Stacked, the worlds without this mod share one line in
                    place of a line each. The cells above still say it to
                    assistive technology, so this copy is for the eye only. */}
                {missing && (
                  <p className="mca-unoffered" aria-hidden="true">
                    {missing}
                  </p>
                )}
              </div>
            );
          })}
          {/* With no rows left, one cell across every column says so. */}
          {shown.length === 0 && (
            <div className="mca-row mca-row-empty" role="row">
              <div role="cell" aria-colspan={worlds.length + 1}>
                <p>{NONE_FOUND}</p>
                {/* The button goes with its row, so the search takes focus
                    rather than the page. */}
                <button
                  className="quiet-button"
                  type="button"
                  onClick={() => {
                    refine("");
                    search.current?.focus();
                  }}
                >
                  Show every mod
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {pending && <span id="mca-waiting" hidden>{pending.wait}</span>}

      {outcome && (
        <div ref={notice} className="mca-outcome">
          <p ref={noticeText} tabIndex={-1}>
            {outcome.text}
            {outcome.kind === "changed" && (
              <>
                {" "}
                {cue.before}
                {cue.link && <a ref={trackCue} href="/minecraft">{cue.link}</a>}
                {cue.after}
              </>
            )}
          </p>
          <button className="mca-dismiss" type="button" aria-label="Dismiss this note" onClick={dismiss}>
            <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
              <path d="M9 9l14 14M23 9 9 23" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}

function WorldHead({
  world,
  worlds,
  lines,
  onReveal,
}: {
  world: ModWorld;
  worlds: ModWorld[];
  lines: ModLine[];
  onReveal: (world: string, mod: string) => void;
}) {
  const id = useId();
  const head = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const inline = useRef<HTMLDetailsElement>(null);
  const [compared, setCompared] = useState("");
  const others = worlds.filter((w) => w.id !== world.id);
  const other = others.find((w) => w.id === compared);
  const on = world.mods.filter((m) => m.enabled).length;
  const lists = useMemo(() => enabledLists({ worlds, lines }, world, other), [worlds, lines, world, other]);
  const popover = typeof HTMLElement !== "undefined" && "showPopover" in HTMLElement.prototype;
  useLayoutEffect(() => {
    const picker = inline.current?.querySelector("select");
    if (picker && picker === document.activeElement) picker.scrollIntoView({ block: "nearest" });
  }, [compared]);

  const close = () => {
    if (popover) list.current?.hidePopover();
    else if (inline.current) inline.current.open = false;
  };

  const focusNext = useFocusNext();
  const returnFocusOnRemoval = useCallback((item: HTMLElement | null) => {
    if (!item) return;
    return () => {
      if (document.activeElement === item) focusNext(() => head.current?.querySelector<HTMLElement>("button, summary") ?? head.current);
    };
  }, [focusNext]);

  const words = (
    <>
      <span className="mca-head-name" title={world.name}>{world.name}</span>
      <span className="mca-head-count">
        {world.mods.length === 0 ? "No mods" : `${on} of ${world.mods.length} on`}
        {on > 0 && <DisclosureMark />}
      </span>
    </>
  );

  const links = (
    <div ref={list} id={`${id}-on`} className="mca-on" popover={popover ? "auto" : undefined}>
      <div key={other?.id} className="mca-on-mods">
        {lists.map(({ title, mods }, i) => (
          <Fragment key={i}>
            <p id={`${id}-title-${i}`}>{title}</p>
            {mods.length > 0 && (
              <ul role="list" aria-labelledby={`${id}-title-${i}`}>
                {mods.map((m) => (
                  <li key={m.id}>
                    <a
                      ref={returnFocusOnRemoval}
                      href={`#${switchId(m.world.id, m.id)}`}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                        e.preventDefault();
                        close();
                        onReveal(m.world.id, m.id);
                      }}
                    >
                      <span>
                        {m.label}<span className="visually-hidden"> in {m.world.name}{m.note && ","}</span>
                      </span>
                      {m.note && <span className="mca-on-note">{m.note}</span>}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </Fragment>
        ))}
      </div>
      {others.length > 0 && (
        <label className="mcx-pick mca-compare">
          <span>
            <span className="visually-hidden">{world.name}: </span>Compare with
          </span>
          <select ref={returnFocusOnRemoval} value={other?.id ?? ""} onChange={(e) => setCompared(e.target.value)}>
            <option value="">None</option>
            {others.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <p className="visually-hidden" role="status">
        {other && lists.map(({ title }) => title).join(". ")}
      </p>
    </div>
  );

  return (
    <div
      ref={head}
      className="mca-head-world"
      role="columnheader"
      tabIndex={-1}
      aria-labelledby={on ? id : undefined}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close();
      }}
    >
      {!on ? words : popover ? (
        <>
          <button ref={returnFocusOnRemoval} id={id} className="mca-head-open" type="button" popoverTarget={`${id}-on`}>
            {words}
          </button>
          {links}
        </>
      ) : (
        <details
          ref={inline}
          onKeyDown={(e) => {
            if (e.key !== "Escape" || !e.currentTarget.open) return;
            close();
            e.currentTarget.querySelector("summary")?.focus();
          }}
        >
          <summary ref={returnFocusOnRemoval} id={id} className="mca-head-open">{words}</summary>
          {links}
        </details>
      )}
    </div>
  );
}

function Switch({
  world,
  mod,
  changed,
  pending,
  onToggle,
}: {
  world: ModWorld;
  mod: Mod;
  changed: boolean;
  pending: Pending | null;
  onToggle: () => void;
}) {
  const mine = pending?.world === world.id && pending.mod === mod.id;
  const on = mine ? pending.enabled : mod.enabled;
  const id = switchId(world.id, mod.id);
  const note = mine ? "Switching…" : changed ? CHANGED : "";
  // A waiting switch says why it takes no presses. The description never
  // points at an element with nothing in it.
  const described = [note && `${id}-note`, pending && !mine && "mca-waiting"].filter(Boolean).join(" ");
  return (
    <span className="mca-setting">
      <label className="mca-switch" data-busy={mine ? true : undefined}>
        <input
          type="checkbox"
          role="switch"
          id={id}
          checked={on}
          aria-label={`${mod.name} in ${world.name}`}
          aria-describedby={described || undefined}
          aria-disabled={pending ? true : undefined}
          onChange={onToggle}
        />
        <span className="mca-switch-track" aria-hidden="true">
          <span className="mca-switch-knob" />
        </span>
        <span className="mca-switch-state" aria-hidden="true">
          {on ? "On" : "Off"}
        </span>
      </label>
      <span id={`${id}-note`} className="mca-note">
        {note}
      </span>
    </span>
  );
}

function ModDetails({
  name,
  summary,
  versions,
  stacked,
}: {
  name: string;
  summary: string;
  versions: ReturnType<typeof differingVersions>;
  stacked: boolean;
}) {
  const words = useRef<HTMLParagraphElement>(null);
  const [long, setLong] = useState(false);
  const [open, setOpen] = useState(false);
  const differ = versions.length > 0;
  const label = detailsLabel({ cut: stacked && summary !== "" && long, differ });

  useEffect(() => {
    const el = words.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    // scrollHeight is the whole text's height whether or not it is cut.
    const seen = new ResizeObserver(() => {
      setLong(el.scrollHeight > 2 * parseFloat(getComputedStyle(el).lineHeight) + 1);
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, [summary]);

  return (
    <>
      <HoldPlace on={[long]} />
      {summary && (
        <p ref={words} className="mca-mod-summary" data-long={long ? true : undefined} data-open={open ? true : undefined}>
          {summary}
        </p>
      )}
      {label && (
        <button className="mca-more" type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {label}<span className="visually-hidden"> {differ ? "for" : "about"} {name}</span>
          {/* As on the mod's link, a word joiner keeps the mark with the last word. */}
          <span aria-hidden="true">{"\u2060"}<DisclosureMark /></span>
        </button>
      )}
      {differ && open && (
        <ul className="mca-versions" role="list" aria-label={`${name} version in each world`}>
          {versions.map((v) => (
            <li key={v.id}>
              <span>{v.name}</span> <span>{v.version || "Version not listed"}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// Text-only zoom can enlarge the columns without changing media queries.
function useStacked(worlds: number) {
  const needsStack = useCallback(() => {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    return window.innerWidth <= stackUnder(worlds) * rem;
  }, [worlds]);
  const [stacked, setStacked] = useState(needsStack);
  useLayoutEffect(() => {
    const resize = new ResizeObserver(() => setStacked(needsStack()));
    resize.observe(document.documentElement);
    setStacked(needsStack());
    return () => resize.disconnect();
  }, [needsStack]);
  return stacked;
}

function usePinnedCounts(grid: React.RefObject<HTMLDivElement | null>, stacked: boolean) {
  useLayoutEffect(() => {
    const table = grid.current;
    const head = table?.querySelector(".mca-head");
    const nav = document.getElementById("sections");
    if (!stacked || !table || !head || !nav) return;
    const root = document.documentElement;
    const measure = () => {
      const counts = head.getBoundingClientRect().height;
      const covered = nav.getBoundingClientRect().height + counts;
      const rem = parseFloat(getComputedStyle(root).fontSize);
      const pin = nav.dataset.sticky === "picker" && countsFit({ covered, height: root.clientHeight, rem });
      table.toggleAttribute("data-pinned", pin);
      table.style.setProperty("--mca-head-height", `${counts}px`);
    };
    const resize = new ResizeObserver(measure);
    for (const bar of [head, nav]) resize.observe(bar, { box: "border-box" });
    window.addEventListener("resize", measure);
    measure();
    return () => {
      resize.disconnect();
      window.removeEventListener("resize", measure);
      table.removeAttribute("data-pinned");
      table.style.removeProperty("--mca-head-height");
    };
  }, [grid, stacked]);
}

// The glyph on a mod's link: an arrow leaving a box, in the Tool glyphs'
// stroke. The link's own words say it opens a new tab.
function NewTabGlyph() {
  return (
    <svg className="mca-newtab" viewBox="0 0 32 32" strokeWidth="4" aria-hidden="true" focusable="false">
      <path d="M14 8H9a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-5M19 6h7v7M26 6 15 17" />
    </svg>
  );
}

// calm: the panel isn't a failure (a list with nothing in it yet), so it is
// read in its turn instead of interrupting as an alert. className adds the
// Mods section's notice look to a panel that sits in that section.
function Problem({
  title,
  detail,
  titleRef,
  calm,
  className,
  children,
}: {
  title: string;
  detail?: string;
  titleRef?: React.RefObject<HTMLParagraphElement | null>;
  calm?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className ? `lobby-problem ${className}` : "lobby-problem"}>
      <div className="mc-problem-says" role={calm ? undefined : "alert"}>
        <p ref={titleRef} className="lobby-problem-title" tabIndex={-1}>
          {title}
        </p>
        {detail && <p>{detail}</p>}
      </div>
      {children}
    </div>
  );
}
