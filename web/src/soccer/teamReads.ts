import { GatewayRefusal, loadTeamOrLastKnown, problemOf, type TeamSchedule } from "./api.ts";
import type { Problem } from "./logic.ts";
import { READS_AT_ONCE, turns } from "./week.ts";

export type TeamAnswer = TeamSchedule | { problem: Problem };

function pause(signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(finish, 1000 + Math.random() * 500);
    signal.addEventListener("abort", finish, { once: true });
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    }
  });
}

// Keep the turn while waiting, or one refusal can send the whole queue into
// a full site. A Member's calendar checks can fill it again on the first retry.
async function readSchedule(id: string, signal: AbortSignal): Promise<TeamAnswer | undefined> {
  for (let retries = 0; !signal.aborted; retries++) {
    try {
      return await loadTeamOrLastKnown(id, signal);
    } catch (err) {
      if (!(err instanceof GatewayRefusal) || retries >= 2) return { problem: problemOf(err) };
      if (!signal.aborted) await pause(signal);
    }
  }
}

export function createTeamReads() {
  const inTurn = turns(READS_AT_ONCE);
  const pending = new Map<string, AbortController>();

  function cancel(id: string) {
    pending.get(id)?.abort();
  }

  async function read(id: string) {
    cancel(id);
    const request = new AbortController();
    pending.set(id, request);
    const answer = await inTurn(() => readSchedule(id, request.signal));
    if (pending.get(id) === request) pending.delete(id);
    if (!request.signal.aborted) return answer;
  }

  function stop() {
    for (const request of pending.values()) request.abort();
  }

  return { read, cancel, stop };
}
