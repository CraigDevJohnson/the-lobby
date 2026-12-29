// Each prerendered page: the file the Go server sends, the address that
// serves it, what it says in the tab and in a shared link, and the module
// that draws it (ADR 0003). The front of the site is two pages: the Landing
// page for a Visitor and The VIP Lobby, which opens on its checking state, for
// a Member. / is neither: the server sends it on to one of them. The not-found
// page has no address: the server answers any address it has no page for with
// it.
export type Page =
  | "welcome"
  | "checking"
  | "not-found"
  | "privacy"
  | "soccer"
  | "minecraft"
  | "minecraft-admin"
  | "foundry"
  | "lobby-admin"
  | "wish"
  | "wish-shared"
  | "signed-out"
  | "account"
  | "devices";

export type PageSpec = {
  file: string;
  memberFile?: string;
  path?: string;
  title: string;
  description: string;
  // The screen's source, as the Vite manifest names it. The welcome has none:
  // main.tsx imports it.
  module?: string;
};

const lobby =
  "A shared place for family and friends to check schedules, share wish lists, and get into games.";

export const PAGES: Readonly<Record<Page, PageSpec>> = {
  welcome: { file: "index.html", path: "/lobby", title: "Welcome to The Lobby", description: lobby },
  checking: {
    file: "checking.html",
    path: "/vip",
    title: "The VIP Lobby · The Lobby",
    description: lobby,
    module: "src/App.tsx",
  },
  "not-found": {
    file: "not-found.html",
    title: "Page not found · The Lobby",
    description: "That address has no page. Go to The Lobby or Let’s Plan Soccer.",
    module: "src/NotFound.tsx",
  },
  privacy: {
    file: "privacy.html",
    path: "/privacy",
    title: "Privacy · The Lobby",
    description: "What The Lobby keeps, why, and what you control.",
    module: "src/Privacy.tsx",
  },
  soccer: {
    file: "soccer.html",
    memberFile: "soccer-member.html",
    path: "/soccer",
    title: "Let’s Plan Soccer · The Lobby",
    description: "Put a Boise soccer team’s games in your calendar. Unofficial; not affiliated with Let’s Play Soccer.",
    module: "src/soccer/LetsPlanSoccer.tsx",
  },
  minecraft: {
    file: "minecraft.html",
    memberFile: "minecraft-member.html",
    path: "/minecraft",
    title: "Minecraft · The Lobby",
    description: "Start a Minecraft world and join it.",
    module: "src/minecraft/Minecraft.tsx",
  },
  "minecraft-admin": {
    file: "minecraft-admin.html",
    memberFile: "minecraft-admin-member.html",
    path: "/minecraft/admin",
    title: "Minecraft Admin · The Lobby",
    description: "Manage Minecraft mods, family goals, players, operators and backups.",
    module: "src/minecraft/Minecraft.tsx",
  },
  foundry: {
    file: "foundry.html",
    memberFile: "foundry-member.html",
    path: "/foundry",
    title: "Foundry · The Lobby",
    description: "See whether Foundry is up and open it to join your game.",
    module: "src/foundry/Foundry.tsx",
  },
  "lobby-admin": {
    file: "lobby-admin.html",
    memberFile: "lobby-admin-member.html",
    path: "/lobby/admin",
    title: "Lobby Admin · The Lobby",
    description: "Invite Members to The Lobby and choose the Cabinets each can open.",
    module: "src/lobby/Admin.tsx",
  },
  wish: {
    file: "wish.html",
    memberFile: "wish-member.html",
    path: "/wish",
    title: "Wish Lists · The Lobby",
    description: "Private family wish lists for invited Members.",
    module: "src/wish/WishLists.tsx",
  },
  "wish-shared": {
    file: "wish-shared.html",
    path: "/wish/shared",
    title: "Shared wish list · The Lobby",
    description: "A wish list shared with you.",
    module: "src/wish/SharedWishList.tsx",
  },
  "signed-out": {
    file: "signed-out.html",
    path: "/signed-out",
    title: "Signed out · The Lobby",
    description: lobby,
    module: "src/SignedOut.tsx",
  },
  account: {
    file: "account.html",
    memberFile: "account-member.html",
    path: "/account",
    title: "Your devices · The Lobby",
    description: "Where you’re signed in to The Lobby, and a way to sign out your other devices.",
    module: "src/Account.tsx",
  },
  devices: {
    file: "admin.html",
    path: "/admin",
    title: "Family devices · The Lobby",
    description: "The family’s device profiles and how to install them.",
    module: "src/Devices.tsx",
  },
};

