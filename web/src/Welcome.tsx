import { useEffect, useState } from "react";
import { PAGES } from "./pages";
import { Robot } from "./Robot";
import { Ground, LeftFoliage, RightFoliage } from "./Scenery";

export type SignInNotice = "not-invited" | "failed" | "unavailable";

const SIGN_IN_NOTICES: readonly string[] = ["not-invited", "failed", "unavailable"];

// What the welcome may say above Sign in: a sign-in outcome, or that sign-out
// finished (the signed-out page).
export type WelcomeNotice = SignInNotice | "signed-out";

const NOTICES: Record<WelcomeNotice, string> = {
  "not-invited": "That address hasn’t been invited to The Lobby. Try signing in with the address your invitation went to.",
  failed: "Sign-in didn’t finish. Please try again.",
  unavailable: "Sign-in isn’t available right now. Please try again later.",
  "signed-out": "You’re signed out on this browser. You can sign in again in a minute.",
};

// The public front page, which reads any sign-in outcome from the address.
export function WelcomePage() {
  const [notice, setNotice] = useState<SignInNotice>();
  useEffect(() => {
    document.title = PAGES.welcome.title;
    const url = new URL(window.location.href);
    const outcome = url.searchParams.get("signin");
    if (outcome && SIGN_IN_NOTICES.includes(outcome)) {
      setNotice(outcome as SignInNotice);
    }
    if (url.searchParams.has("signin")) {
      url.searchParams.delete("signin");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
  }, []);
  return <Welcome notice={notice} />;
}

export function Welcome({ notice }: { notice?: WelcomeNotice }) {
  return (
    <div className="welcome">
      <div className="welcome-sun" aria-hidden="true" />
      <LeftFoliage className="welcome-leaves welcome-leaves-left" />
      <RightFoliage className="welcome-leaves welcome-leaves-right" />

      <header className="welcome-header">
        <a className="identity" href="/">
          The Lobby
        </a>
      </header>

      <main className="welcome-main">
        <h1 className="welcome-title">
          <span className="welcome-title-lead">Welcome to</span> <span className="welcome-title-name">The Lobby</span>
        </h1>
        <p className="welcome-purpose">A shared place for family and friends.</p>

        {/* There from the first paint, empty until a sign-in outcome is
            read from the address after it, so the outcome is read out. */}
        <div role="status">{notice && <p className="welcome-notice">{NOTICES[notice]}</p>}</div>

        <div className="welcome-action">
          <a className="tactile tactile-hero" href="/signin">
            <span>Sign in</span>
            <svg className="tactile-arrow" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M4 12h15M13 5.5 19.5 12 13 18.5" />
            </svg>
          </a>
          <p className="welcome-guidance">Access is by invitation.</p>
        </div>
      </main>

      <footer className="welcome-footer">
        <Robot className="welcome-robot" wave />
        <Ground className="welcome-ground" />
        <div className="welcome-footer-bar">
          <p className="welcome-public">
            <a href="/soccer">Let’s Plan Soccer</a>
            <span className="welcome-public-tagline">Link. Plan. Score</span>
            <span className="welcome-public-note">No sign-in needed</span>
          </p>
          <a href="/privacy">Privacy</a>
        </div>
      </footer>
    </div>
  );
}
