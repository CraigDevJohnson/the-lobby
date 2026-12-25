import { useEffect, useRef, useState, type ReactNode } from "react";
import { createLink, downloadCalendar, ToolError, type FailureKind, type CalendarStatus } from "./api";
import { ConnectedCalendar, type CalendarAction } from "./ConnectedCalendar";
import {
  allGames,
  directScopeLabel,
  downloadChoice,
  googleAddLink,
  hasNoGamesLeft,
  listNames,
  outlookAddLink,
  plural,
  teamsKey,
  webcal,
  type Picks,
} from "./logic";
import { Dots, Icon, LeagueDown, ToolDown } from "./parts";

export type Calendar = "apple" | "google" | "outlook";
type Method = "link" | "file" | "google" | "icloud";

const CALENDARS: { id: Calendar; name: string }[] = [
  { id: "apple", name: "Apple Calendar" },
  { id: "google", name: "Google Calendar" },
  { id: "outlook", name: "Outlook" },
];

// What must be true before starting, shown above the action. These are the
// limits each calendar's own instructions state; none of it has been proved
// on real devices for this site yet (.impeccable/surfaces/route-soccer.md).
const REQUIRES: Record<Calendar, { title: string; body: string } | null> = {
  apple: null,
  google: {
    title: "Setup needs a computer",
    body: "The Google Calendar phone app cannot add a calendar from a link or import this file.",
  },
  outlook: {
    title: "Use Outlook on the web on a computer",
    body: "That is the setup Microsoft documents for adding a calendar from a link or a file.",
  },
};

const LINK_STEPS: Record<Calendar, ReactNode[]> = {
  apple: [
    <>
      In Calendar, open <b>Calendars</b> → <b>Add Calendar</b> → <b>Add Subscription Calendar</b>.
    </>,
    <>
      Paste the link, then tap <b>Find</b>—or <b>Subscribe</b> on older iOS versions—and finish adding it.
    </>,
  ],
  google: [
    "On a computer, open Google Calendar.",
    <>
      Choose <b>+</b> beside <b>Other calendars</b> → <b>From URL</b>.
    </>,
    "Paste the Session link and add the calendar.",
    <>
      Google doesn’t use the link’s game reminders. To get one, open <b>Settings</b>, choose the calendar under{" "}
      <b>Settings for other calendars</b>, then <b>Add notification</b> under <b>Event notifications</b>.
    </>,
    "On your phone, make sure that calendar is selected in the app’s menu.",
  ],
  outlook: [
    <>
      In Outlook on the web, open <b>Calendar</b> → <b>Add calendar</b> → <b>Subscribe from web</b>.
    </>,
    "Paste the Session link and finish adding it.",
  ],
};

const FILE_STEPS: Record<Calendar, ReactNode[]> = {
  apple: [
    <>
      On a Mac, open Calendar → <b>File</b> → <b>Import</b>, choose your downloaded file, and select a calendar.
    </>,
  ],
  google: [
    <>
      On a computer, open Google Calendar → <b>Settings</b> → <b>Import &amp; Export</b>.
    </>,
    "Select your downloaded .ics file, choose a calendar, and import it.",
  ],
  outlook: [
    <>
      In Outlook on the web, open <b>Calendar</b> → <b>Add calendar</b> → <b>Upload from file</b>.
    </>,
    "Choose your downloaded .ics file, select a calendar, and import it.",
  ],
};

const LINK_NOTES: Record<Calendar, string> = {
  apple: "Your calendar checks for updates, so changes may take time to appear.",
  google:
    "On a phone, keep this link somewhere you can open on your computer; copying it doesn’t move it there. Changes may take time to appear.",
  outlook: "Schedule changes can take more than 24 hours to appear.",
};

// Download .ics already says a file gets no later changes.
const FILE_NOTES: Record<Calendar, string | undefined> = {
  apple:
    "For a file import on iPhone, Apple supports opening an .ics attachment in Mail. For the simpler phone setup, use the Session link.",
  google:
    "On a phone, the file has to end up somewhere your computer can open it. Downloading doesn’t add games to the Google Calendar phone app.",
  outlook: undefined,
};

// What didn't happen, by what was asked for.
const FAILED: Record<"file" | "link", { league: string; tool: string }> = {
  link: { league: "Your Session link can’t be made until it’s back.", tool: "Your Session link wasn’t made." },
  file: { league: "Your download can’t be made until it’s back.", tool: "Your download didn’t start." },
};

