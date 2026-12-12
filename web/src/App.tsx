import { useCallback, useEffect, useRef, useState } from "react";
import { PAGES } from "./pages";
import { collectionFor } from "./tools";
import { VipLobby, type LobbyState } from "./VipLobby";
import { takeSignInNotice, type SignInNotice } from "./signin";
import { Welcome } from "./Welcome";

type View = { kind: "welcome"; notice?: SignInNotice } | { kind: "lobby"; lobby: LobbyState };

type Me = { role: "visitor" } | { role: "member"; email: string; tools?: string[] };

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

// The server sends this checking state, rather than the public welcome, when
// the request carried a Sign-in session cookie (ADR 0003). Only the answer
// from /api/me ever puts private Tool names on screen.
export function App() {
  const [view, setView] = useState<View>({ kind: "lobby", lobby: { kind: "checking" } });

  // Only the newest access check may update the screen: an older answer
  // arriving late must not restore Tools a newer check has removed.
  const latestCheck = useRef(0);

  // The sign-in outcome the address arrived with, kept for the first access
  // check: a browser that still carries an ended Sign-in session starts as
  // "checking", and is shown the welcome only once the server says Visitor.
  const arrived = useRef<SignInNotice | undefined>(undefined);

  const check = useCallback(async () => {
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

  // First load: any sign-in outcome is taken off the address and kept for the
  // answer, and the server is asked who this is.
  useEffect(() => {
    arrived.current = takeSignInNotice();
    void check();
  }, [check]);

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
    document.title = PAGES[view.kind === "lobby" ? "checking" : "welcome"].title;
  }, [view.kind]);

  return view.kind === "welcome" ? (
    <Welcome notice={view.notice} />
  ) : (
    <VipLobby state={view.lobby} onRetry={retry} />
  );
}
