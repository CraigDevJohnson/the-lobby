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

## Overview

**Creative North Star: "Local Co-op"**

The Lobby looks like the title screen of a friendly couch co-op game: a matte seafoam field, deep navy lettering and outlines, and one fat custard button sitting on a coral base, waiting to be pressed. Everything is drawn as flat, outlined shapes in a small palette, the way a cartoon game menu is drawn, and the depth that exists is physical (a button you press down) rather than atmospheric.

The public welcome at `/lobby` is a single title menu with giant centred lettering, one action, a low custard sun, and layered seafoam foliage. On the Landing page and the Signed-out page the robot waves once on the navy ground wave, to the right of Sign in. Its width is `clamp(176px, 17vw, 304px)` above 62rem and 136px otherwise. The signed-in VIP Lobby at `/vip` uses **Arcade Cabinet**, selected by Craig on 2026-11-11, and **Attract Mode**, chosen the same day to bring it to life. The title is centred inside a marquee of bulbs on the navy field above a pale seafoam cabinet. Each seafoam Cabinet tile acts as a launch key, with a navy glyph, a full Cabinet name, and a custard Open control. Picking a tile closes a navy selector around it and plays its glyph's move; pressing Open grows the tile into a launch screen while the Cabinet loads. A seafoam control deck with a joystick and two buttons sits under the cabinet. The VIP Lobby’s robot stands on the cabinet’s top border to the right of the marquee. Its height is `clamp(84px, 11.5vw, 168px)`. A pale seafoam outline separates it from the navy field. Requests to `/` redirect to `/lobby` or `/vip` by Sign-in session cookie (ADR 0024).

Cabinet interiors share a blocky world drawn in those same materials: isometric miniatures, navy number tiles, framed controls and a stepped navy ground. Minecraft has a plot for each world, Soccer a pitch and calendar, Foundry a tabletop scene and Wish Lists a table of wrapped presents. Each drawing belongs to its task and leaves the working controls in reach.

Navy does every structural job (type, outlines, rules, glyphs, focus rings, the ground). Custard marks the action and drawn light. The ribbons and bows on the Wish Lists presents are the one extra use in a drawing. Coral is the tactile base and the robot's body, never text. Seafoam and its lighter tints are the field and the surfaces.

**Key Characteristics:**
- Matte seafoam field with navy type and navy outlines on everything drawn.
- One tactile control: custard face, navy outline, coral base, sinks when pressed.
- Rounded, chunky lettering (Rubik) over a soft, readable text face (Nunito Sans).
- Flat surfaces separated by 2px navy outlines and 1.5px navy rules, not by shadow; Minecraft's board alone rests on a drawn ground shadow.
- Hand-drawn SVG scenery and a robot host, all in the token palette, all decorative.
- One task-specific miniature per Cabinet interior, drawn in the Lobby's own block materials, with shared number tiles and stepped ground.

## Colors

A small, saturated toy palette: a seafoam family for field and surfaces, navy for every line and letter, custard and coral for the one thing you press.

### Primary
- **Title-Screen Custard** (custard): the face of every tactile control, the low sun on the welcome, the one light on each of Minecraft's plots, the lamp on Foundry's tabletop, the ribbons and bows on the Wish Lists presents, the VIP marquee's lit bulbs and the control deck's pressed button, text selection, and link colour on the navy ground. Its hover partner, **Lit Custard** (custard-hover), brightens the face on hover and focus.

### Secondary
- **Arcade Coral** (coral): the tactile base under every custard control, and the robot's body, antenna and feet. A material colour only; it never carries text.

### Neutral
- **Co-op Seafoam** (seafoam): the page field, the browser theme colour, and supporting text on navy ("No sign-in needed" on the welcome). It also draws the VIP marquee's unlit bulb rings, the control deck's ledge and the launch screen's field.
- **Pale Seafoam** (seafoam-light) fills the welcome notice, the VIP cabinet and Foundry's joining tiles. It also colours text on navy regions, the faces of Pause lights and, above 48rem, Sign out in the VIP header, the robot's eyes, the server block's top face, the tick in the ready glyph, the pulse in Foundry's responding mark, the numerals on step tiles, the control deck's joystick washer, ball shine and button caps, and the quiet-button hover wash at 55% alpha.
- **Card Mint** (card) fills the access-problem panel, Minecraft's world columns and Foundry's stage.
- **Deep Co-op Navy** (navy): text and focus rings on light surfaces, every outline and rule, Cabinet glyphs, the status dots, the welcome ground wave and footer bar, the Cabinets' terraces and step tiles, the VIP header, title band and footer, the VIP selector's corners, and the control deck's joystick and button housings. Navy on seafoam reads at 6.6:1; navy on card at 10.7:1; navy on custard at 9.1:1.
- **Soft Navy** (navy-soft): the scrollbar thumb and the Ink button's hover face.

### Tertiary (illustration only)
- **Foliage family** (leaf-deep, leaf-mid, leaf-soft, with leaf-vein and leaf-vein-soft for veins): the welcome's edge foliage. Kept inside the seafoam hue so the scenery frames the greeting without competing with it. The same mint family shades the faces of the server block, pitch, calendar, tabletop and die, and leaf mid fills the picked VIP tile, which keeps the navy tagline at 4.6:1 and stands apart from the seafoam tiles around it.
- **Robot Limb** (limb): the robot's arms and hands, and lighter faces in the Cabinets' isometric miniatures.

### Named Rules
**The Navy Does the Drawing Rule.** Outlines, rules and glyph strokes stay navy. On the navy field in The VIP Lobby, edge the robot in pale seafoam. Text and focus rings are navy on light surfaces; on navy regions, text flips to seafoam-light with seafoam supporting copy, footer links and focus rings turn custard.

**The One Thing to Press Rule.** Custard on a coral base means "press me". Do not use custard as a surface fill for cards, panels or banners, and do not use coral for anything that is not a tactile base or the robot. Use custard for the welcome's sun, the Minecraft plots' lights, the tabletop lamp, the VIP marquee's lit bulbs and the control deck's first button while Open is pressed. Only the Wish Lists miniature also uses custard for ribbons and bows. The deck's buttons are drawn, never pressable, so they stay pale at rest.

## Typography

**Display Font:** Rubik Variable (with Rubik, ui-rounded, system-ui)
**Body Font:** Nunito Sans Variable (with Nunito Sans, system-ui)

**Character:** Rubik's softened, heavy letterforms are the game-menu lettering; Nunito Sans is the friendly, legible reading voice underneath. Rubik carries headings, the identity, every button label and card names; Nunito Sans carries sentences.

### Hierarchy
- **Display** (760, fluid up to 10.5rem, 0.92): "The Lobby" on the public welcome only.
- **Display lead** (650, fluid up to 4.25rem, 0.95): the "Welcome to" line stacked over the display name; the hero Sign in label is set in Action hero, a near size (clamp(1.75rem, 1.2rem + 1.6vw, 2.5rem), 600).
- **Headline** (760, fluid up to 4.6rem, 1.05) for the centred VIP Lobby title on navy.
- **Title** (700, 1.625rem): the base section-title scale. The VIP Lobby uses a single “Your Cabinets” heading at 1.25rem, weight 650. The identity mark uses Rubik 700 at 1.375rem (1.625rem in the compact lobby header). At 48rem and below the compact mark is 1.375rem, capped at 13vw so "The VIP Lobby" stays on one line in a 320px window with doubled text.
- **Card title** (700, fluid from 1.375 to 1.75rem, 1.1): Cabinet names on VIP cards, with -0.015em tracking and a 15ch maximum measure. The VIP launch screen sets the opened Cabinet's name in the same lettering at twice the size (1.75rem beside its glyph on phones), breaking onto the same lines as the tile's. Where the screen has 15rem or less, about what the longest word needs beside the glyph, the glyph sits over the name, both centred, and the glyph and the gaps give up height on a short screen; under 12rem the name shrinks with the screen at the tile's rate, and a word too wide for the screen breaks.
- **Action** (Rubik 600, 1.1875rem, line-height 1): small tactile labels and, at 1.0625rem, the quiet button.
- **Kicker** (Rubik 600, 0.8125rem, +0.08em, capitals): the line under a Cabinet's name on its VIP Lobby tile, which is its live line ("All Worlds off") or else its tagline (Let's Plan Soccer's Link. Plan. Score); the one place capitals appear. The welcome footer describes Let's Plan Soccer in a sentence instead.
- **Lead** (Nunito Sans 600, fluid up to 1.75rem, 1.3, max 42ch, balanced): the welcome purpose line; guidance lines use 600 at 1.1875rem.
- **Body** (Nunito Sans 400, 1.0625rem, 1.5): running text; notes cap at 60ch with pretty wrapping.
- **State** (Rubik 700, fluid 1.75 to 2.125rem, 1.05, balanced): a Minecraft world's state ("Ready to join"), the biggest words in its card, beside a 2.375rem status glyph (under it below 18rem, or wherever its longest word can't sit beside it). Foundry's stage uses the same lettering for its state ("Foundry is responding", or a stale state in the past tense, "Foundry was responding") beside a 2.375rem status mark. From 45rem up it is larger (state-stage, fluid 2.5 to 2.875rem). Wish Lists uses State for the selected list name, which wraps even inside a long word.
- **Value** (Rubik 600, 1.375rem, 1.15, tabular figures): a connection value to copy, at the foot of a world column on the Minecraft page. It wraps after its dots and colons, so a name stays whole; only a part too long for the line breaks inside it. It is copied exactly as sent.
- **Hint** (Nunito Sans 600, 0.8125rem, 1.25, balanced): where a device tab plays ("Computer, phone, tablet"), under its label.

