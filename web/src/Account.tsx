import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { getDevices, othersLine, signOutOthers, signOutOutcome, SIGN_OUT_ASK, usedLine, type Answer, type Other } from "./myDevices";
import { Confirm } from "./Confirm";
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
  | { kind: "failed"; retrying: boolean; retried: boolean }
  | { kind: "ready"; others: Other[] };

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
  // Where focus goes once the render that took its place has landed.
  const [focusing, setFocusing] = useState<{ find: () => HTMLElement | null } | null>(null);
  useLayoutEffect(() => {
    focusing?.find()?.focus();
  }, [focusing]);

  const show = useCallback((answer: Answer, id: number) => {
    if (id !== latest.current) return;
    setNow(new Date());
    switch (answer.kind) {
      case "devices":
        setView({ kind: "ready", others: answer.others });
        return;
      case "signed-out":
        setView({ kind: "signed-out" });
        return;
      default:
        setView((was) => ({ kind: "failed", retrying: false, retried: was.kind === "failed" }));
    }
  }, []);

  const read = useCallback(async () => {
    const id = ++latest.current;
    show(await getDevices(), id);
  }, [show]);

  useEffect(() => {
    void read();
  }, [read]);

  // Another device may have signed in while the page sat open.
  const ready = view.kind === "ready";
  useEffect(() => {
    if (!ready) return;
    const onVisible = () => {
      if (document.visibilityState === "visible" && !pending) void read();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [ready, pending, read]);

  const retry = () => {
    if (view.kind !== "failed" || view.retrying) return;
    setView({ ...view, retrying: true });
    void read();
  };

  const ask = () => {
    setAsking(true);
    setSaid("");
    setFocusing({ find: () => keep.current });
  };

  const stay = () => {
    setAsking(false);
    setFocusing({ find: () => opener.current });
  };

  const signOut = async () => {
    if (pending) return;
    setPending(true);
    const id = ++latest.current;
    const answer = await signOutOthers();
    setPending(false);
    setAsking(false);
    setSaid(signOutOutcome(answer));
    setFocusing({ find: () => line.current });
    if (id !== latest.current) return;
    if (answer.kind === "devices" || answer.kind === "signed-out") show(answer, id);
    else void read();
  };

  // Retry goes when the devices arrive, and takes focus with it.
  const was = useRef(view.kind);
  useLayoutEffect(() => {
    if (was.current === "failed" && view.kind === "ready") title.current?.focus();
    was.current = view.kind;
  }, [view.kind]);

  const member = view.kind === "ready";
  const others = view.kind === "ready" ? view.others : [];

  return (
    <div className="page account">
      <header className="page-header">
        <div className="page-header-inner">
          <a className="identity identity-compact" href="/">
            The Lobby
          </a>
          {view.kind !== "signed-out" && (
            <nav className="ac-header-nav" aria-label="Tools and sign out">
              <a className="page-back" href="/">
                Back to Tools
              </a>
              {member && <SignOut devices={false} />}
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
              <p>This doesn’t mean anything has changed.</p>
            </div>
            <button
              className="tactile tactile-small"
              type="button"
              aria-disabled={view.retrying || undefined}
              data-busy={view.retrying || undefined}
              onClick={retry}
            >
              {view.retrying ? "Checking…" : "Retry"}
            </button>
            {view.retried && !view.retrying && (
              <p className="ac-rechecked" aria-hidden="true">
                Checked just now. We still can’t read your devices.
              </p>
            )}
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
