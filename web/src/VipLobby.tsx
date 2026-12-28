import { useEffect, useRef, useState, type CSSProperties, type Ref } from "react";
import { ControlDeck, LaunchScreen, Marquee, Selector } from "./CabinetArt";
import { spokenLines, type Lines } from "./glance";
import { ToolGlyph } from "./glyphs";
import { NextGames } from "./NextGames";
import { Robot } from "./Robot";
import { SignOut } from "./SignOut";
import type { Collection } from "./tools";
import { useCabinet } from "./useCabinet";
import { Identity } from "./Identity";

// retries counts the checks that failed again after the first failure, so
// the page can say the check ran again rather than look unchanged, and after
// the second say what else to try. email is whose Tools and lines these are.
// lines come after the Tools, and a Tool without one shows its tagline.
export type LobbyState =
  | { kind: "checking" }
  | { kind: "failed"; retrying: boolean; retries: number }
  | { kind: "ready"; email: string; collection: Collection; lines: Lines; rechecking?: boolean };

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
          <SignOut manageLobby={ready && !state.rechecking && state.collection.manageLobby} />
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
            {ready && "Your Cabinets are ready."}
          </p>
          {/* Here before the lines are, so their arrival is read out, once: the
              text changes only when a line does. */}
          <p className="visually-hidden" role="status">
            {ready && spokenLines(state.collection.tiles, state.lines)}
          </p>

          {state.kind === "failed" && (
            <div ref={problemRef} className="lobby-problem" role="alert">
              <p className="lobby-problem-title">Your access couldn’t be checked just now.</p>
              <p>
                Your Cabinets will show once it works. <a href="/soccer">Let’s Plan Soccer</a> is open to everyone in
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

          {ready && (
            <>
              <ToolSection {...state} />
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

      {ready && <LaunchScreen tools={state.collection.tiles} />}
    </div>
  );
}

function ToolSection({ collection, lines, email }: Extract<LobbyState, { kind: "ready" }>) {
  return (
    <section className="tool-section" aria-labelledby="your-tools">
      <h2 id="your-tools" className="tool-section-title" tabIndex={-1}>
        Your Cabinets
      </h2>
      <ul className="tool-grid">
        {collection.tiles.map((t, i) => (
          <li key={t.id} className="tool-card" data-tool={t.id} style={{ "--n": i } as CSSProperties}>
            <div className="tool-card-name">
              <ToolGlyph glyph={t.glyph} />
              <div>
                <h3>{t.name}</h3>
                <p className="tool-card-tagline">{lines[t.id] ?? t.tagline}</p>
              </div>
            </div>
            {t.id === "soccer" && collection.nextGames && <NextGames key={email} />}
            <a className="tactile tactile-small" href={t.href}>
              Open<span className="visually-hidden"> {t.name}</span>
            </a>
          </li>
        ))}
      </ul>
      {collection.noGrants && (
        <p className="lobby-note">Craig hasn’t given you any Cabinets yet. Let’s Plan Soccer is open to everyone.</p>
      )}
    </section>
  );
}
