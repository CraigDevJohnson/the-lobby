import { useEffect, useState } from "react";
import { fetchMe } from "../me.ts";
import { useShownAgain } from "./useShownAgain.ts";

// The Launcher has a grant of its own, which minecraft-admin doesn't include.
// Only a Member's answer that lists it confirms it.
export function holdsLauncher(me: unknown): boolean {
  if (!me || typeof me !== "object" || !("role" in me) || me.role !== "member" || !("tools" in me)) return false;
  const { tools } = me;
  return Array.isArray(tools) && tools.every((id) => typeof id === "string") && tools.includes("minecraft");
}

// Only the newest read counts, and a failed one confirms nothing: another
// Member may have signed in on this browser since the last.
export function launcherCheck(show: (launcher: boolean) => void) {
  let latest = 0;
  return async (admin: boolean) => {
    const id = ++latest;
    const launcher = admin && await fetchMe().then(holdsLauncher, () => false);
    if (id === latest) show(launcher);
  };
}

export function useLauncherAccess(admin: boolean) {
  const [launcher, setLauncher] = useState(false);
  const [check] = useState(() => launcherCheck(setLauncher));
  useEffect(() => {
    void check(admin);
  }, [admin, check]);
  useShownAgain(() => void check(admin));
  return launcher;
}
