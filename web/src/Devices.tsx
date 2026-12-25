import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { canDownload, checkReadiness, type Readiness } from "./deviceStatus";
import { Robot } from "./Robot";
import { ACCESS_LOGOUT } from "./SignOut";

type Profile = {
  id: string;
  name: string;
  settingsName: string;
  file: string;
  download: string;
  before: ReactNode;
  check: ReactNode;
};

const PROFILES: Profile[] = [
  {
    id: "kids",
    name: "Kids iPad",
    settingsName: "Family iPad",
    file: "kids-ipad.mobileconfig",
    download: "Download iPad profile",
    before: (
      <>
        <h3>Before you start</h3>
        <p>
          Look for <strong>This iPad is supervised</strong> at the top of Settings. Supervision lets the profile lock
          settings. If the message is missing, stop and ask Craig. <strong>Setting up supervision erases the iPad.</strong>{" "}
          Check the backup before using Apple Configurator, Apple’s device setup app for Mac.
        </p>
        <p>
          Check Find My and iCloud Backup before installing. The profile allows app installs. To ask a parent about
          eligible downloads, turn on <strong>Ask to Buy</strong> separately in Family Sharing.
        </p>
        <h3>What changes</h3>
        <p>
          The profile locks the family’s DNS filter, which checks website names, and turns on Safari’s adult website
          filter. It adds the Cloudflare Gateway certificate so a blocked site shows the family’s block page. It blocks
          these actions on the iPad.
        </p>
        <ul className="devices-locks">
          <li>Erase the iPad</li>
          <li>Delete apps</li>
          <li>Change accounts</li>
          <li>Add a VPN, even in an app</li>
          <li>Turn on iCloud Private Relay</li>
          <li>Install more profiles by hand</li>
          <li>Remove this profile</li>
        </ul>
      </>
    ),
    check: (
      <>
        <p>
          In Settings, open <b>General</b>, then <b>VPN &amp; Device Management</b>. Check that <b>Family iPad</b> has
          no Remove Profile button. In Safari, check that a regular site opens and a site the family filter blocks shows
          the family’s block page.
        </p>
        <p>
          The block page needs the certificate trusted. Apple Configurator trusts it when it installs the profile.
          After installing with Safari, open <b>General</b>, <b>About</b>, then <b>Certificate Trust Settings</b> and
          turn on full trust for the Cloudflare Gateway certificate.
        </p>
        <p>
          On a shared iPad, <a href={ACCESS_LOGOUT}>sign out of Cloudflare Access</a> before handing it back. This signs
          you out of Access across apps.
        </p>
        <p className="devices-note">
          Updating the profile? Download it on the Mac. Connect the iPad and choose <b>Add</b>, then <b>Profiles</b> in
          Apple Configurator. Safari can only install it the first time.
        </p>
      </>
    ),
  },
  {
    id: "adult",
    name: "Adult iPhone",
    settingsName: "Family iPhone",
    file: "adult-iphone.mobileconfig",
    download: "Download iPhone profile",
    before: (
      <>
        <h3>Before you start</h3>
        <p>
          On an adult’s iPhone, install <strong>Cloudflare One Agent</strong>, the family’s web filtering app, from the
          App Store. Open it, choose Zero Trust and enter the team name <b>craigdevjohnson</b>. Sign in with your
          emailed code.
        </p>
        <h3>What changes</h3>
        <p>
          This profile adds the Cloudflare Gateway certificate so the app can check secure websites. When the app is off,
          the phone uses the family’s DNS filter to check website names. The profile doesn’t lock any settings.
        </p>
      </>
    ),
    check: (
      <>
        <p>
          In Settings, open <b>General</b>, then <b>VPN &amp; Device Management</b>. Open <b>Family iPhone</b> and check
          the subject name of the Cloudflare Gateway certificate under More Details.
        </p>
        <p>
          Go back to <b>General</b>, open <b>About</b>, then <b>Certificate Trust Settings</b>. Turn on full trust only
          for the root certificate with that name and tap <b>Continue</b>. If the name doesn’t match, stop and ask Craig.
        </p>
        <p>
          Check that the switch stays on. With the Agent connected, confirm a site the filter blocks won’t load in Safari.
        </p>
      </>
    ),
  },
];

const STATUS: Record<Readiness["kind"], string> = {
  prerendered: "",
  checking: "Checking whether profiles are ready…",
  ready: "Both profiles are ready to install.",
  "not-configured": "The profiles aren’t configured yet. Craig needs to finish setting up the downloads.",
  unknown: "We couldn’t check the profiles. If another check fails, reload this page and sign in again.",
};

