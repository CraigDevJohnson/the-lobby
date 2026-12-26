import { pageRead } from "./pageReads.ts";
import type { ToolEntry } from "./tools";

// Each Tool's live line for its tile, by Tool id, as /api/lobby/glance
// answers. A Tool with no line now is absent.
export type Lines = Readonly<Record<string, string>>;

export const NO_LINES: Lines = {};

// The server answers at six seconds with the lines it has, so an answer that
// takes longer than this isn't coming.
const GLANCE_TIMEOUT_MS = 8_000;

// Any trouble is no lines: the tiles then stay as they are without this.
// no-store, because Chrome otherwise holds a second request for the same
// address until the first is answered: coming back to the page while a slow
// one is out would leave the second no time of its own.
export async function fetchGlance(signal?: AbortSignal): Promise<Lines> {
  const reply = await pageRead("/api/lobby/glance", { signal, timeoutMs: GLANCE_TIMEOUT_MS });
  if (reply?.status !== 200) return NO_LINES;
  return (reply.body as { lines?: Lines } | null)?.lines ?? NO_LINES;
}

// What a screen reader hears when the lines arrive, such as "Foundry: Up.
// Minecraft Launcher: All Worlds off." Only the Tools on screen are named.
export function spokenLines(tools: readonly ToolEntry[], lines: Lines): string {
  return tools.flatMap((t) => (lines[t.id] ? [`${t.name}: ${lines[t.id]}.`] : [])).join(" ");
}
