import { readerOf, type Me } from "../me.ts";
import type { FirstReads, TakeFirst } from "../minecraftFirstView.ts";
import { accessCheck, cancelPageReads, pageRead, type Reply } from "../pageReads.ts";
import type { MinecraftView } from "./adminNav.ts";

export type Held =
  | { email: string; launcher: boolean; admin: "granted" | "denied"; me?: Me }
  | { email?: never; launcher: false; admin: "signed-out" | null; me?: never };

function grantsHeld(reply: Reply): Held {
  const who = readerOf(reply);
  if (!who) return { launcher: false, admin: null };
  if (who.role === "visitor") return { launcher: false, admin: "signed-out" };
  const holds = (id: string) => who.tools?.includes(id) ?? false;
  return { email: who.email, launcher: holds("minecraft"), admin: holds("minecraft-admin") ? "granted" : "denied", me: who };
}

export function minecraftScreen(view: MinecraftView, held?: Held) {
  if (!held) return "checking";
  if (held.admin === null) return "access-failed";
  if (held.admin === "signed-out") return "signed-out";
  if (view === "admin" && held.admin === "granted") return "admin";
  return held.launcher ? "worlds" : "denied";
}

export type LostAccess = (why: "signed-out" | "denied") => void;

// Only the latest identity check can open a panel. A refusal from any
// section also overtakes that check and ends the old Member's reads.
export function grantCheck(show: (held: Held, refresh: boolean) => void, takeFirst?: TakeFirst) {
  let latest = 0;
  let pending = false;
  let current: Held | undefined;
  let early: FirstReads | undefined;

  function takeStatus() {
    if (!current?.launcher) return;
    const sent = early;
    early = undefined;
    return sent;
  }

  function publish(held: Held, refresh: boolean) {
    if (!held.launcher) early = undefined;
    if (current && (
      held.email !== current.email ||
      (current.admin === "granted" && held.admin !== "granted") ||
      (current.launcher && !held.launcher)
    )) cancelPageReads();
    current = held;
    show(held, refresh);
  }

  const check = async (reason: "open" | "return" | "poll" = "open") => {
    if (reason === "poll" && pending) return;
    pending = true;
    const id = ++latest;
    const take = (reply: Reply) => {
      if (id !== latest) return false;
      pending = false;
      const held = grantsHeld(reply);
      // A background network failure says nothing new about the person
      // editing. Entry and return still require a readable answer.
      if (reason === "poll" && held.admin === null) return true;
      publish(held, reason === "return");
      return held.admin !== null;
    };
    if (reason === "open") {
      early ??= takeFirst?.();
      take(await (early?.me ?? pageRead("/api/me")));
    } else {
      early?.stop.abort();
      early = undefined;
      await accessCheck("/api/me", take);
    }
  };

  function lost(view: MinecraftView, why: "signed-out" | "denied") {
    if (!current?.email) return;
    latest++;
    pending = false;
    if (why === "signed-out") publish({ launcher: false, admin: "signed-out" }, false);
    else {
      const { email, launcher, admin } = current;
      publish(view === "admin" ? { email, launcher, admin: "denied" } : { email, launcher: false, admin }, false);
    }
  }

  return { check, lost, takeStatus };
}
