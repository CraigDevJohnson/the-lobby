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

export const NARROW = "(max-width: 48rem) and (min-height: 20rem), (max-width: 60rem) and (20rem <= height <= 30rem)";
export const ROW_FITS = "(min-height: 36rem)";

export function stickyNav(view: { narrow: boolean; rowFits: boolean; popover: boolean }): "picker" | "row" | undefined {
  if (view.narrow) return view.popover ? "picker" : undefined;
  return view.rowFits ? "row" : undefined;
}

// Whether the stacked world counts can stay in view. The rows keep 20rem,
// about one mod with three worlds, and most of the window, since text can be
// enlarged without changing the rem. covered: the sticky section links and
// the counts, as measured.
export function countsFit({ covered, height, rem }: { covered: number; height: number; rem: number }): boolean {
  return height - covered >= Math.max(20 * rem, 0.6 * height);
}

export function sectionAt(
  headings: readonly { id: Section; top: number }[],
  view: { edge: number; height: number; remaining: number },
  target: string | null,
): Section {
  const { edge, height, remaining } = view;
  const jump = headings.find(({ id }) => id === target);
  if (jump && (Math.abs(jump.top - edge) <= 2 || (remaining <= 2 && jump.top > edge && jump.top < height))) return jump.id;
  const readingLine = Math.max(edge, height / 4, height - remaining);
  return headings.filter(({ top }) => top <= readingLine + 1).at(-1)?.id ?? "mods";
}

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
