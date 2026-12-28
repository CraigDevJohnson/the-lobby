import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { PAGES } from "./pages";
import { Robot } from "./Robot";
import { Ground, LeftFoliage, RightFoliage } from "./Scenery";
import { isStandaloneDisplay, takeSignInNotice, watchStandaloneDisplay, type SignInNotice } from "./signin";

// What the welcome may say above Sign in: a sign-in outcome, or that sign-out
// finished (the signed-out page), before the page has read whether Sign in is
// held, while it is held, and once it is not.
export type WelcomeNotice =
  | SignInNotice
  | { kind: "signed-out" }
  | { kind: "signed-out-held" }
  | { kind: "signed-out-ready" };

type Kind = WelcomeNotice["kind"];

// What each notice says, given that notice.
const NOTICES: { [K in Kind]: (notice: Extract<WelcomeNotice, { kind: K }>) => ReactNode } = {
  "not-invited": ({ address }) =>
    `${address ?? "That address"} hasn’t been invited to The Lobby. Sign in with the address your invitation went to, or ask Craig to invite this one.`,
  failed: () => "Sign-in didn’t finish. Please try again.",
  unavailable: () => (
    <>
      Sign-in isn’t available right now. Please try again later. <a href="/soccer">Let’s Plan Soccer</a> still works
      without signing in.
    </>
  ),
  "signed-out": () => "You’re signed out on this browser. You can sign in again in a minute.",
  // The control's name stays on one line.
  "signed-out-held": () => "You’re signed out on this browser. Sign\u00a0in will be ready again in under a minute.",
  "signed-out-ready": () => "You’re signed out on this browser. You can sign in again now.",
};

function noticeText<K extends Kind>(notice: Extract<WelcomeNotice, { kind: K }>): ReactNode {
  return NOTICES[notice.kind](notice);
}

// The public front page. It arrives already showing any sign-in outcome
// (internal/web/ui.go), which then leaves the address.
export function WelcomePage({ notice }: { notice?: SignInNotice }) {
  useEffect(() => {
    document.title = PAGES.welcome.title;
    takeSignInNotice();
  }, []);
  return <VisitorWelcome notice={notice} />;
}

export function VisitorWelcome({ notice }: { notice?: SignInNotice }) {
  const standalone = useSyncExternalStore(watchStandaloneDisplay, () => isStandaloneDisplay(window), () => false);
  return <Welcome notice={notice} standalone={standalone} />;
}

// held keeps Sign in on the page: still focusable and announced as an
// unavailable link, but with no address, so neither pressing it nor opening it
// in a new tab goes anywhere.
export function Welcome({
  notice,
  held = false,
  standalone = false,
}: {
  notice?: WelcomeNotice;
  held?: boolean;
  standalone?: boolean;
}) {
  return (
    <div className="welcome">
      <div className="welcome-art" aria-hidden="true">
        <div className="welcome-sun" />
        <LeftFoliage className="welcome-leaves welcome-leaves-left" />
        <RightFoliage className="welcome-leaves welcome-leaves-right" />
      </div>

      <header className="welcome-header">
        <a className="identity" href="/">
          The Lobby
        </a>
      </header>

      <main className="welcome-main">
        <h1 id="welcome-title" className="welcome-title" tabIndex={-1}>
          <span className="welcome-title-lead">Welcome to</span> <span className="welcome-title-name">The Lobby</span>
        </h1>
        <p className="welcome-purpose">
          A shared place for family and friends to check schedules, share wish lists, and get into games.
        </p>

        {/* There from the first paint, empty until a sign-in outcome is
            read from the address after it, so the outcome is read out. */}
        <div role="status">{notice && <p className="welcome-notice">{noticeText(notice)}</p>}</div>

        <div className="welcome-action">
          <a
            className="tactile tactile-hero"
            {...(held ? { role: "link", tabIndex: 0, "aria-disabled": true } : { href: "/signin" })}
          >
            <span>Sign in</span>
            <svg className="tactile-arrow" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M4 12h15M13 5.5 19.5 12 13 18.5" />
            </svg>
          </a>
          <p className="welcome-guidance" data-standalone={standalone || undefined}>
            {standalone
              ? "This Home Screen app keeps its own sign-in. Sign in here once, and type the code from the email instead of tapping its link."
              : "Access is by invitation. Sign\u00a0in with a code we email you."}
          </p>
        </div>
      </main>

      <footer className="welcome-footer">
        <Robot className="welcome-robot" wave />
        <Ground className="welcome-ground" />
        <div className="welcome-footer-bar">
          <p className="welcome-public">
            <a href="/soccer">Let’s Plan Soccer</a>
            <span>Your team’s games, in your calendar.</span>
            <span className="welcome-public-note">No sign-in needed</span>
          </p>
          <a href="/privacy">Privacy</a>
        </div>
      </footer>
    </div>
  );
}
