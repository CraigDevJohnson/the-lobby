// What the Let's Plan Soccer screen decides for itself: which games are
// checked, how a game reads, and what a download asks the backend for. The
// league, the schedules and the calendar files belong to the Tool's backend
// (ADR 0001); nothing here stands in for them.

export type Division = { id: string; name: string; code?: string; season?: string };

export type TeamSummary = { id: string; name: string; division?: Division; season?: string };

// What the backend found for a Team from an ended Session (GET
// /teams/{id}/next). "follow": one Team in the next Session has its name and
// coach. "ask": Teams have its name, but the person must choose. "none": no
// Team by that name has signed up; similar holds Teams with the same coach
// under a new name. No coach is ever named, only whether it is the same.
export type Successor = TeamSummary & { same_coach: boolean };

export type NextSessionAnswer = {
  team: TeamSummary;
  match: "follow" | "ask" | "none";
  teams: Successor[];
  similar: TeamSummary[];
};

// The score of a played game as the Team's own answer gives it (GET
// /teams/{id}): the Team's goals first, and whether it won, lost or drew.
// The answer leaves it out while a game is still to play, when the league
// gives no number or when the Team's side is unclear.
export type GameResult = { for: number; against: number; outcome: "won" | "lost" | "drew" };

export type Game = {
  id: string;
  start: string; // Boise time, with its offset
  end: string;
  field: string;
  home: string;
  away: string;
  remaining: boolean;
  result?: GameResult;
};

export type Problem = "league" | "tool" | "gone";

// Whether each game was checked, by game ID.
export type GameChoices = Readonly<Record<string, boolean>>;

// A Team someone has added, with its games once they have loaded.
// The Boise date last known games were checked, such as "Tue 15 Dec", and when
// they become too old to show, in this device's epoch milliseconds.
export type LastKnown = { checkedOn: string; until: number };

export type Chosen = TeamSummary & {
  state: "loading" | "ready" | "failed";
  problem?: Problem;
  games: Game[];
  // Set only when the games are the last known ones, shown while the league is
  // down. They are never checked for a calendar.
  lastKnown?: LastKnown;
  // The choices made before leaving to sign in or connect Google Calendar.
  // Once loaded, a game without one is checked if it remains.
  keep?: GameChoices;
};

export type Picks = {
  teams: Chosen[];
  // The games going into a download, by game ID. A Session link ignores it.
  checked: ReadonlySet<string>;
};

export type Action =
  | { type: "add"; team: TeamSummary; keep?: GameChoices }
  | { type: "loaded"; id: string; team: TeamSummary; games: Game[]; lastKnown?: LastKnown }
  | { type: "failed"; id: string; problem: Problem }
  | { type: "retry"; id: string }
  | { type: "remove"; id: string }
  | { type: "toggle"; gameId: string; on: boolean };

export const NO_PICKS: Picks = { teams: [], checked: new Set() };

// The most Teams a person can pick. The site refuses more in a download and in
// both Add routes (maxPicked in internal/soccer/soccer.go), and the backend
// refuses more in a Session link.
export const MAX_TEAMS = 10;

// The most Remembered teams My calendar holds (MaxRemembered in
// internal/soccer/member.go).
export const MAX_MINE = 10;

// Whether a Team shows last known games. While one does, the page offers no
// calendar (#342).
export const isLastKnown = (team: { lastKnown?: LastKnown }): boolean => team.lastKnown !== undefined;

// How many last known games a Team shows, always with their date.
export const lastCheckedText = (games: number, checkedOn: string): string => `${plural(games, "game")}, last checked ${checkedOn}`;

// The games a person can check: last known ones are only to read.
function choosableIds(teams: readonly Chosen[]): Set<string> {
  return new Set(teams.filter((t) => !isLastKnown(t)).flatMap((t) => t.games.map((g) => g.id)));
}

