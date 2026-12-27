import type { MouseEvent } from "react";
import type { Instead } from "../denied";

export const views = ["worlds", "admin"] as const;
export type MinecraftView = (typeof views)[number];
export const viewPath = { worlds: "/minecraft", admin: "/minecraft/admin" };

export const SECTIONS = {
  mods: "Mods",
  goals: "Goals",
  players: "Players",
  operators: "Operators",
  backups: "Backups",
};

export const ADD_PLAYER = "add-player";

export function arrivalSection(hash: string) {
  try {
    const id = decodeURIComponent(hash.slice(1));
    if (id === "sections" || id === "retry-failed" || id === ADD_PLAYER || id === "retry-mods") return id;
    return sectionIds.find((section) => section === id) ?? null;
  } catch {
    return null;
  }
}

// Only send destinations the site can restore. In particular, a stray
// fragment on a bookmark must not spoil the return to Minecraft.
export function minecraftSignIn(view: MinecraftView, hash: string): string {
  const next = "/signin?next=" + viewPath[view];
  if (view !== "admin") return next;
  const target = arrivalSection(hash) ?? (/^#mod-[a-z][a-z0-9-]{0,31}\.[a-z][a-z0-9-]{0,31}$/.test(hash) ? hash.slice(1) : null);
  return target ? next + "%23" + target : next;
}

export type Section = keyof typeof SECTIONS;
export const sectionIds = Object.keys(SECTIONS) as Section[];

export const NARROW = "(max-width: 48rem) and (min-height: 20rem), (max-width: 60rem) and (20rem <= height <= 30rem)";
export const ROW_FITS = "(min-height: 36rem)";

export function stickyNav(view: { narrow: boolean; rowFits: boolean; popover: boolean }): "picker" | "row" | undefined {
  if (view.narrow) return view.popover ? "picker" : undefined;
  return view.rowFits ? "row" : undefined;
}

// Text can grow without changing the rem.
export function countsFit({ covered, height, rem }: { covered: number; height: number; rem: number }): boolean {
  return height - covered >= Math.max(20 * rem, 0.6 * height);
}

export function sectionForHash(hash: string, current: Section = "mods"): Section {
  const id = arrivalSection(hash);
  if (id === "sections" || id === "retry-failed") return current;
  if (id === ADD_PLAYER) return "players";
  if (id === "retry-mods") return "mods";
  return id ?? "mods";
}

// Shared controls belong to every panel. Keep the panel URL for Back and Forward.
export function focusSharedControl(event: MouseEvent<HTMLAnchorElement>) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const target = document.getElementById(event.currentTarget.hash.slice(1));
  if (!target) return;
  event.preventDefault();
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "nearest" });
}

export function tabDestination<T extends string>(id: T, key: string, ids: readonly T[]): T | undefined {
  const index = ids.indexOf(id);
  switch (key) {
    case "Home": return ids[0];
    case "End": return ids.at(-1);
    case "ArrowLeft": return ids[(index + ids.length - 1) % ids.length];
    case "ArrowRight": return ids[(index + 1) % ids.length];
  }
}

export const BACK_TO_ADMIN: Instead = {
  grant: "minecraft-admin",
  href: "/minecraft/admin#backups",
  label: "Back to Minecraft Admin",
};

export const FIND_KEYS = "Alt+/";

type Press = Pick<
  KeyboardEvent,
  "altKey" | "ctrlKey" | "shiftKey" | "metaKey" | "repeat" | "isComposing" | "defaultPrevented" | "key" | "code" | "getModifierState"
>;

export function findModShortcut(event: Press, mac = false) {
  if (!event.altKey || event.ctrlKey || event.metaKey) return false;
  // Firefox on macOS also reports Option as AltGraph.
  if (!mac && event.getModifierState("AltGraph")) return false;
  if (event.isComposing || event.defaultPrevented || event.repeat) return false;
  // Option changes the character on a Mac. Some layouts need Shift to type a slash.
  return event.key === "/" || (event.code === "Slash" && !event.shiftKey);
}
