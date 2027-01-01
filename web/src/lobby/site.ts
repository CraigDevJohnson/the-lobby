// Lobby Admin's Site card, read from the site's /api/lobby/status, which
// checks the lobby-admin grant first (internal/members/status.go): which
// environment this is, the version it runs, whether Google and iCloud
// calendars are offered, whether each Tool's backend answered a quick check
// just now, and whether the league's schedule service is down behind Let's
// Plan Soccer's. It answers "is it the site or the Tool?".
import { pageRead } from "../pageReads.ts";
import { toolName } from "./members.ts";

// The Tools with a backend of their own, in the order the card lists them.
const BACKENDS = ["soccer", "minecraft", "foundry"] as const;

// Each yes or no is null when the site's answer didn't say. upstreamDown is
// true only when the site said the backend's own upstream is down.
export type Backend = { tool: string; configured: boolean | null; answered: boolean | null; upstreamDown: boolean };

// commit is empty when the build recorded none, as on a developer's
// computer. committed is when that commit was made.
export type Version = { commit: string; committed: Date | null; modified: boolean };

export type Site = {
  environment: string;
  version: Version;
  calendars: boolean | null;
  backends: Backend[];
};

const yesNo = (raw: unknown) => (typeof raw === "boolean" ? raw : null);

function date(raw: unknown): Date | null {
  if (typeof raw !== "string" || raw === "") return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

const object = (raw: unknown) =>
  (typeof raw === "object" && raw !== null && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;

// parseSite reads the site's answer. A Tool the card doesn't know is left
// out, and so is a second row for the same Tool; anything missing is shown
// as not known. Only an answer that isn't an object at all is null.
export function parseSite(raw: unknown): Site | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const v = object(r.version);
  const listed = Array.isArray(r.backends) ? r.backends.map(object) : [];
  const backends: Backend[] = [];
  for (const tool of BACKENDS) {
    const b = listed.find((e) => e.tool === tool);
    if (b) {
      const upstreamDown = b.upstream_down === true;
      backends.push({ tool, configured: yesNo(b.configured), answered: yesNo(b.answered), upstreamDown });
    }
  }
  return {
    environment: typeof r.environment === "string" ? r.environment : "",
    version: {
      commit: typeof v.commit === "string" ? v.commit.trim() : "",
      committed: date(v.committed),
      modified: v.modified === true,
    },
    calendars: yesNo(r.calendars),
    backends,
  };
}

// siteLead says which site this is, by its address and its environment.
export function siteLead(host: string, environment: string): string {
  switch (environment) {
    case "prod":
      return `This is ${host}, the production site.`;
    case "dev":
      return `This is ${host}, the dev site.`;
    case "local":
      return `This is ${host}, running on a developer’s computer.`;
    default:
      return `This is ${host}.`;
  }
}

// The one upstream the card has words for: the league's schedule service,
// behind Let's Plan Soccer's backend.
const leagueDown = (b: Backend) => b.tool === "soccer" && b.answered === true && b.upstreamDown;

export function backendWords(b: Backend): string {
  if (leagueDown(b)) return "Answering, but the league’s schedule service is down";
  if (b.answered === true) return "Answering";
  if (b.configured === false) return "Not set up";
  if (b.configured === true && b.answered === false) return "Not answering";
  return "Not known";
}

// checkedWords is Check again's status line once the site has answered. It
// also says that the league is down, which is otherwise only in its row.
export function checkedWords(s: Site): string {
  const down = s.backends.find(leagueDown);
  return down ? `Checked just now. ${toolName(down.tool)}: ${backendWords(down)}.` : "Checked just now.";
}

export function calendarWords(offered: boolean | null): string {
  return offered === null ? "Not known" : offered ? "Offered" : "Not set up";
}

// keepMeridiem keeps a time and its AM or PM on one line, whatever space the
// formatter put between them.
export const keepMeridiem = (when: string) => when.replace(/(\d)\s+(?=[ap]\.?m\b)/gi, "$1\u00a0");

// versionWords names the commit by its short form, with when it was made in
// the reader's own time.
export function versionWords(v: Version): string {
  if (v.commit === "") return "Not known";
  const when = v.committed
    ? `, committed ${keepMeridiem(v.committed.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }))}`
    : "";
  return `${v.commit.slice(0, 7)}${when}${v.modified ? ", with local changes" : ""}`;
}

// getSite asks the site; null when it couldn't say.
export async function getSite(signal?: AbortSignal): Promise<Site | null> {
  const reply = await pageRead("/api/lobby/status", { signal });
  return reply?.status === 200 ? parseSite(reply.body) : null;
}