export function reduce(picks: Picks, action: Action): Picks {
  switch (action.type) {
    case "add": {
      if (picks.teams.length >= MAX_TEAMS || picks.teams.some((t) => t.id === action.team.id)) return picks;
      return { ...picks, teams: [...picks.teams, { ...action.team, keep: action.keep, state: "loading", games: [] }] };
    }
    case "loaded": {
      const team = picks.teams.find((t) => t.id === action.id);
      if (!team) return picks; // removed while its games were loading
      // Remaining games start checked, unless a choice was kept from before
      // leaving the page. A game already on screen, under this Team or another
      // chosen one, keeps whatever the person left it at.
      const seen = choosableIds(picks.teams);
      const checked = new Set(picks.checked);
      for (const g of isLastKnown(action) ? [] : action.games) {
        if (!seen.has(g.id) && (team.keep?.[g.id] ?? g.remaining)) checked.add(g.id);
      }
      const teams = picks.teams.map((t) =>
        t.id === action.id
          ? { ...t, ...action.team, state: "ready" as const, problem: undefined, games: action.games, lastKnown: action.lastKnown }
          : t,
      );
      return { teams, checked };
    }
    case "failed":
      return {
        ...picks,
        teams: picks.teams.map((t) => (t.id === action.id ? { ...t, state: "failed", problem: action.problem, games: [], lastKnown: undefined } : t)),
      };
    case "retry":
      return {
        ...picks,
        teams: picks.teams.map((t) => (t.id === action.id ? { ...t, state: "loading", problem: undefined } : t)),
      };
    case "remove": {
      const teams = picks.teams.filter((t) => t.id !== action.id);
      // Its games leave the download, except one another chosen Team plays in.
      const kept = choosableIds(teams);
      return { teams, checked: new Set([...picks.checked].filter((id) => kept.has(id))) };
    }
    case "toggle": {
      const checked = new Set(picks.checked);
      if (action.on) checked.add(action.gameId);
      else checked.delete(action.gameId);
      return { ...picks, checked };
    }
  }
}

// Every game across the chosen Teams, once each, in start order. A game
// between two chosen Teams is one game.
export function allGames(teams: readonly { games: readonly Game[] }[]): Game[] {
  const byId = new Map<string, Game>();
  for (const t of teams) for (const g of t.games) if (!byId.has(g.id)) byId.set(g.id, g);
  return [...byId.values()].sort((a, b) => a.start.localeCompare(b.start));
}

export type Overlap = { first: Game; second: Game };

// Pairs of checked games still to play, across the chosen Teams, whose times
// overlap, in start order. Times are compared as instants. A game that ends as
// another starts does not overlap it, and a game with no usable start and end
// is left out. A game two chosen Teams share is one game, so it never overlaps
// itself.
export function overlappingGames(teams: readonly Chosen[], checked: ReadonlySet<string>): Overlap[] {
  const timed: { game: Game; from: number; to: number }[] = [];
  // A last known time may be wrong, and is not for a calendar.
  for (const game of allGames(teams.filter((t) => !isLastKnown(t)))) {
    if (!game.remaining || !checked.has(game.id)) continue;
    const from = Date.parse(game.start);
    const to = Date.parse(game.end);
    if (Number.isFinite(from) && Number.isFinite(to) && to > from) timed.push({ game, from, to });
  }
  timed.sort((a, b) => a.from - b.from || a.to - b.to || a.game.id.localeCompare(b.game.id));
  const pairs: Overlap[] = [];
  timed.forEach((first, i) => {
    for (const second of timed.slice(i + 1)) {
      if (second.from >= first.to) break;
      pairs.push({ first: first.game, second: second.game });
    }
  });
  return pairs;
}

// The body of a download request. The backend puts every game starting at or
// after "since" in the file unless it is excluded, so a since before any
// Session with every unchecked game excluded asks for exactly the checked
// games.
const BEFORE_ANY_SESSION = "2000-01-01T00:00:00Z";

export function downloadChoice(picks: Picks): { team_ids: string[]; excluded: string[]; since: string } {
  return {
    team_ids: picks.teams.map((t) => t.id),
    excluded: allGames(picks.teams)
      .filter((g) => !picks.checked.has(g.id))
      .map((g) => g.id),
    since: BEFORE_ANY_SESSION,
  };
}

// A Session link belongs to a set of Teams, whatever order they were added in.
export function teamsKey(teams: readonly { id: string }[]): string {
  return teams
    .map((t) => t.id)
    .sort()
    .join(",");
}

