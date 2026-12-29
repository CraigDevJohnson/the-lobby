import { useEffect, useState } from "react";
import { useLatestRead } from "./useLatestRead";
import { fetchMe, type Me } from "./me";
import { recovery, type Instead } from "./denied";

// The address and the grants are read when the panel shows and arrive after
// it, so this stands outside the panel's alert and is never read out as a new
// one.
export function DeniedHelp({ instead, pageIdentity }: { instead?: Instead; pageIdentity?: Me }) {
  const identity = useLatestRead();
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    if (pageIdentity) return;
    // Only the newest read counts, and a failed one drops the last answer:
    // the page checks access again when it is shown again, and by then
    // another Member may have signed in on this browser.
    const read = () => {
      const signal = identity.start();
      fetchMe(signal).then(
        (answer) => {
          if (!signal.aborted) setMe(answer);
        },
        () => {
          if (!signal.aborted) setMe(null);
        },
      );
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") read();
    };
    read();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [identity, pageIdentity]);
  const { email, instead: offered } = recovery(pageIdentity ?? me, instead);

  return (
    <>
      <p>Craig handles invitations. Ask him if you need access.</p>
      {email && (
        <p>
          You’re signed in as <span className="denied-address">{email}</span>. If Craig invited another address, sign
          out and sign in with that one.
        </p>
      )}
      {offered && (
        <a className="tactile tactile-small" href={offered.href}>
          {offered.label}
        </a>
      )}
    </>
  );
}
