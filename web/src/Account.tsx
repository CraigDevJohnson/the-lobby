import { useCallback, useEffect, useRef, useState } from "react";
import { getDevices, othersLine, signOutOthers, signOutOutcome, SIGN_OUT_ASK, usedLine, type Answer, type Other } from "./myDevices";
import { Confirm } from "./Confirm";
import { useFocusNext } from "./minecraft/focusNext";
import { SignOut } from "./SignOut";
import { ToolFooter } from "./ToolChrome";

// Your devices: where a Member is signed in, and one button to sign out the
// others. It is a page, not a Tool: no grant, and The VIP Lobby doesn't list
// it. The prerendered page holds nothing private. Who the Member is, and
// what they see, come from /api/me/devices once the site has said who is
// asking (ADR 0021).

type View =
  | { kind: "checking" }
  | { kind: "signed-out" }
  | { kind: "failed"; retrying: boolean }
  | { kind: "ready"; others: Other[] };

const STILL_FAILED = "Checked just now. We still can’t read your devices.";

export function Account() {
  const [view, setView] = useState<View>({ kind: "checking" });
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [said, setSaid] = useState("");
  // Only the newest read or change may update the screen.
  const latest = useRef(0);
  const [now, setNow] = useState(() => new Date(0));
  const title = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const line = useRef<HTMLParagraphElement>(null);
  const focusNext = useFocusNext();

  // show puts an answer on screen. When what had focus goes with it, focus
  // goes to the page's title.
  const show = useCallback(
    (answer: Answer) => {
      const had = document.activeElement;
      focusNext(() => (had instanceof HTMLElement && had !== document.body && !had.isConnected ? title.current : null));
      setNow(new Date());
      if (answer.kind !== "devices" || answer.others.length === 0) setAsking(false);
      switch (answer.kind) {
        case "devices":
          setView({ kind: "ready", others: answer.others });
          break;
        case "signed-out":
          setView({ kind: "signed-out" });
          break;
        default:
          setView({ kind: "failed", retrying: false });
      }
    },
    [focusNext],
  );

  // read answers whether the devices couldn't be read.
  const read = useCallback(async () => {
    const id = ++latest.current;
    const answer = await getDevices();
    if (id !== latest.current) return false;
    show(answer);
    return answer.kind === "access-failed" || answer.kind === "unavailable";
  }, [show]);

  useEffect(() => {
    void read();
  }, [read]);

  // A page shown again, from another tab or from the browser's history, reads
  // the devices again, since one may have signed in or out meanwhile. Not
  // while the question is open or an answer is on its way.
  const held = asking || pending || (view.kind === "failed" && view.retrying);
  useEffect(() => {
    if (held) return;
    const again = () => {
      if (document.visibilityState !== "visible") return;
      setSaid("");
      void read();
    };
    const restored = (e: PageTransitionEvent) => {
      if (e.persisted) again();
    };
    document.addEventListener("visibilitychange", again);
    window.addEventListener("pageshow", restored);
    return () => {
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("pageshow", restored);
    };
  }, [held, read]);

  const retry = async () => {
    if (view.kind !== "failed" || view.retrying) return;
    setView({ kind: "failed", retrying: true });
    setSaid("");
    if (await read()) setSaid(STILL_FAILED);
  };

  const ask = () => {
    setAsking(true);
    setSaid("");
    focusNext(() => keep.current);
  };

  const stay = () => {
    setAsking(false);
    focusNext(() => opener.current);
  };

  // A sign-out that couldn't finish may have ended some of them, so the
  // devices are read again.
  const signOut = async () => {
    if (pending) return;
    setPending(true);
    latest.current++;
    const answer = await signOutOthers();
    setPending(false);
    setAsking(false);
    setSaid(signOutOutcome(answer));
    if (answer.kind === "devices" || answer.kind === "signed-out") show(answer);
    else void read();
    focusNext(() => line.current);
  };

  const others = view.kind === "ready" ? view.others : [];

  return (
    <div className="page account">
      <header className="page-header">
        <div className="page-header-inner">
          <a className="identity identity-compact" href="/">
            The Lobby
          </a>
          {/* Sign out is there from the start, so the header doesn't shift
              when the first answer lands. */}
          {view.kind !== "signed-out" && (
            <nav className="ac-header-nav" aria-label="Tools and sign out">
              <a className="page-back" href="/">
                Back to Tools
              </a>
              <SignOut devices={false} />
            </nav>
          )}
        </div>
      </header>

      <main className="ac-main" aria-busy={view.kind === "checking" ? true : undefined}>
        <h1 ref={title} className="ac-title" tabIndex={-1}>
          Your devices
        </h1>
        <p className="ac-lead">Where you’re signed in to The Lobby.</p>

        <noscript>
          <p className="ac-inline">Your devices needs JavaScript to read and change where you’re signed in.</p>
        </noscript>

        {view.kind === "checking" && (
          <p className="lobby-status ac-checking" role="status">
            <span className="lobby-status-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            Checking your devices…
          </p>
        )}

        {view.kind === "signed-out" && (
          <div className="lobby-problem">
            <div className="ac-problem-says" role="alert">
              <p className="lobby-problem-title">
                Sign in to see your devices.
              </p>
              <p>You’ll come back here after signing in.</p>
            </div>
            <a className="tactile tactile-small" href="/signin?next=/account">
              Sign in
            </a>
          </div>
        )}

        {view.kind === "failed" && (
          <div className="lobby-problem">
            <div className="ac-problem-says" role="alert">
              <p className="lobby-problem-title">
                We can’t read your devices right now.
              </p>
              <p>This doesn’t mean you’ve been signed out.</p>
            </div>
            <button
              className="tactile tactile-small"
              type="button"
              aria-disabled={view.retrying || undefined}
              data-busy={view.retrying || undefined}
              onClick={() => void retry()}
            >
              {view.retrying ? "Checking…" : "Retry"}
            </button>
          </div>
        )}

        {view.kind === "ready" && (
          <div className="ac-board">
            <section className="ac-card" aria-labelledby="ac-here">
              <h2 id="ac-here">This device</h2>
              <p>You’re signed in here.</p>
            </section>

            <section className="ac-card" aria-labelledby="ac-others">
              <h2 id="ac-others">Other devices</h2>
              <p>{othersLine(others.length)}</p>
              {others.length > 0 && (
                <ul className="ac-list">
                  {others.map((o, i) => (
                    <li key={i}>{usedLine(o.lastUsed, now)}</li>
                  ))}
                </ul>
              )}
              {others.length > 0 && !asking && (
                <button ref={opener} className="quiet-button" type="button" onClick={ask}>
                  Sign out other devices
                </button>
              )}
              {others.length > 0 && asking && (
                <Confirm
                  question={SIGN_OUT_ASK.question}
                  keep={SIGN_OUT_ASK.keep}
                  confirm={SIGN_OUT_ASK.confirm}
                  waiting="Signing out…"
                  pending={pending}
                  onKeep={stay}
                  onConfirm={() => void signOut()}
                  keepRef={keep}
                />
              )}
            </section>
          </div>
        )}

        <p ref={line} className="ac-said" role="status" tabIndex={-1}>
          {said}
        </p>
      </main>

      <ToolFooter />
    </div>
  );
}
