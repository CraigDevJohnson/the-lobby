import { useSyncExternalStore } from "react";
import { signInHeld } from "./signin";
import { ACCESS_LOGOUT } from "./SignOut";
import { Welcome, type WelcomeNotice } from "./Welcome";

// The site holds Sign in for a minute after signing out, then lets it go.
type Hold = "held" | "ready";

const NOTICE: Record<Hold, WelcomeNotice> = {
  held: { kind: "signed-out-held" },
  ready: { kind: "signed-out-ready" },
};

const everySecond = (onChange: () => void) => {
  const timer = window.setInterval(onChange, 1000);
  return () => window.clearInterval(timer);
};
const readHold = (): Hold => (signInHeld(document.cookie) ? "held" : "ready");
const notRead = () => undefined;

// Where sign-out lands (POST /signout), and where a Sign in in the minute
// after goes back to. The site has already ended its own Sign-in session; the
// hidden frame opens Cloudflare Access's logout address (ACCESS_LOGOUT) to
// end Access's sign-in too. Access may still accept that sign-in for up to 30
// seconds, so the site holds Sign in for a minute (internal/web, the
// signed-out mark). A frame rather than a script, so it works without
// JavaScript, and the person stays on The Lobby.
//
// The page can't read the site's mark, so it looks once a second for the copy
// the site sets beside it, and holds Sign in while the browser keeps it. The
// prerendered page, and the page without JavaScript, has not looked: it shows
// a plain Sign in and words true either way, and the site sends a Sign in
// pressed too soon back here.
export function SignedOut() {
  const hold = useSyncExternalStore<Hold | undefined>(everySecond, readHold, notRead);
  return (
    <>
      <Welcome notice={hold ? NOTICE[hold] : { kind: "signed-out" }} held={hold === "held"} />
      <iframe src={ACCESS_LOGOUT} title="Ending Cloudflare’s sign-in" hidden tabIndex={-1} />
    </>
  );
}
