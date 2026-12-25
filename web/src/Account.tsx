import { useCallback, useEffect, useRef, useState } from "react";
import {
  getDevices,
  NO_OTHERS,
  rowOf,
  SIGN_OUT_OTHERS_ASK,
  signOut,
  signOutAsk,
  signOutName,
  signOutOthers,
  signOutOthersOutcome,
  signOutOutcome,
  type Answer,
  type Device,
  type Other,
} from "./myDevices";
import { Confirm } from "./Confirm";
import { useFocusNext } from "./minecraft/focusNext";
import { SignOut } from "./SignOut";
import { ToolFooter } from "./ToolChrome";
import { Identity } from "./Identity";

// Your devices: where a Member is signed in, each device by what its browser
// says it is, with a sign-out for each of the others and one for them all
// (.impeccable/surfaces/route-account.md). It is a page, not a Tool: no
// grant, and The VIP Lobby doesn't list it. The prerendered page holds
// nothing private. Who the Member is, and what they see, come from
// /api/me/devices once the site has said who is asking (ADR 0021).

type View =
  | { kind: "checking" }
  | { kind: "signed-out" }
  | { kind: "failed"; retrying: boolean }
  | { kind: "ready"; here: Device; others: Other[] };

// The one question that is open: whether to sign out the device with that
// key, or all the others.
type Asking = { key: string } | "others" | null;

const keyOf = (asking: Asking) => (asking !== null && asking !== "others" ? asking.key : null);

// All the others at once is offered from two. With one, its own row does it.
const offersAll = (others: Other[]) => others.length > 1;

// stillAsked drops a question whose device, or whose others, an answer no
// longer lists.
function stillAsked(asking: Asking, answer: Answer): Asking {
  if (answer.kind !== "devices") return null;
  if (asking === "others") return offersAll(answer.others) ? asking : null;
  return answer.others.some((o) => o.key === keyOf(asking)) ? asking : null;
}

const STILL_FAILED = "Checked just now. We still can’t read your devices.";

export function Account() {
  const [view, setView] = useState<View>({ kind: "checking" });
  const [asking, setAsking] = useState<Asking>(null);
  const [pending, setPending] = useState(false);
  const [said, setSaid] = useState("");
  // Only the newest read or change may update the screen.
  const latest = useRef(0);
  const [now, setNow] = useState(() => new Date(0));
  const title = useRef<HTMLHeadingElement>(null);
  const line = useRef<HTMLParagraphElement>(null);
  const focusNext = useFocusNext();

  // show puts an answer on screen. When what had focus goes with it, focus
  // goes to the page's title.
  const show = useCallback(
    (answer: Answer) => {
      const had = document.activeElement;
      focusNext(() => (had instanceof HTMLElement && had !== document.body && !had.isConnected ? title.current : null));
      setNow(new Date());
      setAsking((was) => stillAsked(was, answer));
      switch (answer.kind) {
        case "devices":
          setView({ kind: "ready", here: answer.here, others: answer.others });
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
  const held = asking !== null || pending || (view.kind === "failed" && view.retrying);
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

  const ask = (what: Asking) => {
    setAsking(what);
    setSaid("");
  };

  // change sends a sign-out and says what came of it. One that couldn't
  // finish may have ended some of them, so the devices are read again.
  const change = async (send: () => Promise<Answer>, outcome: (answer: Answer) => string) => {
    if (pending) return;
    setPending(true);
    latest.current++;
    const answer = await send();
    setPending(false);
    setAsking(null);
    setSaid(outcome(answer));
    if (answer.kind === "devices" || answer.kind === "signed-out") show(answer);
    else void read();
    focusNext(() => line.current);
  };

  return (
    <div className="page account">
      <header className="page-header">
        <div className="page-header-inner">
          <Identity member={view.kind !== "signed-out"} />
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
              <DeviceLines device={view.here} now={now} />
            </section>

            <section className="ac-card" aria-labelledby="ac-others">
              <h2 id="ac-others">Other devices</h2>
              {view.others.length === 0 ? (
                <p>{NO_OTHERS}</p>
              ) : (
                <ul className="mcx-list" role="list">
                  {view.others.map((o) => (
                    <li key={o.key} className="mcx-item">
                      <DeviceLines device={o} now={now} />
                      <AskedSignOut
                        label="Sign out"
                        name={signOutName(o, now)}
                        ask={signOutAsk(o, now)}
                        open={keyOf(asking) === o.key}
                        pending={pending}
                        onAsk={() => ask({ key: o.key })}
                        onKeep={() => setAsking(null)}
                        onConfirm={() => void change(() => signOut(o), (answer) => signOutOutcome(o, answer, now))}
                      />
                    </li>
                  ))}
                </ul>
              )}
              {offersAll(view.others) && (
                <AskedSignOut
                  label="Sign out other devices"
                  ask={SIGN_OUT_OTHERS_ASK}
                  open={asking === "others"}
                  pending={pending}
                  onAsk={() => ask("others")}
                  onKeep={() => setAsking(null)}
                  onConfirm={() => void change(signOutOthers, signOutOthersOutcome)}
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

function DeviceLines({ device, now }: { device: Device | Other; now: Date }) {
  const { title, days } = rowOf(device, now);
  return (
    <div className="ac-device">
      <p className="mcx-name">{title}</p>
      {days && <p className="la-meta">{days}</p>}
    </div>
  );
}

// AskedSignOut is a sign-out's button, or the question it asks in its place.
// Focus goes to the safe answer, and back to the button when that is given.
function AskedSignOut({
  label,
  name,
  ask,
  open,
  pending,
  onAsk,
  onKeep,
  onConfirm,
}: {
  label: string;
  // What the button is called aloud, where the label alone doesn't say which
  // device.
  name?: string;
  ask: { question: string; keep: string; confirm: string };
  open: boolean;
  // A sign-out is on its way, this one or another: neither can be asked for.
  pending: boolean;
  onAsk: () => void;
  onKeep: () => void;
  onConfirm: () => void;
}) {
  const opener = useRef<HTMLButtonElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const focusNext = useFocusNext();

  if (open) {
    const stay = () => {
      onKeep();
      focusNext(() => opener.current);
    };
    return <Confirm {...ask} waiting="Signing out…" pending={pending} onKeep={stay} onConfirm={onConfirm} keepRef={keep} />;
  }
  const press = () => {
    if (pending) return;
    onAsk();
    focusNext(() => keep.current);
  };
  return (
    <button ref={opener} className="quiet-button" type="button" aria-label={name} aria-disabled={pending || undefined} onClick={press}>
      {label}
    </button>
  );
}
