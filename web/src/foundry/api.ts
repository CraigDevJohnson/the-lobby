// Calls to the site's /api/foundry routes, and to /api/me for the Member's
// grants. The site checks the Member's access first, then asks the Foundry
// backend; every status shown on the page comes from there, and so does the
// answer to a start, stop or keep-on.
import { readerOf } from "../me.ts";
import { accessCheck, pageRead, type Reply } from "../pageReads.ts";
import { readAnswer, readChange, type Answer, type Change, type ChangeAnswer } from "./logic.ts";

export async function fetchJSON(path: string, init: RequestInit): Promise<{ status: number; body: unknown } | null> {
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

export async function getStatus(admin = false, signal?: AbortSignal): Promise<Answer> {
  const res = await pageRead(admin ? "/api/foundry/admin/server" : "/api/foundry/server", { signal });
  return res ? readAnswer(res.status, res.body, admin) : { kind: "unavailable" };
}

// A saved admin grant need not include the player grant. Only the latter
// opens the recap. A failed identity read settles neither grant.
export type Access = { email: string | null; player: boolean; admin: boolean } | null;

function grants(reply: Reply): Access {
  const me = readerOf(reply);
  if (!me) return null;
  if (me.role === "visitor") return { email: null, player: false, admin: false };
  const holds = (id: string) => me.tools?.includes(id) ?? false;
  return { email: me.email, player: holds("foundry"), admin: holds("foundry-admin") };
}

// A refusal can overtake a tab return. An older /api/me must never put
// the controls back after the server has refused them.
export function foundryAccess(show: (next: Access, previous: Access | undefined) => void) {
  let current: Access | undefined;
  let latest = 0;
  function publish(next: Access) {
    const previous = current;
    current = next;
    show(next, previous);
  }
  return {
    async check(returned = false) {
      const id = ++latest;
      const take = (reply: Reply) => {
        if (id !== latest) return false;
        const held = grants(reply);
        publish(held);
        return held !== null;
      };
      if (returned) await accessCheck("/api/me", take);
      else take(await pageRead("/api/me"));
    },
    lost() {
      if (!current?.admin) return;
      latest++;
      publish({ ...current, admin: false });
    },
    cancel() {
      latest++;
    },
  };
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

// Only a 200 with a status says Foundry was kept on. The page waits for no
// other answer while one is asked, so a silent site is given up on.
export async function keepServerOn(): Promise<Answer> {
  const res = await fetchJSON("/server/keep-on", { method: "POST", signal: AbortSignal.timeout(12_000) });
  return res ? readAnswer(res.status, res.body, true) : { kind: "unavailable" };
}