export type TeamIDCheck = { ok: true; id: string } | { ok: false; message: string };

// A Team ID is kept as text: it is six digits and may start with a zero.
export function checkTeamID(raw: string): TeamIDCheck {
  const id = raw.trim();
  if (!/^[0-9]+$/.test(id)) return { ok: false, message: "Enter a Team ID using numbers." };
  if (id.length !== 6) return { ok: false, message: "A Team ID has 6 numbers." };
  return { ok: true, id };
}

// The Teams an ended Session's link names in its notice, as repeated "after"
// parameters: six-digit Team IDs, each once, in the link's order, no more
// than one calendar combines. Anything else in the address is ignored.
export function afterTeamIDs(search: string): string[] {
  return repeatedTeamIDs(search, "after");
}

// The Teams a Team link opens the page with, as repeated "team" parameters,
// read the same way.
export function teamIDs(search: string): string[] {
  return repeatedTeamIDs(search, "team");
}

function repeatedTeamIDs(search: string, param: string): string[] {
  const ids: string[] = [];
  for (const raw of new URLSearchParams(search).getAll(param)) {
    const id = raw.trim();
    if (/^[0-9]{6}$/.test(id) && !ids.includes(id)) ids.push(id);
  }
  return ids.slice(0, MAX_TEAMS);
}

// The address that opens the page with these Teams chosen.
export function teamLink(origin: string, ids: readonly string[]): string {
  return `${origin}/soccer?${new URLSearchParams(ids.map((id) => ["team", id]))}`;
}

// What the Next Session card calls a Team from an ended Session: its name
// once the backend has read it, its Team ID until then.
export function earlierName(id: string, team?: TeamSummary | null): string {
  return team?.name.trim() || `Team ID ${id}`;
}

// What tells ended Session Teams with the same name apart in Next Session's
// headings: division, Session and Team ID, once the backend has read the Team.
export function earlierHeadingMeta(id: string, team?: TeamSummary | null): string {
  return [team?.division?.name, team?.season && `Session ${team.season}`, team && `Team ID ${id}`]
    .filter(Boolean)
    .join(" · ");
}

// A Team with games and none still to come. Its Session may be over, or the
// league may not have posted the rest yet: the Team answer doesn't say which.
export function hasNoGamesLeft(games: readonly Game[]): boolean {
  return games.length > 0 && games.every((g) => !g.remaining);
}

// What came of reading a Team: its games, or why they could not be read.
type Answer = { games: readonly Game[] } | { problem: Problem };

// Whether the last known games' Retry asks for a Team again: those that show
// last known games, and those the same outage left with nothing.
export function asksAgain(team: Chosen): boolean {
  return isLastKnown(team) || (team.state === "failed" && team.problem !== "gone");
}

// Whether that Retry's answer replaces what the Team shows. One that failed
// leaves last known games in view until they are too old.
export function takesAnswer(team: Chosen, answer: Answer, now: number): boolean {
  if (!("problem" in answer) || answer.problem === "gone") return true;
  return team.lastKnown !== undefined && now >= team.lastKnown.until;
}

// Whether choosing a Remembered team adds the Team of its Session before too:
// when that Team has a game still to play, or when nobody can tell, so the
// page says it didn't load and offers Retry. The league drops an old Session's
// Teams, so one that is gone has nothing to add.
export function addsPreviousSession(answer: Answer): boolean {
  return "problem" in answer ? answer.problem !== "gone" : answer.games.some((g) => g.remaining);
}

// Whether the signed-in Member can have new games added every day, as far
// as Google and iCloud Calendar have answered (null: still asking).
export type DailySupport = "checking" | "unavailable" | "available" | "connected";

type Provider = { available: boolean; connected: boolean };

export function dailySupport(owner: string, google: Provider | null, icloud: Provider | null): DailySupport {
  if (!owner) return "unavailable";
  if (google?.connected || icloud?.connected) return "connected";
  if (google?.available || icloud?.available) return "available";
  if (google === null || icloud === null) return "checking";
  return "unavailable";
}

// Whether a connected calendar is getting the daily update right now.
export function hasActiveDailyUpdate(
  google: { connected: boolean; daily?: boolean } | null,
  icloud: { connected: boolean; daily?: boolean } | null,
): boolean {
  return Boolean((google?.connected && google.daily) || (icloud?.connected && icloud.daily));
}

