import { useEffect, useState } from "react";
import type { CalendarStatus } from "./api.ts";

type Result = { kind: "failed" } | { kind: "answered"; status: CalendarStatus };
export type CalendarRead = { kind: "checking" } | { kind: "retrying" } | Result;
type ReadStatus = (signal: AbortSignal) => Promise<CalendarStatus>;

export async function checkCalendar(read: ReadStatus, signal: AbortSignal): Promise<Result | { kind: "superseded" }> {
  try {
    const status = await read(signal);
    return signal.aborted ? { kind: "superseded" } : { kind: "answered", status };
  } catch {
    return signal.aborted ? { kind: "superseded" } : { kind: "failed" };
  }
}

const NOT_OFFERED: CalendarStatus = { available: false, connected: false };

export function shownStatus(read?: CalendarRead): CalendarStatus | null {
  if (read?.kind === "answered") return read.status;
  return read?.kind === "failed" ? NOT_OFFERED : null;
}

export function retryAnnouncement(name: string, read: CalendarRead): string | null {
  if (read.kind === "failed") return `${name} still isn’t answering.`;
  if (read.kind !== "answered") return null;
  if (read.status.connected) return `${name} is connected.`;
  return read.status.available ? `${name} is ready to connect.` : `${name} isn’t offered right now.`;
}

export type CalendarControls = {
  read: CalendarRead;
  retry: () => void;
  onStatusChange: (status: CalendarStatus) => void;
};

export function watchCalendar(read: ReadStatus, publish: (calendar: CalendarControls) => void) {
  let closed = false;
  let pending: AbortController | null = null;

  function show(result: CalendarRead) {
    if (!closed) publish({ read: result, retry, onStatusChange });
  }

  function onStatusChange(status: CalendarStatus) {
    pending?.abort();
    pending = null;
    show({ kind: "answered", status });
  }

  function retry() {
    if (!closed && !pending) void start("retrying");
  }

  async function start(kind: "checking" | "retrying") {
    const request = new AbortController();
    pending = request;
    show({ kind });
    const result = await checkCalendar(read, request.signal);
    if (result.kind === "superseded" || pending !== request) return;
    pending = null;
    show(result);
  }

  void start("checking");
  return () => {
    closed = true;
    pending?.abort();
  };
}

export function useCalendarRead(owner: string, read: ReadStatus): CalendarControls | null {
  const [current, setCurrent] = useState<{ owner: string; calendar: CalendarControls } | null>(null);
  useEffect(() => {
    if (!owner) {
      setCurrent(null);
      return;
    }
    return watchCalendar(read, (calendar) => setCurrent({ owner, calendar }));
  }, [owner, read]);
  return current?.owner === owner ? current.calendar : null;
}
