import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { SignOut } from "../SignOut";
import { ToolFooter } from "../ToolChrome";
import {
  addMyTeams,
  getGoogle,
  getICloud,
  getMyCalendar,
  leagueAnswering,
  loadTeamOrLastKnown,
  problemOf,
  ToolError,
  type MyCalendar,
  type TeamSchedule,
} from "./api";
import { PitchCalendar } from "./art";
import { shownStatus, useCalendarRead } from "./calendarRead";
import { Delivery } from "./Delivery";
import { Finder } from "./Finder";
import { Games } from "./Games";
import { leaveForSignIn, signInHref, takeGoogleTeams, takeSignInTeams } from "./handoff";
import { watchLeague } from "./leagueStatus";
import { MyCalendarCard, type MineState } from "./MyCalendar";
import { NextSession } from "./NextSession";
import { ShareTeams } from "./ShareTeams";
import {
  addsPreviousSession,
  afterTeamIDs,
  allGames,
  asksAgain,
  dailySupport,
  hasActiveDailyUpdate,
  hasNoGamesLeft,
  isLastKnown,
  lastCheckedText,
  listNames,
  MAX_MINE,
  MAX_TEAMS,
  NO_PICKS,
  plural,
  reduce,
  teamIDs,
  teamsKey,
  takesAnswer,
  teamsToRead,
  toRemember,
  type Chosen,
  type GameChoices,
  type Problem,
  type TeamSummary,
} from "./logic";
import { Dots, Icon, LeagueDown, ToolDown } from "./parts";
import { READS_AT_ONCE, turns } from "./week";
import "../ToolWorlds.css";
import { Identity } from "../Identity";

type TeamAnswer = TeamSchedule | { problem: Problem };

// A Team link, and Choose these teams with ten Remembered teams, ask for ten
// Teams together, and the site refuses what it has no room for (week.ts).
const inTurn = turns(READS_AT_ONCE);

const readTeam = (id: string): Promise<TeamAnswer> =>
  inTurn(() => loadTeamOrLastKnown(id)).catch((err: unknown) => ({ problem: problemOf(err) }));

