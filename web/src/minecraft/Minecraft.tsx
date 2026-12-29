import { Activity, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Confirm } from "../Confirm";
import type { TakeFirst } from "../minecraftFirstView";
import { DeniedHelp } from "../DeniedHelp";
import { Identity } from "../Identity";
import { SignOut } from "../SignOut";
import { ToolFooter } from "../ToolChrome";
import { useAdminFile } from "./adminFile";
import { SLOW_AFTER } from "./adminTools";
import { BACK_TO_ADMIN, minecraftSignIn, tabDestination, viewPath, views, type MinecraftView, type Section } from "./adminNav";
import { beginSignOut, confirmSignOut, watchSignOut } from "./draftGuard";
import { useFocusNext } from "./focusNext";
import { Launcher } from "./Launcher";
import { grantCheck, minecraftScreen, type Held, type LostAccess } from "./launcherAccess";
import { STILL_NO_ACCESS } from "./logic";
import { Checking, Problem } from "./MinecraftStatus";
import { useShownAgain } from "./useShownAgain";

// A sent sign-out can finish on the server even if this page never hears back.
const SLOW_SIGN_OUT =
  "You may already be signed out. Keep this page open and check The Lobby in a new tab.";

function MinecraftHeader({ signedOut }: { signedOut: boolean }) {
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
          <nav className="mc-header-nav" aria-label="Account and Cabinets">
            <a className="page-back mca-back-to-tools" href="/vip">
              Back to Cabinets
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

function ViewTabs({ view, adminHash, choose }: {
  view: MinecraftView;
  adminHash: string;
  choose: (view: MinecraftView) => void;
}) {
  return (
    <div className="mc-views" role="tablist" aria-label="Minecraft">
      {views.map((id) => (
        <a
          key={id}
          href={viewPath[id] + (id === "admin" ? adminHash : "")}
          id={"tab-" + id}
          role="tab"
          aria-selected={view === id}
          aria-controls={"view-" + id}
          tabIndex={view === id ? 0 : -1}
          onKeyDown={(event) => {
            if (event.altKey || event.ctrlKey || event.metaKey) return;
            const next = tabDestination(id, event.key, views);
            if (!next && event.key !== " ") return;
            event.preventDefault();
            if (next) document.getElementById("tab-" + next)?.focus();
            else event.currentTarget.click();
          }}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            event.currentTarget.focus();
            if (id === view) return;
            history.pushState(null, "", event.currentTarget.href);
            choose(id);
          }}
        >
          {id === "worlds" ? "Worlds" : "Admin"}
        </a>
      ))}
    </div>
  );
}

// Activity disconnects its children's effects while Admin is open. Keep
// this guard outside it so a refusal still counts until this Launcher unmounts.
function WorldsView({ takeFirst, shown, onLost, wave }: { takeFirst?: TakeFirst; shown: boolean; onLost: LostAccess; wave: () => void }) {
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const lost = useCallback<LostAccess>((why) => {
    if (mounted.current) onLost(why);
  }, [onLost]);
  return (
    <Activity mode={shown ? "visible" : "hidden"}>
      <Launcher takeFirst={takeFirst} onLost={lost} wave={wave} />
    </Activity>
  );
}

