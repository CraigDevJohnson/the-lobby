import { shortDate } from "./shortDate.ts";

// What /api/me/devices answers a Member: one entry for each of their other
// devices, newest first, with the day it was last used. It carries no
// Sign-in session and nothing about anyone else (internal/account).
export type Other = { lastUsed: Date };

export type Answer =
  | { kind: "devices"; others: Other[] }
  | { kind: "signed-out" }
  | { kind: "access-failed" }
  | { kind: "unavailable" };

export function readAnswer(status: number, body: unknown): Answer {
  if (status === 200) {
    const list = (body as { others?: unknown } | null)?.others;
    if (!Array.isArray(list)) return { kind: "unavailable" };
    const others: Other[] = [];
    for (const entry of list) {
      const when = (entry as { last_used?: unknown } | null)?.last_used;
      const lastUsed = typeof when === "string" ? new Date(when) : null;
      if (!lastUsed || Number.isNaN(lastUsed.getTime())) return { kind: "unavailable" };
      others.push({ lastUsed });
    }
    return { kind: "devices", others };
  }
  const code = (body as { code?: unknown } | null)?.code;
  if (status === 401 && code === "signed_out") return { kind: "signed-out" };
  if (status === 503 && code === "access_unavailable") return { kind: "access-failed" };
  return { kind: "unavailable" };
}

// A read or a sign-out that hangs fails after this, so the page offers
// Retry instead of waiting for ever.
const TIMEOUT_MS = 10_000;

async function ask(post: boolean): Promise<Answer> {
  try {
    const res = await fetch(post ? "/api/me/devices/sign-out-others" : "/api/me/devices", {
      credentials: "same-origin",
      method: post ? "POST" : "GET",
      headers: { Accept: "application/json", ...(post ? { "Content-Type": "application/json" } : {}) },
      body: post ? "{}" : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body: unknown = await res.json().catch(() => null);
    return readAnswer(res.status, body);
  } catch {
    return { kind: "unavailable" };
  }
}

export const getDevices = () => ask(false);
export const signOutOthers = () => ask(true);

const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

// usedLine says when a device was last used, in whole days of the reader's
// own calendar. The site knows it to the day.
export function usedLine(lastUsed: Date, now: Date): string {
  const days = Math.round((midnight(now) - midnight(lastUsed)) / 86_400_000);
  const when =
    days <= 0 ? "today" : days === 1 ? "yesterday" : days < 7 ? `${days} days ago` : `on ${shortDate(lastUsed, now)}`;
  return `Last used ${when}`;
}

export function othersLine(count: number): string {
  if (count === 0) return "No other devices are signed in.";
  return count === 1 ? "1 other device is signed in." : `${count} other devices are signed in.`;
}

export const SIGN_OUT_ASK = {
  question: "Sign out your other devices? This one stays signed in.",
  keep: "Keep them signed in",
  confirm: "Yes, sign out",
};

// What the page says once a sign-out has answered. A device that signed in
// meanwhile is still there, and is said so rather than called signed out.
export function signOutOutcome(answer: Answer): string {
  switch (answer.kind) {
    case "devices":
      return answer.others.length === 0
        ? "Your other devices are signed out."
        : `Signed out, but ${answer.others.length === 1 ? "another device has" : `${answer.others.length} other devices have`} signed in since.`;
    case "signed-out":
      return "You’re signed out. Sign in to see your devices.";
    default:
      return "We couldn’t finish signing out your other devices. The list shows which are still signed in.";
  }
}
