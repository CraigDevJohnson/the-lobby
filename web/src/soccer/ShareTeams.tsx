import { useEffect, useRef, useState } from "react";
import { browserEnv, deliverTell, supportsWebShare, type TellChannel, type TellOutcome } from "../tell";
import { teamLink } from "./logic";
import { Icon } from "./parts";

// Hands on a Team link for the chosen Teams, through the device's share sheet
// where there is one and as a copy where there isn't. The link holds nothing
// but their Team IDs, which the league makes public.
export function ShareTeams({ ids }: { ids: readonly string[] }) {
  const [outcome, setOutcome] = useState<TellOutcome>({ kind: "idle" });
  const channel = useRef<TellChannel>(null);
  const pending = useRef(false);
  const linkField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (outcome.kind === "copy-failed") linkField.current?.select();
  }, [outcome]);

  async function share() {
    if (pending.current) return;
    pending.current = true;
    setOutcome({ kind: "idle" });
    const link = teamLink(location.origin, ids);
    const env = browserEnv();
    channel.current ??= supportsWebShare(env) ? "share" : "copy";
    const result = await deliverTell(link, channel.current, env, { url: link });
    channel.current = result.channel;
    setOutcome(result.outcome);
    pending.current = false;
  }

  return (
    <>
      <button type="button" className="quiet-button soccer-another" onClick={() => void share()}>
        <Icon name="link" />
        Share these teams
      </button>
      <div role="status">
        {outcome.kind === "copied" && (
          <p className="soccer-done">Team link copied. It opens this page with these Teams chosen.</p>
        )}
        {outcome.kind === "copy-failed" && (
          <p className="soccer-done soccer-warning">
            Copying didn’t work in this browser. The Team link is selected below: copy it yourself.
          </p>
        )}
      </div>
      {outcome.kind === "copy-failed" && (
        <div className="soccer-linkbox">
          <label className="soccer-label" htmlFor="team-link">
            Team link
          </label>
          <input
            ref={linkField}
            id="team-link"
            className="soccer-input soccer-linkfield"
            type="text"
            readOnly
            value={outcome.message}
            onFocus={(e) => e.currentTarget.select()}
          />
        </div>
      )}
    </>
  );
}
