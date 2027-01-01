---
name: The Lobby
description: A shared place for family and friends, drawn as a local co-op title screen.
colors:
  seafoam: "#74cebf"
  seafoam-light: "#e2f6f1"
  card: "#dcf4ee"
  navy: "#233552"
  navy-soft: "#2e4466"
  custard: "#ffd983"
  custard-hover: "#ffe29c"
  coral: "#ff845c"
  limb: "#b9e7de"
  leaf-deep: "#3a9887"
  leaf-mid: "#4fae9d"
  leaf-soft: "#5fbcab"
  leaf-vein: "#2f8273"
  leaf-vein-soft: "#45a392"
typography:
  display:
    fontFamily: "Rubik Variable, Rubik, ui-rounded, system-ui, sans-serif"
    fontSize: "min(clamp(4.25rem, 1rem + 10.5vw, 10.5rem), 27.5vw)"
    fontWeight: 760
    lineHeight: 0.92
    letterSpacing: "-0.025em"
  display-lead:
    fontFamily: "Rubik Variable, Rubik, ui-rounded, system-ui, sans-serif"
    fontSize: "min(clamp(2.25rem, 1.4rem + 3vw, 4.25rem), 18.75vw)"
    fontWeight: 650
    lineHeight: 0.95
    letterSpacing: "-0.005em"
  headline:
    fontFamily: "Rubik Variable, Rubik, ui-rounded, system-ui, sans-serif"
    fontSize: "min(clamp(2.375rem, 6.2vw, 4.6rem), var(--title-fit, 19.75vw))"
    fontWeight: 760
    lineHeight: 1.05
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Rubik Variable, Rubik, ui-rounded, system-ui, sans-serif"
    fontSize: "1.625rem"
    fontWeight: 700
    letterSpacing: "-0.01em"
  card-title:
    fontFamily: "Rubik Variable, Rubik, ui-rounded, system-ui, sans-serif"
    fontSize: "min(clamp(1.375rem, 1rem + 0.75vw, 1.75rem), 11.5vw)"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.015em"
  action:
    fontFamily: "Rubik Variable, Rubik, ui-rounded, system-ui, sans-serif"
    fontSize: "1.1875rem"
    fontWeight: 600
    lineHeight: 1
  action-hero:
    fontFamily: "Rubik Variable, Rubik, ui-rounded, system-ui, sans-serif"
    fontSize: "clamp(1.75rem, 1.2rem + 1.6vw, 2.5rem)"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "-0.01em"
  lead:
    fontFamily: "Nunito Sans Variable, Nunito Sans, system-ui, sans-serif"
    fontSize: "clamp(1.25rem, 0.95rem + 1vw, 1.75rem)"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "Nunito Sans Variable, Nunito Sans, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 400
    lineHeight: 1.5
  state:
    fontFamily: "Rubik Variable, Rubik, ui-rounded, system-ui, sans-serif"
    fontSize: "min(clamp(1.75rem, 1.3rem + 0.6vw, 2.125rem), 11vw)"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "-0.02em"
  state-stage:
    fontFamily: "Rubik Variable, Rubik, ui-rounded, system-ui, sans-serif"
    fontSize: "clamp(2.5rem, 3.4vw, 2.875rem)"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "-0.02em"
  value:
    fontFamily: "Rubik Variable, Rubik, ui-rounded, system-ui, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  hint:
    fontFamily: "Nunito Sans Variable, Nunito Sans, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 600
    lineHeight: 1.25
rounded:
  focus: "6px"
  tile: "0.4rem"
  quiet: "0.75rem"
  control: "0.875rem"
  card: "1rem"
  hero: "2rem"
  pill: "999px"
spacing:
  gutter: "clamp(min(1.25rem, 6.25vw), 5vw, 5.5rem)"
  page-max: "84rem"
  lobby-max: "67rem"
  card-gap: "0.875rem"
  card-pad: "clamp(0.875rem, 2vw, 1.5rem)"
  section: "2.5rem"
