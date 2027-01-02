# The lights in The VIP Lobby

The lights around The VIP Lobby's title chase slowly while a Member does nothing. A control in the header pauses them and plays them again, and the browser remembers the choice.

## Sub-features

- `lights-idle` keeps the lights chasing once the Cabinets have arrived and nobody acts.
- `lights-pause` stops them with **Pause lights** and starts them with **Play lights**. The one control's label says what a press will do.
- `lights-remembered` keeps the choice in that browser across visits, and leaves another browser alone.
- `lights-keyboard` reaches the control before the marquee and the Cabinets, right after the name.
- `lights-phone` fits the control in a phone's header, with larger text too.
- `lights-reduced` shows no control to a device that asks for reduced motion, where the lights never move.

## How to get to it (user POV)

- Sign in, or open `/vip` (or `/`) while signed in. The control follows the name in the header. Manage Lobby comes next for Members with Lobby Admin, then Your devices and Sign out.

## Driving it with lobby-verify

Preconditions:

- The run was launched with `lobby-verify launch --sign-in`, and `lobby-verify doctor` exits 0. Its `sign-in` line reads `on, as launched`.
- `lights@example.test` and `other@example.test` are not Members yet.

- **Control.** A Visitor has no such control. Run `lobby-verify cli -- site member add lights@example.test soccer minecraft foundry wish lobby-admin`, `lobby-verify browser fresh`, `lobby-verify browser open /lobby`, `lobby-verify browser expect --role heading --name "Welcome to The Lobby"` and `lobby-verify browser expect --role button --text "lights" --absent --timeout 1000`.
- **Sign in** (`lights-idle`). Run `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "lights@example.test"` and `lobby-verify browser click --role button --name "Sign in"`. Run `lobby-verify browser expect --role button --name "Pause lights" --in banner --url /vip` and `lobby-verify browser expect --role button --name "Play lights" --absent --timeout 1000`. Take five pictures: `for n in 1 2 3 4 5; do lobby-verify browser snapshot; done`. They are not all the same: `test "$(ls "$(lobby-verify where)"/*-snapshot.png | tail -5 | xargs cksum | cut -d' ' -f1 | sort -u | wc -l)" -gt 1`. In each picture 12 of the 36 lights are lit, every third one.
- **Pause** (`lights-pause`). Run `lobby-verify browser click --role button --name "Pause lights"`, `lobby-verify browser expect --role button --name "Play lights" --in banner` and `lobby-verify browser expect --role button --name "Pause lights" --absent --timeout 1000`. Take five pictures again: `for n in 1 2 3 4 5; do lobby-verify browser snapshot; done`. They are all the same: `test "$(ls "$(lobby-verify where)"/*-snapshot.png | tail -5 | xargs cksum | cut -d' ' -f1 | sort -u | wc -l)" -eq 1`. Every other light is lit.
- **Remembered** (`lights-remembered`). Run `lobby-verify browser open /account`, `lobby-verify browser expect --role heading --name "Your devices"` and `lobby-verify browser expect --role button --text "lights" --absent --timeout 1000`: the control is on The VIP Lobby alone. Run `lobby-verify browser open /vip`, `lobby-verify browser expect --role link --name "Open Foundry"` and `lobby-verify browser expect --role button --name "Play lights" --in banner`.
- **By keyboard** (`lights-keyboard`). Run `lobby-verify browser open /vip` and `lobby-verify browser expect --role link --name "Open Foundry"`. Run `lobby-verify browser press --key Tab` twice, then `lobby-verify browser expect --role button --name "Play lights" --state focused`. Run `lobby-verify browser press --key Space` and `lobby-verify browser expect --role button --name "Pause lights" --state focused`. Run `lobby-verify browser press --key Tab`, `lobby-verify browser expect --role link --name "Manage Lobby" --state focused --href /lobby/admin`, `lobby-verify browser press --key Tab`, `lobby-verify browser expect --role link --name "Your devices" --state focused`, `lobby-verify browser press --key Tab` and `lobby-verify browser expect --role button --name "Sign out" --state focused`. Run `lobby-verify browser open /vip`, `lobby-verify browser expect --role link --name "Open Foundry"` and `lobby-verify browser expect --role button --name "Pause lights" --in banner`: playing them is remembered too.
- **On a phone** (`lights-phone`). Run `lobby-verify browser device --width 390 --height 844`, `lobby-verify browser expect --role button --name "Pause lights" --in banner` and `lobby-verify browser snapshot`: the control is at the end of the name's row, with Manage Lobby, Your devices and Sign out beneath. Run `lobby-verify browser device --width 320 --height 640` and `lobby-verify browser snapshot`: the control has a row of its own. Run `lobby-verify browser device --text 32` and `lobby-verify browser snapshot`. The button, both links and Sign out each fit the window. At all three sizes Sign out is underlined text like the links. Run `lobby-verify browser device --reset`.
- **Another browser** (`lights-remembered`). Run `lobby-verify browser click --role button --name "Pause lights"`, `lobby-verify cli -- site member add other@example.test soccer`, `lobby-verify browser fresh`, `lobby-verify browser open /lobby`, `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "other@example.test"`, `lobby-verify browser click --role button --name "Sign in"` and `lobby-verify browser expect --role button --name "Pause lights" --in banner --url /vip`.
- **Reduced motion** (`lights-reduced`). `lobby-verify guards` opens every page as a device that asks for reduced motion, and The VIP Lobby once more with the lights playing. Run it, and look at `checking-member-390-text-16.png` in the `fit` folder it names: the header has Manage Lobby, Your devices and Sign out and no control for the lights. Every other light is lit. Check `checking-member-320-text-32.png` too.
- **Proof.** For `lights-idle` and `lights-pause`, report two pictures that differ, two that don't, and the two checks. For `lights-remembered`, `lights-keyboard` and `lights-phone`, report the files of each step. For `lights-reduced`, report the picture.

## Gotchas

- Whether the lights move shows only as a difference between pictures. A picture can catch the lights at the same point as the one before, so the recipe takes five. One picture never shows that they move, and none shows how it looks to a person: the speed, the race after a pick and the flash after Open are for a browser you can watch.
- Keep the page as it is while the pictures are taken. A line that arrives under a Cabinet's name, or the ring on a control, changes the picture too. Look at the lights in both.
- `guards` measures this control and the header's height on a phone. Its pictures are `checking-member-with-the-lights-playing-*.png` in the `fit` folder. The page's other measurements use reduced motion, so they never include it.
- The recipe does not cover the lights at rest after a failed check, out of view, behind Next games or in a hidden tab, or a browser that refuses to remember. The rules are in `task ui:test`, but for Next games.
- `browser fresh` forgets the choice with the rest of the browser's storage.
