---
version: 1
slug: "route"
primary_target: "route:/lobby"
related_targets: ["web/src/Welcome.tsx", "route:/"]
---

# The Lobby landing-page brief

Status: confirmed by Craig on 2026-10-07, including the Local Co-op visual direction and The VIP Lobby name. This is a design brief, not an implementation plan or authorization to build.

Product authority: [PRODUCT.md](../../PRODUCT.md). Vocabulary: [CONTEXT.md](../../CONTEXT.md).

## Job and audience

The public Landing page at `/lobby` welcomes people to The Lobby and gives invited Members a clear way to sign in. Requests to `/` without a Sign-in session cookie redirect here (ADR 0024). It is a shared-place introduction, with no public catalog of private Cabinets. Its mode is Persuade, with the narrow purpose of making arrival and the next action clear.

Signing in takes a Member to **The VIP Lobby** at `/vip`. Requests to `/` or `/lobby` with a Sign-in session cookie redirect there. Its mode is Operate: people recognize the Cabinets they can use and open one. The shared visual identity connects the two experiences, but the large public greeting gives way to useful choices.

## Outcome and evidence

Visitors can distinguish the primary **Sign in** action from the quiet **Let's Plan Soccer** link. `/soccer` remains public and does not require sign-in. The page explains that membership is by invitation and offers no sign-up or request-access flow.

Members see only Cabinets they can actually use. Let's Plan Soccer always appears in every Member's collection, as confirmed on 2026-10-08. Its public access remains distinct from its granted Member features. Being invited to another Cabinet does not grant Remembered teams or Connected calendar access.

