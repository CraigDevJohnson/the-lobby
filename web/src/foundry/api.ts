// Calls to the site's /api/foundry routes, and to /api/me for the Member's
// grants. The site checks the Member's access first, then asks the Foundry
// backend; every status shown on the page comes from there, and so does the
// answer to a start or stop.
import { readAnswer, readChange, type Answer, type Change, type ChangeAnswer } from "./logic.ts";

export async function fetchJSON(path: string, init?: RequestInit): Promise<{ status: number; body: unknown } | null> {
  let res: Response;
  try {
    res = await fetch(`/api/foundry${path}`, {
      credentials: "same-origin",
      ...init,
      headers: { Accept: "application/json", ...init?.headers },
    });
  } catch {
    return null;
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // Not one of the site's own answers.
  }
  return { status: res.status, body };
}

// Foundry Admin reads the status through its own route, which needs the
// foundry-admin grant, so a Member without it is told so there.
export async function getStatus(admin = false): Promise<Answer> {
  const res = await fetchJSON(admin ? "/admin/server" : "/server", { signal: AbortSignal.timeout(12_000) });
  return res ? readAnswer(res.status, res.body) : { kind: "unavailable" };
}

// holdsFoundryAdmin says whether the signed-in Member also holds
// foundry-admin, so the player page can point them to where Foundry is
// started. Any failure is a no: the link is a shortcut, never the only way.
export async function holdsFoundryAdmin(): Promise<boolean> {
  try {
    const res = await fetch("/api/me", { credentials: "same-origin", headers: { Accept: "application/json" } });
    if (!res.ok) return false;
    const me = (await res.json()) as { role?: unknown; tools?: unknown };
    return me.role === "member" && Array.isArray(me.tools) && me.tools.includes("foundry-admin");
  } catch {
    return false;
  }
}

async function change(of: Change, body?: string): Promise<ChangeAnswer> {
  const res = await fetchJSON(`/server/${of}`, {
    method: "POST",
    headers: body ? { "Content-Type": "application/json" } : {},
    body,
  });
  return res ? readChange(of, res.status, res.body) : { kind: "unavailable" };
}

// Starting is idempotent at the backend: a second request while Foundry
// starts or runs gets the current status back.
export const startServer = () => change("start");

// Stopping sends the Member's confirmation that nobody is playing, which the
// page asks for first; the site refuses a stop without it and the backend
// can't see who is playing. A second request while Foundry stops gets the
// current status back.
export const stopServer = () => change("stop", JSON.stringify({ nobody_playing: true }));
