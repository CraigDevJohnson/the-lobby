import { pageRead } from "./pageReads.ts";
import { shortDate } from "./shortDate.ts";

// What /api/me/devices answers a Member: the device asking, then their others,
// last used first. It carries no Sign-in session's ID and nothing about
// anyone else (internal/account).

// system and browser are as the browser described itself, from the site's
// short list (internal/useragent). Each is "" when it isn't known.
export type Device = { system: string; browser: string; signedIn: Date };
// key names the device to a sign-out.
export type Other = Device & { key: string; lastUsed: Date };

export type Answer =
  // ended is said by the sign-out of one device: whether it was still signed
  // in until then.
  | { kind: "devices"; here: Device; others: Other[]; ended?: boolean }
  | { kind: "signed-out" }
  | { kind: "access-failed" }
  | { kind: "unavailable" };

type Fields<K extends string> = Partial<Record<K, unknown>> | null | undefined;

function readDate(value: unknown): Date | null {
  const date = typeof value === "string" ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

function readDevice(entry: unknown): Device | null {
  const { system, browser, signed_in } = (entry as Fields<"system" | "browser" | "signed_in">) ?? {};
  const signedIn = readDate(signed_in);
  return typeof system === "string" && typeof browser === "string" && signedIn ? { system, browser, signedIn } : null;
}

function readOther(entry: unknown): Other | null {
  const { key, last_used } = (entry as Fields<"key" | "last_used">) ?? {};
  const device = readDevice(entry);
  const lastUsed = readDate(last_used);
  return device && typeof key === "string" && key && lastUsed ? { ...device, key, lastUsed } : null;
}

export function readAnswer(status: number, body: unknown): Answer {
  if (status === 200) {
    const sent = body as Fields<"here" | "others" | "ended">;
    const here = readDevice(sent?.here);
    const others = Array.isArray(sent?.others) ? sent.others.map(readOther) : [null];
    if (!here || !others.every((o) => o !== null)) return { kind: "unavailable" };
    return { kind: "devices", here, others, ...(typeof sent?.ended === "boolean" ? { ended: sent.ended } : {}) };
  }
  const code = (body as { code?: unknown } | null)?.code;
  if (status === 401 && code === "signed_out") return { kind: "signed-out" };
  if (status === 503 && code === "access_unavailable") return { kind: "access-failed" };
  return { kind: "unavailable" };
}

// A read or a sign-out that hangs fails after this, so the page offers
// Retry instead of waiting for ever.
const TIMEOUT_MS = 10_000;

async function ask(path: string, sent: object): Promise<Answer> {
  try {
    const res = await fetch(path, {
      credentials: "same-origin",
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(sent),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body: unknown = await res.json().catch(() => null);
    return readAnswer(res.status, body);
  } catch {
    return { kind: "unavailable" };
  }
}

export async function getDevices(signal?: AbortSignal): Promise<Answer> {
  const reply = await pageRead("/api/me/devices", { signal, timeoutMs: TIMEOUT_MS });
  return reply ? readAnswer(reply.status, reply.body) : { kind: "unavailable" };
}

export const signOut = (device: Other) => ask("/api/me/devices/sign-out", { key: device.key });
export const signOutOthers = () => ask("/api/me/devices/sign-out-others", {});

const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

// dayOf says a day in whole days of the reader's own calendar. The site
// knows when a device was last used to the day.
function dayOf(day: Date, now: Date): string {
  const days = Math.round((midnight(now) - midnight(day)) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return days < 7 ? `${days} days ago` : `on ${shortDate(day, now)}`;
}

const labelOf = (d: Device) => [d.system, d.browser].filter(Boolean).join(" · ");

// rowOf is what the page says of a device: its title, and its days under it.
// A device whose browser isn't known at all has its days as its title.
export function rowOf(d: Device | Other, now: Date): { title: string; days?: string } {
  const signedIn = `Signed in ${dayOf(d.signedIn, now)}`;
  const days = "lastUsed" in d ? `${signedIn} · Last used ${dayOf(d.lastUsed, now)}` : signedIn;
  const label = labelOf(d);
  return label ? { title: label, days } : { title: days };
}

// signOutName is what a row's Sign out is called aloud. It says all the row
// says, so two rows share a name only when they read alike.
export function signOutName(d: Other, now: Date): string {
  const label = labelOf(d);
  const days = `signed in ${dayOf(d.signedIn, now)}, last used ${dayOf(d.lastUsed, now)}`;
  return label ? `Sign out ${label}, ${days}` : `Sign out the device ${days}`;
}

export const NO_OTHERS = "No other devices are signed in.";

export const signOutAsk = (d: Other, now: Date) => ({
  question: `Sign out ${labelOf(d) || `the device signed in ${dayOf(d.signedIn, now)}`}? The rest stay signed in.`,
  keep: "Keep it signed in",
  confirm: "Yes, sign out",
});

export const SIGN_OUT_OTHERS_ASK = {
  question: "Sign out your other devices? This one stays signed in.",
  keep: "Keep them signed in",
  confirm: "Yes, sign out",
};

const SIGNED_OUT_HERE = "You were already signed out here, so nothing was changed.";

// What the page says once the sign-out of one device has answered. Its row is
// gone by then and another may have the same label, so it is said with its
// sign-in day.
export function signOutOutcome(d: Other, answer: Answer, now: Date): string {
  const label = labelOf(d);
  const signedIn = `signed in ${dayOf(d.signedIn, now)}`;
  const name = label ? `${label} (${signedIn})` : `The device ${signedIn}`;
  // An answer that lists it still, or doesn't say whether it ended it, is not
  // taken as a sign-out.
  const done = answer.kind === "devices" && answer.ended !== undefined && !answer.others.some((o) => o.key === d.key);
  if (done) return `${name} ${answer.ended ? "is now" : "was already"} signed out.`;
  if (answer.kind === "signed-out") return SIGNED_OUT_HERE;
  return `${name} may still be signed in. We couldn’t finish signing it out.`;
}

// The one question that is open: whether to sign out the device with that
// key, or all the others.
export type Asking = { key: string } | "others" | null;

export const keyOf = (asking: Asking) => (asking !== null && asking !== "others" ? asking.key : null);

// All the others at once is offered from two. With one, its own row does it.
export const offersAll = (others: Other[]) => others.length > 1;

// stillAsked drops a question whose device, or whose others, an answer no
// longer lists.
export function stillAsked(asking: Asking, answer: Answer): Asking {
  if (answer.kind !== "devices") return null;
  if (asking === "others") return offersAll(answer.others) ? asking : null;
  return answer.others.some((o) => o.key === keyOf(asking)) ? asking : null;
}

// What the page says once the sign-out of all the others has answered. A
// device that signed in meanwhile is still there, and is said so rather than
// called signed out.
export function signOutOthersOutcome(answer: Answer): string {
  switch (answer.kind) {
    case "devices":
      return answer.others.length === 0
        ? "Your other devices are signed out."
        : `Signed out, but ${answer.others.length === 1 ? "another device has" : `${answer.others.length} other devices have`} signed in since.`;
    case "signed-out":
      return SIGNED_OUT_HERE;
    default:
      return "We couldn’t finish signing out your other devices. Some may still be signed in.";
  }
}
