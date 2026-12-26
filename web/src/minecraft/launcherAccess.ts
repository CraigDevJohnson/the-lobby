import { useEffect, useState } from "react";
import { readerOf } from "../me.ts";
import type { GrantAnswer } from "./mods.ts";
import { accessCheck, pageRead, type Reply } from "../pageReads.ts";
import { useShownAgain } from "./useShownAgain.ts";

export type Held = { launcher: boolean; admin: GrantAnswer };

const UNKNOWN: Held = { launcher: false, admin: null };

function grantsHeld(reply: Reply): Held {
  const who = readerOf(reply);
  if (!who) return UNKNOWN;
  if (who.role === "visitor") return { launcher: false, admin: "signed-out" };
  const holds = (id: string) => who.tools?.includes(id) ?? false;
  return { launcher: holds("minecraft"), admin: holds("minecraft-admin") ? "granted" : "denied" };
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
