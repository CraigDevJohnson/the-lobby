// Who is asking, as /api/me answers. It has a file of its own so a Tool's
// page can ask without loading the VIP Lobby's screen.
export type Me = { role: "visitor" } | { role: "member"; email: string; tools?: string[] };

// A check that hangs fails after this, so the page offers Retry instead of
// checking for ever. /api/me is two reads of the site's table: 10 s leaves
// room for a cold start and the AWS SDK's retries, well short of the
// Lambda's own 30 s limit.
const CHECK_TIMEOUT_MS = 10_000;

export async function fetchMe(): Promise<Me> {
  const res = await fetch("/api/me", {
    credentials: "same-origin",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`access check: ${res.status}`);
  return (await res.json()) as Me;
}
