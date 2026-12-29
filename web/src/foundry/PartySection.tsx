import { useEffect, useRef, useState } from "react";
import { useLatestRead } from "../useLatestRead";
import type { Access } from "./api";
import {
  asOfLine,
  getParty,
  initialPortrait,
  loadPortrait,
  NO_PORTRAIT,
  portraitFor,
  UNKNOWN_PARTY,
  type Party,
  type PortraitState,
} from "./party";

// Reads /api/foundry/party once per load and again on tab return. Renders
// nothing while unknown, absent, or paused on an inconclusive identity check.
export function GroupParty({
  visit,
  visible,
}: {
  visit: { held: Access; recapFor?: string | null };
  visible: boolean;
}) {
  const [party, setParty] = useState<Party>(UNKNOWN_PARTY);
  const partyRead = useLatestRead();

  const paused = visit.held === null && !!visit.recapFor;
  useEffect(() => {
    if (paused) {
      partyRead.cancel();
      return;
    }
    const signal = partyRead.start();
    void getParty(signal).then((next) => {
      if (!signal.aborted) setParty(next);
    });
  }, [partyRead, visit, paused]);

  return visible && !paused ? <PartySection party={party} /> : null;
}

export function PartySection({ party, now, timeZone }: { party: Party; now?: Date; timeZone?: string }) {
  if (party.kind !== "present") return null;
  return (
    <section className="fd-party" aria-labelledby="party-title">
      <h2 id="party-title" className="fd-section-title">
        Your party
      </h2>
      <p className="fd-party-as-of">
        <time dateTime={party.asOf}>{asOfLine(party.asOf, now, timeZone)}</time>
      </p>
      <ul className="fd-party-list" role="list">
        {party.members.map((member, i) => (
          <li key={`${i}-${member.name}`} className="fd-party-tile">
            <div className="fd-party-head">
              <Portrait src={member.portrait} size="member" />
              <div className="fd-party-who">
                <p className="fd-party-name">{member.name}</p>
                {member.summary && <p className="fd-party-summary">{member.summary}</p>}
              </div>
            </div>
            {member.companions.length > 0 && (
              <ul className="fd-party-companions" role="list" aria-label={`${member.name}’s companions`}>
                {member.companions.map((companion, j) => (
                  <li key={`${j}-${companion.name}`} className="fd-party-companion">
                    <Portrait src={companion.portrait} size="companion" />
                    <span className="fd-party-companion-name">{companion.name}</span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

// Reads portraits through the page's queue so a large party stays within
// READS_AT_ONCE, holding the fixed box while loading and swapping to the
// drawn placeholder when absent or failed.
function Portrait({ src, size }: { src: string | null; size: "member" | "companion" }) {
  const [state, setState] = useState<PortraitState>(() => initialPortrait(src));
  const failRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (src === null) {
      failRef.current = () => {};
      setState(NO_PORTRAIT);
      return;
    }
    const handle = loadPortrait(src, setState);
    failRef.current = handle.fail;
    return () => {
      failRef.current = () => {};
      handle.stop();
    };
  }, [src]);

  return <PortraitTile state={portraitFor(src, state)} size={size} onError={() => failRef.current()} />;
}

export function PortraitTile({
  state,
  size,
  onError,
}: {
  state: PortraitState;
  size: "member" | "companion";
  onError?: () => void;
}) {
  const px = size === "member" ? 72 : 36;
  return (
    <span className={`fd-party-frame fd-party-frame-${size}`}>
      {state.kind === "shown" ? (
        <img
          className="fd-party-portrait"
          src={state.url}
          alt=""
          width={px}
          height={px}
          decoding="async"
          onError={onError}
        />
      ) : state.kind === "none" || state.kind === "failed" ? (
        <PortraitPlaceholder />
      ) : null}
    </span>
  );
}

// Flat-drawn placeholder silhouette in the Local Co-op palette and glyph
// stroke family, kept decorative because the name sits beside it as text.
function PortraitPlaceholder() {
  return (
    <svg className="fd-party-placeholder" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" fill="var(--limb)" />
      <path
        d="M5 32c.9-6.6 5-10.2 11-10.2S26.1 25.4 27 32"
        fill="var(--leaf-soft)"
        stroke="currentColor"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx="16"
        cy="12.25"
        r="5.25"
        fill="var(--seafoam-light)"
        stroke="currentColor"
        strokeWidth="2.25"
      />
      <path
        d="M12.75 22.3 16 25.5l3.25-3.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