export function FamilyDevices() {
  const [readiness, setReadiness] = useState<Readiness>({ kind: "prerendered" });
  const latest = useRef(0);
  const again = useRef<HTMLButtonElement>(null);
  const status = useRef<HTMLParagraphElement>(null);

  const check = useCallback(async (retry: boolean) => {
    const id = ++latest.current;
    setReadiness({ kind: "checking", again: retry });
    const answer = await checkReadiness();
    if (id !== latest.current) return;
    if (answer.kind === "ready" && again.current === document.activeElement) status.current?.focus();
    setReadiness(answer);
  }, []);

  useEffect(() => {
    void check(false);
    return () => {
      latest.current++;
    };
  }, [check]);

  const checking = readiness.kind === "checking";
  const offerAgain =
    readiness.kind === "not-configured" || readiness.kind === "unknown" || (checking && readiness.again);
  const live = canDownload(readiness);

  return (
    <div className="page">
      <header className="page-header">
        <div className="page-header-inner">
          <a className="identity identity-compact" href="/" aria-label="Back to The Lobby">
            The Lobby
          </a>
        </div>
      </header>

      <main className="devices-ground">
        <div className="devices">
          <h1 className="devices-title">Family devices</h1>
          <p className="devices-lead">
            Open this page in Safari on the <a href="#profile-kids">kids’ iPad</a> or{" "}
            <a href="#profile-adult">adult’s iPhone</a>.
          </p>
          <CopyLink scripted={readiness.kind !== "prerendered"} />
          <p className="devices-note">
            A site the kids need is blocked?{" "}
            <a href="https://github.com/CraigDevJohnson/the-lobby/blob/main/docs/family-devices.md#allow-a-site-for-the-kids">
              Allow a site for the kids
            </a>
            .
          </p>
          <div className="devices-check">
            <p ref={status} className="devices-status" data-state={readiness.kind} role="status" tabIndex={-1}>
              {STATUS[readiness.kind]}
            </p>
            {offerAgain && (
              <button
                ref={again}
                className="quiet-button"
                type="button"
                aria-disabled={checking || undefined}
                onClick={() => {
                  if (!checking) void check(true);
                }}
              >
                {checking ? "Checking…" : "Check again"}
              </button>
            )}
          </div>

          <div className="devices-list">
            {PROFILES.map((p) => (
              <section key={p.id} className="devices-profile" aria-labelledby={`profile-${p.id}`}>
                <div>
                  <h2 id={`profile-${p.id}`} className="devices-profile-name" tabIndex={-1}>
                    {p.name}
                  </h2>
                  {p.before}
                  <a
                    className="tactile tactile-small devices-download"
                    href={live ? `/admin/profiles/${p.file}` : undefined}
                    role={live ? undefined : "link"}
                    aria-disabled={!live || undefined}
                    aria-describedby={`file-${p.id}`}
                  >
                    {p.download}
                  </a>
                  <p id={`file-${p.id}`} className="devices-file">
                    {p.file}
                  </p>
                </div>
                <div>
                  <h3>Install {p.settingsName}</h3>
                  <ol className="devices-steps" role="list">
                    <li>
                      In Safari on this device, tap <b>{p.download}</b>, then <b>Allow</b>.
                    </li>
                    <li>
                      Open Settings and tap <b>Profile Downloaded</b>. Install within <b>8 minutes</b> or download it again.
                    </li>
                    <li>
                      Check the name is <b>{p.settingsName}</b>. Tap <b>Install</b> and enter the device passcode if asked.
                    </li>
                    <li>
                      Read the warning. Tap <b>Install</b> again, confirm and tap <b>Done</b>.
                    </li>
                  </ol>
                  <h3>Check it worked</h3>
                  {p.check}
                </div>
              </section>
            ))}
          </div>
        </div>
      </main>

      <footer className="page-footer">
        <div className="page-footer-inner">
          <Robot className="lobby-robot" />
        </div>
      </footer>
    </div>
  );
}

function CopyLink({ scripted }: { scripted: boolean }) {
  const [result, setResult] = useState<"copied" | "manual" | null>(null);
  const address = scripted ? window.location.origin + "/admin" : "";

  async function copy() {
    setResult(null);
    try {
      await navigator.clipboard.writeText(address);
      setResult("copied");
    } catch {
      setResult("manual");
    }
  }

  return (
    <div className="devices-handoff">
      <p>On a computer? Copy this page’s address and send it to the device.</p>
      {scripted && (
        <button className="quiet-button" type="button" onClick={copy}>
          Copy page link
        </button>
      )}
      <p role="status">
        {result === "copied" && "Link copied."}
        {result === "manual" && "Copy the address below."}
      </p>
      {result === "manual" && (
        <input
          className="devices-address"
          aria-label="Family devices page address"
          value={address}
          readOnly
          autoFocus
          onFocus={(event) => event.currentTarget.select()}
        />
      )}
    </div>
  );
}
