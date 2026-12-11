import { useCallback, useEffect, useRef, useState } from "react";
import { collectionFor } from "./tools";
import { VipLobby, type LobbyState } from "./VipLobby";
import { signInNotice, type SignInNotice } from "./signin";
import { Welcome } from "./Welcome";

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

  // The sign-in outcome the address arrived with, kept for the first access
  // check: a browser that still carries an ended Sign-in session starts as
  // "checking", and is shown the welcome only once the server says Visitor.
  const arrived = useRef<SignInNotice | undefined>(undefined);

  const check = useCallback(async (retried = false) => {
    const id = ++latestCheck.current;
    try {
      const me = await fetchMe();
      if (id !== latestCheck.current) return;
      const notice = arrived.current;
      arrived.current = undefined;
      if (me.role === "member") {
        setView({ kind: "lobby", lobby: { kind: "ready", collection: collectionFor(me.tools ?? []) } });
      } else {
        // Signed out or expired: no private content stays on screen.
        setView({ kind: "welcome", notice });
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

  // First load: any sign-in outcome is read from the address and taken off
  // it; the welcome shows it, and the lobby asks the server who this is.
  useEffect(() => {
    const url = new URL(window.location.href);
    const notice = signInNotice(url.searchParams);
    if (url.searchParams.has("signin") || url.searchParams.has("as")) {
      url.searchParams.delete("signin");
      url.searchParams.delete("as");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
    if (initial === "checking") {
      arrived.current = notice;
      void check();
      return;
    }
    if (notice) {
      setView({ kind: "welcome", notice });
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
