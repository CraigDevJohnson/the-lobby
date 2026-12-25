#!/usr/bin/env node
"use strict";

// A stand-in for the Let's Plan Soccer backend, for verification runs only.
// `lobby-verify launch` starts it; nothing else should.
//
// It answers the routes the site forwards (internal/soccer/soccer.go) with
// invented Teams and games. It never calls the league. A proof made against
// it shows what the site and its screen do with a backend's answers. It shows
// nothing about the real backend, which lives in the soccer repo.
//
// Its routes, the bodies it refuses, its codes and its shapes are the soccer
// repo's, checked against internal/api/api.go (bd4ea54, 2026-11-05),
// internal/api/feed.go (6471e8f, 2026-11-05), internal/schedule/schedule.go
// (12b9363, 2026-10-27) and internal/next/next.go (7f37ef2, 2026-10-13). A
// game's result in GET /teams/{id} is checked against internal/schedule/
// schedule.go (fb54e06, 2026-12-14). GET /league is checked against
// internal/api/api.go as #341 changed it (2026-12-24), and the Team limits
// against that repo's change for #343 (2026-12-25), before it was merged.
// SKILL.md says when to compare again. What it leaves out: POST /events, the
// notice a calendar shows when a Session is over, and the calendar file's own
// rules. X-TEAMS, which names the Teams a calendar was made of, is its own.
//
// It serves a Session link only after it has made that link: POST /links
// keeps the token, and GET /links/<token> answers 404 for a token this
// process never made. So a fetch that works shows the link was made first.
//
// A recipe can make the league fail for one Team: POST
// /cdn-cgi/stand-in/team-down?team=910403, sent to this stand-in's own
// address, makes every read of that Team answer as the league's outage does
// for Team ID 999503, until POST /cdn-cgi/stand-in/team-up?team=910403. The
// real backend has no such address, and the site never forwards a request to
// one. POST /cdn-cgi/stand-in/league-down and league-up do the same for the
// whole league: GET /league says so, every read of a Team fails, and searches
// and divisions still answer, as from the Team list the real backend keeps.
//
// POST /cdn-cgi/stand-in/archive?days=2 gives the backend an archive last
// checked two days ago, and archive with no days takes it away, as a run
// starts. While the league fails for a Team, GET /teams/{id}?last_known=true
// then answers with its games still to play, marked last_known, for at most
// seven days since that check (soccer#114, internal/lastknown).
//
// usage: soccer-stand-in.js <file to write the chosen port to>
// Each request is logged to standard output as one line of JSON.

const { serve, target, log } = require("./lib/local");

// The league calls a Session a season.
const SESSION = "7";

const DIVISIONS = [
  { id: "9101", name: "Stand-in Coed A", code: "SCA", season: SESSION },
  { id: "9102", name: "Stand-in Coed B", code: "SCB", season: SESSION },
  // Its Teams play on one evening at overlapping times, apart from the Teams
  // above, whose games a recipe counts.
  { id: "9103", name: "Stand-in Coed C", code: "SCC", season: SESSION },
  // Its Teams play in the next seven days, for Next games in The VIP Lobby.
  { id: "9104", name: "Stand-in Coed D", code: "SCD", season: SESSION },
  // One of its Teams has a game to play and is in the next Session already.
  { id: "9105", name: "Stand-in Coed E", code: "SCE", season: SESSION },
];

// The next Session's one division. The league would list it, and then the page
// names the Session of every division, which the recipes do not expect.
const NEXT_DIVISION = { id: "9205", name: "Stand-in Coed E", code: "SCE", season: "8" };

