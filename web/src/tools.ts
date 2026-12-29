import type { PrivacyTopic } from "./Privacy";

// All grants, in invite order. Only cabinets have tiles in The VIP Lobby.
// Go uses every entry for grants, invitations, page routes and sign-in returns.
type Grant = {
  id: string; // the grant name used by `site member add <email> <tool ...>`
  name: string;
  href: string;
  opens?: string; // The Tool whose page this address opens, if it has no page of its own.
  privacyTopic: PrivacyTopic;
  apiPrefix: `/api/${string}` | null;
  ready: boolean;
  // The Tool that comes with this one (#356): a Member given this Tool is
  // given that one too, and keeps it while they hold this one. Never the
  // reverse.
  includes?: string;
};

export type Cabinet = Grant & {
  kind: "cabinet";
  glyph: "calendar" | "cube" | "foundry" | "gift";
  tagline?: string;
};

export type ToolEntry = Cabinet | (Grant & { kind: "admin" });

export const TOOLS: readonly ToolEntry[] = [
  {
    id: "foundry", name: "Foundry", href: "/foundry",
    kind: "cabinet", glyph: "foundry", ready: true,
    privacyTopic: "Minecraft and Foundry", apiPrefix: "/api/foundry/server",
  },
  {
    id: "soccer", name: "Let’s Plan Soccer", href: "/soccer", tagline: "Link. Plan. Score",
    kind: "cabinet", glyph: "calendar", ready: true,
    privacyTopic: "Session links and downloads", apiPrefix: "/api/soccer",
  },
  {
    id: "minecraft", name: "Minecraft Launcher", href: "/minecraft",
    kind: "cabinet", glyph: "cube", ready: true,
    privacyTopic: "Minecraft and Foundry", apiPrefix: "/api/minecraft/server",
  },
  {
    id: "wish", name: "Wish Lists", href: "/wish",
    kind: "cabinet", glyph: "gift", ready: true,
    privacyTopic: "Wish Lists", apiPrefix: "/api/wish",
  },
  {
    id: "foundry-admin", name: "Foundry Admin", href: "/foundry/admin",
    kind: "admin", ready: true,
    privacyTopic: "Minecraft and Foundry", apiPrefix: "/api/foundry/admin",
    includes: "foundry", opens: "foundry",
  },
  {
    id: "lobby-admin", name: "Lobby Admin", href: "/lobby/admin",
    kind: "admin", ready: true,
    privacyTopic: "Signing in", apiPrefix: "/api/lobby",
  },
  {
    id: "minecraft-admin", name: "Minecraft Admin", href: "/minecraft/admin",
    kind: "admin", ready: true,
    privacyTopic: "Minecraft and Foundry", apiPrefix: "/api/minecraft/admin",
    includes: "minecraft",
  },
];

// Let's Plan Soccer is public, so every Member sees it whatever their grants.
const ALWAYS_SHOWN = "soccer";

// withIncluded adds the Tools that come with any in ids, as the site does
// when it saves them (WithIncluded in internal/tools).
export function withIncluded(ids: readonly string[], tools: readonly ToolEntry[] = TOOLS): string[] {
  const more = tools.flatMap((t) => (t.includes && ids.includes(t.id) ? [t.includes] : []));
  return [...new Set([...ids, ...more])];
}

// includedBy is the Tool in held that id comes with, if there is one.
export const includedBy = (id: string, held: readonly string[], tools: readonly ToolEntry[] = TOOLS) =>
  tools.find((t) => t.includes === id && held.includes(t.id));

export type Collection = {
  tiles: Cabinet[];
  manageLobby: boolean;
  // True when the Member holds no grant at all. A Let's Plan Soccer grant
  // counts, though its Tool shows anyway, and so does a grant with no ready
  // Tool on this page.
  noGrants: boolean;
  // Whether the Let's Plan Soccer tile offers Next games. The tile shows for
  // every Member, but the Remembered teams it reads need the Tool's own grant,
  // so only a Member who holds it gets the control, and only they send a read.
  nextGames: boolean;
};

export function collectionFor(grants: readonly string[]): Collection {
  const granted = new Set(grants);
  const visible = TOOLS.filter((t) => t.ready && (t.id === ALWAYS_SHOWN || granted.has(t.id)));
  return {
    tiles: visible.filter((t) => t.kind === "cabinet"),
    manageLobby: visible.some((t) => t.id === "lobby-admin"),
    noGrants: granted.size === 0,
    nextGames: granted.has(ALWAYS_SHOWN),
  };
}
