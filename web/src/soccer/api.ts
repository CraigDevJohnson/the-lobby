// Calls to the site's /api/soccer routes, which forward to the
// Let's Plan Soccer backend. Every answer shown on the page comes from there.
import { pageRead } from "../pageReads.ts";
import { gameWhen, type Division, type Game, type LastKnown, type NextSessionAnswer, type Problem, type TeamSummary } from "./logic.ts";
import { heardLeague } from "./leagueStatus.ts";

// Why a call failed, in the terms the page explains:
// "league": the league's schedule service is not answering.
// "tool": Let's Plan Soccer itself could not be reached.
// "gone": the league has no Team with that Team ID.
// "invalid": the request was not usable as sent.
// "full": My calendar already holds as many Teams as it can.
// "expired": the Member needs to connect Google or iCloud Calendar, again or for the first time.
// "calendar": the chosen Google or iCloud calendar can't take events.
// "denied": Apple didn't take the Apple Account address and password.
export type FailureKind = "league" | "tool" | "gone" | "invalid" | "full" | "expired" | "calendar" | "denied";

export class ToolError extends Error {
  kind: FailureKind;
  constructor(kind: FailureKind) {
    super(kind);
    this.kind = kind;
  }
}

// Why a Team's schedule could not be read, as the page says it. A Team ID
// the backend refuses is gone as far as the person is concerned.
export function problemOf(err: unknown): Problem {
  const kind = err instanceof ToolError ? err.kind : "tool";
  return kind === "league" ? "league" : kind === "gone" || kind === "invalid" ? "gone" : "tool";
}

const KINDS: Record<string, FailureKind> = {
  league_unavailable: "league",
  team_not_found: "gone",
  invalid_team_id: "invalid",
  bad_request: "invalid",
  too_many_teams: "full",
  google_expired: "expired",
  google_not_connected: "expired",
  google_calendar: "calendar",
  icloud_expired: "expired",
  icloud_not_connected: "expired",
  icloud_calendar: "calendar",
  icloud_denied: "denied",
};

function failure(body: unknown): ToolError {
  const code = body && typeof body === "object" && "code" in body ? body.code : null;
  return new ToolError(typeof code === "string" && Object.hasOwn(KINDS, code) ? KINDS[code] : "tool");
}

async function read<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await pageRead(`/api/soccer${path}`, { signal });
  if (response?.status !== 200 || !response.body) throw failure(response?.body);
  return response.body as T;
}

// Changes, downloads and Session links go straight to the site, once.
async function call(path: string, init: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`/api/soccer${path}`, { ...init, headers: { Accept: "application/json", ...init?.headers } });
  } catch {
    throw new ToolError("tool");
  }
  if (res.ok) return res;
  throw failure(await res.json().catch(() => null));
}

async function json<T>(path: string, init: RequestInit): Promise<T> {
  const res = await call(path, init);
  try {
    return (await res.json()) as T;
  } catch {
    throw new ToolError("tool");
  }
}

// A lookup the backend always asks the league for. isLive says whether an
// answer came from the league, for the one route that may answer without it.
async function fromLeague<T>(read: Promise<T>, isLive: (answer: T) => boolean = () => true): Promise<T> {
  try {
    const answer = await read;
    if (isLive(answer)) heardLeague("team");
    return answer;
  } catch (err) {
    if (err instanceof ToolError && err.kind === "gone") heardLeague("team");
    throw err;
  }
}

// A lookup the backend may answer from the Team list it keeps.
async function fromTeamList<T>(read: Promise<T>): Promise<T> {
  const answer = await read;
  heardLeague("list");
  return answer;
}

// Whether the league's schedule service is answering, as far as the backend
// knows.
export async function leagueAnswering(signal?: AbortSignal): Promise<boolean> {
  const { answering } = await read<{ answering?: boolean }>("/league", signal);
  if (typeof answering !== "boolean") throw new ToolError("tool");
  return answering;
}

