import { StrictMode, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { App } from "./App";
import { FamilyDevices } from "./Devices";
import { Foundry, FoundryAdmin } from "./foundry/Foundry";
import { MinecraftAdmin } from "./minecraft/Admin";
import { LobbyAdmin } from "./lobby/Admin";
import { Launcher } from "./minecraft/Launcher";
import type { Page } from "./pages";
import { Privacy } from "./Privacy";
import { SignedOut } from "./SignedOut";
import { SharedWishList } from "./wish/SharedWishList";
import { WishLists } from "./wish/WishLists";
import { LetsPlanSoccer } from "./soccer/LetsPlanSoccer";
import { WelcomePage } from "./Welcome";

export { PAGES, renderDocument, routeHeadLinks } from "./pages";

// The same screen main.tsx hydrates for each page.
const screens: Record<Page, ReactNode> = {
  welcome: <WelcomePage />,
  checking: <App />,
  privacy: <Privacy />,
  soccer: <LetsPlanSoccer />,
  minecraft: <Launcher />,
  "minecraft-admin": <MinecraftAdmin />,
  foundry: <Foundry />,
  "foundry-admin": <FoundryAdmin />,
  "lobby-admin": <LobbyAdmin />,
  wish: <WishLists />,
  "wish-shared": <SharedWishList />,
  "signed-out": <SignedOut />,
  devices: <FamilyDevices />,
};

export function render(page: Page): string {
  return renderToString(<StrictMode>{screens[page]}</StrictMode>);
}
