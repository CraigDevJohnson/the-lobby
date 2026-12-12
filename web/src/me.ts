// Who is asking, as /api/me answers. It has a file of its own so a Tool's
// page can ask without loading the VIP Lobby's screen.
export type Me = { role: "visitor" } | { role: "member"; email: string; tools?: string[] };

export async function fetchMe(): Promise<Me> {
  const res = await fetch("/api/me", { credentials: "same-origin", headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`access check: ${res.status}`);
  return (await res.json()) as Me;
}
