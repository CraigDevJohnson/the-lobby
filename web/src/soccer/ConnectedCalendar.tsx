import { useEffect, useRef, useState } from "react";
import { useFocusNext } from "../minecraft/focusNext";
import {
  addToGoogle,
  addToICloud,
  disconnectGoogle,
  disconnectICloud,
  setCalendarDaily,
  ToolError,
  type CalendarProvider,
  type CalendarStatus,
  type FailureKind,
  type CalendarAdded,
} from "./api";
import { connectGoogle } from "./handoff";
import { ICloudConnect } from "./ICloudConnect";
import { addedText, downloadChoice, plural, type Picks } from "./logic";
import { Icon, LeagueDown, ToolDown } from "./parts";

const GOOGLE_BACK: Record<string, string> = {
  connected: "Google Calendar is connected. Choose a calendar below.",
  denied: "Google Calendar wasn’t connected. Connect again and allow The Lobby to add events.",
  failed: "Connecting Google Calendar didn’t work. Please try again.",
  unavailable: "Add to Google Calendar isn’t available right now.",
};

export type CalendarAction = "connect" | "daily" | "add" | "disconnect" | null;

type Outcome =
  | { kind: "notice"; text: string }
  | { kind: "added"; result: CalendarAdded; calendar: string }
  | { kind: "failed"; why: FailureKind; what: "add" | "daily" | "disconnect" };

