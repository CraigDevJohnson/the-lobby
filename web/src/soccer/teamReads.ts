import { loadTeamOrLastKnown, problemOf, type TeamSchedule } from "./api.ts";
import type { Problem } from "./logic.ts";

export type TeamAnswer = TeamSchedule | { problem: Problem };

export function createTeamReads() {
  const pending = new Map<string, AbortController>();

  function cancel(id: string) {
    pending.get(id)?.abort();
  }

  async function read(id: string): Promise<TeamAnswer | undefined> {
    cancel(id);
    const request = new AbortController();
    pending.set(id, request);
    try {
      const answer = await loadTeamOrLastKnown(id, request.signal);
      if (!request.signal.aborted) return answer;
    } catch (err) {
      if (!request.signal.aborted) return { problem: problemOf(err) };
    } finally {
      if (pending.get(id) === request) pending.delete(id);
    }
  }

  function stop() {
    for (const request of pending.values()) request.abort();
  }

  return { read, cancel, stop };
}
