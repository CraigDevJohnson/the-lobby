import { afterRead, archiveTime, ask, got, look, lostAccess, madeAt, UNREAD, type Archive, type Got, type Listing, type Lost } from "./adminTools.ts";
import type { RetryResult } from "./failedReads.ts";

const OUTCOMES = ["accepted", "restored", "failed", "unconfirmed"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export type Backup = Pick<Archive, "name" | "made">;
export type Receipt = { backup: Backup; acceptedAt: string; outcome: Outcome };

export type Recorded = { receipt: Receipt | null };
export type Checked = Recorded & { eligible: boolean };

const UTC_STAMP = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d{1,9})?Z$/;
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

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
  const answer = await look(path);
  if (answer.ok && answer.status !== 200) return { ok: false, code: "unavailable" };
  return got(answer, parse);
}

export type Refusal = "not_stopped" | "unfinished" | "unknown_world" | "bad_backup" | "unchecked" | "changed";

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

type Sent = { backup: Backup; answer: "accepted" | "unknown"; requestId: number; previousReceipt: Receipt | null };

export type WorldRestore = { read: Listing<Recorded>; sent: Sent | null; review: Review };
export type Restores = ReadonlyMap<string, WorldRestore>;

const IDLE: Review = { step: "idle" };
const UNTOUCHED: WorldRestore = { read: UNREAD, sent: null, review: IDLE };
export const restoreOf = (restores: Restores, world: string) => restores.get(world) ?? UNTOUCHED;

export type LastRestore = { backup: Backup; acceptedAt: string | null; outcome: Outcome };
export type RestoreView = { last: LastRestore | null; unsure: Backup | null; held: boolean };

export function restoreView({ read, sent }: WorldRestore): RestoreView {
  const receipt = read.list?.receipt ?? null;
  if (!sent || (read.at > sent.requestId && newerRestore(receipt, sent.previousReceipt))) {
    return { last: receipt, unsure: null, held: receipt?.outcome === "accepted" };
  }
  if (sent.answer === "unknown") return { last: receipt, unsure: sent.backup, held: false };
  return { last: { backup: sent.backup, acceptedAt: null, outcome: "accepted" }, unsure: null, held: true };
}

// The site sends UTC timestamps with up to nine fractional digits. Converting
// to a Date before comparing would merge attempts in the same millisecond.
const later = (a: Receipt, b: Receipt) => a.acceptedAt.slice(0, -1) > b.acceptedAt.slice(0, -1);
const newerRestore = (next: Receipt | null | undefined, before: Receipt | null | undefined) =>
  !!next && (!before || later(next, before));

function consistent(before: Receipt, next: Receipt | null) {
  if (!next || later(before, next)) return false;
  if (later(next, before)) return true;
  if (before.backup.name !== next.backup.name) return false;
  if (before.outcome === "unconfirmed") return next.outcome !== "accepted";
  return before.outcome === "accepted" || before.outcome === next.outcome;
}

