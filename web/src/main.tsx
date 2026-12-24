import { StrictMode, type ReactNode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { pageFor, type Page } from "./pages";
import { signInNotice } from "./signin";
import "./styles.css";

const root = document.getElementById("root")!;

// Each page downloads only its own screen. PAGES names the same modules, so
// the build can link their files from the prerendered HTML.
const screens: Record<Page, () => Promise<ReactNode>> = {
  welcome: () =>
    import("./Welcome").then(({ WelcomePage }) => (
      <WelcomePage notice={signInNotice(new URLSearchParams(window.location.search))} />
    )),
  checking: () => import("./App").then(({ App }) => <App />),
  "not-found": () => import("./NotFound").then(({ NotFound }) => <NotFound />),
  privacy: () => import("./Privacy").then(({ Privacy }) => <Privacy />),
  soccer: () =>
    import("./soccer/LetsPlanSoccer").then(({ LetsPlanSoccer }) => (
      <LetsPlanSoccer signedIn={root.dataset.signedIn !== undefined} />
    )),
  minecraft: () => import("./minecraft/Launcher").then(({ Launcher }) => <Launcher />),
  "minecraft-admin": () => import("./minecraft/Admin").then(({ MinecraftAdmin }) => <MinecraftAdmin />),
  foundry: () => import("./foundry/Foundry").then(({ Foundry }) => <Foundry />),
  "foundry-admin": () => import("./foundry/Foundry").then(({ FoundryAdmin }) => <FoundryAdmin />),
  "lobby-admin": () => import("./lobby/Admin").then(({ LobbyAdmin }) => <LobbyAdmin />),
  wish: () => import("./wish/WishLists").then(({ WishLists }) => <WishLists />),
  "wish-shared": () => import("./wish/SharedWishList").then(({ SharedWishList }) => <SharedWishList />),
  "signed-out": () => import("./SignedOut").then(({ SignedOut }) => <SignedOut />),
  account: () => import("./Account").then(({ Account }) => <Account />),
  devices: () => import("./Devices").then(({ FamilyDevices }) => <FamilyDevices />),
};

// The prerendered HTML stays on screen while the screen downloads, and React
// takes it over in place once it has arrived (ADR 0003). In `npm run dev`
// there is no prerender.
const tree = <StrictMode>{await screens[pageFor(window.location.pathname, root.dataset.initial)]()}</StrictMode>;
if (root.firstElementChild) {
  hydrateRoot(root, tree);
} else {
  createRoot(root).render(tree);
}
