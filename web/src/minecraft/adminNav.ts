export const SECTIONS = {
  mods: "Mods",
  goals: "Goals",
  players: "Players",
  operators: "Operators",
  backups: "Backups",
};

export function arrivalSection(hash: string) {
  try {
    const id = decodeURIComponent(hash.slice(1));
    return id === "sections" || Object.hasOwn(SECTIONS, id) ? id : null;
  } catch {
    return null;
  }
}

export type Section = keyof typeof SECTIONS;
export const sectionIds = Object.keys(SECTIONS) as Section[];

// Near the bottom, a short section can never reach the top of the window.
// Follow a deliberate jump there, or move the reading line towards the foot.
export function sectionAt(
  headings: readonly { id: Section; top: number }[],
  view: { edge: number; height: number; remaining: number },
  target: string | null,
): Section {
  const { edge, height, remaining } = view;
  const jump = headings.find(({ id }) => id === target);
  if (jump && (Math.abs(jump.top - edge) <= 2 || (remaining <= 2 && jump.top > edge && jump.top < height))) return jump.id;
  const line = Math.max(edge, height / 4, height - remaining);
  return headings.filter(({ top }) => top <= line + 1).at(-1)?.id ?? "mods";
}

export const FIND_KEYS = "Alt+/";

type Press = Pick<
  KeyboardEvent,
  "altKey" | "ctrlKey" | "shiftKey" | "metaKey" | "repeat" | "isComposing" | "defaultPrevented" | "key" | "code" | "getModifierState"
>;

export function findModShortcut(event: Press) {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.getModifierState("AltGraph")) return false;
  if (event.isComposing || event.defaultPrevented || event.repeat) return false;
  // Option changes the character on a Mac. Some layouts need Shift to type a slash.
  return event.key === "/" || (event.code === "Slash" && !event.shiftKey);
}