// What Add to Google or iCloud Calendar puts where, before and after the
// calendar is connected.
export function directScopeLabel(provider: "google" | "icloud", count: number, connected: boolean): string {
  const name = provider === "google" ? "Google Calendar" : "iCloud Calendar";
  return connected ? `${plural(count, "game")} · straight into ${name}` : `${plural(count, "game")} · connect ${name} first`;
}

// The chosen Teams that no Remembered team holds yet, and whether they are
// more than My calendar has room for.
export function toRemember<T extends { id: string }>(
  chosen: readonly T[],
  remembered: readonly { team_ids: readonly string[] }[],
): { teams: T[]; over: boolean } {
  const teams = chosen.filter((t) => !remembered.some((r) => r.team_ids.includes(t.id)));
  return { teams, over: remembered.length + teams.length > MAX_MINE };
}

// The Remembered teams not yet chosen, by their newest Team ID, each once.
export function unchosenRememberedTeams(
  remembered: readonly { name: string; team_ids: readonly string[] }[],
  chosenIds: ReadonlySet<string>,
): TeamSummary[] {
  const seen = new Set<string>();
  const teams: TeamSummary[] = [];
  for (const t of remembered) {
    const id = t.team_ids[0];
    if (!id || chosenIds.has(id) || seen.has(id)) continue;
    seen.add(id);
    teams.push({ id, name: t.name });
  }
  return teams;
}

// One Team ID of a Remembered team. previous says it is the Session before the
// newest, and the name says so too.
export type SessionTeam = TeamSummary & { previous: boolean };

// The Team IDs to read for every game the Remembered teams still have to play,
// each once. A team moves to its next Session while the Session before may
// still have games, so both count. The newest come first, so an ID that is one
// team's newest and another's Session before is the newest.
export function teamsToRead(remembered: readonly { name: string; team_ids: readonly string[] }[]): SessionTeam[] {
  const seen = new Set<string>();
  const teams: SessionTeam[] = [];
  for (const session of [0, 1]) {
    for (const t of remembered) {
      const id = t.team_ids[session];
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const previous = session === 1;
      teams.push({ id, name: previous ? `${t.name} (previous Session)` : t.name, previous });
    }
  }
  return teams;
}

// The line that says what was found for an ended Session's Team.
export function nextSummary(answer: NextSessionAnswer): string {
  if (answer.match === "follow" && answer.teams.length === 1) return "Same name and coach as last Session";
  if (answer.match !== "none" && answer.teams.length > 1) return "More than one possible match";
  if (answer.match !== "none" && answer.teams.length === 1) return "Same name, different coach";
  return "Not signed up for next Session yet. Teams show up here once they sign up.";
}

// The names the division list shows: each with its Session when the list
// holds more than one Session, since a division's name repeats each Session.
export function divisionLabels(divisions: readonly Division[]): string[] {
  const sessions = new Set(divisions.flatMap((d) => (d.season ? [d.season] : [])));
  return divisions.map((d) => (sessions.size > 1 && d.season ? `${d.name} · Session ${d.season}` : d.name));
}

const BOISE = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Boise",
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

// A game's start as Boise reads it, whatever time zone the device is in.
export function gameWhen(start: string): { date: string; time: string } | null {
  const at = new Date(start);
  if (Number.isNaN(at.getTime())) return null;
  const part: Record<string, string> = {};
  for (const p of BOISE.formatToParts(at)) part[p.type] = p.value;
  return {
    date: `${part.weekday} ${part.day} ${part.month}`,
    time: `${part.hour}:${part.minute} ${part.dayPeriod.toLowerCase()}`,
  };
}

// When a game is played as Boise reads it, such as "Sun 20 Dec 6:00 pm to
// 6:45 pm", or just its start when it has no usable end.
export function gameSpan(game: Game): string {
  const from = gameWhen(game.start);
  if (!from) return "Time not posted";
  const to = Date.parse(game.end) > Date.parse(game.start) ? gameWhen(game.end) : null;
  if (!to) return `${from.date} ${from.time}`;
  return `${from.date} ${from.time} to ${to.date === from.date ? to.time : `${to.date} ${to.time}`}`;
}