components:
  button-tactile-hero:
    backgroundColor: "{colors.custard}"
    textColor: "{colors.navy}"
    typography: "{typography.action-hero}"
    rounded: "{rounded.hero}"
    padding: "0.75rem 2rem"
    height: "5.25rem"
    width: "min(100%, 37rem)"
  button-tactile-hero-hover:
    backgroundColor: "{colors.custard-hover}"
    textColor: "{colors.navy}"
  button-tactile-small:
    backgroundColor: "{colors.custard}"
    textColor: "{colors.navy}"
    typography: "{typography.action}"
    rounded: "{rounded.control}"
    padding: "0.5rem 1.5rem"
    height: "2.75rem"
  button-tactile-small-hover:
    backgroundColor: "{colors.custard-hover}"
    textColor: "{colors.navy}"
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.navy}"
    rounded: "{rounded.quiet}"
    padding: "0.4rem 1.25rem"
    height: "2.75rem"
  button-ink:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.seafoam-light}"
    rounded: "{rounded.quiet}"
    padding: "0.4rem 1.25rem"
    height: "2.75rem"
  button-ink-hover:
    backgroundColor: "{colors.navy-soft}"
    textColor: "{colors.seafoam-light}"
  card-tool:
    backgroundColor: "{colors.seafoam}"
    textColor: "{colors.navy}"
    rounded: "{rounded.control}"
    padding: "{spacing.card-pad}"
  panel-notice:
    backgroundColor: "{colors.seafoam-light}"
    textColor: "{colors.navy}"
    rounded: "{rounded.card}"
    padding: "0.75rem 1.25rem"
  panel-sheet:
    backgroundColor: "{colors.seafoam-light}"
    textColor: "{colors.navy}"
    rounded: "{rounded.card}"
    padding: "clamp(1rem, 4vw, 1.75rem)"
  tile-game:
    backgroundColor: "{colors.seafoam}"
    textColor: "{colors.navy}"
    rounded: "{rounded.control}"
    padding: "0.625rem 0.875rem"
  panel-stage:
    backgroundColor: "{colors.card}"
    textColor: "{colors.navy}"
    rounded: "{rounded.card}"
    padding: "clamp(1.25rem, 3vw, 2.5rem)"
  tile-joining-step:
    backgroundColor: "{colors.seafoam-light}"
    textColor: "{colors.navy}"
    rounded: "{rounded.card}"
    padding: "1rem"
  tile-party:
    backgroundColor: "{colors.card}"
    textColor: "{colors.navy}"
    rounded: "{rounded.card}"
    padding: "1rem"
  panel-problem:
    backgroundColor: "{colors.card}"
    textColor: "{colors.navy}"
    rounded: "{rounded.card}"
    padding: "1.5rem"
  footer-ground:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.seafoam-light}"
  tile-step:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.seafoam-light}"
    rounded: "{rounded.tile}"
    height: "1.625rem"
    width: "1.625rem"
  footer-terrace:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.seafoam-light}"
    rounded: "{rounded.tile}"
---

# Design System: The Lobby