const pages = Object.keys(PAGES) as Page[];

// The address decides when it names a page, so `npm run dev`, which serves
// no prerendered marker, still opens the right screen. Any other address opens
// the page the server sent, written into data-initial at build time, or the
// welcome under `npm run dev`, where nothing sends / on.
export function pageFor(pathname: string, initial: string | undefined): Page {
  return (
    pages.find((page) => PAGES[page].path === pathname) ?? pages.find((page) => page === initial) ?? "welcome"
  );
}

export type ManifestChunk = { file: string; css?: string[]; imports?: string[]; isEntry?: boolean };

export type HeadLinks = { stylesheets: string[]; preloads: string[] };

// A chunk's script files and stylesheets with everything it imports, each
// import's before its own, which is the order they apply in.
function assetsOf(manifest: Readonly<Record<string, ManifestChunk>>, key: string) {
  const seen = new Set<string>();
  const scripts: string[] = [];
  const styles: string[] = [];
  const visit = (key: string) => {
    if (seen.has(key)) return;
    seen.add(key);
    const chunk = manifest[key];
    if (!chunk) throw new Error(`${key} is not in the Vite manifest`);
    chunk.imports?.forEach(visit);
    scripts.push(chunk.file);
    styles.push(...(chunk.css ?? []));
  };
  visit(key);
  return { scripts, styles };
}

// The links a page needs in its head beyond the ones the base page already
// has, so its screen's stylesheets apply before any script runs and its
// scripts download alongside the entry.
export function routeHeadLinks(
  manifest: Readonly<Record<string, ManifestChunk>>,
  entryKey: string,
  moduleKey: string = entryKey,
): HeadLinks {
  const base = assetsOf(manifest, entryKey);
  const route = assetsOf(manifest, moduleKey);
  const fresh = (files: string[], loaded: string[]) =>
    [...new Set(files)].filter((file) => !loaded.includes(file)).map((file) => `/${file}`);
  return { stylesheets: fresh(route.styles, base.styles), preloads: fresh(route.scripts, base.scripts) };
}

// One page's HTML from the built index.html. Its own links go last in the
// head, after the base stylesheet, so its screen's rules win ties the way the
// screen's own import order would. The crossorigin attribute matches Vite's
// links, so the screen's import finds them and adds no second copy.
export function renderDocument(template: string, page: Page, appHtml: string, links: HeadLinks, signedIn = false): string {
  const spec = PAGES[page];
  const marker = 'data-initial="<!--initial-->"';
  if (!template.includes(marker)) throw new Error("index.html has no data-initial to mark the page for hydration");
  const head = [
    ...links.preloads.map((href) => `<link rel="modulepreload" crossorigin href="${href}">`),
    ...links.stylesheets.map((href) => `<link rel="stylesheet" crossorigin href="${href}">`),
  ]
    .map((link) => `  ${link}\n  `)
    .join("");
  return template
    .replaceAll("<!--title-->", () => spec.title)
    .replaceAll("<!--description-->", () => spec.description)
    .replace(marker, () => `data-initial="${page}"${signedIn ? " data-signed-in" : ""}`)
    .replace("<!--app-->", () => appHtml)
    .replace("</head>", () => `${head}</head>`);
}