// Who a Team plays, when its own name is one side of the game.
export function matchup(game: Game, teamName: string): string {
  const mine = teamName.trim().toLowerCase();
  if (game.home.trim().toLowerCase() === mine && game.away) return `vs ${game.away}`;
  if (game.away.trim().toLowerCase() === mine && game.home) return `vs ${game.home}`;
  if (game.home && game.away) return `${game.home} vs ${game.away}`;
  return "Opponent not posted";
}

const OUTCOMES = { won: "Won", lost: "Lost", drew: "Drew" } as const;

const isGoals = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0;

// How an earlier game ended, such as "Won 7-5", or null when the answer has
// no result or one that does not hold together. An upcoming game has none.
export function resultText(game: Game): string | null {
  const result: unknown = game.result;
  if (game.remaining || typeof result !== "object" || result === null) return null;
  const { for: goals, against, outcome } = result as Record<string, unknown>;
  if (!isGoals(goals) || !isGoals(against)) return null;
  const read = goals > against ? "won" : goals < against ? "lost" : "drew";
  return outcome === read ? `${OUTCOMES[read]} ${goals}-${against}` : null;
}

// The league gives a field as a bare number; say what the number is.
export function fieldName(field: string): string {
  const f = field.trim();
  if (!f) return "Field not posted";
  return /^[0-9]+[a-z]?$/i.test(f) ? `Field ${f}` : f;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

// What an Add to Google Calendar press did: "Added 8 games to Family.
// Updated 2."
export function addedText(r: { added: number; updated: number; failed: number }, calendar: string): string {
  const said = [r.added > 0 ? `Added ${plural(r.added, "game")} to ${calendar}.` : `No new games for ${calendar}.`];
  if (r.updated > 0) said.push(`Updated ${r.updated}.`);
  if (r.failed > 0) said.push(`${plural(r.failed, "game")} didn’t go in; press Add again to retry.`);
  return said.join(" ");
}

export function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

// The address Apple Calendar opens to offer a subscription.
export function webcal(url: string): string {
  return url.replace(/^https?:/, "webcal:");
}

// The calendar's own page for adding a calendar from a link, with the link
// filled in. The person still confirms there. Neither company documents its
// address (docs/baseline.md), so the numbered steps stay as the way back.
export function googleAddLink(url: string): string {
  return `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal(url))}`;
}

// For a personal Outlook.com account. A work or school one has another address.
export function outlookAddLink(url: string, name: string): string {
  return `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(url)}&name=${encodeURIComponent(name)}`;
}

export function isTeamGamesOpen(id: string, teamCount: number, opened: Readonly<Record<string, boolean>>): boolean {
  return opened[id] ?? teamCount === 1;
}

export function gameViewNote(games: readonly Game[], shared: boolean, view: "remaining" | "all"): string {
  if (games.length === 0) return "";
  const earlier = games.filter((game) => !game.remaining).length;
  const notes = shared ? ["Shared games count once in the total."] : [];
  if (earlier) notes.push(`${plural(earlier, "earlier game")} ${view === "all" ? "included" : "hidden"}.`);
  else if (view === "all") notes.push("No earlier games.");
  return notes.join(" ");
}

export function rememberedFold(input: {
  rememberedCount: number;
  selectedCount: number;
  needsAttention: boolean;
  userOpen: boolean;
}) {
  const foldable = input.rememberedCount > 0 && input.selectedCount > 0 && !input.needsAttention;
  return { foldable, open: !foldable || input.userOpen };
}

export type DeliveryCalendar = "apple" | "google" | "outlook";
export type DeliveryMethod = "link" | "file" | "google" | "icloud";

export function methodForAnotherCalendar(method: DeliveryMethod | null) {
  return method === "link" || method === "file" ? method : null;
}

export function deliveryFold(input: {
  manageOnly?: boolean;
  calendar: DeliveryCalendar | null;
  method: DeliveryMethod | null;
  editing: boolean;
}) {
  const canFold = !input.manageOnly && input.calendar !== null && input.method !== null;
  return { canFold, folded: canFold && !input.editing };
}
