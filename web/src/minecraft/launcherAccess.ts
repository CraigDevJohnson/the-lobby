import { useEffect, useState } from "react";
import type { GrantAnswer } from "./mods.ts";
import { pageRead, type Reply } from "./pageReads.ts";
import { useShownAgain } from "./useShownAgain.ts";

export type Held = { launcher: boolean; admin: GrantAnswer };

const UNKNOWN: Held = { launcher: false, admin: null };

// grantsHeld is what GET /api/me says of the two Minecraft grants. The site
// leaves tools out for a Member who has none.
function grantsHeld(reply: Reply): Held {
  if (!reply || reply.status < 200 || reply.status > 299) return UNKNOWN;
  const { role, tools = [] } = (reply.body ?? {}) as { role?: unknown; tools?: unknown };
  if (role === "visitor") return { launcher: false, admin: "signed-out" };
  if (role !== "member" || !Array.isArray(tools) || !tools.every((id) => typeof id === "string")) return UNKNOWN;
  return { launcher: tools.includes("minecraft"), admin: tools.includes("minecraft-admin") ? "granted" : "denied" };
}

// grantCheck shows what the newest GET /api/me says, or nothing known once
// the page stops asking.
export function grantCheck(show: (held: Held) => void) {
  let latest = 0;
  return async (ask: boolean) => {
    const id = ++latest;
    const held = ask ? grantsHeld(await pageRead("/api/me")) : UNKNOWN;
    if (id === latest) show(held);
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
  useShownAgain(() => void check(ask));
  return launcher;
}
