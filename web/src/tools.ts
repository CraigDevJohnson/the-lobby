import type { PrivacyTopic } from "./Privacy";

// The Tools in display order. Go uses these entries for grants, invitations,
// page routes and sign-in returns. Each API checks its own access (ADR 0003).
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
  section: Section;
  privacyTopic: PrivacyTopic;
  apiGet?: string; // One GET route to check on the assembled site, if the Tool has an API.
  glyph: "calendar" | "cube" | "foundry" | "gift" | "cube-admin" | "foundry-admin" | "lobby-admin";
  ready: boolean;
};

export const TOOLS: readonly ToolEntry[] = [
  { id: "soccer", name: "Let’s Plan Soccer", tagline: "Link. Plan. Score", href: "/soccer", section: "yours", glyph: "calendar", ready: true,
    privacyTopic: "Session links and downloads", apiGet: "/api/soccer/teams" },
  { id: "minecraft", name: "Minecraft Launcher", href: "/minecraft", section: "yours", glyph: "cube", ready: true,
    privacyTopic: "Minecraft and Foundry", apiGet: "/api/minecraft/server" },
  { id: "foundry", name: "Foundry", href: "/foundry", section: "yours", glyph: "foundry", ready: true,
    privacyTopic: "Minecraft and Foundry", apiGet: "/api/foundry/server" },
  { id: "wish", name: "Wish Lists", href: "/wish", section: "yours", glyph: "gift", ready: true,
    privacyTopic: "Wish Lists", apiGet: "/api/wish" },
  { id: "minecraft-admin", name: "Minecraft Admin", href: "/minecraft/admin", section: "admin", glyph: "cube-admin", ready: true,
    privacyTopic: "Minecraft and Foundry", apiGet: "/api/minecraft/admin/players" },
  { id: "foundry-admin", name: "Foundry Admin", href: "/foundry/admin", section: "admin", glyph: "foundry-admin", ready: true,
    privacyTopic: "Minecraft and Foundry", apiGet: "/api/foundry/admin/server" },
  { id: "lobby-admin", name: "Lobby Admin", href: "/lobby/admin", section: "admin", glyph: "lobby-admin", ready: true,
    privacyTopic: "Signing in", apiGet: "/api/lobby/members" },
];

// Let's Plan Soccer is public, so every Member sees it whatever their grants.
const ALWAYS_SHOWN = "soccer";

export type Collection = {
  yours: ToolEntry[];
  admin: ToolEntry[];
  // True when the Member holds no grant at all. A Let's Plan Soccer grant
  // counts, though its Tool shows anyway, and so does a grant with no ready
  // Tool on this page.
  noGrants: boolean;
};

export function collectionFor(grants: readonly string[]): Collection {
  const granted = new Set(grants);
  const visible = TOOLS.filter((t) => t.ready && (t.id === ALWAYS_SHOWN || granted.has(t.id)));
  return {
    yours: visible.filter((t) => t.section === "yours"),
    admin: visible.filter((t) => t.section === "admin"),
    noGrants: granted.size === 0,
  };
}
