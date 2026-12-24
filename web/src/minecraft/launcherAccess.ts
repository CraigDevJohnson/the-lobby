import { useEffect, useState } from "react";
import type { GrantAnswer } from "./mods.ts";
import { accessCheck, pageRead, type Reply } from "./pageReads.ts";
import { useShownAgain } from "./useShownAgain.ts";

export type Held = { launcher: boolean; admin: GrantAnswer };

const UNKNOWN: Held = { launcher: false, admin: null };

// grantsHeld is what GET /api/me says of the two Minecraft grants. Only an
// answer the site gives counts: whoami in internal/web/web.go. A Visitor's is
// a role and nothing else. A Member's always has an address, and leaves tools
// out when they have none.
function grantsHeld(reply: Reply): Held {
  if (reply?.status !== 200) return UNKNOWN;
  const { role, email, tools, ...more } = (reply.body ?? {}) as Record<string, unknown>;
  if (Object.keys(more).length) return UNKNOWN;
  if (role === "visitor" && email === undefined && tools === undefined) return { launcher: false, admin: "signed-out" };
  if (role !== "member" || typeof email !== "string" || !email) return UNKNOWN;
  if (tools === undefined) return { launcher: false, admin: "denied" };
  if (!Array.isArray(tools) || !tools.length || !tools.every((id) => typeof id === "string")) return UNKNOWN;
  return { launcher: tools.includes("minecraft"), admin: tools.includes("minecraft-admin") ? "granted" : "denied" };
}

// grantCheck shows what the newest GET /api/me says, or nothing known once
// the page stops asking. When the page is shown again, the answers of its
// other reads wait for this one.
export function grantCheck(show: (held: Held) => void) {
  let latest = 0;
  return async (ask: boolean, shownAgain = false) => {
    const id = ++latest;
    if (!ask) return show(UNKNOWN);
    const take = (reply: Reply) => {
      const held = grantsHeld(reply);
      if (id === latest) show(held);
      return held.admin !== null;
    };
    if (shownAgain) await accessCheck("/api/me", take);
    else take(await pageRead("/api/me"));
  };
}

// useLauncherAccess is whether the Member holds the Launcher's grant.
// onAdmin, which must not change, hears what each answer says of Minecraft
// Admin's.
export function useLauncherAccess(ask: boolean, onAdmin: (said: GrantAnswer) => void) {
  const [launcher, setLauncher] = useState(false);
  const [check] = useState(() =>
    grantCheck((held) => {
      setLauncher(held.launcher);
      onAdmin(held.admin);
    }),
  );
  useEffect(() => {
    void check(ask);
  }, [ask, check]);
  useShownAgain(() => void check(ask, true));
  return launcher;
}
