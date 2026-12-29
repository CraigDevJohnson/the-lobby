import { StrictMode, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { Account } from "./Account";
import { App } from "./App";
import { FamilyDevices } from "./Devices";
import { Foundry } from "./foundry/Foundry";
import { NotFound } from "./NotFound";
import { Minecraft } from "./minecraft/Minecraft";
import { LobbyAdmin } from "./lobby/Admin";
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
export function render(page: Page, { signedIn = false, notice }: { signedIn?: boolean; notice?: SignInNotice } = {}): string {
  const screens: Record<Page, ReactNode> = {
    welcome: <WelcomePage notice={notice} />,
    checking: <App />,
    "not-found": <NotFound />,
    privacy: <Privacy />,
    soccer: <LetsPlanSoccer signedIn={signedIn} />,
    minecraft: <Minecraft initial="worlds" signedIn={signedIn} />,
    "minecraft-admin": <Minecraft initial="admin" signedIn={signedIn} />,
    foundry: <Foundry signedIn={signedIn} />,
    "lobby-admin": <LobbyAdmin signedIn={signedIn} />,
    wish: <WishLists signedIn={signedIn} />,
    "wish-shared": <SharedWishList />,
    "signed-out": <SignedOut />,
    account: <Account signedIn={signedIn} />,
    devices: <FamilyDevices />,
  };
  return renderToString(<StrictMode>{screens[page]}</StrictMode>);
}
