import type { PrivacyTopic } from "./Privacy";

// The Tools in display order, which The VIP Lobby, Lobby Admin's boxes and the
// invite email share: A to Z by name within each section (#336). Go uses these
// entries for grants, invitations, page routes and sign-in returns. Each API
// checks its own access (ADR 0003).
//
// `ready` keeps a Tool out of The VIP Lobby until its destination exists:
// a grant alone never shows a card that leads nowhere.

// The sections, in the order The VIP Lobby and Lobby Admin show them.
export const SECTIONS = [
  { section: "yours", title: "Your Tools" },
  { section: "admin", title: "Admin Tools" },
] as const;

export type Section = (typeof SECTIONS)[number]["section"];

export type ToolEntry = {
  id: string; // the grant name used by `site member add <email> <tool ...>`
  name: string;
  tagline?: string; // shown under the name on its card
  href: string;
  opens?: string; // The Tool whose page this address opens, if it has no page of its own.
  section: Section;
  privacyTopic: PrivacyTopic;
  apiPrefix: `/api/${string}` | null;
  glyph: "calendar" | "cube" | "foundry" | "gift" | "cube-admin" | "foundry-admin" | "lobby-admin";
  ready: boolean;
  // The Tool that comes with this one (#356): a Member given this Tool is
  // given that one too, and keeps it while they hold this one. Never the
  // reverse.
  includes?: string;
};

export const TOOLS: readonly ToolEntry[] = [
  {
    id: "foundry", name: "Foundry", href: "/foundry",
    section: "yours", glyph: "foundry", ready: true,
    privacyTopic: "Minecraft and Foundry", apiPrefix: "/api/foundry/server",
  },
  {
    id: "soccer", name: "Let’s Plan Soccer", href: "/soccer", tagline: "Link. Plan. Score",
    section: "yours", glyph: "calendar", ready: true,
    privacyTopic: "Session links and downloads", apiPrefix: "/api/soccer",
  },
  {
    id: "minecraft", name: "Minecraft Launcher", href: "/minecraft",
    section: "yours", glyph: "cube", ready: true,
    privacyTopic: "Minecraft and Foundry", apiPrefix: "/api/minecraft/server",
  },
  {
    id: "wish", name: "Wish Lists", href: "/wish",
    section: "yours", glyph: "gift", ready: true,
    privacyTopic: "Wish Lists", apiPrefix: "/api/wish",
  },
  {
    id: "foundry-admin", name: "Foundry Admin", href: "/foundry/admin",
    section: "admin", glyph: "foundry-admin", ready: true,
    privacyTopic: "Minecraft and Foundry", apiPrefix: "/api/foundry/admin",
    includes: "foundry", opens: "foundry",
  },
  {
    id: "lobby-admin", name: "Lobby Admin", href: "/lobby/admin",
    section: "admin", glyph: "lobby-admin", ready: true,
    privacyTopic: "Signing in", apiPrefix: "/api/lobby",
  },
  {
    id: "minecraft-admin", name: "Minecraft Admin", href: "/minecraft/admin",
    section: "admin", glyph: "cube-admin", ready: true,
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
  yours: ToolEntry[];
  admin: ToolEntry[];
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
    yours: visible.filter((t) => t.section === "yours"),
    admin: visible.filter((t) => t.section === "admin"),
    noGrants: granted.size === 0,
    nextGames: granted.has(ALWAYS_SHOWN),
  };
}
