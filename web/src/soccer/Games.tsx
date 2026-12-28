import { useEffect, useRef, useState, type RefObject } from "react";
import {
  allGames,
  fieldName,
  gameSpan,
  gameViewNote,
  gameWhen,
  hasNoGamesLeft,
  isLastKnown,
  isTeamGamesOpen,
  lastCheckedText,
  listNames,
  matchup,
  MAX_MINE,
  overlappingGames,
  plural,
  resultText,
  teamsKey,
  type Chosen,
  type Game,
  type Picks,
} from "./logic";
import { Dots, Icon, LastKnownNotice, LeagueDown, LeagueDownForTeam, ToolDown } from "./parts";
import { ShareTeams } from "./ShareTeams";

type View = "remaining" | "all";

export type RememberFailure = "add" | "full" | "league" | "gone" | null;

type RememberAction = {
  count: number;
  working: boolean;
  over: boolean;
  failure: RememberFailure;
  onRemember: () => void;
};

const checkboxId = (teamId: string, gameId: string) => `game-${teamId}-${gameId}`;

// Selected teams and their games in one card (step 2). Checkboxes select games
// for a download or a manual calendar update; each Team's list folds to its row.
export function Games({
  picks,
  daily,
  titleRef,
  rememberedIds,
  remember,
  onAddAnother,
  onToggle,
  onRetry,
  lastKnown,
  onRemove,
  onFindNextSession,
}: {
  picks: Picks;
  // Whether a Connected calendar adds this Member's new games every day.
  daily: "connected" | "available" | "none";
  titleRef: RefObject<HTMLHeadingElement | null>;
  rememberedIds?: ReadonlySet<string>;
  remember?: RememberAction;
  onAddAnother: () => void;
  onToggle: (gameId: string, on: boolean) => void;
  onRetry: (teamId: string) => void;
  // Asks the league again for every Team the outage touched.
  lastKnown: { asking: boolean; stillDown: boolean; leagueBack: boolean; onRetry: () => void };
  onRemove: (teamId: string) => void;
  // Looks up next Session's Teams for a Team whose Session has ended.
  onFindNextSession?: (teamID: string) => void;
}) {
  const [view, setView] = useState<View>("remaining");
  // Teams the person has opened or closed; the rest follow the count default.
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  function remove(id: string) {
    const next = { ...opened };
    delete next[id];
    setOpened(next);
    onRemove(id);
  }

  // The checkbox an overlap link asked for. Each press is a new object, so
  // pressing the same link twice moves focus twice. The ring shows after a tap
  // or a click too, or nothing would mark the row.
  const [jump, setJump] = useState<{ id: string } | null>(null);
  useEffect(() => {
    if (jump) document.getElementById(jump.id)?.focus({ focusVisible: true });
  }, [jump]);

  // While any Team shows last known games there is no calendar to choose games
  // for. Choices on the other Teams stay for when there is.
  const waiting = picks.teams.some(isLastKnown);
  const live = picks.teams.filter((t) => !isLastKnown(t));
  // The notice's Retry leaves with it once the league answers.
  const wasWaiting = useRef(waiting);
  useEffect(() => {
    if (wasWaiting.current && !waiting && document.activeElement === document.body) {
      titleRef.current?.focus({ preventScroll: true });
    }
    wasWaiting.current = waiting;
  }, [waiting, titleRef]);

  const games = allGames(live);
  const choosing = !waiting || games.length > 0;
  const selected = games.filter((g) => picks.checked.has(g.id));
  const earlier = selected.filter((g) => !g.remaining).length;
  // Which chosen Teams play in each game, to say when one is shared.
  const players = new Map<string, string[]>();
  for (const t of picks.teams) for (const g of t.games) players.set(g.id, [...(players.get(g.id) ?? []), t.name]);
  const viewNote = gameViewNote(games, [...players.values()].some((names) => names.length > 1), view);
  // The first chosen Team that plays in a game: the group an overlap link opens.
  const group = new Map<string, Chosen>();
  for (const t of live) for (const g of t.games) if (!group.has(g.id)) group.set(g.id, t);
  const overlaps = overlappingGames(picks.teams, picks.checked);
  const message = useOverlapMessage(overlaps.length);
  const goTo = (game: Game) => {
    const team = group.get(game.id);
    if (!team) return;
    setOpened((o) => ({ ...o, [team.id]: true }));
    setJump({ id: checkboxId(team.id, game.id) });
  };

  return (
    <section className="soccer-card" aria-labelledby="teams-title">
      <div className="soccer-card-head">
        <h2 ref={titleRef} tabIndex={-1} id="teams-title" className="soccer-card-title soccer-task-title">
          <span className="tool-step" aria-hidden="true">2</span>
          <span>Selected teams</span>
        </h2>
        <a className="soccer-jump" href="#get-your-calendar">
          Get your calendar
        </a>
      </div>

      {waiting && <LastKnownNotice {...lastKnown} />}

      {choosing && (
        <p className="soccer-count" role="status">
          {selected.length} of {plural(games.length, "game")} selected{" "}
          {daily === "connected" ? "to add now" : "for your download"}
        </p>
      )}

      {!waiting && (
        <p className="soccer-help">
          {daily === "connected"
            ? "Choose games to copy now. Daily updates include every upcoming game for your remembered teams."
            : daily === "available"
              ? "Choose games to copy now. Connect Google or iCloud Calendar to add new games every day."
              : "Session links include all games for your chosen Teams, including games posted later."}
        </p>
      )}

      <p className="visually-hidden" role="status">
        {message}
      </p>
      {overlaps.length > 0 && (
        <div className="soccer-warning" aria-labelledby="overlap-title" role="group">
          <p id="overlap-title" className="soccer-notice-title">
            {overlapCount(overlaps.length)}
          </p>
          <p>
            Both games in each pair stay selected until you uncheck one. This covers only the games being copied now, not Session
            links or daily updates.
          </p>
          <ul className="soccer-overlaps">
            {overlaps.map(({ first, second }) => (
              <li key={`${first.id}+${second.id}`}>
                <button type="button" className="soccer-link" onClick={() => goTo(first)}>
                  {overlapLabel(first, group.get(first.id))}
                </button>{" "}
                <span>overlaps</span>{" "}
                <button type="button" className="soccer-link" onClick={() => goTo(second)}>
                  {overlapLabel(second, group.get(second.id))}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {choosing && (
        <div className="soccer-view" role="group" aria-label="Games shown">
          <button type="button" className="soccer-view-option" aria-pressed={view === "remaining"} onClick={() => setView("remaining")}>
            Remaining games
          </button>
          <button type="button" className="soccer-view-option" aria-pressed={view === "all"} onClick={() => setView("all")}>
            All games
          </button>
        </div>
      )}
      {viewNote && <p role="status" className="soccer-hint">{viewNote}</p>}
      {view === "remaining" && earlier > 0 && (
        <p className="soccer-hint">You also selected {plural(earlier, "earlier game")}, shown under All games.</p>
      )}

      <ul className="soccer-teams">
        {picks.teams.map((team) => {
          const open = isTeamGamesOpen(team.id, picks.teams.length, opened);
          return (
            <TeamGames
              key={team.id}
              team={team}
              view={view}
              open={open}
              remembered={rememberedIds?.has(team.id) ?? false}
              checked={picks.checked}
              players={players}
              onOpen={() => setOpened((o) => ({ ...o, [team.id]: !open }))}
              onShowAll={() => setView("all")}
              onToggle={onToggle}
              onRetry={() => onRetry(team.id)}
              onRemove={() => remove(team.id)}
              onFindNextSession={onFindNextSession && (() => onFindNextSession(team.id))}
            />
          );
        })}
      </ul>

      {remember && (
        <>
          <button
            type="button"
            className="quiet-button soccer-another"
            onClick={remember.onRemember}
            aria-disabled={remember.working || remember.over || undefined}
            data-busy={remember.working || undefined}
          >
            <Icon name="plus" />
            {remember.working ? "Remembering…" : `Remember ${plural(remember.count, "selected team")}`}
          </button>
          {(remember.over || remember.failure === "full") && (
            <p className="soccer-blocked">
              You can remember up to {MAX_MINE} Teams. Remove a selected or remembered Team to make room.
            </p>
          )}
          {remember.failure === "league" && (
            <LeagueDown what="Your Teams couldn’t be remembered." onRetry={remember.onRemember} />
          )}
          {remember.failure === "gone" && (
            <p className="soccer-blocked" role="alert">
              The league no longer lists a selected Team. Find its current Team ID and try again.
            </p>
          )}
          {remember.failure === "add" && (
            <ToolDown what="Your Teams couldn’t be remembered." onRetry={remember.onRemember} />
          )}
        </>
      )}

      <button type="button" className="quiet-button soccer-another" onClick={onAddAnother}>
        <Icon name="plus" />
        Add another team
      </button>
      <ShareTeams key={teamsKey(picks.teams)} ids={picks.teams.map((t) => t.id)} />

      <p className="soccer-footnote">Boise time · 45-minute games</p>
    </section>
  );
}

const overlapCount = (n: number) => `${plural(n, "pair")} of selected games ${n === 1 ? "overlaps" : "overlap"}`;

// What the overlap notice says about a game, which the list below shows under
// the Team that plays in it.
function overlapLabel(game: Game, team?: Chosen): string {
  const sides = game.home && game.away ? `${game.home} vs ${game.away}` : `${team?.name ?? ""} ${matchup(game, team?.name ?? "")}`.trim();
  return `${gameSpan(game)}, ${sides}, ${fieldName(game.field)}`;
}

// What to tell a screen reader about overlaps: when their number changes, and
// not when a toggle leaves it as it was.
function useOverlapMessage(count: number): string {
  const [message, setMessage] = useState("");
  useEffect(() => {
    setMessage((was) =>
      count > 0 ? `${overlapCount(count)}.` : was ? "No selected games overlap now." : "",
    );
  }, [count]);
  return message;
}

function TeamGames({
  team,
  view,
  open,
  remembered,
  checked,
  players,
  onOpen,
  onShowAll,
  onToggle,
  onRetry,
  onRemove,
  onFindNextSession,
}: {
  team: Chosen;
  view: View;
  open: boolean;
  remembered: boolean;
  checked: ReadonlySet<string>;
  players: ReadonlyMap<string, string[]>;
  onOpen: () => void;
  onShowAll: () => void;
  onToggle: (gameId: string, on: boolean) => void;
  onRetry: () => void;
  onRemove: () => void;
  onFindNextSession?: () => void;
}) {
  const shown = view === "all" ? team.games : team.games.filter((g) => g.remaining);
  const selected = team.games.filter((g) => checked.has(g.id)).length;
  const panel = `games-${team.id}`;
  const ended = team.state === "ready" && hasNoGamesLeft(team.games);
  const findNext = onFindNextSession && (
    <button type="button" className="soccer-link" onClick={onFindNextSession}>
      Find next Session’s team
    </button>
  );

  const summary = (
    <>
      <span className="soccer-team-name">{team.name}</span>
      <span className="soccer-team-summary">
        <TeamSummaryLine team={team} selected={selected} remembered={remembered} />
      </span>
    </>
  );

  return (
    <li className="soccer-team">
      <div className="soccer-team-row">
        <h3 className="soccer-team-heading">
          {team.state === "ready" ? (
            <button type="button" className="soccer-team-toggle" aria-expanded={open} aria-controls={panel} onClick={onOpen}>
              {summary}
              <Icon name="chevron" />
            </button>
          ) : (
            <span className="soccer-team-static">{summary}</span>
          )}
        </h3>
        <button type="button" className="soccer-remove" aria-label={`Remove ${team.name}`} onClick={onRemove}>
          <Icon name="close" />
        </button>
      </div>

      {team.state === "failed" && (
        <div className="soccer-notice soccer-alert" role="alert">
          <p className="soccer-notice-title">
            {team.problem === "gone" ? `The league no longer lists ${team.name}.` : `Games for ${team.name} didn’t load.`}
          </p>
          <p>
            {team.problem === "gone" ? (
              "Its Team ID may be from an earlier Session. Remove it, then find the Team again."
            ) : (
              <>
                {team.problem === "league" ? <LeagueDownForTeam /> : "Let’s Plan Soccer isn’t answering right now."} Your
                other Teams and choices are still here.
              </>
            )}
          </p>
          {team.problem !== "gone" && (
            <button type="button" className="quiet-button" onClick={onRetry}>
              Retry<span className="visually-hidden"> {team.name}</span>
            </button>
          )}
        </div>
      )}

      {team.state === "ready" && (
        <div id={panel} hidden={!open}>
          {team.games.length === 0 && (
            <p className="soccer-empty">
              The league hasn’t posted games for this Team yet. A Session link includes games the league posts later.
            </p>
          )}

          {team.games.length > 0 && shown.length === 0 && (
            <div className="soccer-empty">
              <p>No remaining games. The Session may be finished.</p>
              <div className="soccer-empty-actions">
                <button type="button" className="soccer-link" onClick={onShowAll}>
                  Show all games
                </button>
                {findNext}
              </div>
            </div>
          )}

          {shown.length > 0 && (
            <ul className="soccer-games">
              {shown.map((g) => (
                <GameRow
                  key={g.id}
                  game={g}
                  team={team}
                  others={(players.get(g.id) ?? []).filter((n) => n !== team.name)}
                  on={checked.has(g.id)}
                  inputId={checkboxId(team.id, g.id)}
                  onToggle={isLastKnown(team) ? undefined : onToggle}
                />
              ))}
            </ul>
          )}
          {ended && shown.length > 0 && findNext && <p className="soccer-hint">{findNext}</p>}
        </div>
      )}
    </li>
  );
}

function TeamSummaryLine({ team, selected, remembered }: { team: Chosen; selected: number; remembered: boolean }) {
  if (team.state === "loading") {
    return (
      <span className="soccer-inline-status" role="status">
        <Dots />
        Loading games…
        <span className="visually-hidden"> for {team.name}</span>
      </span>
    );
  }
  if (team.state === "failed") {
    return <span>{team.problem === "gone" ? "No longer listed by the league" : "Games didn’t load"}</span>;
  }
  return (
    <>
      {team.division?.name && <span>{team.division.name}</span>}
      <span>
        {team.lastKnown
          ? lastCheckedText(team.games.length, team.lastKnown.checkedOn)
          : team.games.length === 0
            ? "No games posted yet"
            : `${selected} of ${team.games.length} selected`}
      </span>
      {hasNoGamesLeft(team.games) && <span>No games left</span>}
      {remembered && <span>Remembered</span>}
    </>
  );
}

function GameRow({
  game,
  team,
  others,
  on,
  inputId,
  onToggle,
}: {
  game: Game;
  team: Chosen;
  // Other chosen Teams in this game: it is one game, checked once for both.
  others: string[];
  on: boolean;
  inputId: string;
  // Left out for last known games, which are only to read.
  onToggle?: (id: string, on: boolean) => void;
}) {
  const when = gameWhen(game.start);
  const result = resultText(game);
  const Row = onToggle ? "label" : "div";
  return (
    <li>
      <Row className="soccer-game">
        {onToggle && <input id={inputId} type="checkbox" checked={on} onChange={(e) => onToggle(game.id, e.target.checked)} />}
        <span className="soccer-game-text">
          <span className="soccer-game-when">
            {when ? (
              <>
                <span>{when.date}</span>
                <span>{when.time}</span>
              </>
            ) : (
              <span>Time not posted</span>
            )}
            {!game.remaining && <span className="soccer-game-past">Earlier game</span>}
            {result && <span className="soccer-game-past">{result}</span>}
          </span>
          <span className="soccer-game-detail">
            <span>{matchup(game, team.name)}</span>
            <span>{fieldName(game.field)}</span>
          </span>
          {others.length > 0 && <span className="soccer-game-shared">One game, also under {listNames(others)}</span>}
        </span>
      </Row>
    </li>
  );
}