const post = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export async function searchTeams(query: string, signal?: AbortSignal): Promise<TeamSummary[]> {
  return (await fromTeamList(read<{ teams: TeamSummary[] }>(`/teams?q=${encodeURIComponent(query)}`, signal))).teams;
}

export async function listDivisions(signal?: AbortSignal): Promise<Division[]> {
  return (await fromTeamList(read<{ divisions: Division[] }>("/divisions", signal))).divisions;
}

export async function divisionTeams(divisionID: string, signal?: AbortSignal): Promise<TeamSummary[]> {
  return (await fromTeamList(read<{ teams: TeamSummary[] }>(`/divisions/${encodeURIComponent(divisionID)}/teams`, signal))).teams;
}

// lastKnown is set only on last known games, as on a Chosen Team.
export type TeamSchedule = { team: TeamSummary; games: Game[]; lastKnown?: LastKnown };

// Craig, 2026-12-24 (#342). The backend has the same limit; the page needs it
// for games it already shows.
const LAST_KNOWN_MS = 7 * 86_400_000;

type TeamAnswer = { teams: TeamSummary[]; games: Game[]; as_of?: string; last_known?: { checked_at?: string } | null };

function scheduleOf(answer: TeamAnswer): TeamSchedule {
  const team = answer.teams[0];
  if (!team) throw new ToolError("gone");
  return { team, games: answer.games ?? [] };
}

// One Team and every game the league lists for it.
export async function loadTeam(teamID: string, signal?: AbortSignal): Promise<TeamSchedule> {
  return scheduleOf(await fromLeague(read<TeamAnswer>(`/teams/${encodeURIComponent(teamID)}`, signal)));
}

// The same, or while the league is down the Team's last known games. Those
// are never shown without the date they were checked, so an answer that lacks
// a date or games is the outage it stands in for.
export async function loadTeamOrLastKnown(teamID: string, signal?: AbortSignal): Promise<TeamSchedule> {
  const answer = await fromLeague(
    read<TeamAnswer>(`/teams/${encodeURIComponent(teamID)}?last_known=true`, signal),
    (a) => a.last_known === undefined,
  );
  const schedule = scheduleOf(answer);
  if (answer.last_known === undefined) return schedule;
  const checkedAt = answer.last_known?.checked_at ?? "";
  const checkedOn = gameWhen(checkedAt)?.date;
  if (!checkedOn || schedule.games.length === 0) throw new ToolError("league");
  // Their age by the backend's clock, since this device's may be wrong.
  const now = Date.now();
  const age = (Date.parse(answer.as_of ?? "") || now) - Date.parse(checkedAt);
  return { ...schedule, lastKnown: { checkedOn, until: now + LAST_KNOWN_MS - age } };
}

const MATCHES: readonly string[] = ["follow", "ask", "none"];

// The Teams in a later Session that may be this ended Session's Team. The
// backend only suggests; nothing is added until the person chooses.
export async function nextSession(teamID: string, signal?: AbortSignal): Promise<NextSessionAnswer> {
  const a = await fromLeague(read<Partial<NextSessionAnswer>>(`/teams/${encodeURIComponent(teamID)}/next`, signal));
  if (!a.team || !a.match || !MATCHES.includes(a.match)) throw new ToolError("tool");
  return { team: a.team, match: a.match, teams: a.teams ?? [], similar: a.similar ?? [] };
}

// A Session link for these Teams: all their games, including later ones.
export async function createLink(teamIDs: string[]): Promise<string> {
  const made = await json<{ url?: string }>("/links", post({ team_ids: teamIDs }));
  if (!made.url) throw new ToolError("tool");
  return made.url;
}

export type CalendarFile = { blob: Blob; filename: string };

// The checked games as a one-time .ics file.
export async function downloadCalendar(choice: unknown): Promise<CalendarFile> {
  const res = await call("/calendar", post(choice));
  const named = /filename="?([^";]+)"?/.exec(res.headers.get("Content-Disposition") ?? "");
  return { blob: await res.blob(), filename: named?.[1] ?? "soccer-schedule.ics" };
}

