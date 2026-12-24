import { StrictMode, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { Account } from "./Account";
import { App } from "./App";
import { FamilyDevices } from "./Devices";
import { Foundry, FoundryAdmin } from "./foundry/Foundry";
import { NotFound } from "./NotFound";
import { MinecraftAdmin } from "./minecraft/Admin";
import { LobbyAdmin } from "./lobby/Admin";
import { Launcher } from "./minecraft/Launcher";
import type { Page } from "./pages";
import { Privacy } from "./Privacy";
import { SignedOut } from "./SignedOut";
import { SharedWishList } from "./wish/SharedWishList";
import { WishLists } from "./wish/WishLists";
import { LetsPlanSoccer } from "./soccer/LetsPlanSoccer";
import { PRERENDERED_NOTICES, type SignInNotice } from "./signin";
import { WelcomePage } from "./Welcome";

export { PAGES, renderDocument, routeHeadLinks } from "./pages";
export { PRERENDERED_NOTICES };

// The same screen main.tsx hydrates for each page.
const screens: Record<Page, ReactNode> = {
  welcome: <WelcomePage />,
  checking: <App />,
  "not-found": <NotFound />,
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
  account: <Account />,
  devices: <FamilyDevices />,
};

// Let's Plan Soccer as it opens for a browser that sent a Sign-in session
// cookie. The server sends it as soccer-member.html (internal/web/ui.go).
export function renderSoccerForMember(): string {
  return renderToString(
    <StrictMode>
      <LetsPlanSoccer signedIn />
    </StrictMode>,
  );
}

// A notice is a sign-in outcome for the welcome to explain.
export function render(page: Page, notice?: SignInNotice): string {
  const screen = page === "welcome" && notice ? <WelcomePage notice={notice} /> : screens[page];
  return renderToString(<StrictMode>{screen}</StrictMode>);
}