// The Let's Plan Soccer screen (.impeccable/surfaces/route-soccer.md): find Boise
// Teams, review their games, then take them to a calendar as a download or a
// Session link. Visitors and Members see the same page, except that a Member
// with Let's Plan Soccer access also gets My calendar: their Remembered teams
// and optional daily updates in a connected calendar.
// signedIn is who the page opens for: the server sends a browser with a
// Sign-in session cookie the page opening with a Member's header
// (internal/web/ui.go), so the header doesn't change size when /api/me answers.
export function LetsPlanSoccer({ signedIn = false }: { signedIn?: boolean }) {
  const [picks, dispatch] = useReducer(reduce, NO_PICKS);
  // Said to screen readers when the chosen Teams change.
  const [message, setMessage] = useState("");
  // The same words twice in a row are still spoken.
  const setSaid = useCallback((text: string) => {
    setMessage("");
    requestAnimationFrame(() => setMessage(text));
  }, []);
  // The header offers sign-in to Visitors and the way back to a Member. The
  // page itself is the same for both; if the check fails, nothing changes.
  const [member, setMember] = useState(signedIn);
  // The signed-in Member with Let's Plan Soccer access, or "" for none. My
  // calendar is read again whenever this changes, so a different Member
  // signing in from another tab never sees the last one's calendar.
  const [owner, setOwner] = useState("");
  const granted = owner !== "";
  // Sign in comes back here with the address's ?after= and ?team=, so a Member
  // who follows a Member link's notice signed out can still carry the Team on,
  // and one who opens a Team link still gets its Teams.
  const [query, setQuery] = useState("");
  // What tells this visit's Teams from any others left in the tab on the way
  // to Sign in.
  const [signInMark] = useState(() => String(Date.now()));
  // Checked again whenever the page is shown, so My calendar goes once
  // sign-in ends in another tab.
  useEffect(() => {
    const check = () =>
      fetch("/api/me", { credentials: "same-origin", headers: { Accept: "application/json" } })
        .then((res) => (res.ok ? res.json() : null))
        .then((me: { role?: string; email?: string; tools?: string[] } | null) => {
          setMember(me?.role === "member");
          setOwner(me?.role === "member" && (me.tools ?? []).includes("soccer") ? (me.email ?? "member") : "");
        })
        .catch(() => {});
    void check();
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);
  const [leagueDown, setLeagueDown] = useState(false);
  // Whether the page has heard the league answer since a Team last got no
  // answer. Then last known games stay until the person presses Retry: live
  // ones coming in by themselves would move what they are reading or typing.
  // A read that fails takes it back, unless the league answered for another
  // Team after that read began.
  const [leagueBack, setLeagueBack] = useState(false);
  const heardAt = useRef(-Infinity);
  const noAnswer = useCallback((askedAt: number) => {
    if (askedAt > heardAt.current) setLeagueBack(false);
  }, []);
  useEffect(() => {
    const changed = (down: boolean) => {
      setLeagueDown(down);
      if (down) setLeagueBack(false);
    };
    const league = watchLeague(leagueAnswering, changed, (heard) => {
      if (heard === "team") heardAt.current = performance.now();
      setLeagueBack(true);
    });
    const onVisible = () => {
      if (document.visibilityState === "visible") league.again(chosenNow.current.some(isLastKnown));
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      league.stop();
    };
  }, []);
  // My calendar, once read. If it can't be read, Remembered teams says so
  // and offers Retry; adding Teams still works and brings it back. A change
  // made before the first read answers wins over that read, and a change
  // that answers after the Member changed is dropped.
  const [saved, setMine] = useState<{ owner: string; calendar: MyCalendar } | null>(null);
  const mine = saved?.owner === owner ? saved.calendar : null;
  const [readFailed, setReadFailed] = useState<string | null>(null); // whose read failed
  const [reads, setReads] = useState(0); // Retry reads it again
  const mineState: MineState = mine ? "ready" : readFailed === owner ? "failed" : "loading";
  const changedMine = useRef(false);
  const ownerNow = useRef(owner);
  ownerNow.current = owner;
  const changeMine = useCallback(
    (m: MyCalendar) => {
      if (ownerNow.current !== owner) return false;
      changedMine.current = true;
      setMine({ owner, calendar: m });
      return true;
    },
    [owner],
  );
  useEffect(() => {
    changedMine.current = false;
    setMine(null);
    setReadFailed(null);
    if (!owner) return;
    const stop = new AbortController();
    getMyCalendar(stop.signal)
      .then((m) => {
        if (!stop.signal.aborted && !changedMine.current) setMine({ owner, calendar: m });
      })
      .catch(() => {
        if (!stop.signal.aborted) setReadFailed(owner);
      });
    return () => stop.abort();
  }, [owner, reads]);
  const readMineAgain = useCallback(() => setReads((n) => n + 1), []);

  const googleRead = useCalendarRead(owner, getGoogle);
  const icloudRead = useCalendarRead(owner, getICloud);
  const google = shownStatus(googleRead?.read);
  const icloud = shownStatus(icloudRead?.read);
  const support = dailySupport(owner, google, icloud);
  const dailyActive = hasActiveDailyUpdate(google, icloud);
  const addMine = useCallback(
    async (team: TeamSummary, after: string) => {
      try {
        if (!changeMine(await addMyTeams([team.id], after))) return "failed";
        setSaid(dailyActive ? `${team.name} remembered for daily calendar updates.` : `${team.name} remembered for next Session.`);
        return null;
      } catch (err) {
        return err instanceof ToolError && err.kind === "full" ? "full" : "failed";
      }
    },
    [changeMine, setSaid, dailyActive],
  );
  const finder = useRef<HTMLInputElement | HTMLSelectElement | null>(null);
  const findCard = useRef<HTMLDivElement>(null);
  const teamsTitle = useRef<HTMLHeadingElement>(null);

  // The ended Session Teams Next Session looks up: from the address's ?after=
  // (a Session link's notice), and any chosen Team whose Session has ended.
  // Read once mounted: the page is prerendered without an address.
  const [afterIds, setAfterIds] = useState<readonly string[]>([]);
  useEffect(() => setAfterIds(afterTeamIDs(window.location.search)), []);
  const nextHeadingRef = useRef<HTMLHeadingElement>(null);
  const findNextForTeams = (ids: readonly string[]) => {
    const params = new URLSearchParams(window.location.search);
    params.delete("after");
    for (const id of [...afterIds, ...ids]) params.append("after", id);
    const next = afterTeamIDs(params.toString());
    params.delete("after");
    for (const id of next) params.append("after", id);
    const search = params.toString() ? `?${params}` : "";
    history.replaceState(null, "", `${location.pathname}${search}${location.hash}`);
    setQuery(search);
    setAfterIds(next);
    requestAnimationFrame(() => {
      nextHeadingRef.current?.scrollIntoView({ block: "start" });
      nextHeadingRef.current?.focus({ preventScroll: true });
    });
  };

  const load = useCallback(async (id: string, name: string, ready?: TeamAnswer) => {
    const askedAt = performance.now();
    const answer = ready ?? (await readTeam(id));
    if ("problem" in answer) {
      dispatch({ type: "failed", id, problem: answer.problem });
      setSaid(`Games for ${name} didn’t load.`);
      return;
    }
    const { team, games, lastKnown } = answer;
    if (lastKnown) noAnswer(askedAt);
    dispatch({ type: "loaded", id, team, games, lastKnown });
    setSaid(
      lastKnown
        ? `The league’s schedule service isn’t answering. ${team.name} added with ${lastCheckedText(games.length, lastKnown.checkedOn)}.`
        : `${team.name} added with ${plural(games.length, "game")}.`,
    );
  }, [setSaid, noAnswer]);

  const add = useCallback(
    (team: TeamSummary, ready?: TeamAnswer, keep?: GameChoices) => {
      dispatch({ type: "add", team, keep });
      return load(team.id, team.name, ready);
    },
    [load],
  );

  // A Team link stays in the address, to bookmark or reload, until the person
  // adds or removes a Team and it no longer says what is chosen.
  const leaveTeamLink = useCallback(() => {
    const url = new URL(location.href);
    if (!url.searchParams.has("team")) return;
    url.searchParams.delete("team");
    history.replaceState(null, "", url.pathname + url.search + url.hash);
    setQuery(url.search);
  }, []);

  const choose = useCallback(
    (team: TeamSummary, ready?: TeamAnswer) => {
      leaveTeamLink();
      return add(team, ready);
    },
    [leaveTeamLink, add],
  );

  const retry = useCallback(
    (id: string) => {
      const team = picks.teams.find((t) => t.id === id);
      if (!team) return;
      dispatch({ type: "retry", id });
      void load(id, team.name);
    },
    [picks.teams, load],
  );

  // Last known games go once they are too old, on a page left open too. The
  // timer stops while a computer sleeps, so coming back to the page looks again.
  useEffect(() => {
    const until = picks.teams.flatMap((t) => (t.lastKnown ? [t.lastKnown.until] : []));
    if (until.length === 0) return;
    const drop = () => {
      for (const t of picks.teams) {
        if (t.lastKnown && Date.now() >= t.lastKnown.until) dispatch({ type: "failed", id: t.id, problem: "league" });
      }
    };
    const timer = setTimeout(drop, Math.max(0, Math.min(...until) - Date.now() + 1));
    document.addEventListener("visibilitychange", drop);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", drop);
    };
  }, [picks.teams]);

  // Asks the league again for every Team the outage touched, as opening the
  // page with them would. What each shows stays in view until its own answer
  // is better.
  const [asking, setAsking] = useState(false);
  const [stillDown, setStillDown] = useState(false);
  const waiting = picks.teams.some(isLastKnown);
  useEffect(() => {
    if (!waiting) setStillDown(false);
  }, [waiting]);
  const retryLastKnown = async () => {
    if (asking) return;
    setAsking(true);
    setStillDown(false);
    const askedAt = performance.now();
    const old = await Promise.all(
      picks.teams.filter(asksAgain).map(async ({ id }) => {
        const answer = await readTeam(id);
        // The person can remove or retry a Team meanwhile.
        const team = chosenNow.current.find((t) => t.id === id);
        if (!team || !asksAgain(team)) return false;
        if (!takesAnswer(team, answer, Date.now())) return isLastKnown(team);
        if ("games" in answer && isLastKnown(answer)) {
          dispatch({ type: "loaded", id, ...answer });
          return true;
        }
        await load(id, team.name, answer);
        return false;
      }),
    );
    if (old.includes(true)) noAnswer(askedAt);
    setStillDown(old.includes(true));
    setAsking(false);
  };

  // Once a removed Team's own controls are gone, focus goes to the Selected
  // teams heading rather than another Team's Remove, or to the finder once no
  // Team is left.
  const afterRemove = useRef(false);
  const remove = useCallback(
    (id: string) => {
      const team = picks.teams.find((t) => t.id === id);
      if (!team) return;
      afterRemove.current = true;
      leaveTeamLink();
      dispatch({ type: "remove", id });
      setSaid(`${team.name} removed.`);
    },
    [picks.teams, setSaid, leaveTeamLink],
  );
  useEffect(() => {
    if (!afterRemove.current) return;
    afterRemove.current = false;
    (teamsTitle.current ?? finder.current)?.focus();
  }, [picks.teams.length]);

  // Back from Google's consent screen: the Teams picked before leaving come
  // back, and Get your calendar says how connecting went.
  const [googleBack, setGoogleBack] = useState<string | null>(null);
  useEffect(() => {
    const back = new URLSearchParams(location.search).get("google");
    if (!back) return;
    history.replaceState(null, "", "/soccer");
    setGoogleBack(back);
    const saved = takeGoogleTeams();
    for (const team of saved.teams) void add(team, undefined, saved.games);
    // Only once, on arriving.
  }, []);

  // Back from Sign in: the Teams picked before leaving come back too. The mark
  // goes from the address, so neither a reload nor the next Sign in repeats it.
  // Otherwise a Team link's Teams are added. After Sign in from a Team link the
  // kept Teams are the same ones, with the choices made since.
  useEffect(() => {
    const url = new URL(location.href);
    const mark = url.searchParams.get("signin");
    let kept = false;
    if (mark !== null) {
      url.searchParams.delete("signin");
      history.replaceState(null, "", url.pathname + url.search + url.hash);
      const saved = takeSignInTeams(mark);
      kept = saved.teams.length > 0;
      for (const team of saved.teams) void add(team, undefined, saved.games);
    }
    if (!kept) for (const id of teamIDs(url.search)) void add({ id, name: `Team ID ${id}` });
    setQuery(url.search);
  }, []);

  const addAnother = () => {
    findCard.current?.scrollIntoView({ block: "start" });
    finder.current?.focus({ preventScroll: true });
  };

  const added = new Set(picks.teams.map((t) => t.id));
  const any = picks.teams.length > 0;

  const chosenNow = useRef(picks.teams);
  chosenNow.current = picks.teams;

  // Remembered teams chosen into the builder, as far as it has room. The newest
  // Team of each goes in at once. Its Session before may still have games, so
  // that Team is read next, and goes in too when it adds some.
  const chooseRemembered = async (teams: readonly TeamSummary[]) => {
    const newest = teams.filter((t) => !added.has(t.id)).slice(0, Math.max(0, MAX_TEAMS - picks.teams.length));
    await Promise.all(newest.map((t) => choose(t)));

    // Asked again after the read, since the person can add and remove Teams
    // meanwhile. A team whose newest Team was removed is no longer wanted.
    const previous = () => {
      const chosen = new Set(chosenNow.current.map((t) => t.id));
      if (chosen.size >= MAX_TEAMS) return [];
      const still = new Set(newest.map((t) => t.id).filter((id) => chosen.has(id)));
      const moved = (mine?.teams ?? []).filter((t) => still.has(t.team_ids[0]));
      return teamsToRead(moved).filter((t) => t.previous && !chosen.has(t.id));
    };
    const answers = new Map<string, TeamAnswer>();
    await Promise.all(previous().map(async ({ id }) => answers.set(id, await readTeam(id))));
    const adding = previous()
      .flatMap((team) => {
        const answer = answers.get(team.id);
        return answer && addsPreviousSession(answer) ? [{ team, answer }] : [];
      })
      .slice(0, MAX_TEAMS - chosenNow.current.length);
    for (const { team, answer } of adding) void choose(team, answer);

    const loaded = adding.flatMap(({ team, answer }) => ("games" in answer && !isLastKnown(answer) ? [{ name: team.name, games: answer.games }] : []));
    if (loaded.length === 0) return;
    const left = allGames(loaded).filter((g) => g.remaining).length;
    setSaid(`${listNames(loaded.map((t) => t.name))} added too, with ${plural(left, "game")} still to play.`);
  };

  // Remember, under Selected teams: the chosen Teams not yet remembered.
  const held = new Set(mine?.teams.flatMap((team) => team.team_ids));
  const { teams: newToRemember, over: rememberOver } = toRemember(picks.teams, mine?.teams ?? []);
  const [rememberWorking, setRememberWorking] = useState(false);
  const [rememberFailure, setRememberFailure] = useState<"add" | "full" | "league" | "gone" | null>(null);
  const rememberKey = JSON.stringify([owner, newToRemember.map((t) => t.id)]);
  useEffect(() => setRememberFailure(null), [rememberKey]);
  async function remember() {
    if (rememberWorking || rememberOver || newToRemember.length === 0) return;
    const count = newToRemember.length;
    setRememberWorking(true);
    setRememberFailure(null);
    try {
      if (changeMine(await addMyTeams(newToRemember.map((t) => t.id)))) {
        setSaid(dailyActive ? `Remembered ${plural(count, "Team")} for daily calendar updates.` : `Remembered ${plural(count, "Team")}.`);
        requestAnimationFrame(() => teamsTitle.current?.focus());
      }
    } catch (err) {
      const why = err instanceof ToolError ? err.kind : "tool";
      setRememberFailure(why === "full" || why === "league" || why === "gone" ? why : "add");
    } finally {
      setRememberWorking(false);
    }
  }

  // Before any Team is chosen, the only calendar work left is a connected
  // calendar: shown once one is connected, or once the Member asks for it,
  // and kept after a Disconnect so its outcome stays in view.
  const [manageFor, setManageFor] = useState<string | null>(null);
  const manageConnected = manageFor === owner;
  const showConnectedOnly =
    granted && (Boolean(googleBack) || google?.connected === true || icloud?.connected === true || manageConnected);
  useEffect(() => {
    if (showConnectedOnly) setManageFor(owner);
  }, [showConnectedOnly, owner]);
  const openConnected = () => {
    setManageFor(owner);
    requestAnimationFrame(() => document.getElementById("deliver-title")?.focus());
  };

  // Phones read straight down: Find a team, Selected teams, Games, the side
  // cards, then Get your calendar. Wide screens put the first three on the
  // left and the rest on the right, each column packed to its top (styles.css).
  const twoColumns = any || afterIds.length > 0 || granted;
  const deliveryKey = JSON.stringify([owner, googleBack]);

  const selectedTeams = any && (
    <section className="soccer-card" aria-labelledby="teams-title">
      <div className="soccer-card-head">
        <h2 ref={teamsTitle} tabIndex={-1} id="teams-title" className="soccer-card-title">
          Selected teams
        </h2>
        <a className="soccer-jump" href="#get-your-calendar">
          Get your calendar
        </a>
      </div>
      <ul className="soccer-rows">
        {picks.teams.map((t) => (
          <li key={t.id} className="soccer-row">
            <div className="soccer-row-text">
              <p className="soccer-row-name">{t.name}</p>
              <p className="soccer-row-detail">
                <TeamLine team={t} remembered={granted && held.has(t.id)} />
              </p>
            </div>
            <button type="button" className="soccer-remove" aria-label={`Remove ${t.name}`} onClick={() => remove(t.id)}>
              <Icon name="close" />
            </button>
          </li>
        ))}
      </ul>
      {granted && newToRemember.length > 0 && (
        <>
          <button
            type="button"
            className="quiet-button soccer-another"
            onClick={() => void remember()}
            aria-disabled={rememberWorking || rememberOver || undefined}
            data-busy={rememberWorking || undefined}
          >
            <Icon name="plus" />
            {rememberWorking ? "Remembering…" : `Remember ${plural(newToRemember.length, "selected team")}`}
          </button>
          {(rememberOver || rememberFailure === "full") && (
            <p className="soccer-blocked">
              You can remember up to {MAX_MINE} Teams. Remove a selected or remembered Team to make room.
            </p>
          )}
          {rememberFailure === "league" && (
            <LeagueDown what="Your Teams couldn’t be remembered." onRetry={() => void remember()} />
          )}
          {rememberFailure === "gone" && (
            <p className="soccer-blocked" role="alert">
              The league no longer lists a selected Team. Find its current Team ID and try again.
            </p>
          )}
          {rememberFailure === "add" && (
            <ToolDown what="Your Teams couldn’t be remembered." onRetry={() => void remember()} />
          )}
        </>
      )}
      <button type="button" className="quiet-button soccer-another" onClick={addAnother}>
        <Icon name="plus" />
        Add another team
      </button>
      <ShareTeams key={teamsKey(picks.teams)} ids={picks.teams.map((t) => t.id)} />
    </section>
  );

  return (
    <div className="page soccer">
      <header className="page-header">
        <div className="page-header-inner">
          <Identity member={member} />
          {member ? (
            <SignOut />
          ) : (
            <a
              className="page-back"
              href={signInHref(query, any ? signInMark : undefined)}
              onClick={() => any && leaveForSignIn(signInMark, picks)}
            >
              Sign in
            </a>
          )}
        </div>
      </header>

      <main className="soccer-main">
        <div className="soccer-opening">
          <div className="soccer-opening-copy">
            <h1 className="soccer-title">Let’s Plan Soccer</h1>
            <p className="soccer-lead">Your team’s games, in your calendar.</p>
            <p className="soccer-context">{member ? "Boise · Signed in" : "Boise · No sign-in needed"}</p>
          </div>
          <PitchCalendar selected={any} />
        </div>

        <noscript>
          <p className="soccer-notice soccer-noscript">
            Let’s Plan Soccer needs JavaScript to find teams and make calendar files and links.
          </p>
        </noscript>

        <div className="soccer-flow" data-columns={twoColumns || undefined}>
          <div className="soccer-primary">
            <div id="find-a-team" ref={findCard} className="soccer-anchor">
              <Finder added={added} leagueDown={leagueDown} onAdd={choose} focusRef={finder} />
            </div>
            {selectedTeams}
            {any && (
              <Games
                daily={support === "connected" ? "connected" : support === "available" ? "available" : "none"}
                picks={picks}
                onToggle={(gameId, on) => dispatch({ type: "toggle", gameId, on })}
                onRetry={retry}
                lastKnown={{ asking, stillDown, leagueBack, onRetry: () => void retryLastKnown() }}
                onRemove={remove}
                onFindNextSession={(id) => findNextForTeams([id])}
              />
            )}
          </div>

          {twoColumns && (
            <div className="soccer-secondary">
              {afterIds.length > 0 && (
                <NextSession
                  ids={afterIds}
                  headingRef={nextHeadingRef}
                  added={added}
                  onAdd={choose}
                  onSearchTeam={addAnother}
                  dailyActive={dailyActive}
                  mine={granted ? { held: new Set(mine?.teams.map((t) => t.team_ids[0])), onAdd: addMine } : undefined}
                />
              )}
              {granted && (
                <MyCalendarCard
                  key={owner}
                  mine={mine}
                  state={mineState}
                  onRetry={readMineAgain}
                  onChange={changeMine}
                  say={setSaid}
                  dailySupport={support}
                  selectedIds={added}
                  onChooseTeams={chooseRemembered}
                  canOpenConnected={!any && support === "available" && !manageConnected}
                  onOpenConnected={openConnected}
                  calendars={[
                    { name: "Google Calendar", calendar: googleRead },
                    { name: "iCloud Calendar", calendar: icloudRead },
                  ]}
                />
              )}
              {!any && showConnectedOnly && (
                <Delivery
                  key={deliveryKey}
                  manageOnly
                  picks={picks}
                  myTeams={mine?.teams.length}
                  myTeamsFailed={mineState === "failed"}
                  owner={owner}
                  googleBack={googleBack}
                  google={google}
                  onGoogleChange={googleRead?.onStatusChange}
                  icloud={icloud}
                  onICloudChange={icloudRead?.onStatusChange}
                />
              )}
              {any && (
                <Delivery
                  key={deliveryKey}
                  waiting={waiting}
                  leagueBack={leagueBack}
                  manageOnly={waiting && showConnectedOnly}
                  picks={picks}
                  myTeams={mine?.teams.length}
                  myTeamsFailed={mineState === "failed"}
                  owner={owner}
                  googleBack={googleBack}
                  google={google}
                  onGoogleChange={googleRead?.onStatusChange}
                  icloud={icloud}
                  onICloudChange={icloudRead?.onStatusChange}
                  onFindNextSession={findNextForTeams}
                />
              )}
            </div>
          )}
        </div>

        <p className="soccer-unofficial">Unofficial. Not affiliated with Let’s Play Soccer.</p>
        <p className="visually-hidden" role="status">
          {message}
        </p>
      </main>

      <ToolFooter />
    </div>
  );
}

function TeamLine({ team, remembered }: { team: Chosen; remembered?: boolean }) {
  if (team.state === "loading") {
    return (
      <span className="soccer-inline-status">
        <Dots />
        Loading games…
      </span>
    );
  }
  if (team.state === "failed") return <span>{team.problem === "gone" ? "No longer listed by the league" : "Games didn’t load"}</span>;
  const remaining = team.games.filter((g) => g.remaining).length;
  return (
    <>
      {team.division?.name && <span>{team.division.name}</span>}
      <span>{team.lastKnown ? lastCheckedText(team.games.length, team.lastKnown.checkedOn) : team.games.length === 0 ? "No games posted yet" : `${plural(team.games.length, "game")}, ${remaining} remaining`}</span>
      {hasNoGamesLeft(team.games) && <span>No games left</span>}
      {remembered && <span>Remembered</span>}
    </>
  );
}
