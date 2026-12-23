import type { Ref } from "react";

// Cloudflare Access's logout address on this same site. Cloudflare answers it
// itself: it ends the Member's Access sign-in and clears its cookie, so the
// next Sign in asks for a new code. It never reaches the site's server.
export const ACCESS_LOGOUT = "/cdn-cgi/access/logout";

// The header's Sign out. A plain form, so it works without JavaScript, and
// the signed-out page it lands on ends Access's sign-in (SignedOut.tsx). With
// JavaScript it also starts ending it as the button is pressed, so that still
// happens if the tab is closed before the signed-out page loads. If the site
// then can't end its own session, the Member stays in The VIP Lobby on that
// session; the early logout only means their next Sign in asks for a code.
//
// Beside it, a link to Your devices, where a Member signs out their other
// devices. It sits in the form so the header has the one control it always
// had. Your devices itself leaves it out.
export function SignOut({
  devices = true,
  mayLeave,
  buttonRef,
}: {
  devices?: boolean;
  mayLeave?: () => boolean;
  buttonRef?: Ref<HTMLButtonElement>;
}) {
  const signOut = (event: React.SubmitEvent) => {
    if (mayLeave && !mayLeave()) {
      event.preventDefault();
      return;
    }
    endAccessSignIn();
  };

  return (
    <form className="signout" method="post" action="/signout" onSubmit={signOut}>
      {devices && (
        <a className="page-back signout-devices" href="/account">
          Your devices
        </a>
      )}
      <button ref={buttonRef} className="quiet-button" type="submit">
        Sign out
      </button>
    </form>
  );
}

function endAccessSignIn() {
  fetch(ACCESS_LOGOUT, { credentials: "same-origin", cache: "no-store", keepalive: true }).catch(() => {});
}
