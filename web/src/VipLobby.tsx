import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref } from "react";
import { ControlDeck, LaunchScreen, Marquee, Selector } from "./CabinetArt";
import { spokenLines, type Lines } from "./glance";
import { ToolGlyph } from "./glyphs";
import { NextGames } from "./NextGames";
import { Robot } from "./Robot";
import { SignOut } from "./SignOut";
import { SECTIONS, type Collection, type ToolEntry } from "./tools";
import { useCabinet } from "./useCabinet";
import { Identity } from "./Identity";

const [YOURS, ADMIN] = SECTIONS;

// retries counts the checks that failed again after the first failure, so
// the page can say the check ran again rather than look unchanged, and after
// the second say what else to try. email is whose Tools and lines these are.
// lines come after the Tools, and a Tool without one shows its tagline.
export type LobbyState =
  | { kind: "checking" }
  | { kind: "failed"; retrying: boolean; retries: number }
  | { kind: "ready"; email: string; collection: Collection; lines: Lines };

// Whether the Member paused the marquee's lights, remembered on this browser
// only.
const REMEMBERED = "lobby-lights";

function usePausedLights() {
  const [paused, setPaused] = useState(false);
  // Read after the first paint, so the prerendered page and the browser agree.
  useEffect(() => {
    try {
      setPaused(window.localStorage.getItem(REMEMBERED) === "paused");
    } catch {
      // Nothing is remembered here, so the lights play.
    }
  }, []);
  const toggle = () => {
    setPaused(!paused);
    try {
      if (paused) window.localStorage.removeItem(REMEMBERED);
      else window.localStorage.setItem(REMEMBERED, "paused");
    } catch {
      // Not remembered; the choice still holds on this page.
    }
  };
  return { paused, toggle };
}

export function VipLobby({
  state,
  onRetry,
  problemRef,
}: {
  state: LobbyState;
  onRetry?: () => void;
  problemRef?: Ref<HTMLDivElement>;
}) {
  const root = useRef<HTMLDivElement>(null);
  const ready = state.kind === "ready";
  const { paused, toggle } = usePausedLights();
  useCabinet(root, ready, paused);
  const shown = ready ? [...state.collection.yours, ...state.collection.admin] : [];

  return (
    <div className="lobby lobby-cabinet" ref={root}>
      <header className="lobby-header">
        <div className="lobby-header-inner">
          <Identity member current />
          {/* Before the marquee and the tiles, so the keyboard reaches it first
              (WCAG 2.2.2, technique G186). */}
          <button className="quiet-button lobby-lights" type="button" onClick={toggle}>
            {paused ? "Play lights" : "Pause lights"}
          </button>
          <SignOut />
        </div>
      </header>

      <main className="lobby-main" aria-busy={state.kind === "checking" ? true : undefined}>
        <div className="lobby-intro">
          <Marquee>
            <h1 className="lobby-title">The VIP Lobby</h1>
          </Marquee>
        </div>
        <div className="lobby-collection">
          {/* One status from checking to ready, so the Tools' arrival is
              read out. Once they show, it is heard and not seen. */}
          <p className={state.kind === "checking" ? "lobby-status" : "visually-hidden"} role="status">
            {state.kind === "checking" && (
              <>
                <span className="lobby-status-dots" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
                Checking your access…
              </>
            )}
            {ready && "Your Tools are ready."}
          </p>
          {/* Here before the lines are, so their arrival is read out, once: the
              text changes only when a line does. */}
          <p className="visually-hidden" role="status">
            {ready && spokenLines(shown, state.lines)}
          </p>

          {state.kind === "failed" && (
            <div ref={problemRef} className="lobby-problem" role="alert">
              <p className="lobby-problem-title">Your access couldn’t be checked just now.</p>
              <p>
                Your Tools will show once it works. <a href="/soccer">Let’s Plan Soccer</a> is open to everyone in
                the meantime.
              </p>
              <button
                className="tactile tactile-small"
                type="button"
                onClick={onRetry}
                aria-disabled={state.retrying || undefined}
                data-busy={state.retrying || undefined}
              >
                {state.retrying ? "Checking…" : "Retry"}
              </button>
              {state.retries > 0 && !state.retrying && (
                <p className="lobby-rechecked">
                  Checked just now. We still couldn’t check your access.
                  {state.retries > 1 && " Sign out and sign in again, or let\u00a0Craig\u00a0know."}
                </p>
              )}
            </div>
          )}

          {state.kind === "ready" && (
            <>
              <ToolSection
                id="your-tools"
                title={YOURS.title}
                tools={state.collection.yours}
                lines={state.lines}
                first={0}
                // A control of its own on one tile (#241), only for the Member whose
                // grant its reads need. The key ends it when the Member changes.
                controls={state.collection.nextGames ? { soccer: <NextGames key={state.email} /> } : undefined}
              >
                {state.collection.noGrants && (
                  <p className="lobby-note">Craig hasn’t given you any Tools yet. Let’s Plan Soccer is open to everyone.</p>
                )}
              </ToolSection>
              {state.collection.admin.length > 0 && (
                <ToolSection
                  id="admin-tools"
                  title={ADMIN.title}
                  tools={state.collection.admin}
                  lines={state.lines}
                  first={state.collection.yours.length}
                />
              )}
              <Selector />
            </>
          )}
        </div>
        <ControlDeck />
      </main>

      <footer className="lobby-footer">
        <div className="lobby-footer-inner">
          <Robot className="lobby-robot" />
          <a href="/privacy">Privacy</a>
        </div>
      </footer>

      {shown.length > 0 && <LaunchScreen tools={shown} />}
    </div>
  );
}

function ToolSection({
  id,
  title,
  tools,
  lines,
  first,
  controls,
  children,
}: {
  id: string;
  title: string;
  tools: ToolEntry[];
  lines: Lines;
  first: number; // this section's first tile in the whole collection, for the boot-up stagger
  controls?: Readonly<Record<string, ReactNode>>; // a tile's own control, by Tool id, above its Open
  children?: ReactNode;
}) {
  return (
    <section className="tool-section" aria-labelledby={id}>
      <h2 id={id} className="tool-section-title" tabIndex={-1}>
        {title}
      </h2>
      <ul className="tool-grid">
        {tools.map((t, i) => {
          const under = lines[t.id] ?? t.tagline;
          return (
            <li key={t.id} className="tool-card" data-tool={t.id} style={{ "--n": first + i } as CSSProperties}>
              <div className="tool-card-name">
                <ToolGlyph glyph={t.glyph} />
                <div>
                  <h3>{t.name}</h3>
                  {/* One of Your Tools keeps this when it is empty: a line may still come. */}
                  {(under || t.section === "yours") && <p className="tool-card-tagline">{under}</p>}
                </div>
              </div>
              {controls?.[t.id]}
              <a className="tactile tactile-small" href={t.href}>
                Open<span className="visually-hidden"> {t.name}</span>
              </a>
            </li>
          );
        })}
      </ul>
      {children}
    </section>
  );
}
