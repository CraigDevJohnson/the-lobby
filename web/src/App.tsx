import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLatestRead } from "./useLatestRead";
import { fetchGlance, NO_LINES } from "./glance";
import { fetchMe } from "./me";
import { PAGES } from "./pages";
import { collectionFor } from "./tools";
import { VipLobby, type LobbyState } from "./VipLobby";
import { takeSignInNotice, type SignInNotice } from "./signin";
import { VisitorWelcome } from "./Welcome";

// refocus marks an answer that came while focus was in the problem block or in
// the Next games sheet. When the answer takes that away, focus goes on to the
// new view's heading.
type View = ({ kind: "welcome"; notice?: SignInNotice } | { kind: "lobby"; lobby: LobbyState }) & { refocus?: boolean };

// The server sends this checking state at /vip, rather than the public welcome
// at /lobby, when the request carried a Sign-in session cookie (ADR 0003). Only
// the answer from /api/me ever puts private Tool names on screen.
export function App() {
  const [view, setView] = useState<View>({ kind: "lobby", lobby: { kind: "checking" } });

  // Only the newest access check may update the screen: an older answer
  // arriving late must not restore Tools a newer check has removed.
  const identity = useLatestRead();
  const glance = useLatestRead();
  const problem = useRef<HTMLDivElement>(null);

  // The sign-in outcome the address arrived with, kept for the first access
  // check: a browser that still carries an ended Sign-in session starts as
  // "checking", and is shown the welcome only once the server says Visitor.
  const arrived = useRef<SignInNotice | undefined>(undefined);

  const check = useCallback(async () => {
    glance.cancel();
    const signal = identity.start();
    try {
      const me = await fetchMe(signal);
      if (signal.aborted) return;
      const held = document.activeElement;
      const refocus = problem.current?.contains(held) === true || held?.closest(".week-sheet") != null;
      const notice = arrived.current;
      arrived.current = undefined;
      if (me.role === "member") {
        // A Member's lines already showing stay until this check's own arrive.
        setView((was) => {
          const before = was.kind === "lobby" && was.lobby.kind === "ready" && was.lobby.email === me.email ? was.lobby : null;
          return {
            kind: "lobby",
            lobby: {
              kind: "ready",
              email: me.email,
              collection: collectionFor(me.tools ?? []),
              lines: before?.lines ?? NO_LINES,
            },
            refocus,
          };
        });
      } else {
        // Signed out or expired: no private content stays on screen.
        setView({ kind: "welcome", notice, refocus });
      }
    } catch {
      if (signal.aborted) return;
      // A failed check is never shown as an empty collection, and earlier
      // results are dropped rather than presented as still confirmed. Every
      // failure after the first counts, a check on coming back to the page
      // too, so the advice a Retry earned stays through the same outage.
      setView((was) => {
        const before = was.kind === "lobby" && was.lobby.kind === "failed" ? was.lobby.retries + 1 : 0;
        return { kind: "lobby", lobby: { kind: "failed", retrying: false, retries: before } };
      });
    }
  }, [identity, glance]);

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
    arrived.current ??= takeSignInNotice();
    void check();
  }, [check]);

  // Each check that puts a Member's Tools on screen then asks for their live
  // lines, so the tiles never wait for them. Lines that come after a newer
  // check has begun are dropped, as an older check's answer is. They leave
  // refocus out: only the Tools' own arrival may move the focus.
  const collection = view.kind === "lobby" && view.lobby.kind === "ready" ? view.lobby.collection : null;
  useEffect(() => {
    if (!collection) return;
    const signal = glance.start();
    void fetchGlance(signal).then((lines) => {
      if (signal.aborted) return;
      setView((was) =>
        was.kind === "lobby" && was.lobby.kind === "ready" ? { kind: "lobby", lobby: { ...was.lobby, lines } } : was,
      );
    });
    return glance.cancel;
  }, [collection, glance]);

  // Grants can change while the page sits open; re-check when it is shown again.
  const inLobby = view.kind === "lobby";
  useEffect(() => {
    if (!inLobby) return;
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      // Keep the tiles and their lines while the header waits for fresh access.
      setView((was) =>
        was.kind === "lobby" && was.lobby.kind === "ready"
          ? { kind: "lobby", lobby: { ...was.lobby, rechecking: true } }
          : was,
      );
      void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [inLobby, check]);

  useEffect(() => {
    document.title = PAGES[view.kind === "lobby" ? "checking" : "welcome"].title;
    // A failed session deletion leaves the cookie in place. A new request
    // for /lobby would then redirect back to /vip.
    if (view.kind === "welcome") {
      window.history.replaceState(null, "", "/lobby" + window.location.search + window.location.hash);
    }
  }, [view.kind]);

  // Runs in the commit that takes the problem block or the sheet away. A sheet
  // the same Member still has stays, with its focus.
  useLayoutEffect(() => {
    if (!view.refocus || document.activeElement !== document.body) return;
    document.getElementById(view.kind === "lobby" ? "your-tools" : "welcome-title")?.focus();
  }, [view]);

  return view.kind === "welcome" ? (
    <VisitorWelcome notice={view.notice} />
  ) : (
    <VipLobby state={view.lobby} onRetry={retry} problemRef={problem} />
  );
}
