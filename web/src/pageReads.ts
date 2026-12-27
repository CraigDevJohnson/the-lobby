// One queue per document. Four reads leave room for another request at the
// site's five-request limit. A refused read keeps its slot through the pause
// so the rest of the queue doesn't run straight into the same limit.
export const READS_AT_ONCE = 4;
export type Reply = { status: number; body: unknown } | null;

// GETs and one lookup that keeps its token out of the URL. No arbitrary
// method or request body is accepted here.
export type Read = string | { sharedList: string };
type Options = { signal?: AbortSignal; timeoutMs?: number; get?: typeof fetch };

// The site marks its answers, even when it relays a backend's 503 verbatim.
function gatewayRefused(res: Response, body: unknown): boolean {
  if (res.status !== 503 || res.headers.has("X-Lobby-Response")) return false;
  if (res.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") return false;
  return (
    typeof body === "object" && body !== null && Object.keys(body).length === 1 &&
    "message" in body && body.message === "Service Unavailable"
  );
}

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

async function request(read: Read, get: typeof fetch, signal: AbortSignal) {
  const shared = typeof read !== "string";
  const path = shared ? "/api/wish/shared" : read;
  const res = await get(path, {
    method: shared ? "POST" : "GET",
    mode: "same-origin",
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    headers: { Accept: "application/json", ...(shared && { "Content-Type": "application/json" }) },
    ...(shared && { body: JSON.stringify({ token: read.sharedList }) }),
    signal,
  });
  if (signal.aborted) return null;
  const body: unknown = await res.json().catch(() => null);
  return { res, body };
}

async function send(read: Read, stop: AbortSignal, { timeoutMs = 12_000, get = fetch }: Options): Promise<Reply> {
  for (let attempt = 1; !stop.aborted; attempt++) {
    // The deadline starts at dispatch, includes the body and is fresh on each try.
    const deadline = AbortSignal.timeout(timeoutMs);
    const signal = AbortSignal.any([stop, deadline]);
    // A cancelled fetch can still be in flight. Keep its slot until it settles
    // or the deadline expires, even if the transport ignores the abort.
    const expired = new Promise<null>((resolve) => deadline.addEventListener("abort", () => resolve(null), { once: true }));
    try {
      const reply = await Promise.race([request(read, get, signal), expired]);
      if (!reply || signal.aborted) return null;
      const { res, body } = reply;
      if (attempt === 3 || !gatewayRefused(res, body)) return { status: res.status, body };
    } catch {
      return null;
    }
    await pause(stop);
  }
  return null;
}

// The signal also tells a caller to ignore an answer if a newer read
// replaced it before the caller had a chance to use it.
export function latestRead() {
  let active: AbortController | undefined;
  return {
    start() {
      active?.abort();
      active = new AbortController();
      return active.signal;
    },
    cancel: () => active?.abort(),
  };
}

export function createPageReads() {
  let free = READS_AT_ONCE;
  const waiting: (() => void)[] = [];
  const checksWaiting: (() => void)[] = [];
  let checking = false;
  let page = new AbortController();
  let newestCheck = Promise.resolve(true);

  // While access is in doubt, hold queued data reads as well as replies.
  // A refusal can then cancel them before they reach the server.
  function fillSlots() {
    while (free) {
      const start = checksWaiting.pop() ?? (checking ? undefined : waiting.shift());
      if (!start) return;
      free--;
      start();
    }
  }

  async function inSlot(target: Read, options: Options, stop: AbortSignal, checks: boolean): Promise<Reply> {
    let known = newestCheck;
    let reply: Reply;
    try {
      reply = await send(target, stop, options);
    } finally {
      // Hand off synchronously so a new request cannot pass one already waiting.
      free++;
      fillSlots();
    }

    // On return to Minecraft Admin, a pre-return answer may belong to
    // another Member. Free the slot before waiting for the priority check.
    // An inconclusive check needs a fresh read, after the return.
    let settled = true;
    while (!checks && known !== newestCheck && !stop.aborted) {
      known = newestCheck;
      settled = await known;
    }
    if (stop.aborted) return null;
    return settled || reply?.status !== 200 ? reply : inTurn(target, options);
  }

  function inTurn(target: Read, options: Options, checks = false): Promise<Reply> {
    const stop = options.signal ? AbortSignal.any([page.signal, options.signal]) : page.signal;
    if (stop.aborted) return Promise.resolve(null);
    if (free && (checks || !checking)) {
      free--;
      return inSlot(target, options, stop, checks);
    }
    const queue = checks ? checksWaiting : waiting;
    return new Promise((resolve) => {
      const start = () => {
        stop.removeEventListener("abort", cancel);
        resolve(inSlot(target, options, stop, checks));
      };
      const cancel = () => {
        queue.splice(queue.indexOf(start), 1);
        resolve(null);
      };
      queue.push(start);
      stop.addEventListener("abort", cancel, { once: true });
    });
  }

  return {
    read: (target: Read, options: Options = {}) => inTurn(target, options),
    check: async (path: string, take: (reply: Reply) => boolean) => {
      let settle!: (settled: boolean) => void;
      const check = new Promise<boolean>((done) => (settle = done));
      newestCheck = check;
      checking = true;
      let settled = false;
      try {
        settled = take(await inTurn(path, {}, true));
      } finally {
        settle(settled);
        if (check === newestCheck) {
          checking = false;
          fillSlots();
        }
      }
    },
    cancel() {
      page.abort();
      page = new AbortController();
    },
  };
}

export const { read: pageRead, check: accessCheck, cancel: cancelPageReads } = createPageReads();
if (typeof window !== "undefined") window.addEventListener("pagehide", cancelPageReads);