const TEAMS = [
  { id: "910101", name: "Verify Rovers", division: "9101" },
  { id: "910102", name: "Verify Comets", division: "9101" },
  { id: "910201", name: "Verify Rovers Two", division: "9102" },
  // Signed up, with no games posted yet.
  { id: "910299", name: "Verify Newcomers", division: "9102" },
  { id: "910301", name: "Verify Falcons", division: "9103" },
  { id: "910302", name: "Verify Herons", division: "9103" },
  { id: "910303", name: "Verify Kestrels", division: "9103" },
  { id: "910304", name: "Verify Larks", division: "9103" },
  { id: "910305", name: "Verify Martins", division: "9103" },
  { id: "910306", name: "Verify Newts", division: "9103" },
  { id: "910401", name: "Verify Otters", division: "9104" },
  { id: "910402", name: "Verify Pikes", division: "9104" },
  { id: "910403", name: "Verify Quails", division: "9104" },
  { id: "910404", name: "Verify Ravens", division: "9104" },
  { id: "910501", name: "Verify Siskins", division: "9105" },
  { id: "910502", name: "Verify Terns", division: "9105" },
  // Siskins again, signed up for the next Session, with no games posted yet.
  { id: "920501", name: "Verify Siskins", division: NEXT_DIVISION.id },
];

// Teams of an ended Session, which the league still answers for by their Team
// ID and no longer lists. The Session before had one division.
const ENDED_DIVISION = { id: "9001", name: "Stand-in Coed, last Session", code: "SCL", season: "6" };
const ENDED_TEAMS = [
  { id: "900101", name: "Verify Rovers" },
  { id: "900102", name: "Verify Rovers" },
  { id: "900201", name: "Verify Meteors" },
];

// The most Teams the backend combines for a person's pick, and for a Member,
// whose Remembered teams hold one or two Team IDs each.
const MAX_TEAMS = 10;
const MAX_MEMBER_TEAMS = 20;
const MAX_REMEMBERED = MAX_MEMBER_TEAMS / 2;

// Each game: its id, how many days from today it is played, its field, and
// the two Teams, then the hour and minute it starts when that is not 7:00 pm.
// A game lasts 45 minutes. Three are over and the rest are still to play.
// Every game has a field of its own, so "Field 4" names one game on any day.
const GAMES = [
  ["770001", -14, "1", "910101", "910102"],
  ["770002", -7, "2", "910101", "910201"],
  ["770003", -6, "3", "910102", "910201"],
  ["770004", 7, "4", "910101", "910102"],
  ["770005", 14, "5", "910201", "910101"],
  ["770006", 15, "6", "910102", "910201"],
  ["770007", 21, "7", "910101", "910102"],
  // Of Stand-in Coed C, all on one evening: 6:00 to 6:45, 6:30 to 7:15 and
  // 6:40 to 7:25 pm, so each overlaps the others.
  ["780001", 28, "11", "910301", "910302", 18, 0],
  ["780002", 28, "12", "910303", "910304", 18, 30],
  ["780003", 28, "13", "910305", "910306", 18, 40],
  // Of Stand-in Coed D. In two days, two games at 7:00 pm: one that Otters
  // and Pikes share, and another, of Quails and Ravens. In six days, the last
  // of the next seven dates, Pikes v Ravens at 9:15 pm. In seven days, the
  // first date beyond them, Otters v Quails.
  ["790001", 2, "21", "910401", "910402"],
  ["790002", 2, "22", "910403", "910404"],
  ["790003", 7, "23", "910401", "910403"],
  ["790004", 6, "24", "910402", "910404", 21, 15],
  // Of Stand-in Coed E, in three days: the last game of this Session's Siskins.
  ["800001", 3, "31", "910501", "910502"],
  // Of the ended Session.
  ["760001", -84, "8", "900101", "900201"],
  ["760002", -77, "9", "900102", "900201"],
];

// How the played games ended, goals home then away. Played games of the ended
// Session have no score. 770003 has a result the page cannot read, and 770004,
// still to play, a score the real backend would never send.
const SCORES = { 770001: [7, 5], 770002: [3, 3], 770003: "unreadable", 770004: [2, 1] };

// What GET /teams/{id}/next answers for a Team ID the next Session may have a
// Team for. Each is from an ended Session but the last.
const SUCCESSORS = {
  // Same name and coach: one Team to follow.
  900101: { name: "Verify Rovers", match: "follow", teams: [["910101", true]], similar: [] },
  // Same name twice: the person must choose.
  900102: { name: "Verify Rovers", match: "ask", teams: [["910101", false], ["910201", false]], similar: [] },
  // Nobody by that name has signed up; one Team has the same coach.
  900201: { name: "Verify Meteors", match: "none", teams: [], similar: ["910102"] },
  // Same name and coach, while this Session's Team still has a game to play.
  910501: { name: "Verify Siskins", match: "follow", teams: [["920501", true]], similar: [] },
};