// A request on its way keeps focus on the control that sent it: the controls
// take aria-disabled rather than disabled, and their handlers check working.
export function ConnectedCalendar({
  provider,
  status,
  onStatus,
  picks,
  count,
  myTeams,
  myTeamsFailed,
  googleBack,
  blocked,
  offersAdd,
  working,
  setWorking,
}: {
  provider: CalendarProvider;
  status: CalendarStatus;
  onStatus: (s: CalendarStatus) => void;
  picks: Picks;
  count: number;
  // How many Remembered teams the Member has, once they have been read.
  myTeams?: number;
  myTeamsFailed?: boolean;
  googleBack?: string | null;
  blocked?: string;
  // Whether chosen games can be added here at all, now or once unblocked.
  offersAdd: boolean;
  working: CalendarAction;
  setWorking: (action: CalendarAction) => void;
}) {
  const google = provider === "google";
  const name = google ? "Google Calendar" : "iCloud Calendar";
  const calendars = status.calendars ?? [];
  const saved = calendars.find((cal) => cal.id === status.calendar_id);
  const chosen = saved ?? calendars[0];
  const daily = status.daily === true && saved !== undefined;
  const paused = status.daily_unavailable === true;
  const [outcome, setOutcome] = useState<Outcome | null>(() => {
    const message = google && googleBack && GOOGLE_BACK[googleBack];
    return message && (googleBack !== "connected" || status.connected) ? { kind: "notice", text: message } : null;
  });
  // Disconnecting ends the daily update, so it asks first, with Keep
  // connected focused.
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const [moreDaily, setMoreDaily] = useState(false);
  const moreDailyId = `${provider}-daily-more`;
  const disconnectButton = useRef<HTMLButtonElement>(null);
  const keepConnected = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirmingDisconnect) keepConnected.current?.focus();
  }, [confirmingDisconnect]);

  const outcomeNote = useRef<HTMLDivElement>(null);
  const focusNext = useFocusNext();

  function keep() {
    if (working) return;
    setConfirmingDisconnect(false);
    requestAnimationFrame(() => disconnectButton.current?.focus());
  }

  function failed(err: unknown, what: "add" | "daily" | "disconnect") {
    const why = err instanceof ToolError ? err.kind : "tool";
    if (why === "expired") onStatus({ available: true, connected: false, expired: true });
    else setOutcome({ kind: "failed", why, what });
  }

  async function add() {
    if (working || !chosen || blocked || count === 0) return;
    setWorking("add");
    setOutcome(null);
    try {
      const write = google ? addToGoogle : addToICloud;
      const result = await write(downloadChoice(picks), chosen.id);
      setOutcome({ kind: "added", result, calendar: chosen.name || "your calendar" });
    } catch (err) {
      failed(err, "add");
    } finally {
      setWorking(null);
    }
  }

  async function setDaily(on: boolean, id: string) {
    if (working) return;
    setWorking("daily");
    setOutcome(null);
    try {
      const now = await setCalendarDaily(provider, on, id);
      onStatus({ ...status, daily: now.daily, daily_unavailable: false, calendar_id: on ? id : status.calendar_id });
      if (paused && !on) setOutcome({ kind: "notice", text: "Daily updates are off." });
    } catch (err) {
      failed(err, "daily");
    } finally {
      setWorking(null);
    }
  }

  async function disconnect() {
    if (working) return;
    setWorking("disconnect");
    setOutcome(null);
    try {
      onStatus(await (google ? disconnectGoogle() : disconnectICloud()));
      setConfirmingDisconnect(false);
      setOutcome({
        kind: "notice",
        text: google
          ? "Disconnected. Games already added stay in your calendar."
          : "Disconnected. Games already added stay in your calendar. Remove the app-specific password at account.apple.com to end it at Apple.",
      });
      // The pressed button goes with the connection, and the outcome line
      // that takes focus is the new one in the same commit.
      focusNext(() => outcomeNote.current);
    } catch (err) {
      failed(err, "disconnect");
    } finally {
      setWorking(null);
    }
  }

  const notice = (
    <div ref={outcomeNote} tabIndex={-1} className="soccer-outcome" role="status">
      {outcome?.kind === "notice" && <p className="soccer-done">{outcome.text}</p>}
      {outcome?.kind === "added" && <p className="soccer-done">{addedText(outcome.result, outcome.calendar)}</p>}
    </div>
  );

  if (!status.connected) {
    return (
      <>
        {status.expired && (
          <p className="soccer-blocked" role="alert">
            {google
              ? "Connect Google Calendar again to add games."
              : "Apple no longer takes the password The Lobby had, so it was deleted. Connect again to add games."}
          </p>
        )}
        {google ? (
          <div className="soccer-act">
            <button
              type="button"
              className="tactile soccer-action"
              onClick={() => connectGoogle(picks)}
            >
              <span>Connect Google Calendar</span>
              <Icon name="arrow" />
            </button>
            <p className="soccer-hint">
              Choose a Google account and allow The Lobby to add events. Google may warn that the app isn’t verified
              yet.
            </p>
          </div>
        ) : (
          <ICloudConnect
            working={working === "connect"}
            onWorking={(busy) => setWorking(busy ? "connect" : null)}
            onStatus={(s) => {
              onStatus(s);
              setOutcome({ kind: "notice", text: "iCloud Calendar is connected. Choose a calendar below." });
            }}
          />
        )}
        {notice}
      </>
    );
  }

  const switchBlocked = !daily && !myTeams;
  // Why the switch can't be turned on, when that is known. While the
  // Remembered teams are still being read it just waits.
  const teamsNote = !switchBlocked ? null : myTeams === 0 ? "none" : myTeamsFailed ? "failed" : null;
  return (
    <div className="soccer-act">
      <p className="soccer-hint">
        Connected as <b>{status.account}</b>.
      </p>
      {paused && (
        <div className="soccer-notice">
          <p className="soccer-notice-title">Daily updates are paused.</p>
          <p>
            {chosen
              ? "Your saved calendar is unavailable. Choose a writable calendar and turn on daily updates to use it instead."
              : "Your saved calendar is unavailable."}{" "}
            Updates resume if the saved calendar becomes writable again.
          </p>
          <button
            type="button"
            className="quiet-button"
            aria-disabled={working !== null || undefined}
            data-busy={working === "daily" || undefined}
            onClick={() => void setDaily(false, "")}
          >
            Turn off paused daily update
          </button>
        </div>
      )}
      {chosen ? (
        <>
          <label className="soccer-label" htmlFor={`${provider}-calendar`}>
            Add to
          </label>
          <select
            id={`${provider}-calendar`}
            className="soccer-input soccer-select soccer-google-calendar"
            value={chosen.id}
            aria-disabled={working !== null || undefined}
            onChange={(e) => {
              if (working) return;
              if (daily) void setDaily(true, e.target.value);
              else {
                onStatus({ ...status, calendar_id: e.target.value });
                setOutcome(null);
              }
            }}
          >
            {calendars.map((cal) => (
              <option key={cal.id} value={cal.id}>
                {cal.name || "Untitled calendar"}
                {cal.primary ? " (main calendar)" : ""}
              </option>
            ))}
          </select>
          {offersAdd && (
            <>
              <button
                type="button"
                className="tactile soccer-action"
                onClick={() => void add()}
                aria-disabled={working !== null || !!blocked || count === 0 || undefined}
                data-busy={working === "add" || undefined}
              >
                <Icon name="plus" />
                <span>{working === "add" ? "Adding your games…" : `Add ${plural(count, "game")}`}</span>
              </button>
              {(blocked || count === 0) && (
                <p className="soccer-blocked">{blocked ?? "Choose at least one game to add now."}</p>
              )}
            </>
          )}
          <div className="soccer-also">
            <div className="soccer-daily">
              <label className="soccer-switch" data-busy={working === "daily" || undefined}>
                <span className="soccer-switch-name">Add new games every day</span>
                <span className="soccer-switch-control">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={daily}
                    aria-disabled={working !== null || switchBlocked || undefined}
                    aria-describedby={teamsNote ? "daily-about daily-teams" : "daily-about"}
                    onChange={() => {
                      if (!working && !switchBlocked) void setDaily(!daily, chosen.id);
                    }}
                  />
                  <span className="soccer-switch-track" aria-hidden="true">
                    <span className="soccer-switch-knob" />
                  </span>
                  <span className="soccer-switch-state" aria-hidden="true">
                    {daily ? "On" : "Off"}
                  </span>
                </span>
              </label>
              <span className="soccer-switch-note" role="status">
                {working === "daily" && "Saving…"}
              </span>
            </div>
            <p id="daily-about" className="soccer-hint">
              Once a day, The Lobby adds upcoming games for your remembered teams to this calendar. Updating a game the
              league moves can replace your notes and alerts.
            </p>
            <button
              type="button"
              className="soccer-disclosure"
              aria-expanded={moreDaily}
              aria-controls={moreDailyId}
              onClick={() => setMoreDaily((open) => !open)}
            >
              <span>More about daily updates</span>
              <Icon name="chevron" />
            </button>
            <div id={moreDailyId} className="soccer-disclosure-body" hidden={!moreDaily}>
              <p className="soccer-hint">
                When the league moves a game, The Lobby updates it and emails you what changed. Teams carry over when
                the league lists a clear match for the next Session. If{" "}
                {google ? "your Google sign-in" : "your app-specific password"} stops working, The Lobby turns this off
                and emails you.
              </p>
              <p className="soccer-hint">
                The daily update leaves your edits alone until the league moves a game. After the daily update has seen
                a game, you can delete it and it stays deleted.
              </p>
            </div>
            {teamsNote === "none" && (
              <p id="daily-teams" className="soccer-blocked">
                <a href="#remembered-teams">Remember a team</a> for the daily update.
              </p>
            )}
            {teamsNote === "failed" && (
              <p id="daily-teams" className="soccer-blocked">
                Your remembered teams haven’t loaded. <a href="#remembered-teams">Retry under Remembered teams</a>.
              </p>
            )}
          </div>
        </>
      ) : (
        <p className="soccer-blocked" role="status">
          This account has no writable calendars. Create one in {name}, then refresh this page.
        </p>
      )}
      {notice}
      {outcome?.kind === "failed" &&
        (outcome.why === "calendar" ? (
          <p className="soccer-blocked" role="alert">
            That calendar can’t take new events. Pick another calendar, then try again.
          </p>
        ) : outcome.what === "add" && outcome.why === "league" ? (
          <LeagueDown what="Your games couldn’t be added." onRetry={() => void add()} />
        ) : (
          <ToolDown
            what={
              outcome.what === "daily"
                ? "The daily update wasn’t changed."
                : outcome.what === "disconnect"
                  ? `${name} is still connected.`
                  : "Your games weren’t added."
            }
            onRetry={outcome.what === "add" ? () => void add() : undefined}
          />
        ))}
      <div className="soccer-also">
        {confirmingDisconnect ? (
          <div
            className="soccer-confirm-wrap"
            onKeyDown={(e) => {
              if (e.key === "Escape" && !working) {
                e.preventDefault();
                keep();
              }
            }}
          >
            <p id={`${provider}-disconnect-warning`} className="soccer-warning">
              Disconnect {name}? {daily && "The daily update stops adding new games. "}
              {google
                ? "The Lobby gives up its access."
                : "To end the app-specific password at Apple, remove it at account.apple.com."}{" "}
              Games already added stay in your calendar.
            </p>
            <div className="soccer-confirm">
              <button
                ref={keepConnected}
                type="button"
                className="quiet-button"
                aria-disabled={working !== null || undefined}
                onClick={keep}
              >
                Keep connected
              </button>
              <button
                type="button"
                className="quiet-button soccer-danger-button"
                aria-describedby={`${provider}-disconnect-warning`}
                aria-disabled={working !== null || undefined}
                data-busy={working === "disconnect" || undefined}
                onClick={() => void disconnect()}
              >
                {working === "disconnect" ? "Disconnecting…" : `Disconnect ${name}`}
              </button>
            </div>
          </div>
        ) : (
          <button
            ref={disconnectButton}
            type="button"
            className="quiet-button soccer-also-action"
            aria-disabled={working !== null || undefined}
            onClick={() => {
              if (!working) setConfirmingDisconnect(true);
            }}
          >
            Disconnect {name}…
          </button>
        )}
      </div>
    </div>
  );
}
