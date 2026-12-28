import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusNext } from "../minecraft/focusNext";
import { removeMyTeam, revokeMyLink, type MyCalendar } from "./api";
import { retryAnnouncement, type CalendarControls } from "./calendarRead";
import {
  MAX_MINE,
  MAX_TEAMS,
  rememberedFold,
  unchosenRememberedTeams,
  type DailySupport,
  type TeamSummary,
} from "./logic";
import { Dots, Icon, ToolDown } from "./parts";

export type MineState = "loading" | "ready" | "failed";

type CalendarCheckProps = { name: string; calendar: CalendarControls | null };

// Requests on their way keep focus on the control that sent them: the
// controls take aria-disabled rather than disabled, and their handlers check
// working themselves. Remember sits under Selected teams; this card holds
// the Remembered teams and offers to choose them into the builder.
export function MyCalendarCard({
  mine,
  state,
  onRetry,
  onChange,
  say,
  dailySupport,
  selectedIds,
  onChooseTeams,
  canOpenConnected,
  onOpenConnected,
  calendars,
}: {
  mine: MyCalendar | null;
  state: MineState;
  onRetry: () => void;
  onChange: (m: MyCalendar) => boolean;
  say: (text: string) => void;
  dailySupport: DailySupport;
  // The Teams chosen in the builder, by Team ID.
  selectedIds: ReadonlySet<string>;
  onChooseTeams: (teams: TeamSummary[]) => void;
  // Whether to offer Connect Google or iCloud Calendar here, before any Team is chosen.
  canOpenConnected?: boolean;
  onOpenConnected?: () => void;
  calendars: readonly CalendarCheckProps[];
}) {
  const [working, setWorking] = useState<"remove" | "revoke" | null>(null);
  const [forgetting, setForgetting] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [revoked, setRevoked] = useState(false);
  const [failure, setFailure] = useState<"remove" | "revoke" | null>(null);
  const [userOpen, setUserOpen] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const revokeButton = useRef<HTMLButtonElement>(null);
  const keepButton = useRef<HTMLButtonElement>(null);
  const revokedNote = useRef<HTMLParagraphElement>(null);
  const focusNext = useFocusNext();
  const full = selectedIds.size >= MAX_TEAMS;
  const unchosen = mine ? unchosenRememberedTeams(mine.teams, selectedIds) : [];

  const calendarRetry = calendars.some(
    ({ calendar }) => calendar?.read.kind === "failed" || calendar?.read.kind === "retrying",
  );
  const needsAttention = calendarRetry || state === "failed" || failure !== null || confirming;
  const rememberedCount = mine?.teams.length ?? 0;
  const fold = rememberedFold({
    rememberedCount,
    selectedCount: selectedIds.size,
    needsAttention,
    userOpen,
  });

  const anySelected = selectedIds.size > 0;
  useEffect(() => {
    if (userOpen && !anySelected) setUserOpen(false);
    else if (anySelected && needsAttention) setUserOpen(true);
  }, [anySelected, needsAttention, userOpen]);

  useEffect(() => {
    function followLink() {
      if (location.hash === "#remembered-teams") setUserOpen(true);
    }
    followLink();
    window.addEventListener("hashchange", followLink);
    return () => window.removeEventListener("hashchange", followLink);
  }, []);

  const focusHeading = useCallback(() => {
    if (anySelected) setUserOpen(true);
    focusNext(() => title.current);
  }, [anySelected, focusNext]);

  // Stopping the link can't be undone, so the safe choice takes focus.
  useEffect(() => {
    if (confirming) keepButton.current?.focus();
  }, [confirming]);

  function keep() {
    if (working) return;
    setConfirming(false);
    requestAnimationFrame(() => revokeButton.current?.focus());
  }

  // The pressed Choose turns into Added, or the card folds when the first Team
  // is chosen. Focus moves to the fold button when closed, or to the next Team
  // to choose (or heading) when open.
  function choose(teams: TeamSummary[]) {
    onChooseTeams(teams);
    focusNext(() =>
      title.current?.querySelector<HTMLButtonElement>("button[aria-expanded=false]") ??
      list.current?.querySelector<HTMLButtonElement>(".soccer-add:not(:disabled)") ??
      title.current,
    );
  }

  async function remove(id: string, name: string) {
    if (working) return;
    setFailure(null);
    setWorking("remove");
    setForgetting(id);
    try {
      if (onChange(await removeMyTeam(id))) {
        say(`${name} removed from your remembered teams.`);
        // The row goes in the commit that shows the new list, so focus goes
        // to the card's heading rather than another Team's Forget.
        focusHeading();
      }
    } catch {
      setFailure("remove");
    } finally {
      setWorking(null);
      setForgetting(null);
    }
  }

  // The note that replaces the prompt is focused, so it is read once; no
  // separate announcement repeats it.
  async function revoke() {
    if (working) return;
    setFailure(null);
    setWorking("revoke");
    try {
      if (onChange(await revokeMyLink())) {
        setConfirming(false);
        setRevoked(true);
        focusNext(() => revokedNote.current);
      }
    } catch {
      setFailure("revoke");
    } finally {
      setWorking(null);
    }
  }

  return (
    <section
      id="remembered-teams"
      tabIndex={-1}
      className="soccer-card"
      aria-labelledby="mine-label"
      onFocus={(e) => {
        if (e.target === e.currentTarget && location.hash === "#remembered-teams") setUserOpen(true);
      }}
    >
      <h2 ref={title} tabIndex={-1} id="mine-title" className="soccer-card-title">
        {fold.foldable ? (
          <button
            type="button"
            className="soccer-card-toggle"
            aria-expanded={fold.open}
            aria-controls="remembered-teams-body"
            onClick={() => setUserOpen(!fold.open)}
          >
            <span className="soccer-card-toggle-label">
              <span id="mine-label">Remembered teams</span>
              <span className="soccer-card-toggle-meta">
                {" · "}
                {rememberedCount} of {MAX_MINE}
              </span>
            </span>
            <Icon name="chevron" />
          </button>
        ) : (
          <span id="mine-label">Remembered teams</span>
        )}
      </h2>
      <div id="remembered-teams-body" hidden={!fold.open}>
        <p className="soccer-help">
          Remember up to {MAX_MINE} Teams across Sessions.
          {dailySupport === "connected" &&
            " Connected calendars can add new games every day, and each Team follows its next Session when the league lists a clear match."}
          {dailySupport === "available" &&
            " Connect Google or iCloud Calendar to add new games every day and follow each Team into its next Session."}
          {dailySupport !== "connected" && mine?.url &&
            " Your old Member link follows each Team into its next Session when the league lists a clear match."}
        </p>
        {calendars.map(({ name, calendar }) =>
          calendar && (
            <CalendarCheck key={name} name={name} calendar={calendar} say={say} onFocusHeading={focusHeading} />
          ),
        )}
        {calendarRetry && (
          <p className="soccer-help">Retrying keeps your selections. You can still download games or use a Session link.</p>
        )}
        {state === "loading" && (
          <p className="soccer-status" role="status">
            <Dots /> Loading remembered teams…
          </p>
        )}
        {state === "failed" && <ToolDown what="Your remembered teams didn’t load." onRetry={onRetry} />}
        {mine?.teams.length ? (
          <ul ref={list} className="soccer-rows">
            {mine.teams.map((team) => (
              <li key={team.team_ids[0]} className="soccer-row">
                <div className="soccer-row-text">
                  <p className="soccer-row-name">{team.name}</p>
                  <p className="soccer-row-detail">
                    <span>Team ID {team.team_ids[0]}</span>
                    {team.team_ids[1] && <span>Previous Session · {team.team_ids[1]}</span>}
                  </p>
                </div>
                <div className="soccer-row-actions">
                  {selectedIds.has(team.team_ids[0]) ? (
                    <p className="soccer-added">Added</p>
                  ) : (
                    <button
                      type="button"
                      className="quiet-button soccer-add"
                      disabled={full}
                      onClick={() => choose([{ id: team.team_ids[0], name: team.name }])}
                    >
                      Choose
                      <span className="visually-hidden">
                        : {team.name}, Team ID {team.team_ids[0]}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="soccer-remove"
                    aria-label={`Forget ${team.name}`}
                    aria-disabled={working !== null || undefined}
                    data-busy={forgetting === team.team_ids[0] || undefined}
                    onClick={() => void remove(team.team_ids[0], team.name)}
                  >
                    <Icon name="close" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
        {unchosen.length > 1 && !full && (
          <button type="button" className="quiet-button soccer-another" onClick={() => choose(unchosen)}>
            Choose these teams
          </button>
        )}
        {!mine?.teams.length && state === "ready" && (
          <p className="soccer-hint">
            {selectedIds.size > 0
              ? "Use Remember under Selected teams to save your Teams for future Sessions."
              : "Find and add a Team, then remember it under Selected teams."}
          </p>
        )}
        {canOpenConnected && (
          <button type="button" className="quiet-button soccer-another" onClick={onOpenConnected}>
            Connect Google or iCloud Calendar
          </button>
        )}
        {failure === "remove" && <ToolDown what="That Team wasn’t removed." />}
        {(Boolean(mine?.url) || revoked) && (
          <div className="soccer-also">
            {mine?.url ? (
              <>
                <p className="soccer-hint">
                  If you still subscribe to your old Member link, using daily updates in the same calendar app can show
                  games twice.
                </p>
                {confirming ? (
                  <div
                    className="soccer-confirm-wrap"
                    onKeyDown={(e) => {
                      if (e.key === "Escape" && !working) {
                        e.preventDefault();
                        keep();
                      }
                    }}
                  >
                    <p id="revoke-warning" className="soccer-warning">
                      This permanently stops your old Member link. Calendars using it will stop receiving updates. Your
                      remembered teams and connected calendars stay here.
                    </p>
                    <div className="soccer-confirm">
                      <button
                        ref={keepButton}
                        type="button"
                        className="quiet-button"
                        aria-disabled={working !== null || undefined}
                        onClick={keep}
                      >
                        Keep link
                      </button>
                      <button
                        type="button"
                        className="quiet-button soccer-danger-button"
                        aria-describedby="revoke-warning"
                        onClick={() => void revoke()}
                        aria-disabled={working !== null || undefined}
                        data-busy={working === "revoke" || undefined}
                      >
                        Stop Member link permanently
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    ref={revokeButton}
                    type="button"
                    className="quiet-button soccer-also-action"
                    aria-disabled={working !== null || undefined}
                    onClick={() => {
                      if (!working) setConfirming(true);
                    }}
                  >
                    Stop old Member link…
                  </button>
                )}
                {failure === "revoke" && <ToolDown what="Your old Member link wasn’t stopped." />}
              </>
            ) : (
              <p ref={revokedNote} tabIndex={-1} className="soccer-done" role="status">
                Your old Member link has stopped working. Your remembered teams stay here.
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function CalendarCheck({
  name,
  calendar: { read, retry },
  say,
  onFocusHeading,
}: {
  name: string;
  calendar: CalendarControls;
  say: (text: string) => void;
  onFocusHeading: () => void;
}) {
  const previous = useRef(read.kind);
  useEffect(() => {
    const wasRetrying = previous.current === "retrying";
    previous.current = read.kind;
    if (!wasRetrying) return;
    const announcement = retryAnnouncement(name, read);
    if (announcement) say(announcement);
    if (read.kind === "answered" && document.activeElement === document.body) onFocusHeading();
  }, [read, name, say, onFocusHeading]);
  if (read.kind === "answered" || read.kind === "checking") return null;
  const checking = read.kind === "retrying";
  return (
    <div className="soccer-notice soccer-alert" role="alert">
      <p className="soccer-notice-title">We couldn’t check {name}.</p>
      <button
        type="button"
        className="quiet-button"
        aria-disabled={checking || undefined}
        data-busy={checking || undefined}
        onClick={retry}
      >
        {checking ? `Checking ${name}…` : `Retry ${name}`}
      </button>
    </div>
  );
}