const waitingFor = (leagueBack?: boolean) =>
  leagueBack ? "Calendars wait until you press Retry under Games." : "Calendars wait until the league is back.";

function CalendarsWait({ leagueBack }: { leagueBack?: boolean }) {
  return (
    <div className="soccer-notice">
      <p className="soccer-notice-title">{waitingFor(leagueBack)}</p>
      <p>Last known games can be out of date, so they don’t go in a calendar. Calendars you’ve already set up keep their games.</p>
    </div>
  );
}

type Working = "link" | "open" | "file" | null;
type Outcome =
  | { kind: "copied" }
  | { kind: "manual" } // the link exists but the clipboard refused it
  | { kind: "started" } // the browser was handed the file
  | { kind: "opened" } // Apple Calendar was asked to open
  | { kind: "failed"; what: "file" | "link"; why: FailureKind };

// Choose the calendar and how the games get there, then hand off. The page
// only ever says what it saw happen: a download started, or a link copied.
// googleBack is how connecting Google went, when Google has just sent the
// Member back to the page; owner is the signed-in Member, and google and
// icloud are that Member's calendar statuses, read by the page (null while
// asking). manageOnly is the Connected calendar card shown before any Team
// is chosen: only Add to Google or iCloud Calendar, with nothing to hand off.
export function Delivery({
  picks,
  myTeams,
  myTeamsFailed,
  owner,
  googleBack,
  google = null,
  onGoogleChange,
  icloud = null,
  onICloudChange,
  manageOnly,
  waiting,
  leagueBack,
  onFindNextSession,
}: {
  picks: Picks;
  myTeams?: number;
  myTeamsFailed?: boolean;
  owner?: string;
  googleBack?: string | null;
  google?: CalendarStatus | null;
  onGoogleChange?: (s: CalendarStatus) => void;
  icloud?: CalendarStatus | null;
  onICloudChange?: (s: CalendarStatus) => void;
  manageOnly?: boolean;
  // A chosen Team shows last known games, which never go in a calendar (#342).
  // Only what a Member manages in a connected calendar is offered until then.
  waiting?: boolean;
  // The league answers again, so only Retry stands between them and live games.
  leagueBack?: boolean;
  // Looks up next Session's Teams for chosen Teams whose Session has ended.
  onFindNextSession?: (teamIDs: string[]) => void;
}) {
  const [chosenCalendar, setCalendar] = useState<Calendar | null>(googleBack ? "google" : null);
  const [preferredMethod, setMethod] = useState<Method | null>(owner && googleBack ? "google" : null);
  // Connected calendar offers only the calendars The Lobby can add to
  // itself, and picks one when there is nothing to choose between.
  const manageCalendars = CALENDARS.filter((c) =>
    c.id === "google" ? google?.available : c.id === "apple" ? icloud?.available : false,
  );
  const calendar = !manageOnly
    ? chosenCalendar
    : manageCalendars.some((c) => c.id === chosenCalendar)
      ? chosenCalendar
      : google?.available && (googleBack || !icloud?.available || (google.connected && !icloud.connected))
        ? "google"
        : icloud?.available && (!google?.available || (icloud.connected && !google.connected))
          ? "apple"
          : null;
  const googleOffered = owner && google?.available === true && calendar === "google";
  // Add to iCloud Calendar, the same way, beside Apple Calendar.
  const icloudOffered = owner && icloud?.available === true && calendar === "apple";
  const defaultMethod = googleOffered ? "google" : icloudOffered ? "icloud" : null;
  const method = manageOnly
    ? defaultMethod
    : preferredMethod === "google" && google?.available === false
      ? null
      : preferredMethod ?? defaultMethod;
  // Straight into the Member's own calendar, with no steps to follow.
  const direct = method === "google" || method === "icloud";
  const status = method === "google" ? google : icloud;
  const [link, setLink] = useState<{ key: string; url: string } | null>(null);
  const [working, setWorking] = useState<Working>(null);
  const [calendarAction, setCalendarAction] = useState<CalendarAction>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const linkField = useRef<HTMLInputElement>(null);

  const teams = picks.teams;
  const key = teamsKey(teams);
  const pending = teams.find((t) => t.state === "loading");
  const failed = teams.find((t) => t.state === "failed");
  const games = allGames(teams);
  const count = games.filter((g) => picks.checked.has(g.id)).length;
  const names = listNames(teams.map((t) => t.name));
  const current = link?.key === key ? link.url : null;
  // A Session link covers one Session, so it won't carry these Teams on.
  const endedTeams = teams.filter((t) => t.state === "ready" && hasNoGamesLeft(t.games));
  // A link made for other Teams is still good for those Teams, not these.
  const stale = method === "link" && link !== null && link.key !== key;

  // A link belongs to the Teams it was made for. Changing Teams does not
  // edit a link already handed out; it only means the next one is new.
  useEffect(() => {
    setOutcome(null);
  }, [key]);

  // When copying fails, the link is put in reach for copying by hand.
  useEffect(() => {
    if (outcome?.kind === "manual") linkField.current?.select();
  }, [outcome]);

  function fail(what: "file" | "link", err: unknown) {
    setOutcome({ kind: "failed", what, why: err instanceof ToolError ? err.kind : "tool" });
  }

  async function copy() {
    if (working) return;
    setOutcome(null);
    if (current) {
      try {
        await navigator.clipboard.writeText(current);
        setOutcome({ kind: "copied" });
      } catch {
        setOutcome({ kind: "manual" });
      }
      return;
    }
    setWorking("link");
    const making = createLink(teams.map((t) => t.id));
    // Start the clipboard write inside the tap, before the link exists:
    // some browsers refuse a write that begins after waiting on the network.
    let written: Promise<void> | null = null;
    try {
      const text = making.then((url) => new Blob([url], { type: "text/plain" }));
      written = navigator.clipboard.write([new ClipboardItem({ "text/plain": text })]);
      written.catch(() => {});
    } catch {
      written = null;
    }
    try {
      const url = await making;
      setLink({ key, url });
      try {
        if (!written) throw new Error("no clipboard");
        await written;
        setOutcome({ kind: "copied" });
      } catch {
        setOutcome({ kind: "manual" });
      }
    } catch (err) {
      fail("link", err);
    } finally {
      setWorking(null);
    }
  }

  async function openInApple() {
    if (working) return;
    setOutcome(null);
    let url = current;
    if (!url) {
      setWorking("open");
      try {
        url = await createLink(teams.map((t) => t.id));
        setLink({ key, url });
      } catch (err) {
        fail("link", err);
        return;
      } finally {
        setWorking(null);
      }
    }
    setOutcome({ kind: "opened" });
    window.location.href = webcal(url);
  }

  async function download() {
    if (working || count === 0) return;
    setOutcome(null);
    setWorking("file");
    try {
      const file = await downloadCalendar(downloadChoice(picks));
      const href = URL.createObjectURL(file.blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = file.filename;
      document.body.append(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 60_000);
      setOutcome({ kind: "started" });
    } catch (err) {
      fail("file", err);
    } finally {
      setWorking(null);
    }
  }

  const blocked = waiting
    ? waitingFor(leagueBack)
    : failed
    ? `Games for ${failed.name} didn’t load. Retry or remove that Team first.`
    : pending ? `Waiting for games for ${pending.name}…`
    : teams.length === 0 ? "Choose a Team first." : undefined;

  // What happened, said right under the action that caused it.
  const result = (
    <>
      <div className="soccer-outcome" role="status">
        {outcome?.kind === "copied" && (
          <p className="soccer-done">Session link copied. Follow the steps below to add it to your calendar.</p>
        )}
        {outcome?.kind === "started" && (
          <p className="soccer-done">Download started. Follow the steps below to import the file.</p>
        )}
        {outcome?.kind === "opened" && (
          <p className="soccer-done">
            Asked Apple Calendar to open. If nothing happened, copy the Session link and follow the steps below.
          </p>
        )}
        {outcome?.kind === "manual" && (
          <p className="soccer-done soccer-warning">
            Copying didn’t work in this browser. The link is selected below: copy it yourself, then follow the steps below it.
          </p>
        )}
      </div>

      {outcome?.kind === "failed" &&
        (outcome.why === "gone" ? (
          <div className="soccer-notice soccer-alert" role="alert">
            <p className="soccer-notice-title">The league no longer lists one of your Teams.</p>
            <p>Its Team ID may be from an earlier Session. Remove it, find the Team again, then retry.</p>
          </div>
        ) : outcome.why === "league" ? (
          <LeagueDown
            what={`${FAILED[outcome.what].league} Your Teams and choices are still here.`}
            onRetry={outcome.what === "file" ? download : copy}
          />
        ) : (
          <ToolDown
            what={`${FAILED[outcome.what].tool} Your Teams and choices are still here.`}
            onRetry={outcome.what === "file" ? download : copy}
          />
        ))}
    </>
  );

  const connected =
    method === "google" || method === "icloud" ? (
      status ? (
        <ConnectedCalendar
          key={method}
          provider={method}
          status={status}
          onStatus={(next) => {
            // Keeps a calendar that was picked for the Member selected once
            // it disconnects, so the outcome stays in view.
            if (manageOnly && calendar) setCalendar(calendar);
            (method === "google" ? onGoogleChange : onICloudChange)?.(next);
          }}
          picks={picks}
          count={count}
          myTeams={myTeams}
          myTeamsFailed={myTeamsFailed}
          googleBack={googleBack}
          blocked={blocked}
          offersAdd={teams.length > 0 && !waiting}
          working={calendarAction}
          setWorking={setCalendarAction}
        />
      ) : (
        <p className="soccer-status" role="status">
          <Dots /> Checking calendar access…
        </p>
      )
    ) : null;

  if (waiting && !manageOnly) {
    return (
      <section id="get-your-calendar" className="soccer-card soccer-deliver" aria-labelledby="deliver-title">
        <h2 id="deliver-title" className="soccer-card-title soccer-task-title">
          <span className="tool-step" aria-hidden="true">3</span>
          <span>Get your calendar</span>
        </h2>
        <CalendarsWait leagueBack={leagueBack} />
      </section>
    );
  }

  if (manageOnly) {
    return (
      <section id="get-your-calendar" className="soccer-card soccer-deliver" aria-labelledby="deliver-title">
        <h2 id="deliver-title" tabIndex={-1} className="soccer-card-title">
          Connected calendar
        </h2>
        {waiting && <CalendarsWait leagueBack={leagueBack} />}
        <p className="soccer-help">Google or iCloud Calendar can add new games for your remembered teams every day.</p>
        {manageCalendars.length > 1 && (
          <fieldset className="soccer-choice" disabled={calendarAction !== null}>
            <legend className="soccer-label">Your calendar</legend>
            <div className="soccer-options">
              {manageCalendars.map((c) => (
                <label key={c.id} className="soccer-option">
                  <input
                    type="radio"
                    name="connected-calendar"
                    value={c.id}
                    checked={calendar === c.id}
                    onChange={() => setCalendar(c.id)}
                  />
                  <span className="soccer-option-name">{c.name}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {connected ??
          (manageCalendars.length > 1 ? (
            <p className="soccer-next">Choose your calendar.</p>
          ) : google === null || icloud === null ? (
            <p className="soccer-status" role="status">
              <Dots /> Checking calendar access…
            </p>
          ) : (
            <p className="soccer-blocked" role="status">
              Google and iCloud Calendar aren’t available right now.
            </p>
          ))}
      </section>
    );
  }

  return (
    <section id="get-your-calendar" className="soccer-card soccer-deliver" aria-labelledby="deliver-title">
      <h2 id="deliver-title" className="soccer-card-title soccer-task-title">
        <span className="tool-step" aria-hidden="true">3</span>
        <span>Get your calendar</span>
      </h2>
      <p className="soccer-help">{owner
        ? "Choose the calendar where you want your games."
        : "No Lobby sign-in needed. Your calendar provider may ask you to sign in."}</p>

      <fieldset className="soccer-choice" disabled={calendarAction !== null}>
        <legend className="soccer-label">Your calendar</legend>
        <div className="soccer-options soccer-options-calendars">
          {CALENDARS.map((c) => (
            <label key={c.id} className="soccer-option">
              <input
                type="radio"
                name="calendar"
                value={c.id}
                checked={calendar === c.id}
                onChange={() => {
                  setCalendar(c.id);
                  if (owner || direct) setMethod(null);
                  setOutcome(null);
                }}
              />
              <span className="soccer-option-name">{c.name}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="soccer-choice" disabled={calendarAction !== null}>
        <legend className="soccer-label">How you want it</legend>
        <div className="soccer-options">
          {googleOffered && (
            <MethodOption value="google" title="Add to Google Calendar" checked={method === "google"} busy={calendarAction !== null}
              onChoose={() => { setMethod("google"); setOutcome(null); }}>
              Add your checked games now, or turn on daily updates for your remembered teams.
            </MethodOption>
          )}
          {icloudOffered && (
            <MethodOption value="icloud" title="Add to iCloud Calendar" checked={method === "icloud"} busy={calendarAction !== null}
              onChoose={() => { setMethod("icloud"); setOutcome(null); }}>
              Add your checked games now, or turn on daily updates for your remembered teams.
            </MethodOption>
          )}
          <MethodOption value="link" title="Session link" checked={method === "link"} busy={calendarAction !== null}
            onChoose={() => { setMethod("link"); setOutcome(null); }}>
            Subscribe to all games for your chosen Teams in this league Session, including games posted later. Use a new
            link for the next Session.
          </MethodOption>
          <MethodOption value="file" title="Download .ics" checked={method === "file"} busy={calendarAction !== null}
            onChoose={() => { setMethod("file"); setOutcome(null); }}>
            Save a one-time copy of your selected games. Imported events won’t receive later schedule changes. Importing
            again may create duplicates.
          </MethodOption>
        </div>
        <p className="soccer-hint">
          A Session is one run of league play. The games you check apply to one-time copies.
        </p>
      </fieldset>

      {(!calendar || !method) && (
        <p className="soccer-next">
          {!calendar ? "Choose your calendar to see how to add your games." : "Choose how you want your games added."}
        </p>
      )}

      {calendar && method && (
        <div className="soccer-handoff">
          {teams.length > 0 && <div className="soccer-scope">
            <p className="soccer-scope-what">
              {method === "link"
                ? `${plural(teams.length, "Team")} · this Session`
                : method === "google" || method === "icloud"
                  ? directScopeLabel(method, count, Boolean(status?.connected))
                  : `${plural(count, "game")} · one-time copy`}
            </p>
            <p className="soccer-scope-who">{names}</p>
          </div>}

          {!direct && teams.length > 0 && REQUIRES[calendar] && (
            <div className="soccer-requires">
              <p className="soccer-requires-title">{REQUIRES[calendar].title}</p>
              <p>{REQUIRES[calendar].body}</p>
            </div>
          )}

          {method === "link" && !blocked && endedTeams.length > 0 && (
            <div className="soccer-warning" role="status">
              <p>
                {listNames(endedTeams.map((t) => t.name))} {endedTeams.length === 1 ? "has" : "have"} no games left right
                now. If {endedTeams.length === 1 ? "its Session is" : "their Sessions are"} over, a Session link won’t follow{" "}
                {endedTeams.length === 1 ? "it" : "them"} into the next one.
              </p>
              {onFindNextSession && (
                <button type="button" className="soccer-link" onClick={() => onFindNextSession(endedTeams.map((t) => t.id))}>
                  Find next Session’s team
                </button>
              )}
            </div>
          )}

          {connected ?? (blocked ? (
            <p className="soccer-blocked" role="status">{blocked}</p>
          ) : method !== "file" ? (
            <div className="soccer-act">
              <button
                type="button"
                className="tactile soccer-action"
                onClick={copy}
                aria-disabled={working !== null || undefined}
                data-busy={working === "link" || undefined}
              >
                <Icon name="link" />
                <span>
                  {working === "link" ? "Getting your link…" : "Copy Session link"}
                </span>
              </button>
              <p className="soccer-hint">Anyone with this link can use it.</p>
              {stale && (
                <p className="soccer-hint">
                  Your Teams changed since your last Session link. That link still follows the Teams it was made for;
                  copy a new one for these.
                </p>
              )}
              {result}

              {current && (
                <div className="soccer-linkbox">
                  <label className="soccer-label" htmlFor="session-link">
                    Session link for {names}
                  </label>
                  <input
                    ref={linkField}
                    id="session-link"
                    className="soccer-input soccer-linkfield"
                    type="text"
                    readOnly
                    value={current}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                </div>
              )}

              {calendar === "apple" && (
                <div className="soccer-also">
                  <button
                    type="button"
                    className="quiet-button soccer-also-action"
                    onClick={openInApple}
                    aria-disabled={working !== null || undefined}
                    data-busy={working === "open" || undefined}
                  >
                    <span>
                      {working === "open" ? "Getting your link…" : "Open in Apple Calendar"}
                    </span>
                    <Icon name="arrow" />
                  </button>
                  <p className="soccer-hint">
                    On an iPhone, iPad or Mac you can try this instead of pasting. Apple Calendar still asks you to
                    confirm the subscription before it’s added.
                  </p>
                </div>
              )}

              {current && calendar === "google" && (
                <ProviderAdd title="Add to Google Calendar" href={googleAddLink(current)}>
                  On a computer, this opens Google Calendar with your link filled in. Google asks you to confirm before
                  it’s added. If you had to sign in first, open it again.
                </ProviderAdd>
              )}
              {current && calendar === "outlook" && (
                <ProviderAdd title="Add to Outlook.com" href={outlookAddLink(current, names)}>
                  On a computer, this opens Outlook.com with your link and a name filled in. Finish adding it there. For
                  a work or school account, follow the steps below.
                </ProviderAdd>
              )}
            </div>
          ) : (
            <div className="soccer-act">
              <button
                type="button"
                className="tactile soccer-action"
                onClick={download}
                aria-disabled={working !== null || count === 0 || undefined}
                data-busy={working === "file" || undefined}
                aria-describedby={count === 0 ? "no-games" : undefined}
              >
                <Icon name="download" />
                <span>{working === "file" ? "Preparing your file…" : "Download .ics"}</span>
              </button>
              {count === 0 && (
                <p id="no-games" className="soccer-blocked">
                  Choose at least one game.
                </p>
              )}
              {result}
            </div>
          ))}

          {/* How to finish in the calendar app, below the action that starts it. */}
          {!direct && teams.length > 0 && (
            <div className="soccer-setup">
              <p className="soccer-label soccer-setup-title">In {CALENDARS.find((c) => c.id === calendar)?.name}</p>
              <ol className="soccer-steps" role="list">
                {(method === "file" ? FILE_STEPS : LINK_STEPS)[calendar].map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
              {(method === "file" ? FILE_NOTES : LINK_NOTES)[calendar] && (
                <p className="soccer-hint">{(method === "file" ? FILE_NOTES : LINK_NOTES)[calendar]}</p>
              )}
              {calendar === "google" && (
                <p className="soccer-hint">
                  On a computer now?{" "}
                  <a href="https://calendar.google.com/" target="_blank" rel="noopener noreferrer">
                    Open Google Calendar<span className="visually-hidden"> (opens in a new tab)</span>
                  </a>
                  , then follow the steps.
                </p>
              )}
              {calendar === "outlook" && (
                <p className="soccer-hint">
                  On a computer now?{" "}
                  <a href="https://outlook.live.com/calendar/" target="_blank" rel="noopener noreferrer">
                    Open Outlook on the web<span className="visually-hidden"> (opens in a new tab)</span>
                  </a>
                  , then follow the steps.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

// A way into the calendar's own add page with the Session link filled in. It
// leads there and says nothing about what the person does next.
function ProviderAdd({ title, href, children }: { title: string; href: string; children: ReactNode }) {
  return (
    <div className="soccer-also">
      <a className="quiet-button soccer-also-action" href={href} target="_blank" rel="noopener noreferrer">
        <span>
          {title}
          <span className="visually-hidden"> (opens in a new tab)</span>
        </span>
        <Icon name="arrow" />
      </a>
      <p className="soccer-hint">{children}</p>
    </div>
  );
}

// One way to get the games. Only the title labels the radio; the
// description is its description, so a screen reader says it once. A press
// anywhere on the box still chooses it.
function MethodOption({
  value,
  title,
  checked,
  busy,
  onChoose,
  children,
}: {
  value: Method;
  title: string;
  checked: boolean;
  busy: boolean;
  onChoose: () => void;
  children: ReactNode;
}) {
  const inputId = `method-${value}`;
  const aboutId = `${value}-about`;
  return (
    <div
      className="soccer-option soccer-option-tall"
      onClick={(e) => {
        if (busy) return;
        if (e.target instanceof HTMLElement && e.target.closest("label, input")) return;
        document.getElementById(inputId)?.click();
      }}
    >
      <input id={inputId} type="radio" name="method" value={value} checked={checked} onChange={onChoose} aria-describedby={aboutId} />
      <span className="soccer-option-body">
        <label className="soccer-option-name" htmlFor={inputId}>
          {title}
        </label>
        <span id={aboutId} className="soccer-option-about">
          {children}
        </span>
      </span>
    </div>
  );
}