A heading or state grows with the browser's text size until its longest word would no longer fit a 320px window at 200% text. There it stops, at a share of the screen's width chosen for that heading's own longest word (a world's state at 11vw for "maintenance", Foundry's at 12.75vw for "responding"), so no word breaks inside.

### Named Rules
**The Heavy Menu Rule.** Headings run tight (negative tracking from -0.005em to -0.025em, line-height at or under 1.05) and balanced. Body text never goes tight.

**The Semibold Voice Rule.** Short functional sentences on the field (purpose, lead, guidance, notices, status) are Nunito Sans 600, so they hold up on saturated seafoam. Long running text stays at 400.

## Layout

The pages use a three-row grid (header, main, footer) filling at least the small viewport height. A fluid gutter (clamp(min(1.25rem, 6.25vw), 5vw, 5.5rem)) sets the side margin everywhere. Under 18rem (a phone at 200% text, or zoomed in) most cards and buttons keep only 0.5rem of side padding, and a row of a mark and its words, such as a calendar choice or a family list's name, puts the words under the mark when their longest word can't sit beside it.

The welcome is centred and single-column: identity top left, the stacked title, the purpose line, then the action block with the hero control capped at 37rem. Scenery is absolutely positioned behind the content (sun top left, foliage bottom corners), and the robot stands on the ground wave just right of the control. At 62rem and below, tuck the robot against the right edge. Reserve space below the guidance when the robot no longer fits beside Sign in. At 52rem and below, the sun moves to the top-right corner at 7.5rem and the foliage fades to 85% opacity.

The VIP Lobby's header, main content, and footer share a 67rem maximum width. The robot and the title share a row above the cabinet. The marquee surrounds the title with a ring of bulbs. Each bulb is 0.5 to 0.6875rem across, capped to fit all 16 bulbs in a row. Allow 2.5 bulb widths above and below the title and 3.25 on each side (2 at 22rem and below). Tiles use an auto-filling grid with a 12rem minimum column width and 0.875rem gaps. Under Your Cabinets, show Foundry, Let’s Plan Soccer, Minecraft and Wish Lists in that order. Every Member sees Let’s Plan Soccer. Each other tile needs its own grant. A single tile fills its row. Tiles have a 13rem minimum height above 35rem, with the name centred in the space above Open. At 35rem and below, each tile is one row, the glyph and name side by side and Open at the end, and the tile height follows the content. Open drops below the name when the name's longest word leaves no room, and always at 22rem and below. In a window under 50rem tall, the space around the title tightens. The robot takes the right column of the title row. Keep the marquee centred while it fits, then move it left. Size its bulbs and lettering to the remaining space. At 18rem and below, cap the bulbs at 2vw and let the title wrap at its original size. At 11.5rem and below, give the sign the full width and hide the decorative robot. The control deck is a ledge 3.5 to 4.25rem tall under the cabinet, overhanging it by up to 0.875rem on wide screens and not at all on phones.

The Minecraft page keeps one board across the page. The navy bar asks where the Member plays and identifies the Minecraft account they need. Ready Worlds come first on opening, with the original order inside each group. A poll updates each World in place. Even out rows of up to three columns so four Worlds form two pairs. Align each row's names, states and controls with a subgrid. Stack below 56rem. Keep reading and keyboard order the same. The joining guide follows the board, with prerequisites above the steps under 52rem. Family goals come last (#348).

Soccer keeps a compact opening with pitch-and-calendar artwork beside the title: 17rem wide on desktop and 6rem on phones. The finder is available in the first phone viewport. The empty finder is capped at 42rem; after Teams are chosen, the flow expands at 64rem to place game review beside the 26rem calendar handoff. The introduction stays in place. Under 18rem (a phone at a large text size) the artwork drops under the introduction, and a card's title runs on from its step number like a sentence.

Foundry opens on one stage, a card across the page's width. From 45rem up the scene is on the left, at least 17rem wide. On the right are the state, when it was checked, what it means and Check again, then a 1.5px navy rule and Open Foundry with its address. The three joining steps follow as a row of tiles with their notes, then any party, recap, writer's part and group settings. Under 45rem the stage is one column with the scene above the state, and the tiles stack. The scene scales with the screen height. At 390 × 844, a player sees Open Foundry without scrolling while Foundry responds. At 320 × 568, an admin sees the label on Start Foundry while stopped. Keyboard order follows the markup. Admin access adds details and controls without changing the scene.

## Elevation & Depth

The system is flat. Surfaces sit on the field with outlines, not shadows. The single exception is the tactile control, whose depth is a physical part of the object: a solid coral base (a zero-blur offset under the face) plus a soft navy ambient drop beneath it. Hover lifts the face 2px and deepens the base; active sinks the face onto the base in 60ms. Outside The VIP Lobby, the robot and the Cabinets' isometric miniatures cast a flat ground footprint in navy at 22% alpha. Minecraft's board alone rests on a drawn ground shadow, which marks where it sits rather than that it can be pressed. The VIP Lobby's marquee, selector and control deck are flat drawing too: no shadows.

### Shadow Vocabulary
- **Tactile base** (`box-shadow: 0 var(--lift) 0 -1px var(--coral), 0 calc(var(--lift) + 6px) 14px -6px rgb(35 53 82 / 0.35)`): every custard control; lift is 0.75rem hero, 0.5rem default, 0.3rem small.
- **Ground shadow** (ground-shadow, `rgb(35 53 82 / 0.22)`): an ellipse under the robot except in The VIP Lobby, the footprints under the Cabinet miniatures, and the soft drop under Minecraft's board.

### Named Rules
**The Only Pressable Thing Has Depth Rule.** Depth means "this can be pressed". Cards, panels, notices and the quiet button stay flat; the coral base and its lift belong to the tactile control alone. Minecraft's board alone rests on a drawn ground shadow, which marks where it sits rather than that it can be pressed.

## Shapes

Generous, toy-like rounding with thick navy outlines. Panels use 1rem corners with 2px outlines, and the VIP Lobby's Cabinet tiles 0.875rem; the notice also uses 1rem with 2px. The hero control is a 2rem-cornered slab with a 4px outline; small tactile controls use 0.875rem corners with 2.5px outlines (0.625rem for the full-width Open inside a VIP tile); the quiet button uses 0.75rem with 2px. Page structure uses thinner 1.5px navy rules (under the lobby header, over its footer, and as the divider between the footer links). The sun is a plain circle; the welcome's ground is a single soft wave (the Cabinet interiors use the stepped terrace); foliage is broad overlapping leaf shapes with rounded vein strokes.

Cabinet glyphs share one stroke family on a 32px grid: 2.5px navy strokes, round joins and caps. Their base size is 2.75rem; VIP Lobby cards enlarge them to 3.75rem, reduced to 3rem under 40rem. Minecraft's device glyphs (monitor, tablet and phone, gamepad) are drawn in the same family. Foundry's F is the family's one letterform and its one double-weight mark (5 units), with the same round caps and joins.

The block motif adds two shapes: a hexagonal block silhouette for status glyphs, and 0.4rem tile corners for step-number tiles and terrace steps. Foundry's status marks sit on a plain round outline instead (see Cards / Containers).

The VIP selector's corners are 3.5px navy round-capped strokes on 2.25rem boxes, set 8px outside the tile and concentric with its corners (a 22px outer radius around its 14px corner). The calendar glyph is drawn as a binding (its top and rule) and a page below it, so the page can flip over the binding.

