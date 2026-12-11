import { useEffect, useState } from "react";
import { fetchMe, type Me } from "./App";
import { recovery, type Instead } from "./denied";

// What a Denied panel says under its title: who to ask, which address is
// signed in, and a Tool this Member can open instead when the page names
// one. The header's Back to Tools is the one way back. The address and the
// grants are read when the panel shows and arrive after it, so this stands
// outside the panel's alert and is never read out as a new one. A read that
// fails, or finds nobody signed in, leaves the first line on its own.
export function DeniedHelp({ instead }: { instead?: Instead }) {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    // Only the newest read counts, and a failed one drops the last answer:
    // the page checks access again when it is shown again, and by then
    // another Member may have signed in on this browser.
    let latest = 0;
    const read = () => {
      const id = ++latest;
      fetchMe().then(
        (answer) => {
          if (id === latest) setMe(answer);
        },
        () => {
          if (id === latest) setMe(null);
        },
      );
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") read();
    };
    read();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      latest = -1;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  const { email, instead: offered } = recovery(me, instead);

  return (
    <>
      <p>Craig handles invitations. Ask him if you need this Tool.</p>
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
