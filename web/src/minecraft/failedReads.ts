import { createContext, useCallback, useContext, useId, useLayoutEffect, useRef, useState } from "react";
import { sectionIds, SECTIONS, type Section } from "./adminNav.ts";
import { listOf } from "./adminTools.ts";

export type RetryResult = "loaded" | "failed" | "superseded";
export type Retry<T = RetryResult> = { checking: boolean; start: () => Promise<T> };

// sharedRead has one read on its way at a time, and asking again joins it.
// drop is for a read whose answer the page will no longer take: the next one
// asked for is sent.
export function sharedRead<T>(show: (checking: boolean) => void) {
  let going: Promise<T> | null = null;
  const drop = () => {
    going = null;
    show(false);
  };
  const start = (read: () => Promise<T>) => {
    if (going) return going;
    show(true);
    const mine = read().finally(() => {
      if (going === mine) drop();
    });
    going = mine;
    return mine;
  };
  return { start, drop };
}

// Retry, Retry failed sections and returning to the tab can all ask at once.
export function useRetry<T>(read: () => Promise<T>): Retry<T> & { drop: () => void } {
  const [checking, setChecking] = useState(false);
  const [{ start, drop }] = useState(() => sharedRead<T>(setChecking));
  return { checking, start: () => start(read), drop };
}

// When neither list supplied worlds, one Operators read also gives Goals
// and Backups the world IDs they need.
type Source = Section | "worlds";
type Read = { source: Source; busy: boolean; retry: Retry["start"] };
type Reads = ReadonlyMap<string, Read>;

export type Failures = {
  reads: Reads;
  offered: boolean;
  checking: boolean;
  loaded: readonly Section[] | null;
};

type Update =
  | { type: "failed"; id: string; read: Read }
  | { type: "settled"; id: string }
  | { type: "checking" }
  | { type: "checked"; loaded: Reads }
  | { type: "clear" };

export const NO_FAILURES: Failures = { reads: new Map(), offered: false, checking: false, loaded: null };

// A retry can finish before a reader's layout effect withdraws its failure.
// Delete only the entry we tried, never a newer failure with the same ID.
export function afterFailure(state: Failures, update: Update): Failures {
  switch (update.type) {
    case "checking":
      return { ...state, checking: true, loaded: null };
    case "checked": {
      const reads = new Map(state.reads);
      const loaded = new Set<Section>();
      for (const [id, read] of update.loaded) {
        if (reads.get(id)?.retry === read.retry) reads.delete(id);
        loaded.add(read.source === "worlds" ? "operators" : read.source);
      }
      return { reads, checking: false, offered: reads.size > 0, loaded: sectionIds.filter((id) => loaded.has(id)) };
    }
    case "clear":
      return state.loaded ? { ...state, loaded: null } : state;
    case "failed": {
      const reads = new Map(state.reads).set(update.id, update.read);
      const loaded = state.reads.has(update.id) ? state.loaded : null;
      return { ...state, reads, offered: state.offered || reads.size > 1, loaded };
    }
    case "settled": {
      if (!state.reads.has(update.id)) return state;
      const reads = new Map(state.reads);
      reads.delete(update.id);
      return { ...state, reads, offered: state.checking || (state.offered && reads.size > 0), loaded: null };
    }
  }
}

export const FailureReport = createContext<React.Dispatch<Update> | null>(null);

export function useFailedRead(source: Source, retry: Retry["start"] | undefined, busy = false) {
  const report = useContext(FailureReport);
  const id = useId();
  const latest = useRef(retry);
  const failed = !!retry;
  useLayoutEffect(() => {
    latest.current = retry;
  }, [retry]);
  // The same failed request can serve fewer sections as the others load.
  const start = useCallback(async (): Promise<RetryResult> => {
    return failed && latest.current ? latest.current() : "superseded";
  }, [failed]);
  useLayoutEffect(() => {
    if (!failed) return report?.({ type: "settled", id });
    report?.({ type: "failed", id, read: { source, busy, retry: start } });
  }, [report, id, failed, source, busy, start]);
  useLayoutEffect(() => () => report?.({ type: "settled", id }), [report, id]);
}

export async function retryFailed(reads: Reads): Promise<Reads> {
  const ready = [...reads].filter(([, read]) => !read.busy);
  const results = await Promise.all(ready.map(([, read]) => read.retry()));
  return new Map(ready.filter((_, i) => results[i] === "loaded"));
}

export function failuresLine({ reads, loaded }: Failures): string {
  const failed = new Set<Section>();
  for (const { source } of reads.values()) {
    if (source === "worlds") {
      failed.add("goals");
      failed.add("operators");
      failed.add("backups");
    } else failed.add(source);
  }
  const names = listOf(sectionIds.filter((id) => failed.has(id)).map((id) => SECTIONS[id]));
  if (!loaded) return names ? `We couldn’t load everything in ${names}.` : "";
  const ready = listOf(loaded.filter((id) => !failed.has(id)).map((id) => SECTIONS[id]));
  const result = ready ? `${ready} loaded.` : "Checked just now.";
  return names ? `${result} We still can’t load everything in ${names}.` : result;
}