## Components

### Buttons
Chunky, tactile and unmistakably pressable.
- **Shape:** hero slab (2rem corners, 4px navy outline, min 5.25rem tall, up to 37rem wide); small (0.875rem corners, 2.5px outline, min 7.5rem by 2.75rem); inside a VIP Cabinet tile, Open runs the tile's full width with 0.625rem corners and stands at least 3rem tall.
- **Primary (tactile):** custard face, navy Rubik 600 label, coral base. The welcome’s hero carries a stroked navy arrow that nudges right 0.2em on hover. Use the same size for **Start your list** when the family has no lists.
- **Hover / Focus:** face brightens to lit custard and lifts 2px with a deeper base. Focus-visible adds a 3px navy ring offset 8px that wraps the face and its coral base together. Active sinks the face onto the base. Disabled drops to 70% opacity with a progress cursor; a focused control that takes no press keeps its ring but neither brightens nor lifts. On the Minecraft page and its Admin tab, and for Retry and Start Foundry on Foundry, a request on its way ("Starting…", "Checking…") instead stays sunk onto its base at full strength, keeping focus and a readable label.
- **Forced colours:** the controls that would lose their shape keep it in the system's colours: a custard control, switch or access checkbox that takes no press reads in GrayText while one whose request is on its way keeps full strength, the switches draw knob and track in the text and page colours, Foundry's status mark and Minecraft's status glyph take the text colour, and the styled menus fall back to the native arrow.
- **Quiet:** the base is transparent with a 2px navy outline and navy Rubik label; hover washes in pale seafoam at 55%. In the VIP Lobby's navy header, Pause lights and Sign out use a solid pale seafoam face, a seafoam hover fill and a custard focus ring. In every header at 48rem and below, Sign out is underlined text in the header's text colour, with no outline, fill or padding (see [Navigation](#navigation)). Used for Sign out, Pause lights, a world's Stop and the safe answer to its question, Check status again, and any Copy that is not the job of the moment. On Foundry, Check again, Stop Foundry and Keep it running are quiet. Check again waits for the first answer and any start or stop with aria-disabled. It reads “Checking…” only while a press is in flight.
- **Ink:** the irreversible answer to a question a destructive control asks in place. The quiet button's shape with a solid navy face and a pale seafoam label, no shadow, no coral and no custard; hover lightens the face to soft navy. In every question the safe answer comes first as the quiet button (Keep, Keep playing, Keep it running) and the Ink answer second, so the two never look alike. While the Ink answer is on its way it says so ("Stopping…", "Removing…") at full strength with a progress cursor, and both answers keep focus and take no press. In forced colours it is a ButtonText face with a ButtonFace label.
- **One custard control on Foundry.** Open Foundry fills the stage's column in custard when Foundry responds, last responded before a stale check or has no confirmed state yet. Otherwise the link is quiet, as wide as its words, with a line explaining why it may not open. Both faces are at least 3.375rem tall. While Foundry is confirmed stopped, Start Foundry takes the custard face at the same width for an admin. A confirmed report that no game is open hides the link and sharing for everyone.

### Cards / Containers
- **Corner Style:** 1rem; 0.875rem for the VIP Lobby's Cabinet tiles.
- **Background:** seafoam for Cabinet tiles and card mint for the problem panel.
- **Shadow Strategy:** none, except Minecraft's board, which rests on the drawn ground shadow (see Elevation & Depth).
- **Border:** 2px navy.
- **Internal padding** is 1.5rem for panels and fluid from 0.875rem to 1.5rem for Cabinet tiles.
- **Cabinet tile** pairs the glyph and bold name above a full-width Open control at least 3rem tall (beside it on phones). The whole tile is the hit area for the same link. A Cabinet's live line goes under its name in the kicker, with no icon, dot or colour. Above 35rem each of Your Cabinets keeps room for three rows of it, 0.625rem wider on each side than the name, so nothing moves when the line arrives after the tile; on phones the tile grows with the line. Keyboard focus outlines the tile; once the cabinet's script runs, the selector is the focus cursor instead (see The living cabinet). The Let's Plan Soccer tile of a Member who holds its grant carries one more control, **Next games** (#241, 2026-12-24): the quiet button, the tile's full width, between the name and Open, drawn above Open's hit area. Each of that tile's two controls shows its own focus ring, and the tile shows none. On phones the glyph and name take the first row and the two controls the second, and at 22rem and below each control has a row.
- **Sheet** (#241): what Next games opens, in `web/src/NextGames.tsx`. A modal dialog over the cabinet, at most 34rem wide. It hangs from the top of the window, between 0.75rem and 6rem down, so the games that arrive under its title don't move the title or Close, and it stops 0.75rem above the bottom, where it scrolls: pale seafoam, 2px navy, 1rem corners, fluid padding from 1rem to 1.75rem, no shadow. The lobby behind it is dimmed with flat navy at 72%. Its title is Rubik 700 at 1.625rem with a quiet Close at the row's end; a 600-weight status line under it says the outcome, with the loading dots while a read is out. Teams that could not be read sit on a card-mint panel (2px navy, 1rem corners) with why and one quiet Retry. Each date is headed as a cabinet section is (Rubik 650, 1.25rem, a 2px navy rule under it).
- **Game tile** (#241): one game on the sheet. Seafoam, 2px navy, 0.875rem corners. The kickoff comes first in Rubik 600 at 1.375rem, in a column as wide as the longest time, then the field in Rubik 600 and both Teams in the body face. At 18rem and below the kickoff goes above the field. It is a row to read, not a control: no hover, no base, no custard.
- **Problem panel:** same shell, max 40rem, Rubik 600 title, plain sentence, small tactile Retry. In the VIP Lobby the cabinet's screen is already the panel, so the problem sits on it with no shell of its own.
- **Notice:** pale seafoam fill, 2px navy outline, 1rem corners, Nunito Sans 600, max 34rem (37rem on the welcome, as wide as Sign in); used for sign-in outcomes on the welcome, and on the Minecraft page for a refused stop and the console limitation. Foundry's stage says why there is no link to open in plain text, and sets a refused change or the loss of admin access below a 1.5px navy rule.
- **Foundry stage.** The same shell spans the page, with more room inside on wide screens. It holds the tabletop scene, the state beside a 2.375rem round status mark, when it was checked, what it means, a quiet Check again and, below a 1.5px navy rule, the way in. For admins the checked time has seconds. A failed stop has its own state. For a confirmed Responding status, put the connected count, when known, just below the meaning. Use the same type as the host times that follow. Keep the permitted change before Check again. The question replaces Stop Foundry and repeats the count when known. Ask even at zero. The marks are drawn in the Cabinet glyph stroke family (32px grid, 2.5px navy strokes, round joins) on a round outline, not Minecraft's hexagonal block glyphs, which belong to its signature: a filled navy disc with a pale pulse line when responding (the only solid mark), a stop square when stopped, a bare turning arrow while starting or shutting down (still under reduced motion), a bang for a problem, and a question on a dashed outline of ten even dashes when unconfirmed. A stale state keeps its own mark, drawn open and still on the dashed outline. Until the first answer the house loading dots sit in the mark's place.

### Navigation
- **Identity:** the name in Rubik 700, no underline, top left on both surfaces; navy on the public welcome and seafoam-light on the VIP Lobby's navy header. A signed-in Member reads "The VIP Lobby" in the header of The VIP Lobby, each Cabinet page, Lobby Admin and Your devices, linking directly to `/vip`; a Visitor reads "The Lobby" there once the page knows nobody is signed in, linking directly to `/lobby`. The welcome at `/lobby` links its identity to `/lobby`. Privacy, the not-found page, the shared wish list and Family devices show everyone "The Lobby" and link to `/`, where the server redirects by Sign-in session cookie (#333, #332, ADR 0024).
- **Links:** inherit navy, underlined with a 0.09em line offset 0.22em that thickens to 0.14em on hover. On the navy ground, focus rings turn custard. Footer links are custard 700. Header links are pale seafoam.
- **Lobby header and footer** sit on the same navy field as the title and surround the pale cabinet. The header places the identity on the left. Next come Pause lights, Manage Lobby, Your devices and Sign out, in keyboard order. Only this header shows Manage Lobby, once the access check confirms `lobby-admin`. Use the same pale underlined link as Your devices. Both links wrap with Sign out beneath the identity on narrow screens. At 22rem or less Pause lights starts a row of its own. Under reduced motion omit Pause lights. The footer is at least 5rem tall and holds a single custard Privacy link at the right.
- **Every header on a phone** (#468, 2027-01-01). At 48rem and below, the identity and the account controls wrap, and the header has tight padding and no minimum height. Nothing separates the identity's row from the next, and wrapped account controls are 0.25rem apart. The identity is the one link home, so Back to Cabinets isn't shown. Sign out is underlined text in the header's text colour. It stays a button in a form, with the same name. A focus ring on a header link or button sits 1px from it there, not 3px, so the whole ring fits the 4px above the first row, and it shows over the control beside it. Pause lights keeps its button face, because it stops the lights (WCAG 2.2.2). Its corners are 12px there, so larger text doesn't round the 44px button into a pill.
- **Header heights.** Set touch heights in a header in px, never rem. Each link and button is at least 44px by 44px. Its words grow with the browser's text size, and its row only when the words need more. Measured with its border, a header is at most this tall:

  | Header | 320 × 640, 16px text | 390 × 844, 16px text | 320 × 640, 32px text | 390 × 844, 32px text |
  |---|---|---|---|---|
  | Every page but The VIP Lobby, the Landing page and the signed-out page | 100px | 60px | 256px | 211px |
  | The VIP Lobby with every grant and the lights playing | 212px | 112px | 288px | 253px |

  The 32px limits are shares of the screen's height, 40% and 25% for most pages and 45% and 30% for The VIP Lobby. The VIP Lobby's 16px limits are its heights before #468. `lobby-verify guards` checks them all.

### Loading status
Three navy dots (0.55rem) that pulse and rise 3px in sequence beside a Nunito Sans 600 sentence; the area reserves 11rem so the page does not jump when Cabinets arrive. The VIP launch screen shows them under the Cabinet's name once a page takes more than 0.9s.

### The Ground and the Host (signature)
The welcome footer stands on a navy ground wave that runs edge to edge into a navy bar holding the public link and Privacy. The robot host (coral body, navy outlines, custard cheeks and chest light, limb-coloured arms, smiling seafoam eyes) stands on that ground and waves once, 0.5s after arrival, over 1.6s. In The VIP Lobby it stands on the cabinet beside the marquee. A pale seafoam edge of 1 to 1.5px follows the outline, including the neck, legs and antenna stem. The visor stays navy with pale eyes. Omit the ground shadow. It hops 6% of its height and waves on the first pick after 12 seconds without one. Pressing Open makes it jump 10%. Reduced motion keeps the robot still on both pages. On each Cabinet interior it stands at 6rem on the shared terrace's landing, or 4.75rem on phones. It is always decorative and hidden from assistive technology.

### The living cabinet (VIP Lobby)
Attract Mode, chosen by Craig on 2026-11-11, brings the Arcade Cabinet to life in the same flat materials. Every motion but one answers the Member (the Cabinets arriving, a pick, a press) and settles within 2.5 seconds. The marquee's idle chase goes on while nobody acts, so the header carries Pause lights, the way to stop it that WCAG 2.2.2 asks for (technique G186). Craig asked for the idle chase back on 2026-12-23 and said yes to the control on 2026-12-25 (#334). The Open links stay ordinary links: nothing delays or replaces a navigation. Under prefers-reduced-motion nothing animates: the selector still marks the picked tile without travelling, and Open simply navigates.
- **Marquee:** 36 bulbs ring the title, 16 a row and 2 a side, numbered clockwise. Unlit bulbs are 2px seafoam rings; lit bulbs are custard discs, and every other one is lit at rest. While the Cabinets are on screen and nobody acts, a three-phase chase runs clockwise at 480ms a step: 12 bulbs are lit at a time, each lights every 1.44s, and a lap of the sign takes 17.3s. A pick races the same chase at 105ms a step for 1.3s, and the Cabinets' arrival races it for 2.4s; pressing Open flashes every bulb twice, 340ms a flash. Then the idle chase resumes. In forced colours a lit bulb is a disc in the text colour.
- **Lights at rest:** no bulb moves while the Member has the lights paused, under reduced motion, or while the Cabinets aren't on screen (access being checked, or a check that failed). The idle chase also rests while the marquee is out of view, and behind the Next games sheet, which covers Pause lights.
- **Pause lights:** a quiet button in the header, labelled with what it will do, Pause lights or Play lights. Paused outranks everything the marquee does, a pick, the arrival and Open included; the rest of the cabinet still answers. The device remembers the choice.
- **Selector:** four navy corners close around the picked tile. A pick is a pointer hover, keyboard focus or an arrow key; touch never picks by hovering. Hover picks only while the pointer leads: focus that no pointer press caused (a key, assistive technology) puts the keyboard in charge, and a page scrolled under a resting pointer then never takes the cursor from the focused tile, until the pointer really moves or scrolls. Each corner glides in 480ms on an easing sampled for its own move, so it settles at most 4px past the tile however far it travels, even when a move cuts into the last one; the corners on the side it travels toward lead by up to 50ms. It appears by closing in from 14px further out, and lets go outward as it fades once the pointer leaves the cabinet and no tile has focus. When an access re-check adds or removes a Cabinet, it follows the picked tile to its new place, or lets go if the tile is gone. While the script runs, only the picked tile fills with leaf mid (without it, hover and focus do), and the selector is the focus cursor: the picked, focused tile's own ring steps aside, and it returns without script or in forced colours.
- **Arrow keys:** left and right move along the row and stop at its ends; up and down move to the next row that way, even one holding a single tile, and to its tile that shares the column, else the nearest. An arrow with nothing that way scrolls as usual. Tab order is unchanged.
- **Glyph moves** play once on each pick: the calendar's page flips over its binding to the next one (520ms) and its days settle one by one after it (about 760ms in all); the block squats, hops while turning around and lands squashed (720ms); the F lifts and stamps (560ms). The gift’s lid hops up and settles back on the box (600ms). A move already running finishes first.
- **Control deck:** a navy ball-top joystick on a pale washer leans up to 22° toward each move (a first pick leans from the middle of the cabinet) and springs back (620ms, about 13% overshoot). Two buttons with navy housings and pale caps are drawn, not pressable; the first sinks 3.5px and lights custard when Open is pressed. When the deck and the host fall below the first view, the selector, glyph, marquee, Open and launch screen still answer each pick and press.
- **Press and launch:** pressing Open (pointer down with a mouse or pen, Enter, or a touch tap) flashes the marquee, presses the deck's button and makes the host jump, while the Open control sinks onto its base. 90ms after the click, a navy edge and a field, each clipped to the tile's rounded box, open out until they pass the screen's edges (560ms, expo ease-out), so the growing shape keeps the tile's 2px outline and 14px corners on every frame; the field starts in the tile's own fill and settles to seafoam. The Cabinet's glyph and name each grow out of the tile's own (glyph beside name on phones, as in the tile) and stay readable throughout. The browser follows the link at once: the cabinet's drawing waits for the next frame, after the navigation has started, and the launch screen only decorates the wait. The screen takes the pointer and the focus, which assistive technology reads as "Opening" and the Cabinet's name; its drawing is hidden from assistive technology, and the lobby underneath goes inert, so neither the pointer nor the keyboard reaches what it hides. A second Open only changes which Cabinet it names. Escape, a back/forward restore, the opened Cabinet disappearing (an access re-check), or 8 seconds without a navigation hand the lobby back, with focus where it was, scrolled into view. A click that opens a new tab or window skips it.
- **Arrival:** when the Member's Cabinets arrive, the tiles rise into place in reading order (420ms, 45ms apart), fully drawn from the first frame, and the marquee races.
- **Motion tokens:** `--glide-tl`, `--glide-tr`, `--glide-bl` and `--glide-br` are the selector corners' easings, each sampled by the script for its own corner's move; `--spring-loose` is the joystick's sampled spring (about 13% overshoot). Both fall back to cubic-bezier curves where `linear()` is not supported. The marquee's `--step` is 105ms, and its `--idle-step`, 480ms, takes that place in the idle chase. The cabinet's other transitions use the house expo ease-out; the glyph and host moves carry their own keyframed curves, and the marquee steps from bulb to bulb.

The behaviour lives in `web/src/useCabinet.ts`, the drawing in `web/src/CabinetArt.tsx`, and the arrow-key geometry, bulb numbering, what the lights do and the selector's glide in `web/src/cabinet.ts` (tested in `cabinet.test.ts`). The cabinet's event handlers only take notes; its drawing waits for the next animation frame. Each state change is set on the part it affects (the marquee, the deck), so it restyles only that part. There are no new dependencies or rendering loops.

### The block motif (shared Cabinet world)
The Cabinet pages share an original isometric drawing family, number tiles and stepped ground. Keep the mint palette, navy outlines, clear task order and tactile controls consistent. Each miniature stays decorative; words and live controls carry the information.

#### Minecraft
The server miniature on the Minecraft page, drawn from scratch in the Lobby's palette and stroke family. It nods to blocks without borrowing anything of Minecraft's: no logo, textures, grass or dirt colours, block art or pixel fonts.
- **The board:** one navy-framed panel (2.5px navy, 1.25rem corners, a soft drop shadow) whose navy shows through 2px gaps between the world columns, and between rows of them, as their rules. When there are several worlds and none is confirmed, a strip of card under the top bar holds the board's one Check status again. Its top bar holds the device tabs.
- **World columns.** Give each World a mint column with its own drawing and Rubik 760 name. Let the name wrap or drop below the plot. At 40rem to 56rem the plot sits beside both name and state. At phone widths the plot measures at most 4.75rem or 24vw, whichever is smaller. Use the State lettering beside the glyph. A ready World with an address for the chosen edition leads with Copy address. Put the quiet Stop after sharing. Keep its question in place, with Keep playing first and the World named on the confirmation. Name failed starts in the lead and tab title. Show the approximate shutdown time before accepting a stop. Let slow-start advice replace the ordinary wait message. Keep the one-server fallback.
- **Pocket Worlds:** chosen by Craig on 2026-11-12 to bring the page to life and make each world its own. At the head of each column stands the world's plot, a small isometric place on a slab six grid steps square, drawn in the house materials with 3.25-unit navy outlines on a 112 by 118 view: 6.5 to 8.5rem wide in side-by-side columns and 5.75rem when the columns stack. Survival is the Camp (a pine, a tent and a fire on the darkest ground), Creative the Build Site (an arch going up on a drafting sheet, with a site lamp) and Adventure the Gatehouse (a tower with a portcullis, a pole and a pennant, at the end of a dotted trail). A world the page has no drawing for gets the server block on a plot of its own, told apart by its initial on the block's top and a flag whose shape, pole and drive slots come from its id; the one unnamed server of a backend that lists no worlds gets the plain block.
- **A plot is a picture of the state the words show.** Each state has its own still drawing: packed up and unlit when stopped, at work while starting, lit and open when ready, packing up while stopping, a start that didn't take when failed, the stopped picture behind a pale striped barrier for maintenance, and a dashed, drained outline of itself when the state is unconfirmed. Each plot has exactly one custard light (the camp's flame, the site lamp, the lit doorway, the block's lamp), drawn only while the world is ready, never from a last known state. Inside the art, dashes mean unconfirmed and nothing else; a trail is dots.
- **Plot moves:** one-shots between those pictures, each answering something that happened: Start pressed (the plot strikes up as the label turns to Starting), the world turning ready (the one big moment, about 2 to 2.5 seconds, as the host waves), a stop beginning and ending, a failed start, and the ready world's address reaching the clipboard (its light flares once). While a world is on its way up or down, each status answer the page shows gets one small beat of 420ms or less, so the only thing that moves on a plot during a start is the page hearing back: no plot move loops, and nothing suggests measured progress. A newer state cuts any move still running. Moves are skipped off screen, in a hidden tab and under reduced motion, where the plot simply shows its new picture. When the worlds arrive the plots rise 0.5rem into place in the board's order (420ms, 60ms apart), fully drawn in their true state; no control moves.
- **Status glyphs:** a 2.375rem glyph beside the state, saying it again in shape. Most sit on a block silhouette: filled navy with a pale tick when ready, a resting moon when stopped, a bang for a start that failed, a small striped barrier for maintenance, a question on a dashed outline when unconfirmed. While busy it is a bare arrow that turns once as it arrives and then rests, and is still under reduced motion: nothing on the board loops while a world takes minutes to start. One mark turns into the next over about a quarter of a second: the block's outline unwinds as the arrow takes over, and the tick draws itself on. The state's words sit beside it, and under it below 18rem or wherever their longest word can't sit beside it.
- **Device tabs:** a radio group drawn as tabs (radios with `aria-checked`; the arrow keys, Home and End move the choice), with each device's help a plain region below. Ask “Where do you play Minecraft?” above the choices. Reserve the space for the initial Default label on Java so choosing a device leaves the bar still. In the board's navy bar, each tab carries its device glyph (1.75rem), its label and a hint saying where it plays, in pale seafoam lettering. The selected tab is marked by a 4px seafoam underline under its words and a bolder label; the underline is one marker for the whole bar, which travels to a new choice (see Board moves). Focus rings are pale seafoam. When the board is narrower than 40rem the tabs share the bar evenly, each glyph over its name and hint. Where the bar has 15rem or less, too little for three tabs to hold the longest word, they stack, each glyph beside its name and hint, and at 6.5rem or less each glyph goes back over its words; a word too wide for its tab breaks; the marker doesn't travel there, and the chosen tab draws its own 4px underline, a border so that forced colours keep it.
- **Connection values.** Use Rubik 600 at 1.375rem for the chosen edition’s address and port. Wrap after dots and colons, allowing a long segment to break. On a ready World give Copy address the full column width, 3.375rem minimum height and the custard face. Keep Copy port quiet. For advance setup use 1.125rem values and a compact quiet Copy beside them, wrapping below when necessary. Give the ready shortcut in the lead a 2.75rem minimum height. When the selected edition has no address, name the other edition if available. Explain the console limit above the controls and link to Console help.
- **Joining and sharing.** Give the next in-game step by the ready address and the reminder by the Bedrock port. Link to the instructions before the leaderboard. Offer a return link to each ready World with usable details. Include the account and edition checks under Before you join. A ready World with at least one connection offers a message with a heading before the optional address checkbox. If copying fails, one selection at a time owns the feedback. A later selection clears the earlier notice.
- **Family goals.** Use the World name as the heading. At 18rem and below put the score beside the bar beneath the name. The count identifies the stop that supplied it. A focused retry returns to the goal heading when progress recovers.
- **Board moves:** added on 2026-11-13, when Craig asked for the page to be animated. The plots show what happened to a world; the board carries the eye through what that did around them, on the plots' own terms: every move answers a press or a status answer, none of them loops or plays on arrival, and a newer change takes over from one still under way. Words and controls change at once, so the page never shows an older state than it knows; only the space they stand in moves.
  - **Rows settle.** When a world's state, a Stop question, a notice or the device changes what a row holds, the row glides to its new height instead of jumping (360ms on the house expo ease-out, which covers four fifths of the way in its first 80ms). It opens over what has just arrived, uncovering it from the top, fully drawn, or closes over what has gone, and the board's frame and everything under it follow. Side by side it is the board's own rows that move, so the worlds' rows stay lined up; stacked, each world's rows move on their own and the worlds under it ride with them. With the board off screen it simply changes. The lead above the board and the steps under it settle the same way. While a row settles it is cut 0.75rem outside its edge, so a focus ring or a control's shadow stays whole, and everything in it stays packed at its head. A window that changes width cuts a settle, since the rows are then laid out afresh; a re-render that changes nothing under a settling row leaves it alone. This is the one move that lays the page out again as it runs, so it stays short and only ever answers something.
  - **The marker travels.** On a new device choice the marker's leading edge leaves first and the other follows 35ms later (280ms each), so it stretches toward the chosen tab and gathers under it, on the same pixels as a tab's own underline. When the bar itself changes shape the marker is simply moved.
  - **Custard rises.** A custard control that becomes the thing to press while the page is open (Copy address as its world turns ready, Start when no ready address is available and the device is not a console) sits pressed flat on the card until its row has all but settled (220ms), then springs up onto its coral base (380ms, the plots' spring). The depth that means "press me" arrives as a move; a press cuts it.
  - **Copied.** Reserve a line beneath the values. Slide feedback into it over 240ms. Let a success message fade over its last 260ms. Keep manual-copy guidance while that value is selected.
  - Under prefers-reduced-motion none of this plays: the board simply changes.
- **Step tiles:** step numbers on 1.625rem navy tiles with 0.4rem corners and pale seafoam numerals.
- **Shared terrace:** the footer's ground is navy steps in whole 1.5rem block heights instead of the welcome's wave, with only exposed top corners rounded. The landing under the board is the highest step, and the host stands on it, waving once each time a world turns ready while the page is open (never on arrival, never looping). A navy bar below holds Privacy in custard.

#### Minecraft Admin
- **Worlds and Admin.** On the Minecraft page, Members with both grants get two tabs beside the title. Keep the pair together on a second line when needed. Use a navy outline, pale seafoam for the resting face and navy with underlined pale lettering for the selected tab. The two views share the compact phone header. Keep the custard selection and sticky phone picker for sections inside Admin. Players without admin access keep the original board and header.
- **Mod grid:** chosen by Craig on 2026-11-13 so the page keeps up as mods are added. One card shell (card mint, 2px navy, 1rem corners) holds a row per mod, A to Z by name, and a column per world in the backend's order, so a mod several worlds share is listed once and its settings compare across worlds at a glance. The mod column (15 to 28rem) carries the plain name (Rubik 650, 1.25rem), a common version in small tabular figures and the description. Where the backend supplies a trusted address, a quieter **Mod page** link opens it in a new tab. Use the new-tab glyph, a 2.75rem touch target and an accessible name that includes the mod and the new tab. Keep a common version with the last word of the name when space allows. Let the source link take another line if needed. **Compare versions** lists differing versions by World. Stack each version under its World when the column is narrow. Each world column (9.25 to 11.5rem, kept at 9.25rem until the mod column has its 28rem, so a narrow window's room goes to the words first) is headed by its name (Rubik 650, 1.0625rem, the size of the "Mod" label beside it, so a column label never outranks a mod's name) and how many of its mods are on; a long world name balances over two lines at most, with the whole name as its title. A world that doesn't offer a mod shows a quiet navy dash in its cell (1rem by 2px). The card is only as wide as its columns, so on a wide window the switches sit beside the words they belong to and the card stops short of the page's right edge. The header row stays in view while the list scrolls, and draws the card's rounded top edge itself so it still reads as the top of the card once the card's own top has scrolled away. Rows are divided by 1.5px navy rules and wash pale seafoam on hover. Where the window has no room for a column per world the grid stacks: under 48rem with one or two worlds, 49rem with three, 60rem with four, 70rem with five (`stackUnder` in `mods.ts` works it out from the columns' minimums plus room for a classic scrollbar, and the page marks the grid `data-stacked`). Stacked, the card is 36rem wide at most, each row is the mod over a line per world that offers it (name left, switch right), and the worlds that don't offer it share one small last line ("Not offered in Creative or Skyblock Summer Camp") in place of a line each; their cells stay for assistive technology, hidden from the eye, and the shared line is hidden from assistive technology, so both get it once. An absent cell names its world in hidden words at every width ("Not offered in Creative"), and the stacked header keeps its "Mod" label for assistive technology only, so every column still has a header. A summary longer than two lines is cut to two with a **More** control under it (a real button in the look of a link, 2.75rem target, named for the mod, its open state said by `aria-expanded`); a small drawn chevron after the word turns over when it is open (no motion under reduced motion), and there is no Less. When a row has both a shortened summary and different versions, one **Details and versions** button opens both. A row's header is named by the mod's name alone, though it holds the version, the summary and the disclosure. The summary is measured when its box changes size, not on every render, and shows whole until measured. The header becomes a compact strip of each world's name (0.9375rem) and count. The table is built from divs so rows can share the card's columns: it carries the table, row, column header, row header and cell roles, with the header row and the mod rows each in a row group that makes no box of its own.
- **Enabled mods.** Use the World name and count as one target. With mods on, underline the count and show a chevron. Open links to the enabled switches in that World. Use the available screen height before scrolling the list. Keep **Compare with** in reach while it scrolls. Group differences before shared mods. Distinguish a switch that is off from a mod that the other World does not offer. The links use the same order as the grid and work independently of search. Show the list inline if the browser lacks popovers. In the stacked grid with the compact picker, keep the count row under the picker while the two leave at least 20rem and 60% of the viewport height for rows. Use the rendered heights and keep keyboard focus visible.
- **Find a mod:** from six mods, a search (2px navy, 0.75rem corners, pale seafoam field) matching every word typed against the name and what it does, and on a row of its own under it a count line ("10 mods", or "3 of 10 mods match your search"), so typing a search never moves the grid. There is no filter by setting: Craig had Show (All, On, Off) removed on 2026-11-14. Keep the native search clear affordance. Use navy for its mark and FieldText in forced colors where supported. When nothing matches, one cell across every column says so with a quiet "Show every mod", which hands focus to the search.
- **Switch:** a 3.25rem by 1.875rem track with a 2px navy outline and a navy knob; on, the track fills navy and the knob turns pale and moves right. The word On or Off sits beside it in Rubik 600. While its change is on its way, "Switching…" hangs under it (0.8125rem, weight 600) in the row's own padding, so no row changes height. A switch whose setting differs from the one the page first showed for it says "Changed this visit" in the same place, until it is switched back or the page is reloaded. Stacked, that line sits under the switch at the right edge, takes room only while it has something to say, and has no width of its own, so a long world name beside the switch doesn't wrap to make room for it. The page doesn't name a mod's default (Craig, 2026-11-13). Navy only, never custard. Its focus ring is 3px navy, 3px out. The knob's 120ms slide stops under reduced motion. While a switch is on its way none takes a press and the pointer is the wait cursor; the others dim to 70%, where navy on the card still reads at 4.5:1. A waiting switch names the pending change in its accessible description. Trying it shows that message in the outcome note. It asks the admin to try again when the first change finishes.
- **Outcome:** what the last switch did sits under the grid on a pale seafoam note with a 2px navy outline and 1rem corners, as wide as its words (44rem at most), held at the foot of the view while a long list scrolls, so it never pushes the rows and is in sight wherever the switch was. It is in the page's flow, so at the end of the list it rests below the last row instead of over it. After a successful switch, show “Worlds start and stop on the Worlds tab.” with a link to `/minecraft` only when the Member has Minecraft access. Otherwise say “Someone with Minecraft access can start or stop the world.” The hidden status line says the same sentence. It goes at the next switch, when the search changes, or at its Dismiss control: a drawn navy cross (the glyph stroke, 2.75rem square target, limb wash on hover) that hands focus back to the switch the note was about. Under 48rem its words drop to 0.9375rem and sit closer to Dismiss, so it keeps to three or four lines. Keep keyboard focus clear of the note and the header row. When a new note overlaps a focused control, scroll just enough to reveal that control.
- **Sections.** Show one panel at a time for Mods, Goals, Players, Operators and Backups. Keep all five mounted. Give each heading a distinct navy glyph with a small coral accent. On phones a compact **Sections** button shows the current section. Show **See all 5** when it fits. Keep the label and current section at every width. Keep it visible while scrolling and leave room for it above headings and focused controls. Wider windows and browsers without popovers use a tab row that can wrap. On tall desktop windows, hold the row above the world headings. Mark the selected tab with a navy outline and custard fill. Scrolling never changes the selection. Draw each popover with a navy outline and no shadow. On phones the header is every page's (see [Navigation](#navigation)). Picker links focus the heading. Arrow keys, Home and End move focus along the tabs. Enter or Space selects. Keyboard users can return with **Back to sections**. Make **Skip to Mods** the first keyboard stop. When **Find a mod** is present, keep its shortcut visible at enlarged text sizes. Alt+/ (Option+/ on a Mac) focuses the search. Leave typing and text composition alone. Put **Skip to Goals** before the grid and show it on keyboard focus. Keep a gap below the desktop row after a jump. With enlarged phone text, shorten the page introduction and narrow the side padding within Mods. Align wrapped version disclosures to the left.
- **Failed reads.** Show one **Retry failed sections** action below the section links when multiple reads fail. Name affected sections, show the list name on each individual retry and link both world discovery messages to the shared action. Report what loaded and what still needs attention. If the focused shared action goes away, focus the result.
- **Reading width.** Let the header controls, Mods card and section links follow the grid at 28rem plus 11.5rem per World and 4px for borders. Use 36rem for stacked rows. Other cards and the retry notice keep the same width as Mods loads and recovers. Use up to 44rem on desktop and 36rem at 48rem and below. Keep the recovery focus ring inside the notice, below the navigation.
- **Goals.** Show one summary per World and one open editor. Use the saved audience’s own label in the summary. Keep the activity, target and Boise date legible in a single column on phones. Show Ledger’s next setting beside Blocks placed. Check edited numbers and dates on leaving the field. Echo the last day in words. An untouched form has a second Close beside the main action. Keep draft notices visible when an editor closes and name each invalid field. Give errors the shared problem mark. Use normal weight for reminders and match the available action. When a newer revision arrives, show the complete saved goal beside the notice. Group kept edits and updates under separate headings. After Keep, repeat the resulting audience by Save or Start until the next edit. Give the progress reset in the replacement question extra weight. A Clear question names what Members lose, including a visible leaderboard. Hide progress preservation guidance during this question. Give Target errors a full row and show a ring when validation focuses an audience option. Use the shared confirmation below the header links for signing out with a draft. Offer **Stay signed in** first and **Yes, sign out** second. If signing out is slow, show guidance below the question. Keep the browser warning for other ways to leave.
- **Players, Operators, Backups:** three panels sharing the grid’s shell (card mint, 2px navy, 1rem corners, 1.5rem padding, the shared width), each with a 1.625rem section title and a body-weight line under it; the grid has the same title and line ("Mods"). Rows are a name in the display face with its edition or size as a small tag, divided by 1.5px navy rules, with a quiet button at the row's end. Remove, Remove operator and Review restore ask in place of their button before acting, the quiet safe answer first and the Ink answer after it, an operator's Remove included ("Remove NAME as an operator in WORLD?"), and the question says what else happens: a player who is an operator stops being one ("Remove NAME? NAME will also lose operator status in Survival and Creative."), and a restore only works while the world is stopped, replaces it, and starts it by itself (up to an hour). Under 45rem each row's button keeps to the right edge, beside the name or under it when the name's longest word and the button don't both fit, and a question takes the whole row. Players ends with a form: Java or Bedrock as native radios, the search's field for the name, and Add player as the card's one custard control; a refused name is said under the field in bold, with the field drawn heavier, as Let's Plan Soccer's field errors are, never in a second colour. Give the correction the full form width and the Goals problem icon. Hide the format hint if it would repeat the correction. Keep the operator button unavailable until a player is chosen. Explain the choice beside the button. After a confirmed addition, offer that player for other Worlds with a separate named button for each. Operators and Backups divide their worlds with 2px navy rules under a 1.25rem world name, and each world in Operators has its own status line. Link to the Worlds tab in the same window, and only for Members with Minecraft access. Tell other admins whom to ask if the World needs to stop. Explain the eligibility check and separate confirmation above the lists. Use a text button with a chevron for Show backups and Hide backups. List five backups at a time, with a quiet "Show 5 more" or the number left. Set **Newest** beside the first backup’s size. Allow a question only after a successful eligibility check. Limit supporting lines and receipt text to 52ch. Name the device’s local time once above the lists. The size sits below the timestamp. Break the date from the time when needed. Set the restore question in Rubik 700 above its notes. Leave 1.5rem before the next row. After acceptance, outline the selected row in navy. Keep the dated result in that row, or with the world when the row is hidden. Lead with **Waiting**, **Restored**, **Failed** or **Unconfirmed**. Use the shared problem icon for **Failed** and **Unconfirmed**. Keep goal drafts and backup dates visible with their questions or results where space permits. Start oversized questions below the sticky controls. While the restore is pending, keep Review restore unavailable across visits. Show its server-confirmed outcome and acceptance time separately from the backup time. A list that couldn't be read again stays, with one 400-weight line over it saying it may be out of date and a quiet Retry; the 600-weight "can't load" alert is for a list never read. What the last change did sits under the list as a status line; after about 3 seconds of waiting it says a running world can take up to half a minute. A control waiting on a request drops to 70% opacity, where navy on the card still reads at 4.5:1.
- **Nothing to list:** since 2026-12-11 (the-lobby #207) the mods never take the whole page once the admin's grant is known. Mods that can't be read, a server that lists no worlds, or worlds that offer no mods are said inside the Mods section, under its title and line, and Goals, Players, Operators and Backups follow as usual. Can't be read, or no worlds: the shared problem panel at the shared width, read in its turn instead of as an alert, with its title, what it means for the sections below, and a quiet Retry (no link home; the banner has it). No mods: one quiet line. A Retry that finds the same says so ("Checked just now. The server still lists no worlds.") under it and aloud, keeping focus on Retry; one that brings the mods moves focus to the Mods title and says "The mods are listed now." aloud. Sign-in, access and setup problems, and no answer at all before the grant is known, keep the whole-page panel with the tactile Retry; a Retry that brings another panel moves focus to that panel's title. Panels with a Retry don't also say "try again"; they keep the reassurance ("This doesn’t mean your access has changed.", "Nothing has been switched.").

#### Let's Plan Soccer
- **Pitch and calendar:** an original isometric pitch slab with goals and a standing calendar, drawn in mint faces with navy outlines. The calendar gains a navy check after a Team is chosen and loses it when the selection is empty. The check reflects Team selection, never successful calendar delivery. Its single 200ms stamp settles from scale 1.2 to 1 and is disabled under reduced motion.
- **Task tiles:** Find a team, Games in your download and Get your calendar carry 1.75rem navy tiles in their actual task order. Selected teams stays an ordinary heading. Instruction lists use the smaller 1.625rem tiles.

#### Foundry
- **Tabletop scene.** Draw an isometric game table with a folding game screen, a map, two pawns, a die and a standing lamp. `describe` uses the same reading for the copy and the scene. Only the table position, the presence of pieces on the map and the lamp state reach the drawing.
  - Bare, with no screen or map, while checking, unavailable or without a server.
  - Packed away, the screen folded flat, while stopped.
  - The screen half raised while starting or shutting down.
  - Set, the screen standing and the die out, while responding, with no game open, not answering or after a failed stop. Pawns are on the map only while responding.
  - The lamp is lit only while a fresh reading confirms that Foundry is responding or that no game is open. Its shade is the scene's only custard, and nothing is coral.
  - A stale state keeps its table and pieces with the lamp off. The scene never claims that a game is open, and is the same for every Member and campaign.
- **Scene moves.** Each change plays once and eases out. The first answer settles the scene (440ms), a changed table raises or folds the screen on its hinges (520ms), and the lamp brightens as it comes on (280ms) and goes off at once. A check that changes nothing moves nothing. Reduced motion, a hidden tab and an off-screen scene skip them. Words and controls never wait.
- **Check, then join.** Keep the Check availability and Join in Foundry headings for screen readers. Hide both headings and their number tiles from sight. The three joining steps are an ordered list of pale seafoam tiles (2px navy outline, 1rem corners), each with a 2rem navy numeral and no number tile. If a check fails, keep the join link the player already received.
- **Admin access on Foundry.** Members with `foundry-admin` start or stop in the stage. Keep the same Foundry title, lead, scene, Join in Foundry and group recap (#440, #349). The quiet Stop Foundry and Check again share a row where they fit. Questions and refusals keep a full row. The [Foundry brief](surfaces/route-foundry.md) records the words and focus rules.
- **Party strip (#463):** sits directly after the joining tiles and their notes and directly before **Previously on…** when the group has a campaign with a non-empty export, and renders nothing when absent or unread. The heading **Your party** (Rubik 700, 1.625rem, no number tile) sits above one quiet semibold line (`As of Sat, Dec 26`, in the reader's time zone) and an auto-filling grid (`minmax(min(100%, 17rem), 1fr)`, 0.875rem gap) of flat card-mint tiles (2px navy outline, 1rem corners, 1rem padding, no shadow, no custard, no coral). Each member tile pairs a 4.5rem square portrait frame (2px navy outline, 0.625rem corners, pale seafoam ground) with a Rubik 700 name (1.1875rem) and optional Nunito Sans 600 summary (0.9375rem). Companions sit inside their owner's tile under a 1.5px navy rule, each with a 2.25rem square frame (0.4rem corners) and Rubik 600 name (0.9375rem). When a character has no portrait or a portrait fails to load, the frame draws a flat Local Co-op bust silhouette SVG (limb ground, leaf-soft cloak, seafoam-light head, 2.25-unit navy strokes with round caps and joins, decorative and aria-hidden). Under 18rem (320px at 32px text), tile side padding narrows to 0.5rem, the member frame drops to 3.5rem above the name, and companion frames drop to 1.75rem so an 80-character name wraps without horizontal scroll.

#### Wish Lists

- **The presents.** A small isometric table holds the same wrapped presents for everyone. Give one a hanging tag. Draw mint and leaf faces, navy outlines and a navy footprint at 22% alpha. Only the ribbons and bows take custard. Use 17rem beside the title, 6rem on phones and a new line under 18rem.
- **The tag.** Cut both corners at the title end of each active wish. A navy ring outlines a panel-coloured hole in a mint band at the cut end. Round the far corners to 1rem. Repeat the cut edge on picker names. Use State lettering for the list name and 1.375rem Rubik 700 for the wish. Empty lists get a blank tag on a string.
- **Shopping.** Set **Purchased** in a filled stamp with a double navy ring at −4°. Hang the hold time or count from a short string in a dashed outline. Show neither to the recipient.
- **Movement.** The three presents land in 580ms when the list first opens and hop for 420ms when the editor adds a wish. Only a shopper’s own successful action stamps the last unit in 200ms or swings in a hold in 300ms. Use one short ease-out. Skip it under reduced motion, in a hidden tab or off screen. Keep rows still on arrival and everything still at rest.

#### Lobby Admin
- **Members and Invite:** added on 2026-11-15, when Craig asked for a page to manage The Lobby's Members and their grants. At `/lobby/admin`, for the `lobby-admin` grant, two cards in Minecraft Admin's shell (card mint, 2px navy, 1rem corners, at most 48rem wide) under the page title and a lead, with the Minecraft pages' header. Members has a row per Member, the Owner first and then A to Z, divided by 1.5px navy rules: the address in the display face (a navy "You" pill on the Owner's own row), a small line saying when they were added and when they were last here on how many devices, and their grants as native checkboxes (navy accent, 2.75rem tall rows) in two groups, Cabinets and Admin access, each named in the display face. Sign out everywhere and Remove are quiet buttons beside the address, and each asks in place, one question to a row at a time, the quiet safe answer first and the Ink answer after it; the Cabinets, any question an action asks, and the row's own status line run across the row's full width under it, in that order on screen and in the markup. Changed on 2026-12-11 (#206): Lobby Admin has no box; a row whose Member holds it says so in a small line naming the Owner command. Each change is said on the status line inside its row, which takes focus after a sign-out or an allowlist add; the line under the list speaks only after a Remove, which takes focus there. Where a row is narrow the section's name sits over its boxes two to a line; from 36rem of row the name sits in an 8.5rem column to their left, which holds "Admin access" on one line (7rem until 2026-12-31, #355), and the boxes wrap at their own widths. Under 40rem the row is one column: who, its buttons, then the rest. From 75rem Members take the wide column and Invite, Foundry recap and Site a 24rem one beside it; narrower, the cards stack, at most 48rem wide, and a link at the top of Members goes to Invite a Member, 2.75rem tall. Changed on 2026-12-31 (#355): from 75rem the link is out of sight until the keyboard reaches it and then shows in the card's corner beside the title, out of the flow; from 40rem a row that asks a question keeps the room of its two buttons so the boxes under them stay put (until 2027-01-02, #511); a row's empty outcome line takes no room, and a problem line wraps inside its row at any text size. A problem line under a field starts with Foundry's problem mark, drawn so assistive technology reads only its words. Changed on 2027-01-02 (#511): a row loads closed, as the address, the small line under it, a line naming what the Member can open, and its notes. Change access, Minecraft Admin's disclosure with its chevron, stands beside the address from 40rem and under those lines when narrower. It opens the grants, then the invite, then Sign out everywhere and Remove, left-aligned under them at every width. While the row asks, the question takes those two buttons' place. A row that asks or says something is open, and stays open until Change access closes it. A row being removed has no Change access, and Remove stays in sight. Changed on 2027-01-02 (#512): in the invite and in an open row, Let’s Plan Soccer's box takes a line of its section to itself at every width, with a small note under it saying what the grant adds. The note lines up with the box's name, or with the box where the boxes stand one to a line.
- **Foundry recap:** added on 2026-12-25 (#402), between Invite and Site in the Site card's shell. Its form is the invite's: Group name in the 2px navy field, a native checkbox per Member (at least 2.75rem tall, the box beside the address's first line, a small note under an address that can't open Foundry), Writer and Campaign (None first, #463) in the Minecraft cards' select at the card's full width, where a long entry is cut short, a line saying whether a card is published, and Save group, quiet. A save that takes a published card down or deletes a draft asks in that button's place, the quiet safe answer first and the Ink answer after it, and its outcome takes focus there. The writer's row says so in the small line that Lobby Admin's holder has, and their Foundry tick asks in the row's question slot while a card is published.
- **One custard thing:** Add Member, in the Invite card under the address field (the search's 2px navy field) and the same access boxes. An add shows the invite line to send on a notice (pale seafoam, 2px navy, 1rem corners, 34rem at most) and a quiet Copy invite. While a change is on its way every control waits: Add Member stays sunk at full strength, quiet buttons and checkboxes take the progress cursor.
- **Entry:** Manage Lobby links straight to `/lobby/admin`. Back to Cabinets returns to The VIP Lobby at `/vip`. On a phone the header's name does.

The shared terrace and host are implemented once in `web/src/ToolChrome.tsx`. Cabinet-specific details live in `web/src/ToolWorlds.css`; base materials and Minecraft's layout remain in `web/src/styles.css`. Minecraft's plots are drawn in `web/src/minecraft/plots/` on the grid in `iso.ts`, mounted and moved by `web/src/minecraft/plots/View.tsx`, styled in `web/src/minecraft/plots.css`, and what each state shows and which change gets a move is decided in `web/src/minecraft/plot.ts` (tested in `plot.test.ts`). The board's own moves are made in `web/src/minecraft/BoardMotion.tsx` (the device marker in `Join.tsx`), by the rules in `web/src/minecraft/motion.ts` (tested in `motion.test.ts`). Foundry's scene is drawn in `web/src/foundry/art.tsx`, and which scene each state shows and which change gets a move is decided in `web/src/foundry/logic.ts` (tested in `logic.test.ts`). Apart from the plots' one-shots and the scene's moves, Soccer's stamp is the only decorative movement; Minecraft's board moves carry changes of state and layout, and decorate nothing. There are no new dependencies or rendering loops.

## Do's and Don'ts

### Do:
- **Do** draw every line, letter, outline and glyph in navy; flip to seafoam-light text and custard links and focus rings on the navy ground.
- **Do** make the primary action the custard tactile control with its coral base, and keep one per view at hero size.
- **Do** separate cards and panels with 2px navy outlines on 1rem corners (0.875rem for the VIP Lobby's Cabinet tiles), and page regions with 1.5px navy rules.
- **Do** draw Cabinet glyphs on a 32px grid with a 2.5px navy stroke and round joins. Keep the same glyph for every Member.
- **Do** keep sun, foliage and ground wave on the public welcome. Give Cabinet interiors their shared block world and task-specific miniature. Keep every illustration and the robot decorative and aria-hidden.
- **Do** emphasize Copy address on ready Worlds with details for the chosen edition. Use custard for Start only when no ready World has an address for that edition. Keep Start quiet on Console help. Stop always stays quiet.
- **Do** honour reduced motion: every animation and transition is switched off under prefers-reduced-motion.
- **Do** keep the VIP cabinet's motion answering the Member (the Cabinets arriving, a pick, a press) and settling within a few seconds; only the marquee's slow chase goes on at rest, and Pause lights stops it.
- **Do** keep Minecraft's board answering what happened (a press, a status answer): words and controls change at once and the rows follow. On arrival only the plots move, and while a world is only waiting only its busy arrow and its plot's beats do.

### Don't:
- **Don't** give cards, panels, notices or the quiet button a shadow or a coral base; depth belongs to the pressable control. Minecraft's board alone rests on a drawn ground shadow, which marks where it sits rather than that it can be pressed.
- **Don't** set text in coral or custard on the seafoam field.
- **Don't** fill cards or banners with custard. Keep it for the action, drawn light (the sun, the Minecraft plots' lights, the tabletop lamp, the VIP marquee's bulbs and the deck's pressed button) and the ribbons and bows on the Wish Lists presents.
- **Don't** introduce a second line colour, gradients, or backdrop-blur glass; the world is matte and flat-drawn (the welcome's faint print grain is the only texture).
- **Don't** borrow Minecraft's own art for the block motif or the plots: no logo, textures, grass or dirt colours, block faces, tools, creatures, hard offset "block" shadows or pixel fonts.
- **Don't** let a plot say more than its words: no light before the backend says ready, no loop, and nothing that reads as progress while a world starts.
- **Don't** use colour alone or a custard surface to say a server's state; the state is said in words, with a drawn glyph beside them.
- **Don't** give admin grants their own tiles. Keep one tile per destination under Your Cabinets. Manage Lobby belongs just before Your devices in The VIP Lobby’s header.
- **Don't** give the control deck's drawn buttons a custard face at rest, or anything to do; the custard Open control is the one thing to press.
