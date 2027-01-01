import { AdminIcon } from "../AdminIcon";
import { useCallback, useEffect, useState } from "react";
import { useLatestRead } from "../useLatestRead";
import { TOOLS } from "../tools";
import { backendWords, calendarWords, checkedWords, getSite, siteLead, versionWords, type Site } from "./site";

// The Site card on Lobby Admin (#98): whether each Tool's backend answered a
// check just now, whether the calendars are offered, and the version
// running, so the Owner can tell whether trouble is the site or a Tool. It
// shares the Members card's shell and rows.

const nameOf = (id: string) => TOOLS.find((t) => t.id === id)?.name ?? id;

const STILL_UNCHECKED = "Checked just now. We still couldn’t check the site.";

export function SiteCard() {
  // undefined while the first check runs; null when the site couldn't say.
  const statusRead = useLatestRead();
  const [site, setSite] = useState<Site | null | undefined>(undefined);
  const [checking, setChecking] = useState(true);
  const [said, setSaid] = useState("");
  const [stillUnchecked, setStillUnchecked] = useState(false);
  // Set when Check again found a working site unable to say, so its line is
  // the alert. A first check that fails is only a status.
  const [failedOnPress, setFailedOnPress] = useState(false);

  useEffect(() => {
    const signal = statusRead.start();
    void getSite(signal).then((got) => {
      if (signal.aborted) return;
      setSite(got);
      setChecking(false);
    });
  }, [statusRead]);

  // Check again keeps the last answer on screen while it asks, then says
  // that it checked, so the same answer twice still reads as new. A check
  // the person pressed that fails is the alert.
  const again = useCallback(async () => {
    if (checking) return;
    const before = site;
    setChecking(true);
    setSaid("");
    setStillUnchecked(false);
    const signal = statusRead.start();
    const got = await getSite(signal);
    if (signal.aborted) return;
    setSite(got);
    setChecking(false);
    setSaid(got ? checkedWords(got) : "");
    setStillUnchecked(!got && before === null);
    if (got) setFailedOnPress(false);
    else if (before !== null) setFailedOnPress(true);
  }, [checking, site, statusRead]);

  return (
    <section className="mcx la-site" aria-labelledby="la-site-title">
      <h2 id="la-site-title" className="mcx-title">
        <AdminIcon name="site" />Site
      </h2>
      <p className="mcx-lead">{siteLead(window.location.host, site?.environment ?? "")}</p>
      {site === undefined && <p className="mcx-quiet">Checking the site…</p>}
      {/* The status is there before the first check answers, so a first
          check that fails is read out. */}
      <div role="status">
        {site === null && !failedOnPress && <p className="mcx-quiet">We couldn’t check the site just now.</p>}
      </div>
      {site === null && failedOnPress && (
        <p className="mcx-quiet" role="alert">
          We couldn’t check the site just now.
        </p>
      )}
      {site && (
        <dl className="mcx-list">
          {site.backends.map((b) => (
            <div key={b.tool} className="mcx-item">
              <dt className="mcx-name">{nameOf(b.tool)}</dt>
              <dd>{backendWords(b)}</dd>
            </div>
          ))}
          <div className="mcx-item">
            <dt className="mcx-name">Google and iCloud calendars</dt>
            <dd>{calendarWords(site.calendars)}</dd>
          </div>
          <div className="mcx-item">
            <dt className="mcx-name">Running version</dt>
            <dd>{versionWords(site.version)}</dd>
          </div>
        </dl>
      )}
      {site !== undefined && (
        <button
          className="quiet-button la-again"
          type="button"
          aria-disabled={checking || undefined}
          data-busy={checking || undefined}
          onClick={() => void again()}
        >
          {checking ? "Checking…" : "Check again"}
        </button>
      )}
      <p className="mcx-said" role="status">
        {said}
      </p>
      <p className="mcx-said" role="alert">
        {stillUnchecked && STILL_UNCHECKED}
      </p>
    </section>
  );
}
