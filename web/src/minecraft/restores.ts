import { afterRead, archiveTime, ask, got, lostAccess, madeAt, UNREAD, type Archive, type Got, type Listing, type Lost } from "./adminTools.ts";
import type { RetryResult } from "./failedReads.ts";

// Each world's last restore as the server records it, and the steps from
// Review restore to the server's answer. The server says whether a world may
// be restored and what became of a restore; the page works out neither. A
// restore is sent once, and only from a question the server just allowed.

// accepted: the server took the request and has no result yet. restored: the
// backup was put in place, whether or not the world started afterwards.
// unconfirmed: the server stopped waiting without a result.
const OUTCOMES = ["accepted", "restored", "failed", "unconfirmed"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export type Backup = Pick<Archive, "name" | "made">;
export type Receipt = { backup: Backup; acceptedAt: string; outcome: Outcome };

// The two answers of GET restore. receipt is null when the server has
// recorded no restore. Only check=1 is answered with eligible.
export type Recorded = { receipt: Receipt | null };
export type Checked = Recorded & { eligible: boolean };

const UTC_STAMP = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d{1,9})?Z$/;
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// parseRecorded reads one world's receipt. A part the page can't read makes
// the whole answer unreadable, which is null, never "no restore".
export function parseRecorded(answer: unknown, world: string): Recorded | null {
  if (!isObject(answer) || answer.world !== world) return null;
  if (answer.receipt === null) return { receipt: null };
  if (!isObject(answer.receipt)) return null;
  const { archive: name, accepted_at: acceptedAt, outcome: said } = answer.receipt;
  if (typeof name !== "string" || typeof acceptedAt !== "string") return null;
  const stamp = UTC_STAMP.exec(acceptedAt);
  if (!stamp || acceptedAt.startsWith("0000")) return null;
  const instant = new Date(acceptedAt);
  if (!Number.isFinite(instant.getTime()) || !instant.toISOString().startsWith(stamp[1])) return null;
  const made = archiveTime(name.replace(/^keep\//, ""));
  const outcome = OUTCOMES.find((o) => o === said);
  if (!made || !outcome) return null;
  return { receipt: { backup: { name, made }, acceptedAt, outcome } };
}

export function parseChecked(raw: unknown, world: string): Checked | null {
  const recorded = parseRecorded(raw, world);
  return recorded && isObject(raw) && typeof raw.eligible === "boolean" ? { ...recorded, eligible: raw.eligible } : null;
}

const RESTORE_TIMEOUT_MS = 12_000;
const restorePath = (world: string) => `restore?world=${encodeURIComponent(world)}`;

async function getRestore<T>(path: string, parse: (raw: unknown) => T | null): Promise<Got<T>> {
  const answer = await ask(path, undefined, AbortSignal.timeout(RESTORE_TIMEOUT_MS));
  if (answer.ok && answer.status !== 200) return { ok: false, code: "unavailable" };
  return got(answer, parse);
}

// Why a review or a restore stopped with nothing restored. unfinished: the
// server won't take another while its last one has no result. unchecked: the
// page couldn't learn whether the world may be restored.
export type Refusal = "not_stopped" | "unfinished" | "unknown_world" | "bad_backup" | "unchecked" | "changed";

// sendRestore answers "unknown" for anything that isn't a clear yes or no:
// the request may have reached the server.
async function sendRestore(world: string, archive: string): Promise<"accepted" | "unknown" | Refusal | Lost> {
  const answer = await ask("restore", { world, archive }, AbortSignal.timeout(RESTORE_TIMEOUT_MS));
  if (answer.ok) return answer.status === 202 ? "accepted" : "unknown";
  if (lostAccess(answer.code)) return answer.code;
  switch (answer.code) {
    case "not_stopped":
    case "unknown_world":
      return answer.code;
    case "archive_not_found":
    case "archive_incomplete":
      return "bad_backup";
    default:
      return "unknown";
  }
}

export type Review =
  | { step: "idle" }
  | { step: "checking" | "asking" | "restoring"; backup: Backup }
  | { step: "refused"; backup: Backup; why: Refusal };

// A restore this page sent and no read has shown yet. from is its place
// among the reads, and after the receipt known when it was sent, so a read
// that started earlier or still gives that receipt is not mistaken for it.
type Sent = { backup: Backup; answer: "accepted" | "unknown"; from: number; after: Receipt | null };

export type WorldRestore = { read: Listing<Recorded>; sent: Sent | null; review: Review };
export type Restores = ReadonlyMap<string, WorldRestore>;

const IDLE: Review = { step: "idle" };
const UNTOUCHED: WorldRestore = { read: UNREAD, sent: null, review: IDLE };
export const restoreOf = (restores: Restores, world: string) => restores.get(world) ?? UNTOUCHED;

export type LastRestore = { backup: Backup; acceptedAt: string | null; outcome: Outcome };
export type RestoreView = { last: LastRestore | null; unsure: Backup | null; held: boolean };

export function restoreView({ read, sent }: WorldRestore): RestoreView {
  const receipt = read.list?.receipt ?? null;
  if (!sent || (receipt && read.at > sent.from && (!sent.after || later(receipt, sent.after)))) {
    return { last: receipt, unsure: null, held: receipt?.outcome === "accepted" };
  }
  if (sent.answer === "unknown") return { last: receipt, unsure: sent.backup, held: false };
  return { last: { backup: sent.backup, acceptedAt: null, outcome: "accepted" }, unsure: null, held: true };
}

// The site sends UTC timestamps with up to nine fractional digits. Converting
// to a Date before comparing would merge attempts in the same millisecond.
const later = (a: Receipt, b: Receipt) => a.acceptedAt.slice(0, -1) > b.acceptedAt.slice(0, -1);

function consistent(before: Receipt, next: Receipt | null) {
  if (!next || later(before, next)) return false;
  if (later(next, before)) return true;
  if (before.backup.name !== next.backup.name) return false;
  if (before.outcome === "unconfirmed") return next.outcome !== "accepted";
  return before.outcome === "accepted" || before.outcome === next.outcome;
}

// createRestoreRequests makes the page's restore requests and keeps what they said,
// passing each change to show. onLost hears that the Member is signed out or
// has lost the grant.
export function createRestoreRequests(show: (restores: Restores) => void, onLost: (code: Lost) => void) {
  let restores: Restores = new Map();
  let started = 0;
  const current = (world: string) => restoreOf(restores, world);
  const change = (world: string, to: Partial<WorldRestore>) => {
    restores = new Map(restores).set(world, { ...current(world), ...to });
    show(restores);
  };
  const record = (world: string, answer: Got<Recorded>, id: number): RetryResult => {
    const { read, review } = current(world);
    if (id <= read.at) return "superseded";
    const before = read.list?.receipt;
    if (answer.ok && before && !consistent(before, answer.list.receipt)) {
      answer = { ok: false, code: "unavailable" };
    }
    const refreshed = afterRead(read, answer, id);
    const receipt = refreshed.list?.receipt;
    if (review.step === "asking" && receipt && (!before || later(receipt, before))) {
      change(world, { read: refreshed, review: { step: "refused", backup: review.backup, why: "changed" } });
    } else change(world, { read: refreshed });
    return answer.ok ? "loaded" : "failed";
  };

  const read = async (world: string): Promise<RetryResult> => {
    const id = ++started;
    const answer = await getRestore(restorePath(world), (raw) => parseRecorded(raw, world));
    if (!answer.ok && lostAccess(answer.code)) {
      onLost(answer.code);
      return "superseded";
    }
    return record(world, answer, id);
  };

  // review asks the server whether the world may be restored now, and opens
  // the question only on a yes. An answer that comes after close opens
  // nothing.
  const review = async (world: string, backup: Backup) => {
    const { step } = current(world).review;
    if (step === "checking" || step === "restoring" || restoreView(current(world)).held) return;
    const checking: Review = { step: "checking", backup };
    change(world, { review: checking });
    const id = ++started;
    const answer = await getRestore(`${restorePath(world)}&check=1`, (raw) => parseChecked(raw, world));
    if (!answer.ok && lostAccess(answer.code)) {
      change(world, { review: IDLE });
      return onLost(answer.code);
    }
    const recorded = answer.ok && record(world, { ok: true, list: { receipt: answer.list.receipt } }, id);
    if (current(world).review !== checking) return;
    const refuse = (why: Refusal) => change(world, { review: { step: "refused", backup, why } });
    if (!answer.ok) return refuse(answer.code === "unknown_world" ? "unknown_world" : "unchecked");
    if (recorded !== "loaded") return refuse("unchecked");
    if (answer.list.receipt?.outcome === "accepted") return refuse("unfinished");
    if (!answer.list.eligible) return refuse("not_stopped");
    change(world, { review: { step: "asking", backup }, sent: null });
  };

  // close ends a check, a question or a refusal. A restore on its way stays.
  const close = (world: string) => {
    const { step } = current(world).review;
    if (step !== "idle" && step !== "restoring") change(world, { review: IDLE });
  };

  // restore sends the restore being asked about and reads the receipt once
  // after any answer. It gives what was sent, unless the server refused it.
  const restore = async (world: string): Promise<Sent | null> => {
    const { review, read: { list } } = current(world);
    if (review.step !== "asking") return null;
    const { backup } = review;
    const from = ++started;
    change(world, { review: { step: "restoring", backup } });
    const answer = await sendRestore(world, backup.name);
    if (lostAccess(answer)) {
      change(world, { review: IDLE });
      onLost(answer);
      return null;
    }
    let sent: Sent | null = null;
    if (answer === "accepted" || answer === "unknown") {
      sent = { backup, answer, from, after: list?.receipt ?? null };
      change(world, { review: IDLE, sent });
    } else {
      change(world, { review: { step: "refused", backup, why: answer } });
    }
    void read(world);
    return sent;
  };

  return { current, read, review, close, restore };
}

export type RestoreRequests = ReturnType<typeof createRestoreRequests>;

export function restoreQuestion(world: string, when: string) {
  return {
    question: `Replace ${world} with the backup from ${when}?`,
    notes: [
      {
        lead: `${world} is ready to restore.`,
        detail: "The server checks again when you confirm.",
      },
      {
        lead: "You’ll lose changes since this backup.",
        detail: `${world} starts again automatically, which can take up to an hour.`,
      },
    ],
  };
}

export function receiptWords(world: string, { backup, acceptedAt, outcome }: LastRestore): { lead: string; notes: string[] } {
  const from = `the backup from ${madeAt(backup.made)}`;
  const accepted = acceptedAt ? [`Accepted ${madeAt(new Date(acceptedAt))}.`] : [];
  switch (outcome) {
    case "accepted":
      return {
        lead: `Restore accepted for ${world} with ${from}.`,
        notes: [
          ...accepted,
          `Waiting for the server to confirm the backup is in place. You can’t restore ${world} again until there’s a result.`,
        ],
      };
    case "restored":
      return {
        lead: `${world}’s last restore put ${from} in place.`,
        notes: [...accepted, `This doesn’t show whether ${world} started afterwards.`],
      };
    case "failed":
      return {
        lead: `${world}’s last restore failed. The request was for ${from}.`,
        notes: [...accepted, `We can’t tell whether ${world} changed. Check it before you restore again.`],
      };
    case "unconfirmed":
      return {
        lead: `We can’t tell whether ${world}’s last restore finished. The request was for ${from}.`,
        notes: [...accepted, `Check ${world} before you restore again.`],
      };
  }
}

export function unsureWords(world: string, { made }: Backup): { lead: string; notes: string[] } {
  return {
    lead: `We couldn’t tell whether the server accepted the restore of ${world} with the backup from ${madeAt(made)}.`,
    notes: [`Check the Launcher or ask someone with access to check ${world} before trying again.`],
  };
}

// sentWords says how a restore just sent was answered, for an admin whose
// focus has moved on.
export const sentWords = (world: string, { backup, answer }: Sent) =>
  answer === "accepted"
    ? receiptWords(world, { backup, acceptedAt: null, outcome: "accepted" }).lead
    : unsureWords(world, backup).lead;

export function refusalWords(world: string, why: Refusal): string {
  switch (why) {
    case "not_stopped":
      return `${world} has to be stopped first. Stop it on the Launcher or ask someone with Launcher access to stop ${world}, then try again. Stopping saves a backup.`;
    case "unfinished":
      return `${world} can’t be restored again yet. The server has no result for its last restore.`;
    case "unknown_world":
      return `The server doesn’t have ${world} any more.`;
    case "bad_backup":
      return "The server can’t use this backup because it’s missing or incomplete. Nothing was restored. Choose another backup.";
    case "unchecked":
      return `We couldn’t check whether ${world} can be restored, so nothing was restored. Choose Review restore to check again.`;
    case "changed":
      return `Someone requested another restore of ${world}. Check the latest result before you try again.`;
  }
}

// waitingWords is what a check that found no result says, or "" once there
// is nothing left to wait for.
export function waitingWords(world: string, { last, unsure }: RestoreView): string {
  if (unsure) return `Checked just now. The server shows no new restore of ${world}.`;
  if (last?.outcome === "accepted") return "Checked just now. There’s no result yet.";
  return last?.outcome === "unconfirmed" ? "Checked just now. There’s still no result." : "";
}