// Both bookmarks open this screen. The path selects a view and the
// fragment selects a section inside Admin. Neither grants access.
export function Minecraft({ initial, signedIn, takeFirst }: {
  initial: MinecraftView;
  signedIn: boolean;
  takeFirst?: TakeFirst;
}) {
  const [view, setView] = useState(initial);
  const [held, setHeld] = useState<Held>();
  const [adminReader, setAdminReader] = useState<string>();
  const [visit, setVisit] = useState(0);
  const [entering, setEntering] = useState(false);
  const [refused, setRefused] = useState(false);
  const [retry, setRetry] = useState<"idle" | "asking" | "failed">("idle");
  const [section, setSection] = useState<Section>();
  const [hash, setHash] = useState("");
  const [columns, setColumns] = useState<number | null>(null);
  const [waves, setWaves] = useState(0);
  const wave = useCallback(() => setWaves((n) => n + 1), []);
  const problem = useRef<HTMLParagraphElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const focusNext = useFocusNext();

  const [access] = useState(() => grantCheck((next, refresh) => {
    const admin = location.pathname === viewPath.admin;
    if (next.admin === "signed-out") setHash(location.hash);
    const fallback = admin && next.launcher && next.admin === "denied";
    if (fallback) {
      // A player following an admin link can still start or join a World.
      history.replaceState(null, "", viewPath.worlds);
      setView("worlds");
    }
    setRefused(fallback);
    if (next.admin !== "granted" || (!admin && !next.launcher)) {
      setAdminReader(undefined);
      setSection(undefined);
    } else if (admin) {
      setAdminReader(next.email);
      if (refresh) setVisit((n) => n + 1);
    }
    const previous = document.activeElement;
    if (previous && previous !== document.body) {
      focusNext(() => !previous.isConnected && document.activeElement === document.body ? problem.current ?? title.current : null);
    }
    setHeld(next);
    setEntering(false);
    setRetry((before) => before === "asking" && next.admin === null ? "failed" : "idle");
  }, takeFirst));
  const lostAdmin = useCallback<LostAccess>((why) => access.lost("admin", why), [access]);
  const lostWorlds = useCallback<LostAccess>((why) => access.lost("worlds", why), [access]);

  useEffect(() => {
    const follow = () => setHash(location.hash);
    follow();
    window.addEventListener("hashchange", follow);
    void access.check();
    return () => window.removeEventListener("hashchange", follow);
  }, [access]);
  useShownAgain(() => void access.check("return"));

  // Notice a revoked grant even when an admin leaves a section open
  // without using it. Only check identity, never repeat the section reads.
  useEffect(() => {
    if (held?.admin !== "granted" || entering) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void access.check("poll");
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [held, entering, access]);

  const choose = useCallback((next: MinecraftView) => {
    setView(next);
    setRefused(false);
    setEntering(next === "admin");
    if (next === "admin") void access.check("return");
  }, [access]);
  useEffect(() => {
    const follow = () => {
      const next = location.pathname === viewPath.admin ? "admin" : "worlds";
      if (next === view) return;
      choose(next);
      // For a section bookmark, the heading takes focus as soon as its
      // panel is available. Keep focus on the page title while it loads.
      const target = next === "admin" && location.hash ? title.current : document.getElementById("tab-" + next);
      target?.focus({ preventScroll: true });
    };
    window.addEventListener("popstate", follow);
    return () => window.removeEventListener("popstate", follow);
  }, [choose, view]);

  const admin = view === "admin";
  const file = useAdminFile(admin && held?.admin === "granted");
  const opened = entering ? "checking" : minecraftScreen(view, held);
  const screen = opened !== "admin" || typeof file === "object" ? opened : file === "refused" ? "unfinished" : "checking";
  const both = held?.launcher && held.admin === "granted";
  const name = admin ? "Minecraft Admin" : "Minecraft";
  useEffect(() => {
    if (screen !== "worlds") document.title = name + " · The Lobby";
  }, [name, screen]);

  return (
    <div
      className={admin || both ? "page minecraft mc-admin" : "page minecraft"}
      style={admin && columns ? ({ "--worlds": columns } as CSSProperties) : undefined}
    >
      {screen === "admin" && columns !== null && (
        <a
          className="mca-skip"
          href="#mods"
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            const mods = document.getElementById("mods");
            if (!mods || mods.closest("[hidden]")) return;
            event.preventDefault();
            mods.focus();
          }}
        >
          Skip to Mods
        </a>
      )}
      <MinecraftHeader signedOut={held ? screen === "signed-out" : !signedIn} />
      <main className="mc-main" aria-busy={screen === "checking" || undefined}>
        <div className="mc-heading">
          <h1 className="mc-title" tabIndex={-1} ref={title}>{both ? "Minecraft" : name}</h1>
          {both && <ViewTabs view={view} adminHash={section ? "#" + section : ""} choose={choose} />}
        </div>
        <noscript>
          <p className="mc-problem-inline">Turn on JavaScript to use {name}.</p>
        </noscript>
        {screen === "checking" && <Checking>Checking your access…</Checking>}
        {screen === "signed-out" && (
          <Problem
            titleRef={problem}
            title={admin ? "Sign in to use Minecraft Admin." : "Sign in to use Minecraft."}
            detail="It’s for Members Craig has invited. You’ll come back here after signing in."
          >
            <a className="tactile tactile-small" href={minecraftSignIn(view, hash)}>Sign in</a>
          </Problem>
        )}
        {screen === "denied" && (
          <Problem titleRef={problem} title="You don’t have access to this Cabinet.">
            <DeniedHelp pageIdentity={held?.me} instead={admin ? undefined : BACK_TO_ADMIN} />
          </Problem>
        )}
        {screen === "access-failed" && (
          <Problem titleRef={problem} title="We couldn’t check your access." detail="This doesn’t mean your access has changed.">
            <button
              type="button"
              className="tactile tactile-small"
              aria-disabled={retry === "asking" || undefined}
              onClick={() => {
                if (retry === "asking") return;
                setRetry("asking");
                void access.check();
              }}
            >
              {retry === "asking" ? "Checking…" : "Retry"}
            </button>
            {retry === "failed" && <p className="mc-rechecked" role="status">{STILL_NO_ACCESS}</p>}
          </Problem>
        )}
        {screen === "unfinished" && (
          <Problem titleRef={problem} title="This page didn’t finish loading.">
            <button type="button" className="tactile tactile-small" onClick={() => location.reload()}>
              Reload the page
            </button>
          </Problem>
        )}
        {refused && screen === "worlds" && (
          <p ref={problem} className="mc-problem-inline" role="alert" tabIndex={-1}>
            You don’t have access to Minecraft Admin. You can still use the world controls.
          </p>
        )}
        <div
          id="view-worlds"
          role={both ? "tabpanel" : undefined}
          aria-labelledby={both ? "tab-worlds" : undefined}
          hidden={screen !== "worlds"}
        >
          {held?.launcher && (
            <WorldsView key={held.email} takeFirst={access.takeStatus} shown={screen === "worlds"} onLost={lostWorlds} wave={wave} />
          )}
        </div>
        <div
          id="view-admin"
          role={both ? "tabpanel" : undefined}
          aria-labelledby={both ? "tab-admin" : undefined}
          hidden={screen !== "admin"}
        >
          {typeof file === "object" && (
            <file.AdminSession
              reader={held?.admin === "granted" && adminReader === held.email ? held.email : undefined}
              visit={visit}
              launcher={!!held?.launcher}
              onLost={lostAdmin}
              onColumns={setColumns}
              onSection={setSection}
              active={screen === "admin"}
            />
          )}
        </div>
      </main>
      <ToolFooter waveKey={waves} />
    </div>
  );
}
