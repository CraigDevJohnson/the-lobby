import { useEffect, useRef, useState, type FormEvent, type Ref, type RefObject } from "react";
import { useLatestRead } from "../useLatestRead";
import { divisionTeams, listDivisions, loadTeamOrLastKnown, searchTeams, ToolError, type FailureKind, type TeamSchedule } from "./api";
import { checkTeamID, divisionLabels, hasNoGamesLeft, isLastKnown, MAX_TEAMS, plural, type Division, type TeamSummary } from "./logic";
import { Dots, LeagueDown, LeagueWarning, TeamDetails, ToolDown } from "./parts";

type Mode = "name" | "id" | "division";

type Results =
  | { kind: "idle" }
  | { kind: "loading"; what: string }
  | { kind: "found"; teams: TeamSummary[]; schedule?: TeamSchedule }
  | { kind: "none"; mode: Mode }
  | { kind: "failed"; why: FailureKind };

const MODES: Record<Mode, string> = {
  name: "Search by Team name",
  id: "Use a Team ID",
  division: "Browse divisions",
};

// Find a Team by name, by Team ID, or by browsing divisions. The three ways
// swap in place and share one list of matches; nothing is ever added without
// the person choosing it.
export function Finder({
  added,
  leagueDown,
  onAdd,
  focusRef,
}: {
  added: ReadonlySet<string>;
  // The league is known to be down, before or whatever a lookup says.
  leagueDown: boolean;
  onAdd: (team: TeamSummary, schedule?: TeamSchedule) => void;
  // Points at the current way's first control, for "Add another team".
  focusRef: RefObject<HTMLInputElement | HTMLSelectElement | null>;
}) {
  const [mode, setMode] = useState<Mode>("name");
  const [name, setName] = useState("");
  const [teamID, setTeamID] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [results, setResults] = useState<Results>({ kind: "idle" });
  const [divisions, setDivisions] = useState<Division[] | null>(null);
  const [divisionsFailed, setDivisionsFailed] = useState<FailureKind | null>(null);
  const [division, setDivision] = useState("");
  // The Team just added from the list, which folds the list away to one line
  // while it stays chosen, until the person asks for the list back or looks
  // again.
  const [collapsedAdd, setCollapsedAdd] = useState<TeamSummary | null>(null);
  const folded = collapsedAdd !== null && added.has(collapsedAdd.id) ? collapsedAdd : null;
  const showMatches = useRef<HTMLButtonElement>(null);
  const summary = useRef<HTMLParagraphElement>(null);
  const count = useRef<HTMLParagraphElement>(null);
  const matches = useRef<HTMLUListElement>(null);

  // Only the newest lookup may fill the list.
  const lookup = useLatestRead();
  const retry = useRef<() => void>(() => {});
  // Set when focus should follow to the way's first control once it can
  // take it: after switching ways, or after retrying the divisions.
  const switched = useRef(false);
  const divisionsRetry = useRef<HTMLButtonElement>(null);

  const full = added.size >= MAX_TEAMS;
  const busy = results.kind === "loading";
  // A lookup that failed for the same reason has its own notice, with Retry.
  const saysLeagueDown =
    (results.kind === "failed" && results.why === "league") || (mode === "division" && divisionsFailed === "league");

  async function look(what: string, find: (signal: AbortSignal) => Promise<Results>) {
    const signal = lookup.start();
    retry.current = () => void look(what, find);
    setCollapsedAdd(null);
    setResults({ kind: "loading", what });
    try {
      const found = await find(signal);
      if (!signal.aborted) setResults(found);
    } catch (err) {
      if (!signal.aborted) setResults({ kind: "failed", why: err instanceof ToolError ? err.kind : "tool" });
    }
  }

  function searchByName(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const q = name.trim();
    if (q.length < 2) {
      setFieldError("Enter at least 2 letters of the Team name.");
      focusRef.current?.focus();
      return;
    }
    setFieldError("");
    void look("Searching for teams…", async (signal) => {
      const teams = await searchTeams(q, signal);
      return teams.length ? { kind: "found", teams } : { kind: "none", mode: "name" };
    });
  }

  function findByID(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const check = checkTeamID(teamID);
    if (!check.ok) {
      setFieldError(check.message);
      focusRef.current?.focus();
      return;
    }
    setFieldError("");
    void look("Looking up that Team ID…", async (signal) => {
      try {
        const schedule = await loadTeamOrLastKnown(check.id, signal);
        return { kind: "found", teams: [schedule.team], schedule };
      } catch (err) {
        if (err instanceof ToolError && (err.kind === "gone" || err.kind === "invalid")) return { kind: "none", mode: "id" };
        throw err;
      }
    });
  }

  function browse(id: string) {
    setDivision(id);
    if (!id) {
      lookup.cancel();
      setResults({ kind: "idle" });
      return;
    }
    void look("Loading that division’s teams…", async (signal) => {
      const teams = await divisionTeams(id, signal);
      return teams.length ? { kind: "found", teams } : { kind: "none", mode: "division" };
    });
  }

  function loadDivisions() {
    setDivisionsFailed(null);
    const signal = lookup.start();
    listDivisions(signal).then(
      (found) => { if (!signal.aborted) setDivisions(found); },
      (err: unknown) => { if (!signal.aborted) setDivisionsFailed(err instanceof ToolError ? err.kind : "tool"); },
    );
  }

  // Retry leaves with its notice, so focus follows to the list once it loads.
  function retryDivisions() {
    switched.current = true;
    loadDivisions();
  }

  function change(next: Mode) {
    lookup.cancel();
    switched.current = true;
    setMode(next);
    setFieldError("");
    setCollapsedAdd(null);
    setDivision("");
    setResults({ kind: "idle" });
    if (next === "division" && !divisions) loadDivisions();
  }

  // After switching ways, focus follows to the control that replaced the old
  // one. The division list can't take focus until it has loaded, so focus
  // waits for it, or goes to Retry if it doesn't load.
  useEffect(() => {
    if (!switched.current) return;
    if (mode === "division" && !divisions) {
      if (!divisionsFailed) return;
      switched.current = false;
      divisionsRetry.current?.focus();
      return;
    }
    switched.current = false;
    focusRef.current?.focus();
  }, [mode, divisions, divisionsFailed, focusRef]);

  const others = (Object.keys(MODES) as Mode[]).filter((m) => m !== mode);
  // Custard only on the next thing to press: once a Team is chosen, that is
  // the calendar, and the search goes quiet.
  const action = added.size > 0 ? "quiet-button" : "tactile tactile-small";
  const labels = divisions ? divisionLabels(divisions) : [];

  return (
    <section className="soccer-card" aria-labelledby="find-title">
      <h2 id="find-title" className="soccer-card-title soccer-task-title">
        <span className="tool-step" aria-hidden="true">1</span>
        <span>Find a team</span>
      </h2>

      {mode === "name" && (
        <form className="soccer-find" onSubmit={searchByName} noValidate>
          <label className="soccer-label" htmlFor="team-name">
            Team name
          </label>
          <div className="soccer-find-row">
            <input
              ref={focusRef as RefObject<HTMLInputElement>}
              id="team-name"
              className="soccer-input"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setFieldError("");
              }}
              autoComplete="off"
              autoCapitalize="words"
              spellCheck={false}
              enterKeyHint="search"
              maxLength={100}
              aria-invalid={fieldError ? true : undefined}
              aria-describedby={fieldError ? "find-error" : undefined}
            />
            <button className={action} type="submit" aria-disabled={busy || undefined} data-busy={busy || undefined}>
              Search
            </button>
          </div>
        </form>
      )}

      {mode === "id" && (
        <form className="soccer-find" onSubmit={findByID} noValidate>
          <label className="soccer-label" htmlFor="team-id">
            Team ID
          </label>
          <div className="soccer-find-row">
            <input
              ref={focusRef as RefObject<HTMLInputElement>}
              id="team-id"
              className="soccer-input"
              type="text"
              inputMode="numeric"
              value={teamID}
              onChange={(e) => {
                setTeamID(e.target.value);
                setFieldError("");
              }}
              autoComplete="off"
              enterKeyHint="search"
              maxLength={12}
              aria-invalid={fieldError ? true : undefined}
              aria-describedby={fieldError ? "find-error team-id-hint" : "team-id-hint"}
            />
            <button className={action} type="submit" aria-disabled={busy || undefined} data-busy={busy || undefined}>
              Find team
            </button>
          </div>
          <p id="team-id-hint" className="soccer-hint">
            Your Team gets a new ID each Session.
          </p>
        </form>
      )}

      {mode === "division" && (
        <div className="soccer-find">
          <label className="soccer-label" htmlFor="division">
            Division
          </label>
          {divisionsFailed ? (
            <Problem why={divisionsFailed} onRetry={retryDivisions} retryRef={divisionsRetry} />
          ) : divisions === null ? (
            <p className="soccer-status" role="status">
              <Dots />
              Loading divisions…
            </p>
          ) : null}
          <select
            ref={focusRef as RefObject<HTMLSelectElement>}
            id="division"
            className="soccer-input soccer-select"
            value={division}
            onChange={(e) => browse(e.target.value)}
            disabled={!divisions}
            aria-describedby="division-hint"
          >
            <option value="">Choose a division</option>
            {divisions?.map((d, i) => (
              <option key={d.id} value={d.id}>
                {labels[i]}
              </option>
            ))}
          </select>
          <p id="division-hint" className="soccer-hint">
            Let’s Play Soccer calls these leagues. This Session’s and next Session’s are listed.
          </p>
        </div>
      )}

      {fieldError && (
        <p id="find-error" className="soccer-error" role="alert">
          {fieldError}
        </p>
      )}

      <p className="soccer-ways">
        {others.map((m) => (
          <button key={m} type="button" className="soccer-link" onClick={() => change(m)}>
            {MODES[m]}
          </button>
        ))}
      </p>

      {leagueDown && !saysLeagueDown && <LeagueWarning />}

      <div className="soccer-results" aria-busy={busy || undefined}>
        {results.kind === "loading" && (
          <p className="soccer-status" role="status">
            <Dots />
            {results.what}
          </p>
        )}

        {results.kind === "failed" && <Problem why={results.why} onRetry={() => retry.current()} />}

        {results.kind === "none" && (
          <div className="soccer-notice" role="status">
            <p className="soccer-notice-title">No teams found</p>
            <p>{NONE[results.mode]}</p>
          </div>
        )}

        {results.kind === "found" && folded && (
          <div className="soccer-results-compact">
            <p ref={summary} tabIndex={-1} className="soccer-results-summary">
              <span className="soccer-added">Added</span> {folded.name}
            </p>
            {results.teams.length > 1 && (
              <button
                ref={showMatches}
                type="button"
                className="soccer-link"
                onClick={() => {
                  setCollapsedAdd(null);
                  requestAnimationFrame(() =>
                    (matches.current?.querySelector<HTMLButtonElement>("button:not(:disabled)") ?? count.current)?.focus(),
                  );
                }}
              >
                Show {plural(results.teams.length, "matching team")}
              </button>
            )}
          </div>
        )}

        {results.kind === "found" && !folded && (
          <>
            <p ref={count} tabIndex={-1} className="soccer-results-count" role="status">
              {plural(results.teams.length, "team")} found
              {results.teams.length >= 50 && ". Showing the first 50; add more of the name to narrow it"}
            </p>
            {full && <p className="soccer-hint">You can combine up to {MAX_TEAMS} Teams. Remove one to add another.</p>}
            <ul ref={matches} className="soccer-rows">
              {results.teams.map((t) => (
                <li key={t.id} className="soccer-row">
                  <div className="soccer-row-text">
                    <p className="soccer-row-name">{t.name}</p>
                    <p className="soccer-row-detail">
                      <TeamDetails
                        team={t}
                        noGamesLeft={results.schedule?.team.id === t.id && hasNoGamesLeft(results.schedule.games)}
                      />
                    </p>
                  </div>
                  {added.has(t.id) ? (
                    <p className="soccer-added">Added</p>
                  ) : (
                    <button
                      type="button"
                      className="quiet-button soccer-add"
                      disabled={full}
                      onClick={() => {
                        // Last known games are read again: the league may be
                        // back since, or the games too old.
                        const ready = results.schedule;
                        onAdd(t, ready?.team.id === t.id && !isLastKnown(ready) ? ready : undefined);
                        setCollapsedAdd(t);
                        // The pressed button folds away with the list.
                        requestAnimationFrame(() => (showMatches.current ?? summary.current)?.focus());
                      }}
                    >
                      Add team
                      <span className="visually-hidden">
                        : {t.name}, Team ID {t.id}
                      </span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}

const NONE: Record<Mode, string> = {
  name: "Check the spelling, or use a Team ID or browse divisions.",
  id: "No Team has that Team ID. Check the number, or search by Team name. Team IDs change each Session.",
  division: "No Teams are listed in this division yet.",
};

function Problem({ why, onRetry, retryRef }: { why: FailureKind; onRetry: () => void; retryRef?: Ref<HTMLButtonElement> }) {
  return why === "league" ? (
    <LeagueDown onRetry={onRetry} retryRef={retryRef} />
  ) : (
    <ToolDown onRetry={onRetry} retryRef={retryRef} />
  );
}