<!-- impeccable:design-map -->
Name: The Lobby
Colors: primary: custard #ffd983; secondary: coral #ff845c; tertiary: limb #b9e7de; neutral: seafoam #74cebf; primary: custard-hover #ffe29c; tertiary: leaf-deep #3a9887; tertiary: leaf-mid #4fae9d (+7 more in the sidecar)
Fonts: Rubik Variable (display, display-lead, headline, title, card-title, action, action-hero, state, state-stage, value); Nunito Sans Variable (lead, body, hint)
Spacing: gutter clamp(min(1.25rem, 6.25vw), 5vw, 5.5rem), page-max 84rem, lobby-max 67rem, card-gap 0.875rem, card-pad clamp(0.875rem, 2vw, 1.5rem), section 2.5rem
Radius: focus 6px, tile 0.4rem, quiet 0.75rem, control 0.875rem, card 1rem, hero 2rem, pill 999px
North Star: "Local Co-op"
Rules:
- The Navy Does the Drawing Rule. Outlines, rules and glyph strokes stay navy.
- The One Thing to Press Rule. Custard marks the action and drawn light. The ribbons and bows on the Wish Lists presents are the one extra use in a drawing.
- (+3 more)
Elevation:
- Tactile base: 0 var(--lift) 0 -1px var(--coral), 0 calc(var(--lift) + 6px) 14px -6px rgb(35 53 82 / 0.35)
- (+1 more)
Don't:
- Don't give cards, panels, notices or the quiet button a shadow or a coral base; depth belongs to the pressable control. Minecraft's board alone rests on a drawn ground shadow, which marks where it sits rather than that it can be pressed.
- Don't set text in coral or custard on the seafoam field.
- Don't fill cards or banners with custard. Keep it for the action, drawn light (the sun, the Minecraft plots' lights, the tabletop lamp, the VIP marquee's bulbs and the deck's pressed button) and the ribbons and bows on the Wish Lists presents.
- Don't introduce a second line colour, gradients, or backdrop-blur glass; the world is matte and flat-drawn (the welcome's faint print grain is the only texture).
- Don't borrow Minecraft's own art for the block motif or the plots: no logo, textures, grass or dirt colours, block faces, tools, creatures, hard offset "block" shadows or pixel fonts.
- Don't let a plot say more than its words: no light before the backend says ready, no loop, and nothing that reads as progress while a world starts.
- Don't use colour alone or a custard surface to say a server's state; the state is said in words, with a drawn glyph beside them.
- Don't give admin grants their own tiles. Keep one tile per destination under Your Cabinets. Manage Lobby belongs just before Your devices in The VIP Lobby’s header.
- Don't give the control deck's drawn buttons a custard face at rest, or anything to do; the custard Open control is the one thing to press.
Map: web/src/VipLobby.tsx
Map: web/src/SignOut.tsx
Map: web/src/useCabinet.ts
Map: web/src/CabinetArt.tsx
Map: web/src/NextGames.tsx
Map: web/src/cabinet.ts
Map: web/src/ToolChrome.tsx
Map: web/src/ToolWorlds.css
Map: web/src/wish/art.tsx
Map: web/src/wish/wish.css
Map: web/src/foundry/Foundry.tsx
Map: web/src/foundry/art.tsx
Map: web/src/foundry/PartySection.tsx
Map: web/src/styles.css
Map: web/src/minecraft/Minecraft.tsx
Map: web/src/minecraft/plots/
Map: web/src/minecraft/plots/View.tsx
Full: .impeccable/design-full.md (read a section when you need its detail)

## Overview

Minecraft has a plot for each world, Soccer a pitch and calendar, Foundry a tabletop scene and Wish Lists a table of wrapped presents.

### The block motif

#### Wish Lists

- **The presents.** A small isometric table holds the same wrapped presents for everyone. Give one a hanging tag. Draw mint and leaf faces, navy outlines and a navy footprint at 22% alpha. Only the ribbons and bows take custard. Use 17rem beside the title, 6rem on phones and a new line under 18rem.
- **The tag.** Cut both corners at the title end of each active wish. A navy ring outlines a panel-coloured hole in a mint band at the cut end. Round the far corners to 1rem. Repeat the cut edge on picker names. Use State lettering for the list name and 1.375rem Rubik 700 for the wish. Empty lists get a blank tag on a string.
- **Shopping.** Set **Purchased** in a filled stamp with a double navy ring at −4°. Hang the hold time or count from a short string in a dashed outline. Show neither to the recipient.
- **Movement.** The three presents land in 580ms when the list first opens and hop for 420ms when the editor adds a wish. Only a shopper’s own successful action stamps the last unit in 200ms or swings in a hold in 300ms. Use one short ease-out. Skip it under reduced motion, in a hidden tab or off screen. Keep rows still on arrival and everything still at rest.
