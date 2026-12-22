// Calls to the site's family goal routes (docs/minecraft-backend.md, "Family
// goals"). The site checks the grant first: minecraft for the Launcher's read,
// minecraft-admin for Minecraft Admin's. Each answer is read strictly; one
// that isn't the site's own is a failure, never a guess.
import { parseGoalAnswer, parseSettings, type CounterId, type GoalRead, type Settings } from "./goals.ts";

type Reply = { status: number; body: unknown } | null;

async function call(path: string, init?: RequestInit): Promise<Reply> {
  let res: Response;
  try {
    res = await fetch(path, { credentials: "same-origin", ...init, headers: { Accept: "application/json", ...init?.headers } });
  } catch {
    return null;
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // Not one of the site's own answers.
  }
  return { status: res.status, body };
}

const codeOf = (reply: NonNullable<Reply>) => (reply.body as { code?: unknown } | null)?.code;

// lost says whether the site's answer is that the Member is signed out or
// without the grant, which is only ever answered with these codes.
function lost(reply: NonNullable<Reply>): "signed-out" | "denied" | null {
  const code = codeOf(reply);
  if (reply.status === 401 && code === "signed_out") return "signed-out";
  if (reply.status === 403 && code === "no_access") return "denied";
  return null;
}

// getGoal reads one World's goal and progress for the Launcher. It is bounded
// to 12 seconds and never part of the status checks.
export async function getGoal(world: string): Promise<GoalRead> {
  const reply = await call(`/api/minecraft/goal?world=${encodeURIComponent(world)}`, { signal: AbortSignal.timeout(12_000) });
  if (!reply) return { kind: "failed" };
  const why = lost(reply);
  if (why) return { kind: "lost", why };
  if (reply.status !== 200) return { kind: "failed" };
  const answer = parseGoalAnswer(reply.body, world);
  return answer ? { kind: "answer", answer } : { kind: "failed" };
}

export type SettingsRead = { kind: "settings"; settings: Settings } | { kind: "lost"; why: "signed-out" | "denied" } | { kind: "failed" };

export async function getSettings(world: string): Promise<SettingsRead> {
  const reply = await call(`/api/minecraft/admin/goal?world=${encodeURIComponent(world)}`, { signal: AbortSignal.timeout(12_000) });
  if (!reply) return { kind: "failed" };
  const why = lost(reply);
  if (why) return { kind: "lost", why };
  const settings = reply.status === 200 ? parseSettings(reply.body, world) : null;
  return settings ? { kind: "settings", settings } : { kind: "failed" };
}

// What a change answers: the settings as saved, what the site refused and why
// in words it wrote, a stale revision, or that nothing is known of the
// outcome.
export type Change =
  | { kind: "saved"; settings: Settings }
  | { kind: "refused"; code: string; message: string }
  | { kind: "conflict"; message: string }
  | { kind: "lost"; why: "signed-out" | "denied" }
  | { kind: "unsure" };

const words = (reply: NonNullable<Reply>) => {
  const m = (reply.body as { message?: unknown } | null)?.message;
  return typeof m === "string" && m.length > 0 && m.length <= 600 ? m : "";
};

async function change(path: string, world: string, body: object): Promise<Change> {
  const reply = await call(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  if (!reply) return { kind: "unsure" };
  const why = lost(reply);
  if (why) return { kind: "lost", why };
  if (reply.status === 200) {
    const settings = parseSettings(reply.body, world);
    return settings ? { kind: "saved", settings } : { kind: "unsure" };
  }
  const code = codeOf(reply);
  const message = words(reply);
  if (reply.status === 409 && code === "conflict" && message) return { kind: "conflict", message };
  if (typeof code === "string" && message && (reply.status === 400 || reply.status === 409 || reply.status === 503) && KNOWN.has(code))
    return { kind: "refused", code, message };
  return { kind: "unsure" };
}

// The refusals the site words itself. A change refused for any other reason
// is one the page can say nothing certain about.
const KNOWN = new Set([
  "bad_request",
  "bad_target",
  "bad_end_date",
  "no_baseline",
  "no_placement",
  "baseline_unavailable",
  "baseline_too_old",
  "deadline_too_late",
  "unknown_world",
]);

export type GoalInput = { world: string; counter: CounterId; target: number; endDate: string; leaderboard: boolean; revision: number; restartEnded: boolean };

export const saveGoal = (g: GoalInput) =>
  change("/api/minecraft/admin/goal", g.world, {
    world: g.world,
    counter: g.counter,
    target: g.target,
    end_date: g.endDate,
    leaderboard: g.leaderboard,
    revision: g.revision,
    restart_ended: g.restartEnded,
  });

export const clearGoal = (world: string, revision: number) => change("/api/minecraft/admin/goal/clear", world, { world, revision });
