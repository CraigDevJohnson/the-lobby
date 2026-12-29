import { pageRead, type Reply } from "./pageReads.ts";

// Who is asking, as /api/me answers. It has a file of its own so a Tool's
// page can ask without loading the VIP Lobby's screen.
export type Me = { role: "visitor" } | { role: "member"; email: string; tools?: string[] };

// A check that hangs fails after this, so the page offers Retry instead of
// checking for ever. /api/me is two reads of the site's table: 10 s leaves
// room for a cold start and the AWS SDK's retries, well short of the
// Lambda's own 30 s limit.
const CHECK_TIMEOUT_MS = 10_000;

// readerOf is who GET /api/me says is asking. Only an answer the site gives
// counts: whoami in internal/web/web.go. A Visitor's is a role and nothing
// else. A Member's always has an address, and leaves tools out when they have
// none. Anything else is null, which settles nothing.
export function readerOf(reply: Reply): Me | null {
  if (reply?.status !== 200) return null;
  const { role, email, tools, ...more } = (reply.body ?? {}) as Record<string, unknown>;
  if (Object.keys(more).length) return null;
  if (role === "visitor" && email === undefined && tools === undefined) return { role };
  if (role !== "member" || typeof email !== "string" || !email) return null;
  if (tools === undefined) return { role, email };
  if (!Array.isArray(tools) || !tools.length || !tools.every((id) => typeof id === "string")) return null;
  return { role, email, tools };
}

export async function fetchMe(signal?: AbortSignal): Promise<Me> {
  const me = readerOf(await pageRead("/api/me", { signal, timeoutMs: CHECK_TIMEOUT_MS }));
  if (!me) throw new Error("access could not be checked");
  return me;
}