The VIP Lobby shows one tile per Cabinet under **Your Cabinets** (#442, #443). Admin access adds controls inside Foundry or Minecraft. **Manage Lobby** and **Your devices** are header links outside the collection.

## Selected direction

On 2026-12-27 Craig chose the large robot in its existing place on the Landing page and the Signed-out page (#337, decision 3). It stands on the navy ground wave to the right of **Sign in**, with a navy outline and a ground shadow. Its width is `clamp(176px, 17vw, 304px)` on wide screens and 136px at 62rem and below. Leave a gap below the invitation or Home Screen guidance. At 390 × 844 keep **Let’s Plan Soccer** in view on the ordinary welcome. Privacy can sit below the first screen. Notices and longer Home Screen guidance can require more scrolling.

**Local Co-op** borrows the approachable rhythm of a shared game's title screen. The selected [public welcome preview](../mocks/decision/round3-coop.png) is the visual reference; its [prompt record](../mocks/decision/round3-coop.png.json) preserves its provenance.

- A seafoam field, deep navy text, a custard sign-in control, and coral details make one coherent scene.
- Large, substantial rounded lettering gives the public greeting its focal point. The original cartoon robot waves once to welcome Visitors.
- Broad edge shapes and the darker footer frame the page. There is one main action and no competing feature panels.
- A brief tactile response to focus or activation is the signature interaction. Any optional character motion is decorative; the page is immediately usable with motion disabled.

Avoid realistic people. A clearly illustrated or cartoon character is acceptable. Keep the result welcoming across ages rather than resembling a preschool game. The title-screen reference does not introduce player counts, multiplayer status, sounds, controller requirements, or a press-key gate.

The VIP Lobby keeps the colours, type character and control treatment. It scales back the greeting and illustration to focus on the Cabinets a Member can open. The robot is the exception. It stands beside the sign on the cabinet’s top edge. Use the Cabinet name and a clear open action; do not invent activity feeds, server status, statistics, or Cabinet-specific controls.

## Scope and boundaries

This brief covers the public welcome and the structural transition to the Member entry page. The selected image depicts only the public state. The Grouped Cards composition and Member entry behavior are recorded in the separate [VIP Lobby brief](web-src-viplobby-tsx.md), approved by Craig on 2026-10-08.

It does not design Cabinet interiors, Minecraft or Foundry administration, a new authentication provider, invitations management, or an access-request workflow. It does not authorize application code, deployment, production cutover, or new infrastructure. Existing calendar-link access and the `/soccer` address remain intact.

The public welcome contains the site identity, greeting, purpose (“A shared place for family and friends to check schedules, share wish lists, and get into games.”), sign-in action, invitation explanation, public Let's Plan Soccer link with the sentence *Your team’s games, in your calendar.*, and privacy link. The earlier public Cabinet diagrams, technical articles, code links, and Craig bio have no newly agreed placement and are outside this page's content.

## States and content ranges

| State | Intended behavior |
| --- | --- |
| Visitor | Show the public welcome, sign-in action, and public `/soccer` link. |
| Checking identity or access | Keep a stable, clearly labelled loading state; show no private Cabinet names until access is known. |
| Member with access | Show the VIP Lobby and the available Cabinets the person can use. Public access and private grants remain distinct. |
| No grants | Say Craig hasn't given the Member any Cabinets yet. A Let's Plan Soccer grant is still a grant. Keep public Let's Plan Soccer access available; do not show locked private Cabinets. |
| Access lookup fails | Say that access could not be checked and offer retry, also when the lookup has not answered within 10 seconds. After repeated failures, suggest signing out and in again or telling Craig. Do not misreport failure as an empty collection or reveal the private inventory. |
| Sign-in fails or is cancelled | Return to a usable public welcome at `/lobby` with a plain recovery message when appropriate. |
| Sign-out or expired sign-in | Return to the public welcome and remove private Cabinet content. When an ended Sign-in session cookie opens `/vip`, render the public welcome in place and rewrite the address to `/lobby` without navigating (ADR 0024). |

Design for one to four Cabinets. The collection must feel complete at the small end. Give Minecraft Admin and Foundry Admin enough room to remain distinguishable from their ordinary counterparts. Do not add unavailable future Cabinets just to fill space.

## Interaction and layout

On desktop, the public page is a compact, complete welcome composition with its main action and utility links in view. On phones, preserve the same reading order and clear sign-in action, let the title wrap naturally, reduce the character, and allow normal scrolling when content or text size needs it. Do not shrink the desktop image into a phone layout or lock the page to viewport height.

The Member page uses a smaller shared header, a clearly named Cabinet collection, and visible sign-out. Adapt the collection to a single reading column on narrow screens. Focus and hover may reinforce an action, but never reveal information needed to find or use it.

Use real text, links, and buttons in any eventual implementation. Keep focus visible, contrast sufficient, keyboard order logical, touch targets usable, and decorative imagery out of the accessibility tree. Decorative motion must respect reduced-motion preferences and must not delay content. These are agreed acceptance conditions, not completed accessibility tests.

## Delivery and open decisions

The platform is web. React and TypeScript with Vite, served by Go/Chi, remain the accepted stack. The public welcome must retain the agreed build-time HTML delivery. Private content must depend on server-verified access; hiding a link is not authorization.

The selected preview establishes direction. It has not been implemented, and responsive behavior, authentication transitions, accessibility, and actual Cabinet routing have not been tested. Image-first remains the recorded workflow default. No DESIGN.md or implementation direction contract is created by shape.

Later implementation preparation must resolve per-Cabinet destinations and grants, which Cabinets are ready to expose, final font assets, and the treatment of any unavailable Cabinet. It must not infer new Cabinet behavior or a release date from these previews.

## Direction contract

Development-only build contract, recorded 2026-10-08 for the code-led build of the confirmed Local Co-op direction (no image generation was available, so the selected preview serves as the critique reference).

- THESIS: The public welcome is one title-screen menu with a single entry action. It refuses the copy-left, image-right landing page and any row of feature cards.
- OWN-WORLD: Matte seafoam field with faint print grain, deep navy type and outlines, a custard Sign in face on a coral base, a low custard sun, layered seafoam foliage at the edges, and a navy ground wave carrying the footer. Rubik for lettering, Nunito Sans for reading text.
- STORY: A Visitor learns this is a shared place for family and friends, sees that access is by invitation, and either signs in or takes the quiet public Let's Plan Soccer link.
- FIRST VIEWPORT: Identity top left; "Welcome to" over a very large "The Lobby" centred; the purpose line; a wide tactile Sign in control; the invitation line; the larger robot on the ground wave to the lower right of the control; the footer links on the navy ground, all in view at 1280 to 1600 wide.
- FORM: Local Co-op title menu, selected by Craig on 2026-10-07 from [round3-coop.png](../mocks/decision/round3-coop.png) (`selectedForBrief` in its prompt record). The direction was pinned, so no concept roll ran and there is no seed key.
- FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
