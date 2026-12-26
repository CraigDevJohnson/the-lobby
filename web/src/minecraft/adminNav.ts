import type { MouseEvent } from "react";
import type { Instead } from "../denied";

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

export function tabDestination(id: Section, key: string): Section | undefined {
  const index = sectionIds.indexOf(id);
  switch (key) {
    case "Home": return sectionIds[0];
    case "End": return sectionIds.at(-1);
    case "ArrowLeft": return sectionIds[(index + sectionIds.length - 1) % sectionIds.length];
    case "ArrowRight": return sectionIds[(index + 1) % sectionIds.length];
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