export function createRestoreRequests(show: (restores: Restores) => void, onLost: (code: Lost) => void) {
  let restores: Restores = new Map();
  let started = 0;
  const left = new Map<string, number>();
  const current = (world: string) => restoreOf(restores, world);
  // A read sent before its section went says nothing of the Member now.
  const gone = (world: string, id: number) => id <= (left.get(world) ?? 0);
  const change = (world: string, to: Partial<WorldRestore>) => {
    restores = new Map(restores).set(world, { ...current(world), ...to });
    show(restores);
  };
  const record = (world: string, answer: Got<Recorded>, id: number): RetryResult => {
    const { read, review } = current(world);
    if (id <= read.at || gone(world, id)) return "superseded";
    const before = read.list?.receipt;
    if (answer.ok && before && !consistent(before, answer.list.receipt)) {
      answer = { ok: false, code: "unavailable" };
    }
    const refreshed = afterRead(read, answer, id);
    const receipt = refreshed.list?.receipt;
    const waiting = review.step === "refused" && review.why === "unfinished";
    const needsReview = review.step === "asking" || (review.step === "refused" && review.why === "not_stopped");
    if (review.step === "refused" && review.why === "unchecked" && receipt?.outcome === "accepted") {
      change(world, { read: refreshed, review: { ...review, why: "unfinished" } });
    } else if (waiting && receipt && receipt.outcome !== "accepted") {
      change(world, { read: refreshed, review: IDLE });
    } else if (needsReview && newerRestore(receipt, before)) {
      change(world, { read: refreshed, review: { step: "refused", backup: review.backup, why: "changed" } });
    } else change(world, { read: refreshed });
    return answer.ok ? "loaded" : "failed";
  };

  const read = async (world: string): Promise<RetryResult> => {
    const id = ++started;
    const answer = await getRestore(restorePath(world), (raw) => parseRecorded(raw, world));
    if (!answer.ok && lostAccess(answer.code)) {
      if (!gone(world, id)) onLost(answer.code);
      return "superseded";
    }
    return record(world, answer, id);
  };

  const review = async (world: string, backup: Backup) => {
    const { step } = current(world).review;
    if (step === "checking" || step === "restoring" || restoreView(current(world)).held) return;
    const checking: Review = { step: "checking", backup };
    change(world, { review: checking });
    const id = ++started;
    const answer = await getRestore(`${restorePath(world)}&check=1`, (raw) => parseChecked(raw, world));
    if (!answer.ok && lostAccess(answer.code)) {
      if (gone(world, id)) return;
      change(world, { review: IDLE });
      return onLost(answer.code);
    }
    const recorded = answer.ok && record(world, { ok: true, list: { receipt: answer.list.receipt } }, id);
    if (current(world).review !== checking) return;
    const refuse = (why: Refusal) => change(world, { review: { step: "refused", backup, why } });
    if (restoreView(current(world)).held) return refuse("unfinished");
    if (!answer.ok) return refuse(answer.code === "unknown_world" ? "unknown_world" : "unchecked");
    if (recorded !== "loaded") return refuse("unchecked");
    if (!answer.list.eligible) return refuse("not_stopped");
    change(world, { review: { step: "asking", backup }, sent: null });
  };

  const close = (world: string) => {
    const { step } = current(world).review;
    if (step !== "idle" && step !== "restoring") change(world, { review: IDLE });
  };

  // leave is for a World whose section has gone, as when access ends. A read
  // still on its way then comes to nothing. A restore still on its way counts,
  // so it holds the World if the section comes back.
  const leave = (world: string) => {
    left.set(world, started);
    const state = current(world);
    change(world, {
      read: UNREAD,
      review: state.review.step === "restoring" ? state.review : IDLE,
      sent: restoreView(state).held ? state.sent : null,
    });
  };

  const restore = async (world: string): Promise<Sent | null> => {
    const { review, read: { list } } = current(world);
    if (review.step !== "asking") return null;
    const { backup } = review;
    const requestId = ++started;
    change(world, { review: { step: "restoring", backup } });
    const answer = await sendRestore(world, backup.name);
    if (gone(world, requestId)) {
      // Keep the hold for a restore the server accepted, but wait for a
      // new visit with access to ask for its result.
      const sent = answer === "accepted" ? { backup, answer, requestId, previousReceipt: list?.receipt ?? null } as const : null;
      change(world, { review: IDLE, sent });
      return null;
    }
    if (lostAccess(answer)) {
      change(world, { review: IDLE });
      onLost(answer);
      return null;
    }
    let sent: Sent | null = null;
    if (answer === "accepted" || answer === "unknown") {
      sent = { backup, answer, requestId, previousReceipt: list?.receipt ?? null };
      change(world, { review: IDLE, sent });
    } else {
      const latest = current(world).read.list?.receipt;
      const why = answer === "not_stopped" && newerRestore(latest, list?.receipt) ? "changed" : answer;
      change(world, { review: { step: "refused", backup, why } });
    }
    void read(world);
    return sent;
  };

  return { current, read, review, close, leave, restore };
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

const STATES: Record<Outcome, { label: string; problem: boolean }> = {
  accepted: { label: "Waiting", problem: false },
  restored: { label: "Restored", problem: false },
  failed: { label: "Failed", problem: true },
  unconfirmed: { label: "Unconfirmed", problem: true },
};

export type ReceiptWords = { label: string; problem: boolean; lead: string; notes: string[] };

export function receiptWords(world: string, { backup, acceptedAt, outcome }: LastRestore): ReceiptWords {
  const from = `the backup from ${madeAt(backup.made)}`;
  const accepted = acceptedAt ? [`Accepted ${madeAt(new Date(acceptedAt))}.`] : [];
  switch (outcome) {
    case "accepted":
      return {
        ...STATES[outcome],
        lead: `Restore accepted for ${world} with ${from}.`,
        notes: [
          ...accepted,
          `The server hasn’t confirmed that the backup is in place. You can’t restore ${world} again until there’s a result.`,
        ],
      };
    case "restored":
      return {
        ...STATES[outcome],
        lead: `${world}’s last restore put ${from} in place.`,
        notes: [...accepted, `This doesn’t show whether ${world} started afterwards.`],
      };
    case "failed":
      return {
        ...STATES[outcome],
        lead: `The request was to restore ${world} with ${from}.`,
        notes: [...accepted, `We can’t tell whether ${world} changed. Check it before you restore again.`],
      };
    case "unconfirmed":
      return {
        ...STATES[outcome],
        lead: `We can’t tell whether ${world}’s last restore finished. The request was for ${from}.`,
        notes: [...accepted, `Check ${world} before you restore again.`],
      };
  }
}

export function unsureWords(world: string, { made }: Backup, launcher = false): ReceiptWords {
  return {
    ...STATES.unconfirmed,
    lead: `We couldn’t tell whether the server accepted the restore of ${world} with the backup from ${madeAt(made)}.`,
    notes: [
      launcher
        ? `Check ${world} on the Worlds tab before trying again.`
        : `Ask someone with Minecraft access to check ${world} before trying again.`,
    ],
  };
}

export const spokenWords = ({ label, lead }: ReceiptWords) => `${label}. ${lead}`;

export const sentWords = (world: string, { backup, answer }: Sent) =>
  spokenWords(
    answer === "accepted"
      ? receiptWords(world, { backup, acceptedAt: null, outcome: "accepted" })
      : unsureWords(world, backup),
  );

export function refusalWords(world: string, why: Refusal, launcher = false): string {
  switch (why) {
    case "not_stopped": {
      const stop = launcher ? "Stop it on the Worlds tab" : `Ask someone with Minecraft access to stop ${world}`;
      return `${world} has to be stopped first. ${stop}, then try again. Stopping saves a backup.`;
    }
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

export function waitingWords(world: string, { last, unsure }: RestoreView): string {
  if (unsure) return `Checked just now. The server shows no new restore of ${world}.`;
  if (last?.outcome === "accepted") return "Checked just now. There’s no result yet.";
  return last?.outcome === "unconfirmed" ? "Checked just now. There’s still no result." : "";
}
