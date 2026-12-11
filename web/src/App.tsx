import { useCallback, useEffect, useRef, useState } from "react";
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

type View = { kind: "welcome"; notice?: SignInNotice } | { kind: "lobby"; lobby: LobbyState };

type Me = { role: "visitor" } | { role: "member"; email: string; tools?: string[] };

const NOTICES: readonly string[] = ["not-invited", "failed", "unavailable"];

// A check that hangs fails after this, so the page offers Retry instead of
// checking for ever. /api/me is two reads of the site's table: 10 s leaves
// room for a cold start and the AWS SDK's retries, well short of the
// Lambda's own 30 s limit.
const CHECK_TIMEOUT_MS = 10_000;

async function fetchMe(): Promise<Me> {
  const res = await fetch("/api/me", {
    credentials: "same-origin",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
  });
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

  const check = useCallback(async () => {
    const id = ++latestCheck.current;
    try {
      const me = await fetchMe();
      if (id !== latestCheck.current) return;
      if (me.role === "member") {
        setView({ kind: "lobby", lobby: { kind: "ready", collection: collectionFor(me.tools ?? []) } });
      } else {
        // Signed out or expired: no private content stays on screen.
        setView({ kind: "welcome" });
      }
    } catch {
      if (id !== latestCheck.current) return;
      // A failed check is never shown as an empty collection, and earlier
      // results are dropped rather than presented as still confirmed. Every
      // failure after the first counts, a check on coming back to the page
      // too, so the advice a Retry earned stays through the same outage.
      setView((was) => {
        const before = was.kind === "lobby" && was.lobby.kind === "failed" ? was.lobby.retries + 1 : 0;
        return { kind: "lobby", lobby: { kind: "failed", retrying: false, retries: before } };
      });
    }
  }, []);

  // Retry stays focusable while it checks (aria-disabled, not disabled), so
  // a second press while one is on its way does nothing. Its "Checked just
  // now" line goes while it checks and comes back if it fails again, so the
  // alert around it is spoken again each time.
  const failed = view.kind === "lobby" && view.lobby.kind === "failed" ? view.lobby : null;
  const retry = useCallback(() => {
    if (!failed || failed.retrying) return;
    setView({ kind: "lobby", lobby: { ...failed, retrying: true } });
    void check();
  }, [failed, check]);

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

  return view.kind === "welcome" ? (
    <Welcome notice={view.notice} />
  ) : (
    <VipLobby state={view.lobby} onRetry={retry} />
  );
}
