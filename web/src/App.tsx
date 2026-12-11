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

// The sign-in outcomes the welcome explains. The server answers
// /?signin=<outcome> with the welcome prerendered with its notice
// (internal/web/ui.go), so the notice is there at first paint.
export const SIGN_IN_NOTICES: readonly SignInNotice[] = ["not-invited", "failed", "unavailable"];

// The sign-in outcome an address's query names, if the welcome explains it.
export function signInNotice(search: string): SignInNotice | undefined {
  const outcome = new URLSearchParams(search).get("signin");
  return SIGN_IN_NOTICES.find((notice) => notice === outcome);
}

async function fetchMe(): Promise<Me> {
  const res = await fetch("/api/me", { credentials: "same-origin", headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`access check: ${res.status}`);
  return (await res.json()) as Me;
}

export function App({ initial, notice }: { initial: Initial; notice?: SignInNotice }) {
  const [view, setView] = useState<View>(
    initial === "checking" ? { kind: "lobby", lobby: { kind: "checking" } } : { kind: "welcome", notice },
  );

  // Only the newest access check may update the screen: an older answer
  // arriving late must not restore Tools a newer check has removed.
  const latestCheck = useRef(0);

  const check = useCallback(async (retried = false) => {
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

  // First load: the lobby asks the server who this is. The welcome arrives
  // already showing any sign-in outcome, which then leaves the address.
  useEffect(() => {
    if (initial === "checking") {
      void check();
      return;
    }
    const url = new URL(window.location.href);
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