// What makes a lookup answer as if the league's schedule service were down.
const OUTAGE_SEARCH = "league down";
const OUTAGE_TEAM_ID = "999503";

// The Teams a recipe has made the league fail for, by Team ID.
const TEAM_OUTAGE = /^\/cdn-cgi\/stand-in\/team-(down|up)$/;
const down = new Set();
// Whether a recipe has made the whole league fail.
const LEAGUE_OUTAGE = /^\/cdn-cgi\/stand-in\/league-(down|up)$/;
let leagueIsDown = false;
// How many days ago the archive was checked, or null for no archive.
const ARCHIVE = "/cdn-cgi/stand-in/archive";
const ARCHIVE_DAYS = 7;
let archiveAge = null;
const failsFor = (id) => leagueIsDown || id === OUTAGE_TEAM_ID || down.has(id);

// The Session links made so far in this process: each token and its Team IDs.
// A token is the Team IDs in base64url, so the same Teams always get the same
// token, and a recipe can name it.
const links = new Map();

const boiseParts = (instant, options) =>
  Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Boise", ...options }).formatToParts(instant).map((p) => [p.type, p.value]));

// The moment that reads hour:minute in Boise, days from today, written the
// way the league's times are: local time with Boise's offset.
function boiseTime(days, hour, minute) {
  const today = boiseParts(new Date(), { year: "numeric", month: "2-digit", day: "2-digit" });
  const asIfUTC = Date.UTC(Number(today.year), Number(today.month) - 1, Number(today.day) + days, hour, minute);
  // Boise is seven hours behind UTC in winter and six in summer.
  for (const offset of [7, 6]) {
    const instant = new Date(asIfUTC + offset * 3600000);
    if (Number(boiseParts(instant, { hour: "2-digit", hourCycle: "h23" }).hour) === hour) {
      const local = new Date(asIfUTC).toISOString().slice(0, 19);
      return { instant, text: `${local}-0${offset}:00` };
    }
  }
  throw new Error("no Boise offset fits");
}

function summary(team) {
  const division = [...DIVISIONS, NEXT_DIVISION].find((d) => d.id === team.division) || ENDED_DIVISION;
  return { id: team.id, name: team.name, division, season: division.season };
}

// A Team the league answers for, of this Session, the next or the one before.
function teamByID(id) {
  return [...TEAMS, ...ENDED_TEAMS].find((team) => team.id === id);
}

function gamesOf(teamIDs) {
  const now = Date.now();
  return GAMES.filter(([, , , home, away]) => teamIDs.includes(home) || teamIDs.includes(away)).map(([id, days, field, home, away, hour = 19, minute = 0]) => {
    const start = boiseTime(days, hour, minute);
    const end = boiseTime(days, hour + Math.floor((minute + 45) / 60), (minute + 45) % 60);
    return {
      id,
      start: start.text,
      end: end.text,
      field,
      home: teamByID(home).name,
      away: teamByID(away).name,
      home_id: home,
      away_id: away,
      team_ids: [home, away].filter((each) => teamIDs.includes(each)),
      remaining: start.instant.getTime() > now,
      startsAt: start.instant,
      endsAt: end.instant,
    };
  });
}

// The games as the page reads them: without the stand-in's own fields.
function publicGames(teamIDs) {
  return gamesOf(teamIDs).map(({ startsAt, endsAt, ...game }) => game);
}

// The game with its result for one Team, goals by that Team first
// (schedule.Game.ResultForTeam). Only GET /teams/{id} carries it.
function withResult(game, teamID) {
  const score = SCORES[game.id];
  if (!score || !game.team_ids.includes(teamID)) return game;
  if (score === "unreadable") return { ...game, result: { for: "three", against: null, outcome: "won" } };
  const [goals, against] = game.home_id === teamID ? score : [...score].reverse();
  return { ...game, result: { for: goals, against, outcome: goals > against ? "won" : goals < against ? "lost" : "drew" } };
}