// A Remembered team: a name and its Team IDs, newest first, the second one
// from the Session before.
export type RememberedTeam = { name: string; team_ids: string[] };

// My calendar, for a Member with Let's Plan Soccer access: their Remembered
// teams, plus any Member link issued before daily calendar updates.
export type MyCalendar = { url?: string; teams: RememberedTeam[] };

function calendar(a: Partial<MyCalendar>): MyCalendar {
  return { url: a.url, teams: a.teams ?? [] };
}

async function mine(path: string, init: RequestInit): Promise<MyCalendar> {
  return calendar(await json<Partial<MyCalendar>>(`/me${path}`, init));
}

export const getMyCalendar = async (signal?: AbortSignal) => calendar(await read<Partial<MyCalendar>>("/me", signal));

// Adds Teams to My calendar. With after, the one Team carries on that
// Remembered team from an ended Session, as a follow does.
export const addMyTeams = (teamIDs: string[], after?: string) =>
  mine("/teams", post(after ? { team_ids: teamIDs, after } : { team_ids: teamIDs }));

export const removeMyTeam = (teamID: string) => mine(`/teams/${encodeURIComponent(teamID)}`, { method: "DELETE" });

export const revokeMyLink = () => mine("/link", { method: "DELETE" });

// The Google and iCloud status routes return the writable calendars for this connection.
type WritableCalendar = { id: string; name: string; primary?: boolean };
export type CalendarStatus = {
  available: boolean;
  connected: boolean;
  expired?: boolean;
  account?: string;
  calendars?: WritableCalendar[];
  calendar_id?: string;
  daily?: boolean;
  daily_unavailable?: boolean;
};
export type CalendarAdded = { added: number; updated: number; failed: number };

async function readCalendarStatus(provider: CalendarProvider, signal?: AbortSignal): Promise<CalendarStatus> {
  const status = await read<CalendarStatus>(`/${provider}`, signal);
  if (
    typeof status?.available !== "boolean" ||
    typeof status.connected !== "boolean" ||
    (status.connected && !status.available) ||
    (status.account !== undefined && typeof status.account !== "string") ||
    (status.calendars !== undefined &&
      (!Array.isArray(status.calendars) ||
        !status.calendars.every((c) => typeof c?.id === "string" && typeof c.name === "string")))
  ) {
    throw new ToolError("tool");
  }
  return status;
}

export const getGoogle = (signal?: AbortSignal) => readCalendarStatus("google", signal);

// Writes the download's games into the chosen calendar, and keeps that choice.
export const addToGoogle = (choice: object, calendarID: string) =>
  json<CalendarAdded>("/google/add", post({ ...choice, calendar_id: calendarID }));

export const disconnectGoogle = () => json<CalendarStatus>("/google/disconnect", { method: "POST" });

// Add to iCloud Calendar (ADR 0012), for a Member with Let's Plan Soccer
// access: whether it's set up here, and their connection when they have one.
// Apple has no consent screen, so connecting sends the Apple Account address
// and an app-specific password from the page; neither is kept in the browser.
export const getICloud = (signal?: AbortSignal) => readCalendarStatus("icloud", signal);

export const connectICloud = (appleID: string, password: string) =>
  json<CalendarStatus>("/icloud/connect", post({ apple_id: appleID, password }));

// Writes the download's games into the chosen calendar, and keeps that choice.
export const addToICloud = (choice: object, calendarID: string) =>
  json<CalendarAdded>("/icloud/add", post({ ...choice, calendar_id: calendarID }));

export type CalendarProvider = "google" | "icloud";

export const setCalendarDaily = (provider: CalendarProvider, on: boolean, calendarID: string) =>
  json<{ daily: boolean }>(`/${provider}/daily`, post({ on, calendar_id: on ? calendarID : "" }));

export const disconnectICloud = () => json<CalendarStatus>("/icloud/disconnect", { method: "POST" });
