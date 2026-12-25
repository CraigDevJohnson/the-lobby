// Sign in and Connect Google Calendar both leave the page. The chosen Teams
// and the choice on each game wait in this tab and come back once.
import { isLastKnown, type GameChoices, type Picks, type TeamSummary } from "./logic.ts";

export type Handoff = { teams: TeamSummary[]; games: GameChoices };

const NOTHING: Handoff = { teams: [], games: {} };
const GOOGLE_TEAMS = "soccer-google-teams";
const SIGN_IN_TEAMS = "soccer-sign-in-teams";
// Time enough for an emailed code. After longer, the schedule may have changed.
const SIGN_IN_MS = 60 * 60 * 1000;

type Saved = Handoff & { mark?: string; left?: number };

function save(key: string, { teams, checked }: Picks, signIn?: { mark: string; left: number }) {
  // A Team whose games haven't loaded passes on the choices it came back with.
  const games: Record<string, boolean> = Object.assign({}, ...teams.map((t) => t.keep));
  // Last known games were never offered a choice.
  for (const t of teams) if (!isLastKnown(t)) for (const g of t.games) games[g.id] = checked.has(g.id);
  const saved: Saved = { ...signIn, teams: teams.map(({ id, name }) => ({ id, name })), games };
  try {
    sessionStorage.setItem(key, JSON.stringify(saved));
  } catch {
    // The Teams are picked again by hand.
  }
}

function take(key: string): Saved | null {
  try {
    const raw = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    const saved = JSON.parse(raw ?? "null") as Saved | null;
    const usable =
      Array.isArray(saved?.teams) &&
      saved.teams.every((t) => typeof t?.id === "string" && typeof t.name === "string") &&
      Object.values(saved.games).every((on) => typeof on === "boolean");
    return usable ? saved : null;
  } catch {
    return null;
  }
}

export function connectGoogle(picks: Picks) {
  save(GOOGLE_TEAMS, picks);
  window.location.href = "/soccer/google/connect";
}

export const takeGoogleTeams = (): Handoff => take(GOOGLE_TEAMS) ?? NOTHING;

// Sign in's address: back to this page with its own query, plus the mark that
// leaveForSignIn saved the Teams under. No Teams go in it but those of a Team
// link the person opened.
export function signInHref(search: string, mark?: string): string {
  const query = new URLSearchParams(search);
  if (mark) query.set("signin", mark);
  return `/signin?next=${encodeURIComponent(query.toString() ? `/soccer?${query}` : "/soccer")}`;
}

export function leaveForSignIn(mark: string, picks: Picks) {
  save(SIGN_IN_TEAMS, picks, { mark, left: Date.now() });
}

export function takeSignInTeams(mark: string): Handoff {
  const saved = take(SIGN_IN_TEAMS);
  return saved?.mark === mark && Date.now() - (saved.left ?? 0) < SIGN_IN_MS ? saved : NOTHING;
}