// The calendar of these Teams, with the games the choice keeps: those from
// since on that are not excluded, and any that are included. With no choice,
// every game there is.
function calendar(teamIDs, { excluded = [], included = [], since = "2000-01-01T00:00:00Z" } = {}) {
  const stamp = (date) => date.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//verify-lobby//soccer stand-in//EN", `X-TEAMS:${teamIDs.join(",")}`];
  for (const game of gamesOf(teamIDs)) {
    const kept = (game.startsAt >= new Date(since) && !excluded.includes(game.id)) || included.includes(game.id);
    if (!kept) continue;
    lines.push(
      "BEGIN:VEVENT",
      `UID:${game.id}@soccer-stand-in.invalid`,
      `DTSTAMP:${stamp(new Date())}`,
      `DTSTART:${stamp(game.startsAt)}`,
      `DTEND:${stamp(game.endsAt)}`,
      `SUMMARY:${game.home} vs ${game.away}`,
      `LOCATION:Field ${game.field}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR", "");
  return lines.join("\r\n");
}

// ---- the backend's rules ----------------------------------------------------

// An answer that is not the one asked for, as [status, headers, body].
const json = (status, value) => [status, { "Content-Type": "application/json" }, JSON.stringify(value)];
const problem = (status, code, message) => json(status, { code, message });
const ics = (text, extra) => [200, { "Content-Type": "text/calendar; charset=utf-8", ...extra }, text];
const leagueDown = () => problem(503, "league_unavailable", "the league's schedule service is not answering");
const notFound = () => problem(404, "team_not_found", "no team has that team ID");
const invalidIDs = (details) => json(400, { code: "invalid_team_id", message: "check the team IDs", details });

// What is wrong with a Team ID, or "" (league.ValidTeamID).
function badID(id) {
  const trimmed = String(id).trim();
  if (trimmed === "") return "team ID cannot be empty";
  if (!/^[0-9]{6}$/.test(trimmed)) return `team ID "${trimmed}" must be exactly 6 digits`;
  return trimmed === "000000" ? `team ID "${trimmed}" is not a team ID` : "";
}

// Several Teams combined (schedule.Combine): what could be read, and why each
// of the others could not. It is an answer of its own when nothing could be.
function combine(raw, most = MAX_TEAMS) {
  const bad = raw.map(badID).filter(Boolean);
  const ids = [...new Set(raw.map((id) => String(id).trim()))];
  if (bad.length) return { refused: invalidIDs(bad) };
  if (ids.length === 0) return { refused: invalidIDs(["at least one team ID is needed"]) };
  if (ids.length > most) return { refused: invalidIDs([`at most ${most} teams can be combined`]) };
  const read = (id) => teamByID(id) && !failsFor(id);
  const known = ids.filter(read);
  const failed = ids.filter((id) => !read(id)).map((id) => ({ team_id: id, reason: failsFor(id) ? "unavailable" : "not_found" }));
  const unavailable = failed.some((each) => each.reason === "unavailable");
  const schedule = { teams: known.map((id) => summary(teamByID(id))), games: publicGames(known), failed, as_of: `${new Date().toISOString().slice(0, 19)}Z` };
  return { ids: known, schedule, unavailable, none: known.length === 0 };
}

// Every Team or none (wholeSchedule): nobody is handed a file or a link with
// one Team's games missing. What a calendar app fetches again and again is
// empty, and no error, once the league knows none of the Teams.
function whole(raw, fetchedByApps, most) {
  const all = combine(raw, most);
  if (all.refused) return all;
  if (all.unavailable) return { ...all, refused: leagueDown() };
  if (all.none && !fetchedByApps) return { ...all, refused: notFound() };
  return all;
}

// A body read strictly, as the backend does: these fields and no others, each
// null, left out or of the type given. null for anything else.
function read(body, fields) {
  let sent;
  try {
    sent = JSON.parse(body);
  } catch {
    return null;
  }
  if (sent === null) return {};
  if (typeof sent !== "object" || Array.isArray(sent)) return null;
  for (const [name, value] of Object.entries(sent)) {
    if (!Object.hasOwn(fields, name) || (value !== null && !fields[name](value))) return null;
  }
  return Object.fromEntries(Object.entries(sent).filter(([, value]) => value !== null));
}
const words = (value) => Array.isArray(value) && value.every((each) => typeof each === "string");
const CHOICE = {
  team_ids: words,
  excluded: words,
  included: words,
  since: (value) => typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/.test(value),
};
const FEED = { teams: (value) => Array.isArray(value) && value.every((each) => each === null || words(each)) };
// A choice starts from when the person ticked, and never from later than now.
const chosen = (sent) => {
  const now = new Date();
  return { ...sent, since: (sent.since && new Date(sent.since) < now ? new Date(sent.since) : now).toISOString() };
};
const badChoice = () => problem(400, "bad_request", "body must be JSON with team_ids, excluded and included");

// What GET /teams/{id}/next answers for a Team, or an answer of its own.
function nextSession(id) {
  if (badID(id)) return { refused: invalidIDs([badID(id)]) };
  if (failsFor(id)) return { refused: leagueDown() };
  const team = teamByID(id);
  if (!team) return { refused: notFound() };
  const next = SUCCESSORS[id] || { match: "none", teams: [], similar: [] };
  return {
    found: {
      team: summary(team),
      match: next.match,
      teams: next.teams.map(([each, sameCoach]) => ({ ...summary(teamByID(each)), same_coach: sameCoach })),
      similar: next.similar.map((each) => summary(teamByID(each))),
    },
  };
}

// Each Remembered team moved on to its next Session, when there is one clear
// match and no other Remembered team has it (Handler.follow).
function follow(teams) {
  const taken = new Set();
  return teams.map((ids) => {
    const { found } = nextSession(ids[0]);
    const next = found && found.match === "follow" ? found.teams[0].id : "";
    if (!next || taken.has(next) || teams.some((each) => each.includes(next))) return ids;
    taken.add(next);
    return [next, ids[0]];
  });
}

// The routes, each with what answers it.
const ROUTES = [
  ["GET", /^\/healthz$/, () => [204, {}, ""]],
  ["GET", /^\/league$/, () => json(200, { answering: !leagueIsDown })],
  ["GET", /^\/teams$/, (_, { query }) => {
    const q = (query.get("q") || "").trim().toLowerCase();
    if (q.length < 2) return problem(400, "bad_request", "search needs at least 2 characters");
    if (q.length > 100) return problem(400, "bad_request", "search is too long");
    if (q === OUTAGE_SEARCH) return leagueDown();
    return json(200, { teams: TEAMS.filter((team) => team.name.toLowerCase().includes(q) || team.id === q).map(summary) });
  }],
  ["GET", /^\/teams\/([^/]+)$/, ([id], { query }) => (query.get("last_known") === "true" && lastKnown(id)) || schedule([id], true)],
  ["GET", /^\/teams\/([^/]+)\/next$/, ([id]) => {
    const { refused, found } = nextSession(id);
    return refused || json(200, found);
  }],
  ["GET", /^\/divisions$/, () => json(200, { divisions: DIVISIONS })],
  ["GET", /^\/divisions\/([^/]+)\/teams$/, ([id]) => json(200, { teams: TEAMS.filter((team) => team.division === id).map(summary) })],
  // What My calendar asks before it remembers Teams (internal/soccer/member.go).
  ["GET", /^\/schedule$/, (_, { query }) => schedule(query.getAll("team"))],
  // What the site asks when a calendar app fetches a Member link: every game
  // of every Team ID of the Remembered teams, and the teams as they now are.
  ["POST", /^\/feeds$/, (_, { body }) => {
    const sent = read(body, FEED);
    if (!sent) return problem(400, "bad_request", "body must be JSON with teams");
    const given = sent.teams || [];
    if (given.length > MAX_REMEMBERED) return invalidIDs([`at most ${MAX_REMEMBERED} Remembered teams`]);
    const bad = given.flatMap((ids) => (ids && ids.length >= 1 && ids.length <= 2 ? ids.map(badID).filter(Boolean) : ["a Remembered team has one or two team IDs"]));
    if (bad.length) return invalidIDs(bad);
    const teams = follow(given.map((ids) => ids.map((id) => id.trim())));
    const all = teams.length ? whole(teams.flat(), true, MAX_MEMBER_TEAMS) : { ids: [] };
    return all.refused || json(200, { calendar: calendar(all.ids), teams });
  }],
  // A person's download, which the site keeps to ten Teams itself, and the
  // daily update, which sends every Team ID of a Member.
  ["POST", /^\/calendar$/, (_, { body }) => {
    const sent = read(body, CHOICE);
    if (!sent) return badChoice();
    const all = whole(sent.team_ids || [], false, MAX_MEMBER_TEAMS);
    if (all.refused) return all.refused;
    const name = teamByID(all.ids[0]).name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return ics(calendar(all.ids, chosen(sent)), { "Content-Disposition": `attachment; filename="${name}.ics"` });
  }],
  ["POST", /^\/links$/, (_, { body }) => {
    const sent = read(body, CHOICE);
    if (!sent) return badChoice();
    const all = whole(sent.team_ids || [], false);
    if (all.refused) return all.refused;
    const token = Buffer.from(JSON.stringify(all.ids)).toString("base64url");
    links.set(token, { ...chosen(sent), team_ids: all.ids });
    return json(201, { token, teams: all.schedule.teams, failed: all.schedule.failed });
  }],
  ["GET", /^\/links\/([^/]+)$/, ([token]) => {
    // Only a link this process made. A token that merely reads as Team IDs is refused.
    const made = links.get(token.replace(/\.ics$/, ""));
    if (!made) return problem(404, "invalid_link", "this calendar link is not valid");
    return ics(calendar(made.team_ids, made), { "Cache-Control": "private, max-age=900" });
  }],
];

// A Team's games from the archive, or null when the league answers for it or
// the archive has none young enough.
function lastKnown(id) {
  const team = teamByID(id);
  if (!team || !failsFor(id) || archiveAge === null || archiveAge > ARCHIVE_DAYS) return null;
  const games = publicGames([id]).filter((game) => game.remaining);
  if (games.length === 0) return null;
  const checkedAt = new Date(Date.now() - archiveAge * 86400000).toISOString();
  return json(200, { teams: [summary(team)], games, failed: [], as_of: new Date().toISOString(), last_known: { checked_at: checkedAt } });
}

function schedule(ids, withResults = false) {
  const all = combine(ids);
  if (all.refused) return all.refused;
  if (all.none) return all.unavailable ? leagueDown() : notFound();
  if (!withResults) return json(200, all.schedule);
  return json(200, { ...all.schedule, games: all.schedule.games.map((game) => withResult(game, all.ids[0])) });
}

// route answers one request as [status, headers, body].
function route(method, url, body) {
  const asked = method === "HEAD" ? "GET" : method;
  const here = ROUTES.filter(([, pattern]) => pattern.test(url.pathname));
  const match = here.find(([each]) => each === asked);
  if (here.length === 0) return problem(404, "not_found", "no such route");
  if (!match) return problem(405, "method_not_allowed", "method not allowed on this route");
  if (Buffer.byteLength(body) > 64 << 10) return problem(413, "too_large", "body is too large");
  const parts = match[1].exec(url.pathname).slice(1).map(decodeURIComponent);
  return match[2](parts, { query: url.searchParams, body });
}

// A recipe's own request: the league fails, or fails for a Team it knows, or
// answers again. null for any other request.
function control(method, url) {
  const league = method === "POST" && LEAGUE_OUTAGE.exec(url.pathname);
  if (league) {
    leagueIsDown = league[1] === "down";
    return [204, {}, ""];
  }
  if (method === "POST" && url.pathname === ARCHIVE) {
    archiveAge = url.searchParams.has("days") ? Number(url.searchParams.get("days")) : null;
    return [204, {}, ""];
  }
  const turn = method === "POST" && TEAM_OUTAGE.exec(url.pathname);
  if (!turn) return null;
  const id = url.searchParams.get("team") || "";
  if (!teamByID(id)) return notFound();
  if (turn[1] === "down") down.add(id);
  else down.delete(id);
  return [204, {}, ""];
}

function answer(req, res, body) {
  const url = target(req);
  const [status, headers, text] = url ? control(req.method, url) || route(req.method, url, body) : problem(400, "bad_request", "no such address");
  res.writeHead(status, headers);
  res.end(req.method === "HEAD" ? "" : text);
  log({ method: req.method, path: req.url, status, ...(body ? { body } : {}) });
}

serve({ portFile: process.argv[2], answer });
