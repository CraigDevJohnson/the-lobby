import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { collectionFor } from "./tools";
import { VipLobby, type LobbyState } from "./VipLobby";
import { Welcome, type SignInNotice } from "./Welcome";

// The server picks the first state (ADR 0003): the public welcome, or
// "checking" when the request carried a Sign-in session cookie. Only the
// answer from /api/me ever puts private Tool names on screen.
export type Initial = "welcome" | "checking";

export const titles: Record<Initial, string> = {
  welcome: "Welcome to The Lobby",
  checking: "The VIP Lobby · The Lobby",
};

// refocus marks an answer that came while focus was in the problem block,
// which the answer takes away: focus goes on to the new view's heading.
type View = ({ kind: "welcome"; notice?: SignInNotice } | { kind: "lobby"; lobby: LobbyState }) & { refocus?: boolean };

type Me = { role: "visitor" } | { role: "member"; email: string; tools?: string[] };

const NOTICES: readonly string[] = ["not-invited", "failed", "unavailable"];

async function fetchMe(): Promise<Me> {
  const res = await fetch("/api/me", { credentials: "same-origin", headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`access check: ${res.status}`);
  return (await res.json()) as Me;
}

export function App({ initial }: { initial: Initial }) {
  const [view, setView] = useState<View>(
    initial === "checking" ? { kind: "lobby", lobby: { kind: "checking" } } : { kind: "welcome" },
  );

  // Only the newest access check may update the screen: an older answer
  // arriving late must not restore Tools a newer check has removed.
  const latestCheck = useRef(0);
  const problem = useRef<HTMLDivElement>(null);

  const check = useCallback(async (retried = false) => {
    const id = ++latestCheck.current;
    try {
      const me = await fetchMe();
      if (id !== latestCheck.current) return;
      const refocus = problem.current?.contains(document.activeElement) === true;
      if (me.role === "member") {
        setView({ kind: "lobby", lobby: { kind: "ready", collection: collectionFor(me.tools ?? []) }, refocus });
      } else {
        // Signed out or expired: no private content stays on screen.
        setView({ kind: "welcome", refocus });
      }
    } catch {
      if (id !== latestCheck.current) return;
      // A failed check is never shown as an empty collection, and earlier
      // results are dropped rather than presented as still confirmed.
      setView({ kind: "lobby", lobby: { kind: "failed", retrying: false, retried } });
    }
  }, []);

  // Retry stays focusable while it checks (aria-disabled, not disabled), so
  // a second press while one is on its way does nothing. Its "Checked just
  // now" line goes while it checks and comes back if it fails again, so the
  // alert around it is spoken again each time.
  const retrying = view.kind === "lobby" && view.lobby.kind === "failed" && view.lobby.retrying;
  const retry = useCallback(() => {
    if (retrying) return;
    setView({ kind: "lobby", lobby: { kind: "failed", retrying: true } });
    void check(true);
  }, [retrying, check]);

  // First load: the welcome reads any sign-in outcome from the address; the
  // lobby asks the server who this is.
  useEffect(() => {
    if (initial === "checking") {
      void check();
      return;
    }
    const url = new URL(window.location.href);
    const notice = url.searchParams.get("signin");
    if (notice && NOTICES.includes(notice)) {
      setView({ kind: "welcome", notice: notice as SignInNotice });
    }
    if (url.searchParams.has("signin")) {
      url.searchParams.delete("signin");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
  }, [initial, check]);

  // Grants can change while the page sits open; re-check when it is shown again.
  const inLobby = view.kind === "lobby";
  useEffect(() => {
    if (!inLobby) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [inLobby, check]);

  useEffect(() => {
    document.title = titles[view.kind === "lobby" ? "checking" : "welcome"];
  }, [view.kind]);

  // Runs in the commit that takes the problem block away.
  useLayoutEffect(() => {
    if (view.refocus) document.getElementById(view.kind === "lobby" ? "your-tools" : "welcome-title")?.focus();
  }, [view]);

  return view.kind === "welcome" ? (
    <Welcome notice={view.notice} />
  ) : (
    <VipLobby state={view.lobby} onRetry={retry} problemRef={problem} />
  );
}
