import { StrictMode, type ReactElement } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { shareOpeningReads } from "./minecraftFirstView";
import { pageFor, type Page } from "./pages";
import { signInNotice } from "./signin";
import { WelcomePage } from "./Welcome";
// Every stylesheet is imported here, so the site has one file of them (ADR
// 0003). The order matters: where two rules tie, the later one wins.
import "./styles.css";
import "./ToolWorlds.css";
import "./minecraft/plots.css";
import "./wish/wish.css";
import "./wish/game.css";

// The script in index.html's head reads these two marks: this runs, and React has started.
performance.mark("running");

const root = document.getElementById("root")!;
const signedIn = root.hasAttribute("data-signed-in");

// Each page downloads only its own screen. PAGES names the same modules, so
// the build can link their files from the prerendered HTML. The welcome is in
// the file that every page shares, since the VIP Lobby's screen uses it too.
const screens: Record<Page, () => Promise<ReactElement>> = {
  welcome: async () => <WelcomePage notice={signInNotice(new URLSearchParams(window.location.search))} />,
  checking: () => import("./App").then(({ App }) => <App />),
  "not-found": () => import("./NotFound").then(({ NotFound }) => <NotFound />),
  privacy: () => import("./Privacy").then(({ Privacy }) => <Privacy />),
  soccer: () => import("./soccer/LetsPlanSoccer").then(({ LetsPlanSoccer }) => <LetsPlanSoccer signedIn={signedIn} />),
  minecraft: () => {
    const takeFirst = shareOpeningReads(document);
    return import("./minecraft/Minecraft").then(({ Minecraft }) => <Minecraft initial="worlds" signedIn={signedIn} takeFirst={takeFirst} />);
  },
  "minecraft-admin": () => import("./minecraft/Minecraft").then(({ Minecraft }) => <Minecraft initial="admin" signedIn={signedIn} />),
  foundry: () => import("./foundry/Foundry").then(({ Foundry }) => <Foundry signedIn={signedIn} />),
  "lobby-admin": () => import("./lobby/Admin").then(({ LobbyAdmin }) => <LobbyAdmin signedIn={signedIn} />),
  wish: () => import("./wish/WishLists").then(({ WishLists }) => <WishLists signedIn={signedIn} />),
  "wish-shared": () => import("./wish/SharedWishList").then(({ SharedWishList }) => <SharedWishList />),
  "signed-out": () => import("./SignedOut").then(({ SignedOut }) => <SignedOut />),
  account: () => import("./Account").then(({ Account }) => <Account signedIn={signedIn} />),
  devices: () => import("./Devices").then(({ FamilyDevices }) => <FamilyDevices />),
};

const screen = await screens[pageFor(window.location.pathname, root.dataset.initial)]();
// A file can come back with something else in it. React would then empty the page.
if (!screen.type) {
  dispatchEvent(new Event("vite:preloadError"));
  throw new Error("this page's file has no screen in it");
}

// The prerendered HTML stays on screen while the screen downloads, and React
// takes it over in place once it has arrived (ADR 0003). In `npm run dev`
// there is no prerender.
const tree = <StrictMode>{screen}</StrictMode>;
if (root.firstElementChild) {
  hydrateRoot(root, tree);
} else {
  createRoot(root).render(tree);
}
performance.mark("started");
dispatchEvent(new Event("started"));
