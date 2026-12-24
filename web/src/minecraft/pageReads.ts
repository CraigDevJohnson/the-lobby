// The reads Minecraft Admin sends. The page asks for up to ten together, and
// the site's Lambda runs five requests at a time for everyone and refuses the
// rest. So the page has at most four on their way, which leaves one free, and
// sends a refused read once more.

// One answer from the site: its status and its body, or a null body when that
// wasn't JSON. No whole answer in time is null.
export type Reply = { status: number; body: unknown } | null;

const AT_ONCE = 4;

// The site waits 7 seconds for the Launcher, so this leaves room for a cold
// start.
const TIMEOUT_MS = 12_000;

// Reads refused together don't come back together.
const secondTryAfter = () => 1000 + Math.random() * 500;

async function send(path: string): Promise<Reply> {
  let status: number;
  let text: string;
  try {
    const res = await fetch(path, {
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = res.status;
    text = await res.text();
  } catch {
    return null;
  }
  try {
    return { status, body: JSON.parse(text) };
  } catch {
    return { status, body: null };
  }
}

// API Gateway answers 503 when the Lambda is at its limit, and the site never
// sees the request. The site's own 503 always says why, in code or error.
function refused(reply: Reply): boolean {
  if (reply?.status !== 503) return false;
  const why = reply.body as { code?: unknown; error?: unknown } | null;
  return why?.code === undefined && why?.error === undefined;
}

// createPageReads makes one page's reads, which share their four slots. A read
// is sent at once when a slot is free, and otherwise when its turn comes. Two
// reads of one address are two requests: a read after a change has to start
// after the change's answer.
export function createPageReads(): (path: string) => Promise<Reply> {
  let taken = 0;
  const waiting: (() => void)[] = [];

  // The slot goes straight to the next read waiting, which is sent before
  // this one returns, so a read asked for later can't take it first.
  const inSlot = async (path: string): Promise<Reply> => {
    const reply = await send(path);
    const next = waiting.shift();
    if (next) next();
    else taken--;
    return reply;
  };

  const inTurn = (path: string): Promise<Reply> => {
    if (taken < AT_ONCE) {
      taken++;
      return inSlot(path);
    }
    return new Promise((answer) => waiting.push(() => answer(inSlot(path))));
  };

  return async (path) => {
    const reply = await inTurn(path);
    if (!refused(reply)) return reply;
    await new Promise((done) => setTimeout(done, secondTryAfter()));
    return inTurn(path);
  };
}

export const pageRead = createPageReads();
