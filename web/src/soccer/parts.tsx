// Small pieces the Let's Plan Soccer sections share.
import { useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import type { TeamSummary } from "./logic";

// The league's own site, for when its schedule service is not answering.
const LEAGUE_SITE = "https://www.letsplaysoccer.com/";

const LEAGUE_DOWN = "The league’s schedule service isn’t answering.";

function CheckTheLeague() {
  return (
    <>
      You can check <a href={LEAGUE_SITE}>Let’s Play Soccer</a> in the meantime.
    </>
  );
}

// A button that a line replaces once it has worked ("Added", "Remembered")
// hands that line its focus, so Tab goes on from where the button was.
// press(key) marks the button pressed, and drop(key) unmarks one that
// nothing will replace. landing(key) is the line's ref: once the line is in
// the page it takes focus, unless the person has moved focus elsewhere.
export function useHandOff() {
  const pressed = useRef(new Set<string>());
  return {
    press(key: string) {
      pressed.current.add(key);
    },
    drop(key: string) {
      pressed.current.delete(key);
    },
    landing(key: string) {
      return (line: HTMLElement | null) => {
        if (!line || !pressed.current.delete(key)) return;
        if (document.activeElement === document.body) line.focus();
      };
    },
  };
}

export function Dots() {
  return (
    <span className="lobby-status-dots" aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}

type Down = {
  onRetry?: () => void;
  what?: string;
  // What Retry retries, said only to screen readers, for a page with several.
  retryFor?: string;
  retryRef?: Ref<HTMLButtonElement>;
};

// The league's schedule service is down: say so plainly, offer a retry and
// the league's own site.
export function LeagueDown({ onRetry, what = "Teams and games can’t be looked up until it’s back.", retryFor, retryRef }: Down) {
  return (
    <div className="soccer-notice soccer-alert" role="alert">
      <p className="soccer-notice-title">{LEAGUE_DOWN}</p>
      <p>
        {what} <CheckTheLeague />
      </p>
      {onRetry && (
        <button ref={retryRef} type="button" className="quiet-button" onClick={onRetry}>
          Retry
          {retryFor && <span className="visually-hidden"> {retryFor}</span>}
        </button>
      )}
    </div>
  );
}

// The same outage, said before anyone has looked anything up. The backend may
// still find Teams in the list it keeps, and may have a Team's last known games.
export function LeagueWarning() {
  return (
    <div className="soccer-notice soccer-alert" role="status">
      <p className="soccer-notice-title">{LEAGUE_DOWN}</p>
      <p>
        You may still find your Team. Games checked in the last week show with the date they were checked. Calendars
        you’ve already set up keep their games. <CheckTheLeague />
      </p>
    </div>
  );
}

// Some Teams show their last known games. Each says when it was last checked;
// this says once what that means.
export function LastKnownNotice({
  asking,
  stillDown,
  onRetry,
  onLeaveFocused,
}: {
  asking: boolean;
  stillDown: boolean;
  onRetry: () => void;
  // Called as the notice goes away with focus still on it.
  onLeaveFocused: () => void;
}) {
  const notice = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const shown = notice.current;
    return () => {
      if (shown?.contains(document.activeElement)) onLeaveFocused();
    };
  }, [onLeaveFocused]);
  return (
    <div ref={notice} className="soccer-notice soccer-alert" role="group" aria-labelledby="last-known-title">
      <p id="last-known-title" className="soccer-notice-title">
        {LEAGUE_DOWN}
      </p>
      <p>
        Games marked “last checked” are the last ones known. Times may have changed and newer games may be missing. Check{" "}
        <a href={LEAGUE_SITE}>Let’s Play Soccer</a> before you go.
      </p>
      <button type="button" className="quiet-button" onClick={onRetry} aria-disabled={asking || undefined} data-busy={asking || undefined}>
        {asking ? "Checking…" : "Retry"}
        <span className="visually-hidden"> last known games</span>
      </button>
      <p role="status">{stillDown && "Still no answer. Try again in a few minutes."}</p>
    </div>
  );
}

// One Team's games didn't load because of the league.
export function LeagueDownForTeam() {
  return (
    <>
      {LEAGUE_DOWN} <CheckTheLeague />
    </>
  );
}

export function ToolDown({ onRetry, what = "Nothing you’ve chosen is lost.", retryFor, retryRef }: Down) {
  return (
    <div className="soccer-notice soccer-alert" role="alert">
      <p className="soccer-notice-title">Let’s Plan Soccer isn’t answering right now.</p>
      <p>{what} Please try again in a moment.</p>
      {onRetry && (
        <button ref={retryRef} type="button" className="quiet-button" onClick={onRetry}>
          Retry
          {retryFor && <span className="visually-hidden"> {retryFor}</span>}
        </button>
      )}
    </div>
  );
}

// What tells one Team from another with the same name: its division, its
// Session when the league gives one, whether it has no games left, and its
// Team ID.
export function TeamDetails({ team, noGamesLeft }: { team: TeamSummary; noGamesLeft?: boolean }) {
  const parts: ReactNode[] = [];
  if (team.division?.name) parts.push(team.division.name);
  if (team.season) parts.push(`Session ${team.season}`);
  if (noGamesLeft) parts.push("No games left");
  parts.push(`Team ID ${team.id}`);
  return (
    <>
      {parts.map((p, i) => (
        <span key={i}>{p}</span>
      ))}
    </>
  );
}

type IconName = "close" | "plus" | "chevron" | "link" | "arrow" | "download";

const PATHS: Record<IconName, string> = {
  close: "M6 6l12 12M18 6 6 18",
  plus: "M12 5v14M5 12h14",
  chevron: "M6 9.5l6 6 6-6",
  link: "M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2",
  arrow: "M4 12h15M13 5.5 19.5 12 13 18.5",
  download: "M12 4v11M7 10.5l5 5 5-5M5 20h14",
};

// Line icons in the Tool glyphs' stroke family; always decorative.
export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="soccer-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
