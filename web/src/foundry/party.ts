// The Foundry group's party strip (the-lobby #463): parsed at the fetch
// boundary into one discriminated union so the view renders from this shape
// alone. Unknown and absent render nothing.
import { instant } from "../instant.ts";
import { pageRead, pageReadImage } from "../pageReads.ts";

export type Companion = { name: string; portrait: string | null };
export type PartyMember = {
  name: string;
  summary?: string;
  portrait: string | null;
  companions: Companion[];
};
export type Party =
  | { kind: "unknown" }
  | { kind: "absent" }
  | { kind: "present"; asOf: string; members: PartyMember[] };

export type PortraitState =
  | { kind: "none" }
  | { kind: "loading"; src: string }
  | { kind: "shown"; src: string; url: string }
  | { kind: "failed"; src: string };

export const UNKNOWN_PARTY: Party = { kind: "unknown" };
export const ABSENT_PARTY: Party = { kind: "absent" };
export const NO_PORTRAIT: PortraitState = { kind: "none" };

const MAX_MEMBERS = 12;
const MAX_COMPANIONS = 4;
const MAX_TEXT = 80;
const CONTROL = /[\p{Cc}\p{Zl}\p{Zp}]/u;
const MEMBER_PORTRAIT = /^\/api\/foundry\/party\/portraits\/[A-Za-z0-9-]{1,40}\/m([1-9]|1[0-2])$/;
const COMPANION_PORTRAIT = /^\/api\/foundry\/party\/portraits\/[A-Za-z0-9-]{1,40}\/m([1-9]|1[0-2])c[1-4]$/;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function validText(v: unknown): string | null {
  if (typeof v !== "string" || CONTROL.test(v)) return null;
  if (!v.trim()) return null;
  const len = Array.from(v).length;
  return len >= 1 && len <= MAX_TEXT ? v : null;
}

function validPortrait(v: unknown, pattern: RegExp): string | null | undefined {
  if (v === null) return null;
  return typeof v === "string" && pattern.test(v) ? v : undefined;
}

function parseCompanion(raw: unknown): Companion | null {
  if (!isObject(raw)) return null;
  const name = validText(raw.name);
  const portrait = validPortrait(raw.portrait, COMPANION_PORTRAIT);
  if (!name || portrait === undefined) return null;
  return { name, portrait };
}

function parseMember(raw: unknown): PartyMember | null {
  if (!isObject(raw)) return null;
  const name = validText(raw.name);
  const portrait = validPortrait(raw.portrait, MEMBER_PORTRAIT);
  if (!name || portrait === undefined) return null;
  let summary: string | undefined;
  if (raw.summary !== undefined) {
    const parsed = validText(raw.summary);
    if (!parsed) return null;
    summary = parsed;
  }
  if (!Array.isArray(raw.companions) || raw.companions.length > MAX_COMPANIONS) return null;
  const companions: Companion[] = [];
  for (const item of raw.companions) {
    const companion = parseCompanion(item);
    if (!companion) return null;
    companions.push(companion);
  }
  return summary === undefined ? { name, portrait, companions } : { name, summary, portrait, companions };
}

export function parseParty(raw: unknown): Party {
  if (!isObject(raw) || raw.party === null || !isObject(raw.party)) return ABSENT_PARTY;
  const { as_of: asOf, members: rawMembers } = raw.party;
  if (typeof asOf !== "string" || instant(asOf) === undefined) return ABSENT_PARTY;
  if (!Array.isArray(rawMembers) || rawMembers.length === 0 || rawMembers.length > MAX_MEMBERS) return ABSENT_PARTY;
  const members: PartyMember[] = [];
  for (const item of rawMembers) {
    const member = parseMember(item);
    if (!member) return ABSENT_PARTY;
    members.push(member);
  }
  return { kind: "present", asOf, members };
}

export function readParty(status: number, body: unknown): Party {
  return status === 200 ? parseParty(body) : ABSENT_PARTY;
}

export async function getParty(signal?: AbortSignal): Promise<Party> {
  const res = await pageRead("/api/foundry/party", { signal });
  return res ? readParty(res.status, res.body) : ABSENT_PARTY;
}

export function initialPortrait(src: string | null): PortraitState {
  return src === null ? NO_PORTRAIT : { kind: "loading", src };
}

export function portraitFor(src: string | null, state: PortraitState): PortraitState {
  if (src === null) return NO_PORTRAIT;
  return state.kind !== "none" && state.src === src ? state : { kind: "loading", src };
}

// Reads one portrait JPEG through the page's read queue and holds its object
// URL until the tile unmounts, changes address or fails to decode.
export function loadPortrait(
  src: string,
  show: (state: PortraitState) => void,
): { fail: () => void; stop: () => void } {
  const controller = new AbortController();
  let objectUrl: string | null = null;
  const revoke = () => {
    if (!objectUrl) return;
    URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  };
  show({ kind: "loading", src });
  void pageReadImage(src, { signal: controller.signal }).then((res) => {
    if (controller.signal.aborted) return;
    if (res?.status === 200 && res.blob) {
      objectUrl = URL.createObjectURL(res.blob);
      show({ kind: "shown", src, url: objectUrl });
    } else {
      show({ kind: "failed", src });
    }
  });
  return {
    fail() {
      if (controller.signal.aborted) return;
      revoke();
      show({ kind: "failed", src });
    },
    stop() {
      controller.abort();
      revoke();
    },
  };
}

// Formats as_of in the reader's time zone using the recap's played-day form:
// "As of Sat, Dec 26", adding the year when it differs from now's year.
export function asOfLine(asOf: string, now: Date = new Date(), timeZone?: string): string {
  const at = instant(asOf);
  if (at === undefined) return "";
  const zone = timeZone ? { timeZone } : {};
  const yearOf = (d: Date | number) => new Intl.DateTimeFormat("en-US", { year: "numeric", ...zone }).format(d);
  const day = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: yearOf(at) === yearOf(now) ? undefined : "numeric",
    ...zone,
  }).format(at);
  return `As of ${day}`;
}
