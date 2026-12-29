# Wish Lists

A Member with the Wish Lists grant keeps a list of gift ideas, sees the family's other lists, and can share a list with a link. Anyone with the link can read the list and mark a wish purchased, and the list's owner does not see the marks while signed in. Each wish shows when it was added, and a list can be sorted newest first. A list can link to the person's wish lists at other stores, and viewers see each one as that store's logo.

## Sub-features

- `wish-start` starts the Member's own list.
- `wish-add` adds a wish, and `wish-remove` removes one. Both are read again from the site.
- `wish-move` moves an active wish between editable lists, including the editor’s own list, and clears its purchase marks and holds after confirmation.
- `wish-editors` lets the Owner choose who else edits a managed list. An editor adds a wish there, moves one to it from their own list and reads who else edits it, without **Remove list** or **Editors**. Anyone else sees the list without edit controls, and the site refuses their save, as it does an editor's once the Owner takes them off. The Owner is never among the choices, and a save that names them is refused. With nobody else to choose, the panel says so. The line that names the editors is hidden while a new list is made.
- `wish-added` shows when each wish was added, to its editor, to the family and on a Share link, and the share panel says so. An edit, a move and every later save keep the date. A wish saved before the site kept dates shows none, and Your purchases shows no dates.
- `wish-conflict` refuses a change made on a page that is behind, when the list was saved from somewhere else since, and keeps what was typed.
- `wish-family` shows one Member's list, with its wishes, to another Member.
- `wish-move-to` moves a wish directly to a selected position with one save. Cancel and the current position leave the list unchanged.
- `wish-newest` sorts a list newest first, with a wish that has no date last, and puts the saved order back.
- `wish-list-notes` shows list notes to the family and adds them to a Share link only when the editor chooses.
- `wish-share` makes a Share link and turns it off again.
- `wish-shopper` opens an active Share link for someone who is not signed in: the list that link was made for and no other. A link nobody made opens none, while lists are shared.
- `wish-purchase` marks a wish purchased for other shoppers, lets the same browser undo it, and hides the mark from the list's owner on `/wish` and on the Share link. What the owner's page reads from the site, and the dates the family and the shoppers see, stay as they were.
- `wish-external-links` links a list to wish lists at other stores and removes the links. Each shows as that store's logo, or as a globe and the address for a store the site does not know, linked to the store's list, to the editor, to the family and on a Share link, under the words "External wish lists". A list without any shows nothing about them. A link typed without its scheme, such as `lists.shop.example/two`, is saved with `https://`. The browser refuses a link that is not a web address before it sends anything.
- `wish-hold` holds one unit of a wish for 24 hours for a signed-in shopper: other shoppers and a Share link see it held and never by whom, the recipient's answer does not change, the holder releases it in Your purchases or spends it with **Mark purchased**, and a hold that has ended keeps no unit back. With two wanted, the hold keeps its own unit while the guest buys the other.
- `wish-purchase-taken` refuses to mark a wish that another shopper has marked since the page was opened.
- `wish-find` shows a shopper, under **Find a gift** in the family picker, the active wishes they can buy on every list but their own, never a Received one, starting on Available. Budget, Occasion, search and purchase status hold across every list, so Under $25 leaves out untagged wishes even on a list with no match, and a wish for two with one bought stays. **Show in list** opens the right list, two lists holding one wish ID included, with focus on that wish, and **Back to Find a gift** brings back the same search, read again after a purchase, an empty match included. A list deleted with its Member never shows.
- `wish-game` shows the family a wish, then reveals its list name. Keyboard play keeps purchase details off the shared screen.
- `wish-buyer-key` stores signed-in shoppers' purchase marks and holds under keyed buyer keys so the table stand-in alone names no Member, keeps pre-rekey marks and holds owned by their shopper, rewrites them with `site wish rekey` (with `--check` printing counts only, writing nothing and exiting 1 while work remains), and leaves the recipient's view unchanged byte for byte.
- `wish-focus` keeps keyboard focus where a person can go on from. A closed panel gives it back to the control that opened it, or to the list's heading when that control is gone, and a wish's form, which opens in the wish's place, gives it back to that wish or the nearest one shown. Save keeps it while the site is slow to answer, and nothing in the panel changes, closes or is sent again until the answer comes. A refused Purchase mark gives focus to its problem on `/wish` and on a Share link, and the problem keeps it when the list read again takes the button away. In Your purchases, one that takes its control away gives focus to the problem, and one that leaves its control keeps focus there.

## How to get to it (user POV)

- Choose `Open Wish Lists` in The VIP Lobby, or open `/wish`.
- Press `Sign in` on `/wish` while signed out.
- Follow a Share link, with or without a sign-in.

## Driving it with lobby-verify

Preconditions:

- The run was launched with `lobby-verify launch --sign-in`, and `lobby-verify doctor` exits 0. Its `sign-in` line reads `on, as launched`.
- `wisher@example.test`, `reader@example.test`, `family@example.test` and `keeper@example.test` are not Members yet, and the run has no Wish list.
- `node` is on `PATH`, as it is for every command here. One step uses it to take a list out of a saved answer.

- **Control.** wisher@example.test is a Member, and the browser is nobody's. Run `lobby-verify cli -- site member add wisher@example.test wish`, `lobby-verify browser fresh` and `lobby-verify browser open /wish`, then `lobby-verify browser expect --role heading --name "Sign in to use Wish Lists."` and `lobby-verify http GET /api/wish --as-browser --expect-status 401 --expect-body '"code":"signed_out"'`.
- **Sign in.** Press Sign in, say who is signing in, and come back to the page. Run `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "wisher@example.test"` and `lobby-verify browser click --role button --name "Sign in"`, then `lobby-verify browser expect --role region --name "Family lists" --url /wish`.
- **Start a list.** First the control: `lobby-verify browser expect --role button --text "Kite Fan" --absent --timeout 1000`. Run `lobby-verify browser click --role button --name "Start your list"`, `lobby-verify browser fill --role textbox --name "Name your family will see" --value "Kite Fan"` and `lobby-verify browser click --role button --name "Save"`. The requests line shows `200 PUT /api/wish/lists`. Run `lobby-verify browser expect --role status --text "List saved."` and `lobby-verify browser expect --role button --name "Kite Fan Your list"`.
- **Add list notes.** The list's settings fold under one button: `lobby-verify browser click --role button --name "List settings"` and `lobby-verify browser expect --role button --name "List settings" --state expanded`. Run `lobby-verify browser click --role button --name "Add list notes"`, `lobby-verify browser fill --role textbox --name "List notes (optional)" --value "Secondhand gifts welcome."`, and `lobby-verify browser click --role button --name "Save"`. Check the result with `lobby-verify browser expect --text "Secondhand gifts welcome." --in "region=List notes"`.
- **Add a wish.** First the control: `lobby-verify browser expect --role heading --name "A kite" --absent --timeout 1000`. Run `lobby-verify browser click --role button --name "Add a wish"`, `lobby-verify browser fill --role textbox --name "Wish title" --value "A kite"` and `lobby-verify browser click --role button --name "Save"`, then `lobby-verify browser expect --role status --text "Wish saved."`. Focus is back on the control that opened the panel: `lobby-verify browser expect --role button --name "Add a wish" --state focused`. One wish gives nothing to sort, so Search is in view and nothing else is offered: `lobby-verify browser expect --role searchbox --name "Search"`, `lobby-verify browser expect --role DisclosureTriangle --name "Filter and sort" --absent --timeout 1000` and `lobby-verify browser expect --role combobox --name "Sort by" --absent --timeout 1000`. Add a second: `lobby-verify browser click --role button --name "Add a wish"`, `lobby-verify browser fill --role textbox --name "Wish title" --value "A mistake"` and `lobby-verify browser click --role button --name "Save"`, then `lobby-verify browser expect --role heading --name "A mistake"`. Two dated wishes can be sorted newest first, so Filter and sort appears and Sort by offers it: `lobby-verify browser click --role DisclosureTriangle --name "Filter and sort"` and `lobby-verify browser expect --role option --name "Newest first" --in "combobox=Sort by"`. Read the list again from the site: `lobby-verify browser open /wish`, `lobby-verify browser expect --role heading --name "A kite"` and `lobby-verify browser expect --role heading --name "A mistake"`. The first shows the day it was added, today: `lobby-verify browser expect --role listitem --text "A kite Added"`. A second view, with the instant: `lobby-verify http GET /api/wish --as-browser --expect-status 200 --expect-body '"title":"A kite","added_at":"'`.
- **Remove a wish.** A wish is removed from its Edit form, which opens in the wish's place and asks first. Run `lobby-verify browser click --role button --name "Edit A mistake"`, `lobby-verify browser click --role button --name "Remove this wish"`, `lobby-verify browser expect --role heading --name "Remove wish?"` and `lobby-verify browser expect --role paragraph --text "This can't be undone."`. **Keep the wish** goes back to the form: `lobby-verify browser click --role button --name "Keep the wish"`, `lobby-verify browser expect --role button --name "Remove this wish" --state focused` and `lobby-verify browser expect --role textbox --name "Wish title" --value "A mistake"`. Run `lobby-verify browser click --role button --name "Remove this wish"` and `lobby-verify browser click --role button --name "Remove wish"`, then `lobby-verify browser expect --role status --text "Wish removed."` and `lobby-verify browser expect --role button --name "Edit A kite" --state focused`. Read the list again from the site: `lobby-verify browser open /wish`, `lobby-verify browser expect --role heading --name "A kite"` and `lobby-verify browser expect --role heading --name "A mistake" --absent --timeout 1000`.
- **Dates from other days.** Every wish a run adds is dated today, so a fixture gives two wishes a date from another day, and takes a third's date away, as a wish saved before the site kept dates has none. Add three wishes: `lobby-verify browser click --role button --name "Add a wish"`, `lobby-verify browser fill --role textbox --name "Wish title" --value "A yo-yo"`, `lobby-verify browser click --role button --name "Save"` and `lobby-verify browser expect --role heading --name "A yo-yo"`, then `lobby-verify browser click --role button --name "Add a wish"`, `lobby-verify browser fill --role textbox --name "Wish title" --value "A puzzle"`, `lobby-verify browser click --role button --name "Save"` and `lobby-verify browser expect --role heading --name "A puzzle"`, then `lobby-verify browser click --role button --name "Add a wish"`, `lobby-verify browser fill --role textbox --name "Wish title" --value "A ball"`, `lobby-verify browser click --role button --name "Save"` and `lobby-verify browser expect --role heading --name "A ball"`. Run `lobby-verify fixture wish-added wisher@example.test "A yo-yo" 2025-06-15T12:00:00Z`, `lobby-verify fixture wish-added wisher@example.test "A puzzle" 2026-11-20T12:00:00Z` and `lobby-verify fixture wish-added wisher@example.test "A ball" none`. Each prints `FIXTURE, not something the site did`. The page has not read the list since, so A ball still shows a date: `lobby-verify browser expect --role listitem --text "A ball Added"`. Read the list again from the site: `lobby-verify browser open /wish`, `lobby-verify browser expect --role listitem --text "A yo-yo Added Jun 15, 2025"`, `lobby-verify browser expect --role listitem --text "A puzzle Added Nov 20"`, `lobby-verify browser expect --role listitem --text "A kite Added"`, `lobby-verify browser expect --role heading --name "A ball"` and `lobby-verify browser expect --role listitem --text "A ball Added" --absent --timeout 1000`.
- **Edit and move.** Each saves the list from the page, and neither changes a date. Run `lobby-verify browser click --role button --name "Edit A yo-yo"`, `lobby-verify browser fill --role textbox --name "Wish title" --value "A red yo-yo"` and `lobby-verify browser click --role button --name "Save"`. The requests line shows `200 PUT /api/wish/lists`. Run `lobby-verify browser expect --role status --text "Wish saved."` and `lobby-verify browser expect --role button --name "Edit A red yo-yo" --state focused`. The moves show only while reordering: `lobby-verify browser expect --role button --name "Move A red yo-yo up" --absent --timeout 1000`, `lobby-verify browser click --role button --name "Reorder"`, `lobby-verify browser click --role button --name "Move A red yo-yo up"` and `lobby-verify browser expect --role status --text "Moved A red yo-yo to 1 of 4."`, then `lobby-verify browser click --role button --name "Done reordering"`. Read the list again from the site: `lobby-verify browser open /wish`, `lobby-verify browser expect --role listitem --text "A red yo-yo Added Jun 15, 2025"`, `lobby-verify browser expect --role heading --name "A ball"` and `lobby-verify browser expect --role listitem --text "A ball Added" --absent --timeout 1000`. A second view: `lobby-verify http GET /api/wish --as-browser --expect-status 200 --expect-body '"title":"A red yo-yo","added_at":"2025-06-15T12:00:00Z"'`, and A ball has nothing after its title: `lobby-verify http GET /api/wish --as-browser --expect-status 200 --expect-body '"title":"A ball"}'`.
- **Move to position.** Run `lobby-verify browser click --role button --name "Reorder"` and `lobby-verify browser click --role button --name "Move to position : A ball"`. The menu starts at the current position. Run `lobby-verify browser expect --role combobox --name "Position for A ball" --value "4" --state focused` and `lobby-verify browser expect --role button --name "Move : A ball" --state disabled`. Count prior saves with `grep -c '"method":"PUT","path":"/api/wish/lists"' "$(lobby-verify where)/site.log" > "$(lobby-verify where)/puts-before-place.txt"`.
  - Cancel a change with `lobby-verify browser select --role combobox --name "Position for A ball" --option "1"` and `lobby-verify browser click --role button --name "Cancel : A ball"`. Expect no request. Run `lobby-verify browser expect --role button --name "Move to position : A ball" --state focused`.
  - Run `lobby-verify browser click --role button --name "Move to position : A ball"`, `lobby-verify browser select --role combobox --name "Position for A ball" --option "1"` and `lobby-verify browser click --role button --name "Move : A ball"`. Expect one `200 PUT /api/wish/lists`. Run `lobby-verify browser expect --role status --text "Moved A ball to 1 of 4."` and `lobby-verify browser expect --role button --name "Move to position : A ball" --state focused`. Check the count with `lobby-verify file site.log --match '"method":"PUT"' --match '"path":"/api/wish/lists"' --count "$(( $(cat "$(lobby-verify where)/puts-before-place.txt") + 1 ))"`.
  - Reload with `lobby-verify browser open /wish`, then run `lobby-verify browser expect --role heading --name "A ball"` and `lobby-verify browser snapshot | grep -o 'heading "[^"]*" \[level=3\]' | cut -d '"' -f 2 | paste -sd '|' - | grep -Fx "List notes|A ball|A red yo-yo|A kite|A puzzle"`.
  - Restore the order for the next steps. Run `lobby-verify browser click --role button --name "Reorder"`, `lobby-verify browser click --role button --name "Move to position : A ball"`, `lobby-verify browser select --role combobox --name "Position for A ball" --option "4"`, `lobby-verify browser click --role button --name "Move : A ball"`, `lobby-verify browser expect --role status --text "Moved A ball to 4 of 4."` and `lobby-verify browser click --role button --name "Done reordering"`.
- **Saved from somewhere else.** The page is opened for a rename, and then the list is saved from another of the Member's devices, which an `http` request stands in for. Run `lobby-verify browser click --role button --name "List settings"`, `lobby-verify browser click --role button --name "Rename"`, `lobby-verify browser fill --role textbox --name "Name your family will see" --value "Kite Lover"`, `lobby-verify http GET /api/wish --as-browser --expect-status 200 --save lists.json` and `lobby-verify http PUT /api/wish/lists --as-browser --header "Content-Type: application/json" --data "$(node -p 'const { id, kind, name, revision, wishes } = JSON.parse(require("fs").readFileSync(process.argv[1])).lists[0]; JSON.stringify({ id, kind, name, revision, wishes })' "$(lobby-verify where)/http/lists.json")" --expect-status 200`. The page is now behind, and its save is refused: run `lobby-verify browser click --role button --name "Save"`. The requests line shows `409 PUT /api/wish/lists`. Run `lobby-verify browser expect --role alert --text "This list changed, and your new name isn't saved yet."` and `lobby-verify browser expect --role textbox --name "Name your family will see" --value "Kite Lover"`. Nothing was stored: `lobby-verify http GET /api/wish --as-browser --expect-status 200 --expect-body '"name":"Kite Fan"'`. Run `lobby-verify browser click --role button --name "Cancel"`, `lobby-verify browser expect --role button --name "Kite Fan Your list"` and `lobby-verify browser expect --role button --name "Rename" --state focused`.
- **Share control.** First the control: `lobby-verify browser expect --role listitem --text "when each active wish was added" --absent --timeout 1000`. Run `lobby-verify browser click --role button --name "Share"`, `lobby-verify browser expect --role heading --name "Share this list"` and `lobby-verify browser expect --role textbox --name "Share link" --absent --timeout 1000`. The panel lists what a link shows, the dates included, under a disclosure: `lobby-verify browser click --role DisclosureTriangle --name "What the link shows"` and `lobby-verify browser expect --role listitem --text "when each active wish was added" --in "region=Share this list"`. The store has no link: `lobby-verify file table-stand-in.log --match '"operation":"TransactWriteItems"' --match wishlink --none`.
- **Share.** Run `lobby-verify browser click --role button --name "Turn on sharing"`. The requests line shows `200 POST /api/wish/share`. Run `lobby-verify browser expect --role status --text "Sharing is on. Copy the link to send it."` and `lobby-verify browser expect --role textbox --name "Share link" --value-contains "/wish/shared#" --state focused`. Keep the link for the steps below: `grep -ho "/wish/shared#[0-9a-f]\{64\}" "$(lobby-verify where)"/*.aria.txt | tail -n 1 | tee "$(lobby-verify where)/kite.link" | grep -c shared`. Run `lobby-verify browser click --role button --name "Done"`. The control that opened the panel now reads Manage sharing, and has focus: `lobby-verify browser expect --role button --name "Manage sharing" --state focused`.
- **A second list.** Another Member shares a list of their own, in a browser of their own. Run `lobby-verify cli -- site member add reader@example.test wish`, `lobby-verify browser fresh`, `lobby-verify browser open /wish`, `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "reader@example.test"` and `lobby-verify browser click --role button --name "Sign in"`, then `lobby-verify browser expect --role button --name "Kite Fan"`. Run `lobby-verify browser click --role button --name "Start your list"`, `lobby-verify browser fill --role textbox --name "Name your family will see" --value "Book Fan"`, `lobby-verify browser click --role button --name "Save"`, `lobby-verify browser click --role button --name "Add a wish"`, `lobby-verify browser fill --role textbox --name "Wish title" --value "A book"` and `lobby-verify browser click --role button --name "Save"`, then `lobby-verify browser expect --role status --text "Wish saved."`. Share it: `lobby-verify browser click --role button --name "Share"`, `lobby-verify browser click --role button --name "Turn on sharing"` and `lobby-verify browser expect --role textbox --name "Share link" --value-contains "/wish/shared#"`. Keep this link too: `grep -ho "/wish/shared#[0-9a-f]\{64\}" "$(lobby-verify where)"/*.aria.txt | tail -n 1 | tee "$(lobby-verify where)/book.link" | grep -c shared`. It is another link: `test "$(cat "$(lobby-verify where)/kite.link")" != "$(cat "$(lobby-verify where)/book.link")"`.
- **The family sees the dates.** The second Member reads the first list. Run `lobby-verify browser open /wish` and `lobby-verify browser click --role button --name "Kite Fan"`, then `lobby-verify browser expect --role listitem --text "A kite Added" --in "region=Kite Fan's list"`, `lobby-verify browser expect --role listitem --text "A puzzle Added Nov 20" --in "region=Kite Fan's list"`, `lobby-verify browser expect --role listitem --text "A red yo-yo Added Jun 15, 2025" --in "region=Kite Fan's list"`, `lobby-verify browser expect --role heading --name "A ball" --in "region=Kite Fan's list"` and `lobby-verify browser expect --role listitem --text "A ball Added" --in "region=Kite Fan's list" --absent --timeout 1000`. A date from another year shows its year, and no date from this year does: `lobby-verify browser expect --role paragraph --text "Added" --in "region=Kite Fan's list" --count 3` and `lobby-verify browser expect --role paragraph --text "$(date +%Y)" --in "region=Kite Fan's list" --absent --timeout 1000`. Keep the titles and dates as the family sees them, for after a shopper's mark: `lobby-verify browser snapshot | grep -oE 'heading "[^"]*" \[level=3\]|paragraph: Added .*' > "$(lobby-verify where)/family-added-before.txt"`.
- **Newest first.** Still the second Member. First the control, the saved order: `lobby-verify browser click --role DisclosureTriangle --name "Filter and sort"`, `lobby-verify browser expect --role combobox --name "Sort by" --value "Saved order"` and `lobby-verify browser snapshot | grep -o 'heading "[^"]*" \[level=3\]' | cut -d '"' -f 2 | paste -sd '|' - | grep -Fx "List notes|A red yo-yo|A kite|A puzzle|A ball"`. Run `lobby-verify browser select --role combobox --name "Sort by" --option "Newest first"`. The newer wishes come first, and A ball, which has no date, last: `lobby-verify browser snapshot | grep -o 'heading "[^"]*" \[level=3\]' | cut -d '"' -f 2 | paste -sd '|' - | grep -Fx "List notes|A kite|A puzzle|A red yo-yo|A ball"`. Put the saved order back: `lobby-verify browser select --role combobox --name "Sort by" --option "Saved order"` and `lobby-verify browser snapshot | grep -o 'heading "[^"]*" \[level=3\]' | cut -d '"' -f 2 | paste -sd '|' - | grep -Fx "List notes|A red yo-yo|A kite|A puzzle|A ball"`.
- **No dates in Your purchases.** Still the second Member. The date says when a wish joined its list, not when it was bought, so the view of a Member's own marks leaves it out. Mark a wish: `lobby-verify browser click --role button --name "Mark purchased : A puzzle"` and `lobby-verify browser expect --role status --text "Marked A puzzle purchased."`. The list still shows its date, which is the control: `lobby-verify browser expect --role paragraph --text "Added Nov 20" --in "region=Kite Fan's list"`. Run `lobby-verify browser click --role button --name "Your purchases"`, `lobby-verify browser expect --role heading --name "A puzzle" --in "region=Your purchases"` and `lobby-verify browser expect --role paragraph --text "Added" --in "region=Your purchases" --absent --timeout 1000`. Take the mark back, so the steps below start with none: `lobby-verify browser click --role button --name "Undo purchased : A puzzle"` and `lobby-verify browser expect --role heading --name "A puzzle" --in "region=Your purchases" --absent --timeout 1000`.
- **What the owner reads.** The owner signs in again, in a browser of their own, and keeps what their page reads from the site before a shopper marks anything. Run `lobby-verify browser fresh`, `lobby-verify browser open /wish`, `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "wisher@example.test"` and `lobby-verify browser click --role button --name "Sign in"`, then `lobby-verify browser expect --role heading --name "A kite" --in "region=Kite Fan's list"` and `lobby-verify http GET /api/wish --as-browser --expect-status 200 --save owner-before.json`.
- **A link nobody made.** Two lists are shared now, and this link is neither's. Run `lobby-verify browser fresh`, `lobby-verify browser open "/wish/shared#0000000000000000000000000000000000000000000000000000000000000000"` and `lobby-verify browser expect --role heading --name "This link isn't active."`. The requests line of the open shows `404 POST /api/wish/shared`.
- **A shopper.** Someone who is not signed in follows the first link. Run `lobby-verify browser fresh`, `lobby-verify browser open /lobby`, `lobby-verify http GET /api/me --as-browser --expect-body '{"role":"visitor"}'`, `lobby-verify browser open "$(cat "$(lobby-verify where)/kite.link")"`, `lobby-verify browser expect --role heading --name "Kite Fan's wish list"`, `lobby-verify browser expect --role heading --name "A kite"` and `lobby-verify browser expect --role heading --name "A book" --absent --timeout 1000`. Nothing is marked yet: `lobby-verify browser expect --role paragraph --text "Purchased" --in list --absent --timeout 1000`. The second link opens the second list: `lobby-verify browser open /lobby`, `lobby-verify browser open "$(cat "$(lobby-verify where)/book.link")"`, `lobby-verify browser expect --role heading --name "Book Fan's wish list"`, `lobby-verify browser expect --role heading --name "A book"` and `lobby-verify browser expect --role heading --name "A kite" --absent --timeout 1000`. Go back to the first: `lobby-verify browser open /lobby`, `lobby-verify browser open "$(cat "$(lobby-verify where)/kite.link")"` and `lobby-verify browser expect --role heading --name "Kite Fan's wish list"`.
- **List notes on a new link.** On the active Kite Fan link, run `lobby-verify browser expect --role heading --name "A kite"` and `lobby-verify browser expect --text "Secondhand gifts welcome." --absent`.
- **Dates on the link.** The shopper sees the dates the family sees, and none for A ball: `lobby-verify browser expect --role listitem --text "A kite Added" --in list`, `lobby-verify browser expect --role listitem --text "A puzzle Added Nov 20" --in list`, `lobby-verify browser expect --role listitem --text "A red yo-yo Added Jun 15, 2025" --in list`, `lobby-verify browser expect --role heading --name "A ball" --in list` and `lobby-verify browser expect --role listitem --text "A ball Added" --in list --absent --timeout 1000`. Keep them for after the mark: `lobby-verify browser snapshot | grep -oE 'heading "[^"]*" \[level=2\]|paragraph: Added .*' > "$(lobby-verify where)/shopper-added-before.txt"`.
- **Mark purchased.** Run `lobby-verify browser click --role button --name "Mark purchased : A kite"`. The requests line shows `200 POST /api/wish/shared/purchase`. Run `lobby-verify browser expect --role status --text "Marked A kite purchased."`, `lobby-verify browser expect --role button --name "Undo purchased : A kite" --state focused` and `lobby-verify browser expect --role paragraph --text "Purchased" --in list`.
- **Undo.** The same browser takes the mark away. Run `lobby-verify browser click --role button --name "Undo purchased : A kite"`. The requests line shows `200 POST /api/wish/shared/purchase`. Run `lobby-verify browser expect --role status --text "A kite is no longer marked purchased."`. Read the list again from the site: `lobby-verify browser open /lobby`, `lobby-verify browser open "$(cat "$(lobby-verify where)/kite.link")"`, `lobby-verify browser expect --role button --name "Mark purchased : A kite"` and `lobby-verify browser expect --role paragraph --text "Purchased" --in list --absent --timeout 1000`. Mark it again, for the steps below: `lobby-verify browser click --role button --name "Mark purchased : A kite"` and `lobby-verify browser expect --role status --text "Marked A kite purchased."`.
- **The owner reads the same.** The mark, its undo and the mark again change nothing the owner's page reads from the site, to the byte. Run `lobby-verify browser fresh`, `lobby-verify browser open /wish`, `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "wisher@example.test"` and `lobby-verify browser click --role button --name "Sign in"`, then `lobby-verify browser expect --role heading --name "A kite" --in "region=Kite Fan's list"`, `lobby-verify http GET /api/wish --as-browser --expect-status 200 --save owner-after.json` and `cmp "$(lobby-verify where)/http/owner-before.json" "$(lobby-verify where)/http/owner-after.json"`.
- **Another shopper.** Run `lobby-verify browser fresh`, `lobby-verify browser open "$(cat "$(lobby-verify where)/kite.link")"`, `lobby-verify browser expect --role heading --name "A kite"`, `lobby-verify browser expect --role paragraph --text "Purchased" --in list`, `lobby-verify browser expect --role button --text "Undo purchased" --absent --timeout 1000` and `lobby-verify browser expect --role button --name "Mark purchased : A kite" --absent --timeout 1000`. The titles and dates are as they were before the mark: `lobby-verify browser snapshot | grep -oE 'heading "[^"]*" \[level=2\]|paragraph: Added .*' > "$(lobby-verify where)/shopper-added-after.txt"` and `cmp "$(lobby-verify where)/shopper-added-before.txt" "$(lobby-verify where)/shopper-added-after.txt"`.
- **Marked since.** A shopper's page is open when another shopper, whom an `http` request with no cookie stands in for, marks the same wish. Run `lobby-verify browser open /lobby`, `lobby-verify browser open "$(cat "$(lobby-verify where)/book.link")"` and `lobby-verify browser expect --role button --name "Mark purchased : A book"`. The other shopper: `lobby-verify http POST /api/wish/shared --header "Content-Type: application/json" --data "{\"token\":\"$(cut -d '#' -f 2 "$(lobby-verify where)/book.link")\"}" --expect-status 200 --save book.json` and `lobby-verify http POST /api/wish/shared/purchase --header "Content-Type: application/json" --data "{\"token\":\"$(cut -d '#' -f 2 "$(lobby-verify where)/book.link")\",\"wish_id\":\"$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).wishes[0].id' "$(lobby-verify where)/http/book.json")\",\"purchased\":true}" --expect-status 200 --expect-body '"purchased":true'`. Run `lobby-verify browser click --role button --name "Mark purchased : A book"`. The requests line shows `409 POST /api/wish/shared/purchase`. Run `lobby-verify browser expect --role alert --text "Someone already marked this wish purchased."` and `lobby-verify browser expect --role button --text "Undo purchased" --absent --timeout 1000`. The list stays, read again behind it with the other shopper's mark: `lobby-verify browser expect --role heading --name "A book" --in list` and `lobby-verify browser expect --role paragraph --text "Purchased" --in list`. The problem took focus, and kept it when the list read again took the button away: `lobby-verify browser expect --role alert --text "Someone already marked this wish purchased." --state focused`.
- **The family.** Another Member sees the list and its wishes on `/wish`. First the control, as a Member without the grant: run `lobby-verify cli -- site member add family@example.test soccer`, `lobby-verify browser fresh`, `lobby-verify browser open /wish`, `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "family@example.test"` and `lobby-verify browser click --role button --name "Sign in"` and `lobby-verify browser expect --role heading --name "You don't have access to this Cabinet."`. Then give the grant: `lobby-verify cli -- site member add family@example.test wish`, `lobby-verify browser open /wish`, `lobby-verify browser click --role button --name "Kite Fan"` and `lobby-verify browser expect --role heading --name "A kite" --in "region=Kite Fan's list"`. They can read the list notes: `lobby-verify browser expect --text "Secondhand gifts welcome." --in "region=Kite Fan's list"`. They see the shopper's mark, so there is one to hide from the owner: `lobby-verify browser expect --role paragraph --text "Purchased" --in "region=Kite Fan's list"`. They see no way to change the list: `lobby-verify browser expect --role button --name "Add a wish" --absent --timeout 1000`. The titles and dates are as the family saw them before the mark: `lobby-verify browser snapshot | grep -oE 'heading "[^"]*" \[level=3\]|paragraph: Added .*' > "$(lobby-verify where)/family-added-after.txt"` and `cmp "$(lobby-verify where)/family-added-before.txt" "$(lobby-verify where)/family-added-after.txt"`.
- **The owner sees no marks.** The wish is marked, and the family saw it. The owner, in a browser of their own, looks on `/wish` and on the Share link. Run `lobby-verify browser fresh`, `lobby-verify browser open /wish`, `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "wisher@example.test"` and `lobby-verify browser click --role button --name "Sign in"`, then `lobby-verify browser expect --role heading --name "A kite" --in "region=Kite Fan's list"`, `lobby-verify browser expect --role paragraph --text "Purchased" --in "region=Kite Fan's list" --absent --timeout 1000` and `lobby-verify browser expect --role button --text "purchased" --absent --timeout 1000`. Run `lobby-verify browser open "$(cat "$(lobby-verify where)/kite.link")"`, `lobby-verify browser expect --role heading --name "A kite"`, `lobby-verify browser expect --text "This is your list, so purchase marks are hidden."`, `lobby-verify browser expect --role paragraph --text "Purchased" --in list --absent --timeout 1000`, `lobby-verify browser expect --role button --text "Mark purchased" --absent --timeout 1000` and `lobby-verify browser expect --role button --text "Undo purchased" --absent --timeout 1000`.
- **Include list notes.** Still signed in as the editor, open the share panel with `lobby-verify browser open /wish` and `lobby-verify browser click --role button --name "Manage sharing"`. Run `lobby-verify browser expect --role checkbox --name "Include list notes" --state unchecked`, `lobby-verify browser click --role checkbox --name "Include list notes"`, `lobby-verify browser click --role DisclosureTriangle --name "What the link shows"` and `lobby-verify browser expect --text "List notes are visible on the link. Individual wish notes are hidden."`. Open the same link with `lobby-verify browser open "$(cat "$(lobby-verify where)/kite.link")"` and check `lobby-verify browser expect --text "Secondhand gifts welcome." --in "region=List notes"`.
- **Turn off sharing.** Still the owner. Run `lobby-verify browser open /wish`, `lobby-verify browser click --role button --name "Manage sharing"` and `lobby-verify browser click --role button --name "Turn off sharing"`. Nothing is off until it is confirmed: `lobby-verify browser expect --role button --name "Keep sharing on"` and `lobby-verify browser expect --role textbox --name "Share link"`. Run `lobby-verify browser click --role button --name "Turn off sharing"` and `lobby-verify browser expect --role heading --name "Share this list"`. The old link is dead for a shopper: `lobby-verify browser fresh`, `lobby-verify browser open "$(cat "$(lobby-verify where)/kite.link")"` and `lobby-verify browser expect --role heading --name "This link isn't active."`. The other list's link still works: `lobby-verify browser open /lobby`, `lobby-verify browser open "$(cat "$(lobby-verify where)/book.link")"` and `lobby-verify browser expect --role heading --name "Book Fan's wish list"`.
- **No external wish lists.** The browser is still the shopper's, on the Book Fan link, and the list links to no other store. First the control: `lobby-verify browser expect --role heading --name "A book"`. Run `lobby-verify browser expect --role list --name "External wish lists" --absent --timeout 1000`. A second view, as the shopper's page reads it: `lobby-verify http POST /api/wish/shared --header "Content-Type: application/json" --data "{\"token\":\"$(cut -d '#' -f 2 "$(lobby-verify where)/book.link")\"}" --expect-status 200 --save book-links-before.json` and `lobby-verify file http/book-links-before.json --match '"links"' --none`.
- **Add external wish lists.** The second Member links their list to two other stores, one the site knows and one it does not. Run `lobby-verify browser fresh`, `lobby-verify browser open /wish`, `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "reader@example.test"` and `lobby-verify browser click --role button --name "Sign in"`, then `lobby-verify browser expect --role heading --name "Book Fan's list"`. Run `lobby-verify browser click --role button --name "List settings"`, `lobby-verify browser click --role button --name "Add external list"`, `lobby-verify browser expect --role heading --name "Add external wish list"` and `lobby-verify browser fill --role textbox --name "External wish list link" --value "https://www.amazon.com/hz/wishlist/ls/EXAMPLE123"`. Add a second link that is not a web address: `lobby-verify browser click --role button --name "Add another link"`, `lobby-verify browser fill --role textbox --name "External wish list link 2" --value "lists shop two"` and `lobby-verify browser click --role button --name "Save"`. The browser refuses it before sending anything, so the requests line shows no PUT: `lobby-verify browser expect --role textbox --name "External wish list link 2" --state invalid`. Type it as a store's address reads, without its scheme: `lobby-verify browser fill --role textbox --name "External wish list link 2" --value "lists.shop.example/two"` and `lobby-verify browser click --role button --name "Save"`. The requests line shows `200 PUT /api/wish/lists`. Run `lobby-verify browser expect --role status --text "External wish lists saved."`, `lobby-verify browser expect --role link --name "Amazon wish list (opens in a new tab)" --href "https://www.amazon.com/hz/wishlist/ls/EXAMPLE123" --in "region=Book Fan's list"` and `lobby-verify browser expect --role link --name "lists.shop.example wish list (opens in a new tab)" --href "https://lists.shop.example/two" --in "region=Book Fan's list"` and `lobby-verify browser expect --role paragraph --text "External wish lists" --in "region=Book Fan's list"`. A second view: `lobby-verify http GET /api/wish --as-browser --expect-status 200 --expect-body '"links":["https://www.amazon.com/hz/wishlist/ls/EXAMPLE123","https://lists.shop.example/two"]'`.
- **The family sees the logos.** Run `lobby-verify browser fresh`, `lobby-verify browser open /wish`, `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "family@example.test"` and `lobby-verify browser click --role button --name "Sign in"`, then `lobby-verify browser click --role button --name "Book Fan"`, `lobby-verify browser expect --role link --name "Amazon wish list (opens in a new tab)" --href "https://www.amazon.com/hz/wishlist/ls/EXAMPLE123" --in "region=Book Fan's list"` and `lobby-verify browser expect --role link --name "lists.shop.example wish list (opens in a new tab)" --href "https://lists.shop.example/two" --in "region=Book Fan's list"`. They see no way to change them: `lobby-verify browser expect --role button --name "Edit external lists" --absent --timeout 1000`.
- **A shopper sees the logos.** Run `lobby-verify browser fresh`, `lobby-verify browser open "$(cat "$(lobby-verify where)/book.link")"` and `lobby-verify browser expect --role heading --name "A book"`, then `lobby-verify browser expect --role link --name "Amazon wish list (opens in a new tab)" --href "https://www.amazon.com/hz/wishlist/ls/EXAMPLE123"` and `lobby-verify browser expect --role link --name "lists.shop.example wish list (opens in a new tab)" --href "https://lists.shop.example/two"`. A second view: `lobby-verify http POST /api/wish/shared --header "Content-Type: application/json" --data "{\"token\":\"$(cut -d '#' -f 2 "$(lobby-verify where)/book.link")\"}" --expect-status 200 --expect-body '"links":["https://www.amazon.com/hz/wishlist/ls/EXAMPLE123","https://lists.shop.example/two"]'`.
- **Remove external wish lists.** Run `lobby-verify browser fresh`, `lobby-verify browser open /wish`, `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "reader@example.test"` and `lobby-verify browser click --role button --name "Sign in"`, then `lobby-verify browser click --role button --name "List settings"`, `lobby-verify browser click --role button --name "Edit external lists"` and `lobby-verify browser expect --role heading --name "Edit external wish lists"`. Run `lobby-verify browser click --role button --name "Remove external wish list link 2"` and `lobby-verify browser click --role button --name "Remove external wish list link"`, then `lobby-verify browser expect --role paragraph --text "Save to remove external wish lists from this list, or add a link."`. Run `lobby-verify browser click --role button --name "Save"`. The requests line shows `200 PUT /api/wish/lists`. Run `lobby-verify browser expect --role status --text "External wish lists removed."` and `lobby-verify browser expect --role list --name "External wish lists" --absent --timeout 1000`. A second view: `lobby-verify http GET /api/wish --as-browser --expect-status 200 --save links-removed.json` and `lobby-verify file http/links-removed.json --match '"links"' --none`. A shopper sees none either: `lobby-verify browser fresh`, `lobby-verify browser open "$(cat "$(lobby-verify where)/book.link")"`, `lobby-verify browser expect --role heading --name "A book"` and `lobby-verify browser expect --role list --name "External wish lists" --absent --timeout 1000`.
- **Wishes to shop for.** The second Member signs in again: run `lobby-verify browser fresh`, `lobby-verify browser open /wish`, `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "reader@example.test"` and `lobby-verify browser click --role button --name "Sign in"`, then `lobby-verify browser expect --role heading --name "Book Fan's list"`. They add three wishes: `lobby-verify browser click --role button --name "Add a wish"`, `lobby-verify browser fill --role textbox --name "Wish title" --value "A pen"`, `lobby-verify browser click --role button --name "Save"` and `lobby-verify browser expect --role heading --name "A pen"`, `lobby-verify browser click --role button --name "Add a wish"`, `lobby-verify browser fill --role textbox --name "Wish title" --value "Socks"`, `lobby-verify browser fill --role spinbutton --name "Quantity" --value "2"`, `lobby-verify browser click --role button --name "Save"` and `lobby-verify browser expect --role heading --name "Socks"`, and `lobby-verify browser click --role button --name "Add a wish"`, `lobby-verify browser fill --role textbox --name "Wish title" --value "Marbles"`, `lobby-verify browser fill --role spinbutton --name "Quantity" --value "5"`, `lobby-verify browser click --role button --name "Save"` and `lobby-verify browser expect --role heading --name "Marbles"`. Keep their ids as a shopper's page reads them: `lobby-verify http POST /api/wish/shared --header "Content-Type: application/json" --data "{\"token\":\"$(cut -d '#' -f 2 "$(lobby-verify where)/book.link")\"}" --expect-status 200 --save book-focus.json`.
- **Refused on `/wish`.** The family's page is open on Book Fan's list when another shopper, whom an `http` request with no cookie stands in for, marks the same wishes. Run `lobby-verify browser fresh`, `lobby-verify browser open /wish`, `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "family@example.test"` and `lobby-verify browser click --role button --name "Sign in"`, then `lobby-verify browser click --role button --name "Book Fan"` and `lobby-verify browser expect --role button --name "Mark purchased : A pen"`. The other shopper marks A pen: `lobby-verify http POST /api/wish/shared/purchase --header "Content-Type: application/json" --data "{\"token\":\"$(cut -d '#' -f 2 "$(lobby-verify where)/book.link")\",\"wish_id\":\"$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).wishes.find((wish) => wish.title === process.argv[2]).id' "$(lobby-verify where)/http/book-focus.json" "A pen")\",\"purchased\":true}" --expect-status 200`. Run `lobby-verify browser click --role button --name "Mark purchased : A pen"`. The requests line shows `409 POST /api/wish/purchase`. The button went with the mark, so the problem has focus: `lobby-verify browser expect --role alert --text "Someone already marked this wish purchased." --state focused`. A refusal that leaves the button: the other shopper marks two Marbles, `lobby-verify http POST /api/wish/shared/purchase --header "Content-Type: application/json" --data "{\"token\":\"$(cut -d '#' -f 2 "$(lobby-verify where)/book.link")\",\"wish_id\":\"$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).wishes.find((wish) => wish.title === process.argv[2]).id' "$(lobby-verify where)/http/book-focus.json" "Marbles")\",\"quantity\":2}" --expect-status 200`, and the family asks for five. Run `lobby-verify browser select --role combobox --name "How many you bought of Marbles" --option "5"` and `lobby-verify browser click --role button --name "Mark purchased : Marbles"`. The requests line shows `409 POST /api/wish/purchase`. Its problem takes focus too, beside the button, which is still there: `lobby-verify browser expect --role alert --text "Other shoppers already marked some of these." --state focused` and `lobby-verify browser expect --role button --name "Mark purchased : Marbles"`.
- **Refused in Your purchases.** Still the family. Mark one of two Socks: `lobby-verify browser select --role combobox --name "How many you bought of Socks" --option "1"`, `lobby-verify browser click --role button --name "Mark purchased : Socks"` and `lobby-verify browser expect --role status --text "You marked 1 purchased for Socks."`. Run `lobby-verify browser click --role button --name "Your purchases"` and `lobby-verify browser expect --role heading --name "Socks" --in "region=Your purchases"`. The other shopper marks the other one: `lobby-verify http POST /api/wish/shared/purchase --header "Content-Type: application/json" --data "{\"token\":\"$(cut -d '#' -f 2 "$(lobby-verify where)/book.link")\",\"wish_id\":\"$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).wishes.find((wish) => wish.title === process.argv[2]).id' "$(lobby-verify where)/http/book-focus.json" "Socks")\",\"quantity\":1}" --expect-status 200`. Run `lobby-verify browser select --role combobox --name "How many you bought of Socks" --option "2"` and `lobby-verify browser click --role button --name "Save count : Socks"`. The requests line shows `409 POST /api/wish/purchase`. None is left to add, but Save count stays, doing nothing until the count changes, so it keeps focus beside the problem: `lobby-verify browser expect --role alert --text "Other shoppers already marked some of these."` and `lobby-verify browser expect --role button --name "Save count : Socks" --state focused`.
- **Refused on the link, with the button left.** A shopper's page is open on the Book Fan link. Run `lobby-verify browser fresh`, `lobby-verify browser open "$(cat "$(lobby-verify where)/book.link")"` and `lobby-verify browser expect --role button --name "Mark purchased : Marbles"`. The other shopper marks one more: `lobby-verify http POST /api/wish/shared/purchase --header "Content-Type: application/json" --data "{\"token\":\"$(cut -d '#' -f 2 "$(lobby-verify where)/book.link")\",\"wish_id\":\"$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).wishes.find((wish) => wish.title === process.argv[2]).id' "$(lobby-verify where)/http/book-focus.json" "Marbles")\",\"quantity\":1}" --expect-status 200`. Run `lobby-verify browser select --role combobox --name "How many you bought of Marbles" --option "3"` and `lobby-verify browser click --role button --name "Mark purchased : Marbles"`. The requests line shows `409 POST /api/wish/shared/purchase`. The problem takes focus and keeps it while the page reads the list again behind it, and the button is still there: `lobby-verify browser expect --role alert --text "Other shoppers already marked some of these." --state focused` and `lobby-verify browser expect --role button --name "Mark purchased : Marbles"`.
- **Remove a managed list.** A Member who can add managed lists removes one while their own list stays, and focus goes to the heading, not to the other list's Remove list. Run `lobby-verify cli -- site member add keeper@example.test wish lobby-admin`, then `lobby-verify browser fresh`, `lobby-verify browser open /wish`, `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "keeper@example.test"` and `lobby-verify browser click --role button --name "Sign in"`. Run `lobby-verify browser click --role button --name "Start your list"`, `lobby-verify browser fill --role textbox --name "Name your family will see" --value "Keeper"`, `lobby-verify browser click --role button --name "Save"` and `lobby-verify browser expect --role status --text "List saved."`. Run `lobby-verify browser click --role button --name "Add a managed list"`, `lobby-verify browser fill --role textbox --name "Name your family will see" --value "Baby"`, `lobby-verify browser click --role button --name "Save"` and `lobby-verify browser expect --role heading --name "Baby's list"`. Run `lobby-verify browser click --role button --name "List settings"`, `lobby-verify browser click --role button --name "Remove list"`, `lobby-verify browser expect --role button --name "Keep the list" --state focused` and `lobby-verify browser click --role button --name "Remove list"`, then `lobby-verify browser expect --role status --text "List removed."`, `lobby-verify browser expect --role heading --name "Keeper's list" --state focused` and `lobby-verify browser expect --role button --name "Remove list" --state focused --absent --timeout 1000`.
- **A slow save.** The run's table stand-in is stopped for a moment, so a save waits as it would for a slow answer. Still the Member with their own list. Run `lobby-verify browser click --role button --name "Add a wish"`, `lobby-verify browser fill --role textbox --name "Wish title" --value "A drum"` and `lobby-verify browser click --role DisclosureTriangle --name "Tags (optional)"`, and keep how many saves the site has answered: `grep -c '"method":"PUT","path":"/api/wish/lists"' "$(lobby-verify where)/site.log" > "$(lobby-verify where)/puts-before.txt"`. Stop the table: `kill -STOP "$(node -p 'require(process.argv[1]).table.pid' "$(lobby-verify where)/run.json")"`. Run `lobby-verify browser click --role button --name "Save"`. Save keeps focus while it waits: `lobby-verify browser expect --role button --name "Saving…" --state focused --timeout 1000`. A second press sends nothing: `lobby-verify browser click --role button --name "Saving…"`. Nothing in the panel closes or changes: `lobby-verify browser click --role button --name "Cancel"`, `lobby-verify browser expect --role heading --name "Add a wish" --timeout 1000`, `lobby-verify browser fill --role textbox --name "Wish title" --value "A big drum"`, `lobby-verify browser expect --role textbox --name "Wish title" --value "A drum" --timeout 1000`, `lobby-verify browser select --role combobox --name "Priority" --option "High"` and `lobby-verify browser expect --role combobox --name "Priority" --value "No priority" --timeout 1000`. The tags stay open: `lobby-verify browser click --role DisclosureTriangle --name "Tags (optional)"` and `lobby-verify browser expect --role combobox --name "Priority" --timeout 1000`. Start the table again, even if a check above failed: `kill -CONT "$(node -p 'require(process.argv[1]).table.pid' "$(lobby-verify where)/run.json")"`. Run `lobby-verify browser expect --role status --text "Wish saved."`. The site answered one save: `lobby-verify file site.log --match '"method":"PUT"' --match '"path":"/api/wish/lists"' --count "$(( $(cat "$(lobby-verify where)/puts-before.txt") + 1 ))"`. Focus is back on the control that opened the panel: `lobby-verify browser expect --role button --name "Add a wish" --state focused`.
- **Move a wish** (`wish-move`). Continue as Keeper after the slow save. The personal list has A drum. A second list with the same name tests the labels. A purchase on a managed list tests the notice and the result. Cancel must leave the wish alone. The two confirmed moves must each send one request.

```sh
lobby-verify browser expect --role heading --name "A drum"
lobby-verify browser expect --role button --text "Move to list" --absent
lobby-verify browser click --role button --name "Add a managed list"
lobby-verify browser fill --role textbox --name "Name your family will see" --value "Keeper"
lobby-verify browser click --role button --name "Save"
lobby-verify browser click --role button --name "Add a wish"
lobby-verify browser fill --role textbox --name "Wish title" --value "A flute"
lobby-verify browser click --role button --name "Save"
lobby-verify browser click --role button --name "Mark purchased : A flute"
lobby-verify browser click --role button --name "Add a managed list"
lobby-verify browser fill --role textbox --name "Name your family will see" --value "Piper"
lobby-verify browser click --role button --name "Save"
lobby-verify browser expect --role heading --name "A flute" --absent
lobby-verify browser click --role button --name "Keeper Managed list"
lobby-verify browser click --role button --name "Move to list: A flute"
lobby-verify browser expect --role radio --count 2
lobby-verify browser expect --text "purchase marks"
lobby-verify browser click --role radio --name "Piper Managed list"
lobby-verify browser click --role button --name "Cancel"
lobby-verify browser expect --role button --name "Move to list: A flute" --state focused
lobby-verify browser expect --role button --name "Undo purchased : A flute"
lobby-verify file site.log --match '"path":"/api/wish/move"' --match 'Mozilla/' --none
lobby-verify browser click --role button --name "Move to list: A flute"
lobby-verify browser click --role radio --name "Piper Managed list"
lobby-verify browser click --role button --name "Move wish"
lobby-verify browser expect --role heading --name "A flute" --absent
lobby-verify browser click --role button --name "Piper Managed list"
lobby-verify browser expect --role button --name "Mark purchased : A flute"
lobby-verify browser click --role button --name "Move to list: A flute"
lobby-verify browser expect --role radio --name "Keeper Managed list" --state unchecked
lobby-verify browser click --role radio --name "Keeper Your list"
lobby-verify browser click --role button --name "Move wish"
lobby-verify browser expect --role heading --name "A flute" --absent
lobby-verify browser open /wish
lobby-verify browser expect --role button --name "Keeper Your list" --state pressed
lobby-verify browser expect --role heading --name "A drum"
lobby-verify browser expect --role heading --name "A flute"
lobby-verify browser expect --role button --text "Mark purchased" --absent
lobby-verify file site.log --match '"path":"/api/wish/move"' --match '"status":200' --match 'Mozilla/' --count 2
```

- **Hold a wish** (`wish-hold`). Use a fresh signed-in run or continue after the steps above. The three new Members must be absent at the start. Gardener lists A trowel and Seed packets, which she wants two of, and shares the list. Holder holds one unit, and Buyer, the guest and Gardener each look. Every step goes through the page, except the guest's purchase requests and the fixture. Report those separately.

```sh
lobby-verify cli -- site member add gardener@example.test wish
lobby-verify cli -- site member add holder@example.test wish
lobby-verify cli -- site member add buyer@example.test wish
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "gardener@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser click --role button --name "Start your list"
lobby-verify browser fill --role textbox --name "Name your family will see" --value "Gardener"
lobby-verify browser click --role button --name "Save"
lobby-verify browser expect --role status --text "List saved."
lobby-verify browser click --role button --name "Add a wish"
lobby-verify browser fill --role textbox --name "Wish title" --value "A trowel"
lobby-verify browser click --role button --name "Save"
lobby-verify browser expect --role heading --name "A trowel"
lobby-verify browser click --role button --name "Add a wish"
lobby-verify browser fill --role textbox --name "Wish title" --value "Seed packets"
lobby-verify browser fill --role spinbutton --name "Quantity" --value "2"
lobby-verify browser click --role button --name "Save"
lobby-verify browser expect --role heading --name "Seed packets"
lobby-verify browser click --role button --name "Share"
lobby-verify browser click --role button --name "Turn on sharing"
lobby-verify browser expect --role textbox --name "Share link" --value-contains "/wish/shared#"
grep -ho "/wish/shared#[0-9a-f]\{64\}" "$(lobby-verify where)"/*.aria.txt | tail -n 1 | tee "$(lobby-verify where)/trowel.link" | grep -c shared
lobby-verify browser click --role button --name "Done"
lobby-verify http GET /api/wish --as-browser --expect-status 200 --save gardener-before.json
```

  Holder holds the trowel. Holding spends no unit: the wish is still Available to mark purchased, and focus goes to **Release hold**, the control that now answers the same wish.

```sh
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "holder@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser click --role button --name "Gardener"
lobby-verify browser expect --role button --name "Release hold : A trowel" --absent --timeout 1000
lobby-verify browser expect --role button --name "Hold for 24 hours : A trowel"
lobby-verify browser expect --role button --name "Hold for 24 hours : Seed packets"
lobby-verify browser click --role button --name "Hold for 24 hours : A trowel"
lobby-verify browser expect --role status --text "Holding one of A trowel for you for 24 hours."
lobby-verify browser expect --role button --name "Release hold : A trowel" --state focused
lobby-verify browser expect --role button --name "Mark purchased : A trowel"
lobby-verify browser expect --role paragraph --text "Held for you until"
```

  Buyer, another Member, sees the trowel held and cannot buy it, hold it or release it. The list count and Find a gift both leave it out of Available, and **Any** brings it back, still held.

```sh
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "buyer@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser click --role button --name "Gardener"
lobby-verify browser expect --role paragraph --text "On hold for now." --in "region=Gardener's list"
lobby-verify browser expect --role button --name "Mark purchased : A trowel" --absent --timeout 1000
lobby-verify browser expect --role button --name "Hold for 24 hours : A trowel" --absent --timeout 1000
lobby-verify browser expect --role button --name "Release hold : A trowel" --absent --timeout 1000
lobby-verify browser expect --role button --name "Hold for 24 hours : Seed packets"
lobby-verify browser expect --role paragraph --text "Held for you" --absent --timeout 1000
lobby-verify browser expect --role status --text "2 wishes, 1 still available."
lobby-verify browser click --role button --name "Find a gift"
lobby-verify browser expect --role heading --name "A trowel" --absent --timeout 1000
lobby-verify browser expect --role heading --name "Seed packets"
lobby-verify browser select --role combobox --name "Purchase status" --option "Any"
lobby-verify browser expect --role heading --name "A trowel"
lobby-verify browser expect --role paragraph --text "On hold for now."
```

  A guest on the Share link sees it held, with no one named and no way to hold. Its purchase request, which a page would not offer, is refused as held.

```sh
lobby-verify browser fresh
lobby-verify browser open /lobby
lobby-verify browser open "$(cat "$(lobby-verify where)/trowel.link")"
lobby-verify browser expect --role heading --name "A trowel"
lobby-verify browser expect --role paragraph --text "On hold for now." --in list
lobby-verify browser expect --role button --name "Mark purchased : A trowel" --absent --timeout 1000
lobby-verify browser expect --role button --text "Hold for 24 hours" --absent --timeout 1000
lobby-verify browser expect --role button --name "Mark purchased : Seed packets"
lobby-verify browser expect --role status --text "2 wishes, 1 still available."
lobby-verify http POST /api/wish/shared --header "Content-Type: application/json" --data "{\"token\":\"$(cut -d '#' -f 2 "$(lobby-verify where)/trowel.link")\"}" --expect-status 200 --save trowel-shared.json
lobby-verify http POST /api/wish/shared/purchase --header "Content-Type: application/json" --data "{\"token\":\"$(cut -d '#' -f 2 "$(lobby-verify where)/trowel.link")\",\"wish_id\":\"$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).wishes.find((wish) => wish.title === process.argv[2]).id' "$(lobby-verify where)/http/trowel-shared.json" "A trowel")\",\"purchased\":true}" --expect-status 409 --expect-body '"code":"held"'
```

  Gardener, the recipient, sees nothing: no hold on her list or on her own Share link, and the answer her page reads is the one it read before, byte for byte.

```sh
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "gardener@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser expect --role heading --name "A trowel" --in "region=Gardener's list"
lobby-verify browser expect --role paragraph --text "hold" --absent --timeout 1000
lobby-verify browser expect --role button --text "hold" --absent --timeout 1000
lobby-verify http GET /api/wish --as-browser --expect-status 200 --save gardener-after.json
cmp "$(lobby-verify where)/http/gardener-before.json" "$(lobby-verify where)/http/gardener-after.json"
lobby-verify browser open "$(cat "$(lobby-verify where)/trowel.link")"
lobby-verify browser expect --role paragraph --text "This is your list, so purchase marks are hidden."
lobby-verify browser expect --role paragraph --text "On hold" --absent --timeout 1000
```

  Holder finds the hold, and only the hold, under Your purchases, and releases it there. The wish leaves the page, focus goes to its heading, and the answer holds nothing.

```sh
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "holder@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser click --role button --name "Your purchases"
lobby-verify browser expect --role heading --name "A trowel" --in "region=Your purchases"
lobby-verify browser expect --role paragraph --text "Held for you until" --in "region=Your purchases"
lobby-verify browser expect --role heading --name "Seed packets" --in "region=Your purchases" --absent --timeout 1000
lobby-verify browser click --role button --name "Release hold : A trowel"
lobby-verify browser expect --role heading --name "A trowel" --in "region=Your purchases" --absent --timeout 1000
lobby-verify browser expect --role status --text "Released your hold on A trowel."
lobby-verify http GET /api/wish --as-browser --expect-status 200 --save holder-released.json
lobby-verify file http/holder-released.json --match "held" --none
```

  The hold ends. A run cannot wait a day, so the fixture `wish-hold-ends` moves it to a past instant, as the day going by would. Buyer reads the list again with no trace of it, and buys the trowel. Holder, reading it again, sees it purchased and no hold.

```sh
lobby-verify browser click --role button --name "Gardener"
lobby-verify browser click --role button --name "Hold for 24 hours : A trowel"
lobby-verify browser expect --role status --text "Holding one of A trowel for you for 24 hours."
lobby-verify fixture wish-hold-ends gardener@example.test "A trowel" 2026-12-01T00:00:00Z
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "buyer@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser click --role button --name "Gardener"
lobby-verify browser expect --role paragraph --text "hold" --absent --timeout 1000
lobby-verify browser expect --role status --text "2 wishes, 2 still available."
lobby-verify browser click --role button --name "Mark purchased : A trowel"
lobby-verify browser expect --role status --text "Marked A trowel purchased."
lobby-verify browser expect --role paragraph --text "Purchased" --in "region=Gardener's list"
lobby-verify http GET /api/wish --as-browser --expect-status 200 --save buyer-after.json
lobby-verify file http/buyer-after.json --match "hold" --none
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "holder@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser click --role button --name "Gardener"
lobby-verify browser expect --role paragraph --text "Held for you" --absent --timeout 1000
lobby-verify browser expect --role button --name "Release hold : A trowel" --absent --timeout 1000
lobby-verify browser expect --role paragraph --text "Purchased" --in "region=Gardener's list"
```

  Quantity two. Holder holds one of the Seed packets, which tells the wish how many are held without telling it who by. The guest buys one. The unit left is Holder's, so Buyer and the guest are refused it and Holder's own **Mark purchased** spends the hold on exactly one unit, not two.

```sh
lobby-verify browser click --role button --name "Hold for 24 hours : Seed packets"
lobby-verify browser expect --role status --text "Holding one of Seed packets for you for 24 hours."
lobby-verify browser expect --role paragraph --text "0 of 2 purchased"
lobby-verify browser expect --role paragraph --text "Held for you until"
lobby-verify browser expect --role button --name "Release hold : Seed packets" --state focused
lobby-verify browser expect --role combobox --name "How many you bought of Seed packets" --value "1"
lobby-verify browser fresh
lobby-verify browser open /lobby
lobby-verify browser open "$(cat "$(lobby-verify where)/trowel.link")"
lobby-verify browser expect --role paragraph --text "1 on hold for now." --in list
lobby-verify browser click --role button --name "Mark purchased : Seed packets"
lobby-verify browser expect --role status --text "You marked 1 purchased for Seed packets."
lobby-verify browser expect --role paragraph --text "1 of 2 purchased, 1 by you"
lobby-verify browser expect --role button --name "Hold for 24 hours" --absent --timeout 1000
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "buyer@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser click --role button --name "Gardener"
lobby-verify browser expect --role paragraph --text "1 of 2 purchased"
lobby-verify browser expect --role paragraph --text "1 on hold for now."
lobby-verify browser expect --role button --name "Mark purchased : Seed packets" --absent --timeout 1000
lobby-verify browser expect --role button --name "Hold for 24 hours : Seed packets" --absent --timeout 1000
lobby-verify browser expect --role status --text "2 wishes, 0 still available."
lobby-verify http POST /api/wish/shared --header "Content-Type: application/json" --data "{\"token\":\"$(cut -d '#' -f 2 "$(lobby-verify where)/trowel.link")\"}" --expect-status 200 --save trowel-shared-two.json
lobby-verify http POST /api/wish/shared/purchase --header "Content-Type: application/json" --data "{\"token\":\"$(cut -d '#' -f 2 "$(lobby-verify where)/trowel.link")\",\"wish_id\":\"$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).wishes.find((wish) => wish.title === process.argv[2]).id' "$(lobby-verify where)/http/trowel-shared-two.json" "Seed packets")\",\"quantity\":1}" --expect-status 409 --expect-body '"code":"held"'
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "holder@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser click --role button --name "Gardener"
lobby-verify browser expect --role paragraph --text "Held for you until"
lobby-verify browser expect --role paragraph --text "1 of 2 purchased"
lobby-verify browser click --role button --name "Mark purchased : Seed packets"
lobby-verify browser expect --role status --text "You marked 1 purchased for Seed packets."
lobby-verify browser expect --role paragraph --text "Purchased" --in "region=Gardener's list" --count 2
lobby-verify browser expect --role paragraph --text "You marked 1." --in "region=Gardener's list"
lobby-verify browser expect --role paragraph --text "hold" --absent --timeout 1000
lobby-verify browser open /wish
lobby-verify browser click --role button --name "Gardener"
lobby-verify browser expect --role paragraph --text "You marked 1." --in "region=Gardener's list"
lobby-verify browser expect --role paragraph --text "hold" --absent --timeout 1000
lobby-verify http GET /api/wish --as-browser --expect-status 200 --save holder-final.json
lobby-verify file http/holder-final.json --match "hold" --none
```

- **Find a gift** (`wish-find`). Use a fresh signed-in run or continue after the steps above. The three new Members must be absent at the start. Niece adds five wishes and moves one to Received. Neither of Nephew’s two wishes has the Under $25 tag. Gifter creates a personal list and manages Cousin’s list. One fixture request saves a second Paint set on Cousin’s list with the same ID as Niece’s. Report this setup step separately. All shopping actions go through the page.

```sh
lobby-verify cli -- site member add niece@example.test wish
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "niece@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser click --role button --name "Start your list"
lobby-verify browser fill --role textbox --name "Name your family will see" --value "Niece"
lobby-verify browser click --role button --name "Save"
lobby-verify browser click --role button --name "Add a wish"
lobby-verify browser fill --role textbox --name "Wish title" --value "Paint set"
lobby-verify browser click --role DisclosureTriangle --name "Tags (optional)"
lobby-verify browser select --role combobox --name "Budget" --option 'Under $25'
lobby-verify browser fill --role combobox --name "Occasion" --value "Birthday"
lobby-verify browser click --role button --name "Save"
lobby-verify browser click --role button --name "Add a wish"
lobby-verify browser fill --role textbox --name "Wish title" --value "Telescope"
lobby-verify browser click --role DisclosureTriangle --name "Tags (optional)"
lobby-verify browser select --role combobox --name "Budget" --option '$100 or more'
lobby-verify browser fill --role combobox --name "Occasion" --value "Birthday"
lobby-verify browser click --role button --name "Save"
lobby-verify browser click --role button --name "Add a wish"
lobby-verify browser fill --role textbox --name "Wish title" --value "Sticker book"
lobby-verify browser click --role button --name "Save"
lobby-verify browser click --role button --name "Add a wish"
lobby-verify browser fill --role textbox --name "Wish title" --value "Hair clips"
lobby-verify browser fill --role spinbutton --name "Quantity" --value "2"
lobby-verify browser click --role DisclosureTriangle --name "Tags (optional)"
lobby-verify browser select --role combobox --name "Budget" --option 'Under $25'
lobby-verify browser click --role button --name "Save"
lobby-verify browser click --role button --name "Add a wish"
lobby-verify browser fill --role textbox --name "Wish title" --value "Old doll"
lobby-verify browser click --role DisclosureTriangle --name "Tags (optional)"
lobby-verify browser select --role combobox --name "Budget" --option 'Under $25'
lobby-verify browser click --role button --name "Save"
lobby-verify browser click --role button --name "Mark received: Old doll"
lobby-verify browser expect --role status --text "Moved “Old doll” to Received."
lobby-verify cli -- site member add nephew@example.test wish
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "nephew@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser click --role button --name "Start your list"
lobby-verify browser fill --role textbox --name "Name your family will see" --value "Nephew"
lobby-verify browser click --role button --name "Save"
lobby-verify browser click --role button --name "Add a wish"
lobby-verify browser fill --role textbox --name "Wish title" --value "Board game"
lobby-verify browser click --role DisclosureTriangle --name "Tags (optional)"
lobby-verify browser select --role combobox --name "Budget" --option '$50 to $99'
lobby-verify browser fill --role combobox --name "Occasion" --value "Birthday"
lobby-verify browser click --role button --name "Save"
lobby-verify browser click --role button --name "Add a wish"
lobby-verify browser fill --role textbox --name "Wish title" --value "Kite"
lobby-verify browser click --role button --name "Save"
lobby-verify browser expect --role heading --name "Kite"
lobby-verify cli -- site member add gifter@example.test wish lobby-admin
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "gifter@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser click --role button --name "Start your list"
lobby-verify browser fill --role textbox --name "Name your family will see" --value "Gifter"
lobby-verify browser click --role button --name "Save"
lobby-verify browser click --role button --name "Add a wish"
lobby-verify browser fill --role textbox --name "Wish title" --value "Gift wrap"
lobby-verify browser click --role DisclosureTriangle --name "Tags (optional)"
lobby-verify browser select --role combobox --name "Budget" --option 'Under $25'
lobby-verify browser click --role button --name "Save"
lobby-verify browser click --role button --name "Add a managed list"
lobby-verify browser fill --role textbox --name "Name your family will see" --value "Cousin"
lobby-verify browser click --role button --name "Save"
lobby-verify browser click --role button --name "Add a wish"
lobby-verify browser fill --role textbox --name "Wish title" --value "Bubbles"
lobby-verify browser click --role button --name "Save"
lobby-verify browser expect --role heading --name "Bubbles"
lobby-verify http GET /api/wish --as-browser --expect-status 200 --save find-family.json
lobby-verify http PUT /api/wish/lists --as-browser --header "Content-Type: application/json" --data "$(node -e 'const { lists } = JSON.parse(require("fs").readFileSync(process.argv[1])); const paint = lists.find((l) => l.name === "Niece").wishes.find((w) => w.title === "Paint set"); const { id, kind, name, revision, wishes } = lists.find((l) => l.name === "Cousin"); const keep = ({ id, title, budget, occasion, quantity }) => ({ id, title, budget, occasion, quantity }); console.log(JSON.stringify({ id, kind, name, revision, wishes: [...wishes.map(keep), { id: paint.id, title: "Paint set", budget: "under-25" }] }))' "$(lobby-verify where)/http/find-family.json")" --expect-status 200
lobby-verify http GET /api/wish --as-browser --expect-status 200 --save find-same-id.json
node -e 'const { lists } = JSON.parse(require("fs").readFileSync(process.argv[1])); const id = (name) => lists.find((l) => l.name === name).wishes.find((w) => w.title === "Paint set").id; process.exit(id("Niece") === id("Cousin") ? 0 : 1)' "$(lobby-verify where)/http/find-same-id.json"
```

  Gifter reads the lists again and opens Find a gift. First the control: their own Under $25 wish is on their own list. Every wish of Niece's, Nephew's and Cousin's lists shows, on Available, and neither Gift wrap nor Old doll does. Under $25 then holds on every list: Nephew's list, which has none, shows nothing.

```sh
lobby-verify browser open /wish
lobby-verify browser expect --role heading --name "Gift wrap" --in "region=Gifter’s list"
lobby-verify browser expect --role heading --name "Find a gift" --absent --timeout 1000
lobby-verify browser click --role button --name "Find a gift"
lobby-verify browser expect --role button --name "Find a gift" --state pressed
lobby-verify browser expect --role heading --name "Find a gift"
lobby-verify browser expect --role button --name "Start your list" --in "region=Find a gift" --absent --timeout 1000
lobby-verify browser expect --role combobox --name "Purchase status" --value "Available"
lobby-verify browser expect --role heading --name "Paint set" --in "region=Niece"
lobby-verify browser expect --role heading --name "Telescope" --in "region=Niece"
lobby-verify browser expect --role heading --name "Sticker book" --in "region=Niece"
lobby-verify browser expect --role heading --name "Hair clips" --in "region=Niece"
lobby-verify browser expect --role heading --name "Board game" --in "region=Nephew"
lobby-verify browser expect --role heading --name "Kite" --in "region=Nephew"
lobby-verify browser expect --role heading --name "Bubbles" --in "region=Cousin Managed list"
lobby-verify browser expect --role heading --name "Paint set" --in "region=Cousin Managed list"
lobby-verify browser expect --role heading --name "Old doll" --absent --timeout 1000
lobby-verify browser expect --role heading --name "Gift wrap" --absent --timeout 1000
lobby-verify browser select --role combobox --name "Budget" --option 'Under $25'
lobby-verify browser expect --role status --text ", 3 still available."
lobby-verify browser expect --role heading --name "Paint set" --in "region=Niece"
lobby-verify browser expect --role heading --name "Hair clips" --in "region=Niece"
lobby-verify browser expect --role heading --name "Paint set" --in "region=Cousin Managed list"
lobby-verify browser expect --role heading --name "Telescope" --absent --timeout 1000
lobby-verify browser expect --role heading --name "Sticker book" --absent --timeout 1000
lobby-verify browser expect --role heading --name "Bubbles" --absent --timeout 1000
lobby-verify browser expect --role region --name "Nephew" --absent --timeout 1000
```

  **Show in list** opens Niece's list with focus on Hair clips, and the header offers the way back. One of the two is bought there. Back, the search is as it was, Hair clips still shows as available, with the new count, and focus is on its Show in list.

```sh
lobby-verify browser expect --role button --name "Back to Find a gift" --absent --timeout 1000
lobby-verify browser click --role button --name "Show in list : Hair clips, Niece"
lobby-verify browser expect --role heading --name "Niece’s list"
lobby-verify browser expect --role heading --name "Hair clips" --state focused
lobby-verify browser expect --role button --name "Back to Find a gift"
lobby-verify browser select --role combobox --name "How many you bought of Hair clips" --option "1"
lobby-verify browser click --role button --name "Mark purchased : Hair clips"
lobby-verify browser expect --role status --text "You marked 1 purchased for Hair clips."
lobby-verify browser click --role button --name "Back to Find a gift"
lobby-verify browser expect --role combobox --name "Budget" --value 'Under $25'
lobby-verify browser expect --role combobox --name "Purchase status" --value "Available"
lobby-verify browser expect --role paragraph --text "1 of 2 purchased, 1 by you" --in "region=Niece"
lobby-verify browser expect --role button --name "Show in list : Hair clips, Niece" --state focused
lobby-verify browser expect --role button --name "Back to Find a gift" --absent --timeout 1000
```

  Filter by Birthday and buy Niece’s Paint set. The search should keep both filters and report no matches. Clear Occasion to find Cousin’s Paint set under the same ID. Enter opens it and Tab reaches its purchase control. After you return, Shift+Tab reaches **Reset search**, then Occasion.

```sh
lobby-verify browser select --role combobox --name "Occasion" --option "Birthday"
lobby-verify browser expect --role region --name "Cousin Managed list" --absent --timeout 1000
lobby-verify browser expect --role paragraph --text "No wishes match these filters." --absent --timeout 1000
lobby-verify browser click --role button --name "Show in list : Paint set, Niece"
lobby-verify browser expect --role heading --name "Paint set" --state focused
lobby-verify browser click --role button --name "Mark purchased : Paint set"
lobby-verify browser expect --role status --text "Marked Paint set purchased."
lobby-verify browser click --role button --name "Back to Find a gift"
lobby-verify browser expect --role paragraph --text "No wishes match these filters."
lobby-verify browser expect --role status --text "Showing 0 of"
lobby-verify browser expect --role combobox --name "Budget" --value 'Under $25'
lobby-verify browser expect --role combobox --name "Occasion" --value "Birthday"
lobby-verify browser expect --role heading --name "Find a gift" --state focused
lobby-verify browser select --role combobox --name "Occasion" --option "Any"
lobby-verify browser expect --role heading --name "Paint set" --in "region=Cousin Managed list"
lobby-verify browser expect --role heading --name "Paint set" --in "region=Niece" --absent --timeout 1000
lobby-verify browser click --role button --name "Show in list : Paint set, Cousin"
lobby-verify browser expect --role heading --name "Cousin’s list"
lobby-verify browser expect --role heading --name "Paint set" --state focused
lobby-verify browser expect --role button --name "Mark purchased : Paint set" --in "region=Cousin’s list"
lobby-verify browser click --role button --name "Back to Find a gift"
lobby-verify browser expect --role button --name "Show in list : Paint set, Cousin" --state focused
lobby-verify browser press --key Enter
lobby-verify browser expect --role heading --name "Paint set" --state focused
lobby-verify browser press --key Tab
lobby-verify browser expect --role button --name "Mark purchased : Paint set" --state focused
lobby-verify browser click --role button --name "Back to Find a gift"
lobby-verify browser press --key Shift+Tab
lobby-verify browser expect --role button --name "Reset search" --state focused
lobby-verify browser press --key Shift+Tab
lobby-verify browser expect --role combobox --name "Occasion" --state focused
```

  Search for Hair clips. Open another list, then return through the picker and check that Search and Budget still hold their values. **Reset search** should focus the empty field and restore the defaults. Remove Niece from the local fixture and reload. Only the other recipients should remain.

```sh
lobby-verify browser fill --role searchbox --name "Search" --value "clips"
lobby-verify browser expect --role heading --name "Hair clips" --in "region=Niece"
lobby-verify browser expect --role region --name "Cousin Managed list" --absent --timeout 1000
lobby-verify browser click --role button --name "Cousin Managed list"
lobby-verify browser expect --role button --name "Back to Find a gift" --absent --timeout 1000
lobby-verify browser click --role button --name "Find a gift"
lobby-verify browser expect --role searchbox --name "Search" --value "clips"
lobby-verify browser expect --role combobox --name "Budget" --value 'Under $25'
lobby-verify browser click --role button --name "Reset search"
lobby-verify browser expect --role searchbox --name "Search" --state focused
lobby-verify browser expect --role combobox --name "Budget" --value "Any"
lobby-verify browser expect --role combobox --name "Purchase status" --value "Available"
lobby-verify browser expect --role heading --name "Board game" --in "region=Nephew"
lobby-verify browser expect --role button --name "Reset search" --absent --timeout 1000
lobby-verify cli -- site member remove niece@example.test
lobby-verify browser open /wish
lobby-verify browser click --role button --name "Find a gift"
lobby-verify browser expect --role combobox --name "Budget" --value "Any"
lobby-verify browser expect --role heading --name "Board game" --in "region=Nephew"
lobby-verify browser expect --role heading --name "Paint set" --in "region=Cousin Managed list"
lobby-verify browser expect --role region --name "Niece" --absent --timeout 1000
lobby-verify browser expect --role heading --name "Hair clips" --absent --timeout 1000
lobby-verify http GET /api/wish --as-browser --expect-status 200 --save find-after-remove.json
lobby-verify file http/find-after-remove.json --match '"name":"Niece"' --none
```

- **Whose wish?** (`wish-game`). Production hides the game. A local run shows it, as the dev site does. Use a fresh signed-in run. Follow the opening control, start a list, and add just **A kite** as above. Expect one round. The first snapshot should show the wish without the list name or any shopping controls. Right Arrow should do nothing before the reveal.

```sh
lobby-verify browser click --role button --name "Play Whose wish?"
lobby-verify browser expect --text "A kite"
lobby-verify browser press --key ArrowRight
lobby-verify browser expect --text "Kite Fan" --absent --timeout 600
lobby-verify browser press --key Space
lobby-verify browser expect --text "Kite Fan"
lobby-verify browser press --key Escape
lobby-verify browser expect --role button --name "Play Whose wish?" --state focused
```

- **Choose a list's editors** (`wish-editors`). Use a fresh signed-in run: the first check needs Organizer to be the only Member with Wish Lists. Organizer is the Owner and keeps a list for Robin. Mom has a list of their own, and Uncle has none. Organizer names Mom, then takes Mom off and names Uncle. Each `http` request here is a save or a read that a page would not offer, made with the signed-in Member's own session.

```sh
lobby-verify cli -- site member add organizer@example.test wish lobby-admin
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "organizer@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser click --role button --name "Add a managed list"
lobby-verify browser fill --role textbox --name "Name your family will see" --value "Robin"
lobby-verify browser click --role button --name "Save"
lobby-verify browser expect --role status --text "List saved."
lobby-verify browser expect --role paragraph --text "Also edited by" --absent --timeout 1000
lobby-verify browser click --role button --name "List settings"
lobby-verify browser click --role button --name "Editors"
lobby-verify browser expect --role heading --name "Editors of Robin's list" --state focused
lobby-verify browser expect --role status --text "Nobody else has Wish Lists access yet."
lobby-verify browser expect --role checkbox --absent --timeout 1000
lobby-verify browser click --role button --name "Cancel"
lobby-verify cli -- site member add mom@example.test wish
lobby-verify cli -- site member add uncle@example.test wish
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "mom@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser click --role button --name "Start your list"
lobby-verify browser fill --role textbox --name "Name your family will see" --value "Mom"
lobby-verify browser click --role button --name "Save"
lobby-verify browser expect --role status --text "List saved."
lobby-verify browser click --role button --name "Add a wish"
lobby-verify browser fill --role textbox --name "Wish title" --value "A scarf"
lobby-verify browser click --role button --name "Save"
lobby-verify browser expect --role heading --name "A scarf"
lobby-verify browser expect --role button --text "Move to list" --absent --timeout 1000
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "organizer@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser click --role button --name "Robin Managed list"
lobby-verify browser click --role button --name "List settings"
lobby-verify browser click --role button --name "Editors"
lobby-verify browser expect --role checkbox --name "uncle@example.test No list yet" --state unchecked
lobby-verify browser expect --role checkbox --text "organizer@example.test" --absent --timeout 1000
lobby-verify browser expect --role status --text "Nobody else has Wish Lists access yet." --absent --timeout 1000
lobby-verify browser click --role checkbox --name "Mom mom@example.test"
lobby-verify browser expect --role checkbox --name "Mom mom@example.test" --state checked
lobby-verify browser click --role button --name "Save editors"
lobby-verify browser expect --role status --text "Editors saved."
lobby-verify browser expect --role button --name "Editors" --state focused
lobby-verify browser expect --role paragraph --text "Also edited by Mom"
lobby-verify browser click --role button --name "Add a managed list"
lobby-verify browser expect --role textbox --name "Name your family will see"
lobby-verify browser expect --role paragraph --text "Also edited by" --absent --timeout 1000
lobby-verify browser click --role button --name "Cancel"
lobby-verify browser expect --role paragraph --text "Also edited by Mom"
lobby-verify http GET /api/wish --as-browser --expect-status 200 --save editors-organizer.json
node -p 'const { id, revision } = JSON.parse(require("fs").readFileSync(process.argv[1])).lists.find((list) => list.name === "Robin"); JSON.stringify({ id, revision, emails: ["mom@example.test", "organizer@example.test"] })' "$(lobby-verify where)/http/editors-organizer.json" > "$(lobby-verify where)/robin-editors.json"
lobby-verify http GET "/api/wish/editors?id=$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).id' "$(lobby-verify where)/robin-editors.json")" --as-browser --expect-status 200 --expect-body '"email":"mom@example.test","name":"Mom","assigned":true' --save choices-before.json
lobby-verify file http/choices-before.json --match "organizer@example.test" --none
lobby-verify http POST /api/wish/editors --as-browser --header "Content-Type: application/json" --data "$(cat "$(lobby-verify where)/robin-editors.json")" --expect-status 400 --expect-body '"code":"bad_request","message":"choose editors from the Members with Wish Lists"'
lobby-verify http GET "/api/wish/editors?id=$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).id' "$(lobby-verify where)/robin-editors.json")" --as-browser --expect-status 200 --save choices-after.json
cmp "$(lobby-verify where)/http/choices-before.json" "$(lobby-verify where)/http/choices-after.json"
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "mom@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser click --role button --name "Robin Managed list"
lobby-verify browser expect --role paragraph --text "Also edited by Craig"
lobby-verify browser click --role button --name "List settings"
lobby-verify browser expect --role button --name "Rename"
lobby-verify browser expect --role button --name "Remove list" --absent --timeout 1000
lobby-verify browser expect --role button --name "Editors" --absent --timeout 1000
lobby-verify browser click --role button --name "Add a wish"
lobby-verify browser fill --role textbox --name "Wish title" --value "A drum"
lobby-verify browser click --role button --name "Save"
lobby-verify browser expect --role heading --name "A drum" --in "region=Robin's list"
lobby-verify browser expect --role paragraph --text "Also edited by Craig"
lobby-verify browser click --role button --name "Mom Your list"
lobby-verify browser click --role button --name "Move to list: A scarf"
lobby-verify browser click --role radio --name "Robin Managed list"
lobby-verify browser click --role button --name "Move wish"
lobby-verify browser expect --role status --text "Moved"
lobby-verify browser expect --role heading --name "A scarf" --absent
lobby-verify browser click --role button --name "Robin Managed list"
lobby-verify browser expect --role heading --name "A scarf" --in "region=Robin's list"
lobby-verify http GET /api/wish --as-browser --expect-status 200 --expect-body '"editors":{"names":[]}' --save editors-mom.json
lobby-verify file http/editors-mom.json --match "@" --none
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "uncle@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser click --role button --name "Robin Managed list"
lobby-verify browser expect --role heading --name "A drum" --in "region=Robin's list"
lobby-verify browser expect --role button --name "Add a wish" --absent --timeout 1000
lobby-verify browser expect --role button --name "Edit A drum" --absent --timeout 1000
lobby-verify browser expect --role paragraph --text "Also edited by" --absent --timeout 1000
lobby-verify http GET /api/wish --as-browser --expect-status 200 --save editors-uncle.json
lobby-verify file http/editors-uncle.json --match '"editors"' --none
node -p 'const { id, kind, name, revision, wishes } = JSON.parse(require("fs").readFileSync(process.argv[1])).lists.find((list) => list.name === "Robin"); JSON.stringify({ id, kind, name, revision, wishes: wishes.map(({ id, title }) => ({ id, title })) })' "$(lobby-verify where)/http/editors-uncle.json" > "$(lobby-verify where)/robin-save.json"
lobby-verify http PUT /api/wish/lists --as-browser --header "Content-Type: application/json" --data "$(cat "$(lobby-verify where)/robin-save.json")" --expect-status 403 --expect-body '"code":"not_editable"'
lobby-verify http GET "/api/wish/editors?id=$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).id' "$(lobby-verify where)/robin-save.json")" --as-browser --expect-status 403 --expect-body '"code":"not_editable"'
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "organizer@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser click --role button --name "Robin Managed list"
lobby-verify browser click --role button --name "List settings"
lobby-verify browser click --role button --name "Editors"
lobby-verify browser click --role checkbox --name "Mom mom@example.test"
lobby-verify browser click --role button --name "Save editors"
lobby-verify browser expect --role status --text "Editors saved."
lobby-verify browser expect --role paragraph --text "Also edited by" --absent --timeout 1000
lobby-verify browser click --role button --name "Editors"
lobby-verify browser click --role checkbox --name "uncle@example.test No list yet"
lobby-verify browser click --role button --name "Save editors"
lobby-verify browser expect --role paragraph --text "Also edited by 1 other person"
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "mom@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser click --role button --name "Robin Managed list"
lobby-verify browser expect --role heading --name "A scarf" --in "region=Robin's list"
lobby-verify browser expect --role button --name "Add a wish" --absent --timeout 1000
lobby-verify http GET /api/wish --as-browser --expect-status 200 --save editors-after.json
node -p 'const { id, kind, name, revision, wishes } = JSON.parse(require("fs").readFileSync(process.argv[1])).lists.find((list) => list.name === "Robin"); JSON.stringify({ id, kind, name, revision, wishes: wishes.map(({ id, title }) => ({ id, title })) })' "$(lobby-verify where)/http/editors-after.json" > "$(lobby-verify where)/robin-save.json"
lobby-verify http PUT /api/wish/lists --as-browser --header "Content-Type: application/json" --data "$(cat "$(lobby-verify where)/robin-save.json")" --expect-status 403 --expect-body '"code":"not_editable"'
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "uncle@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser click --role button --name "Robin Managed list"
lobby-verify browser expect --role paragraph --text "Also edited by Craig"
lobby-verify browser click --role button --name "Start your list"
lobby-verify browser expect --role textbox --name "Name your family will see"
lobby-verify browser expect --role paragraph --text "Also edited by" --absent --timeout 1000
lobby-verify browser click --role button --name "Cancel"
lobby-verify browser expect --role paragraph --text "Also edited by Craig"
```

- **Keyed buyer keys and rekeying** (`wish-buyer-key`). Use a fresh signed-in run (`lobby-verify launch --sign-in`, keep `LOBBY_VERIFY_RUN` on every command, then `lobby-verify doctor`). Give no wish a Product link. Add the Owner and two Members with `wish`. The Owner starts a personal list with a wish of quantity 3 and a second wish. The first Member marks one unit and holds the second wish. `lobby-verify buyer-keys` reads the whole table stand-in, without asking the site, and looks everywhere in it for every Member's unkeyed SHA-256 (`"member\x00" + email + "\x00" + generation`). It prints counts only. `lobby-verify fixture wish-old-keys` puts the mark and hold back under old keys, so the recipe can show that their shopper keeps them and drive `site wish rekey`.

```sh
lobby-verify cli -- site member add owner@example.test wish lobby-admin
lobby-verify cli -- site member add shopper1@example.test wish
lobby-verify cli -- site member add shopper2@example.test wish
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "owner@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser click --role button --name "Start your list"
lobby-verify browser fill --role textbox --name "Name your family will see" --value "Owner"
lobby-verify browser click --role button --name "Save"
lobby-verify browser expect --role status --text "List saved."
lobby-verify browser click --role button --name "Add a wish"
lobby-verify browser fill --role textbox --name "Wish title" --value "Kites"
lobby-verify browser fill --role spinbutton --name "Quantity" --value "3"
lobby-verify browser click --role button --name "Save"
lobby-verify browser expect --role heading --name "Kites"
lobby-verify browser click --role button --name "Add a wish"
lobby-verify browser fill --role textbox --name "Wish title" --value "A book"
lobby-verify browser click --role button --name "Save"
lobby-verify browser expect --role heading --name "A book"
lobby-verify http GET /api/wish --as-browser --expect-status 200 --save owner-rekey-before.json
```

  Shopper 1 marks one of the three Kites and holds A book. `buyer-keys` finds the unit and the hold, and no Member's unkeyed key. `site wish rekey --check` agrees: it exits 0 with nothing to move.

```sh
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "shopper1@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser click --role button --name "Owner"
lobby-verify browser select --role combobox --name "How many you bought of Kites" --option "1"
lobby-verify browser click --role button --name "Mark purchased : Kites"
lobby-verify browser expect --role status --text "You marked 1 purchased for Kites."
lobby-verify browser expect --role paragraph --text "1 of 3 purchased, 1 by you" --in "region=Owner's list"
lobby-verify browser click --role button --name "Hold for 24 hours : A book"
lobby-verify browser expect --role status --text "Holding one of A book for you for 24 hours."
lobby-verify browser expect --role paragraph --text "Held for you until" --in "region=Owner's list"
lobby-verify buyer-keys --units 1 --holds 1 --old 0
lobby-verify cli --expect-exit 0 --expect-line '^lists read: 1$' --expect-line '^lists to change: 0$' --expect-line '^units to move: 0$' --expect-line '^holds to move: 0$' --expect-line '^unknown units: 0$' --expect-line '^unknown holds: 0$' --expect-no-line '^(?!(lists read|lists to change|units to move|holds to move|unknown units|unknown holds): [0-9]+$)' -- site wish rekey --check
```

  Put the mark and hold back under old keys with the fixture. `buyer-keys` finds both, the control for the counts of 0, and Shopper 1 still owns both on `/wish`. `--check` reports 1 list, 1 unit and 1 hold, exits 1 and writes nothing. `site wish rekey` moves them. A second run moves nothing and writes nothing, and `--check` then exits 0. The old keys are gone from the table stand-in, and Shopper 1 still sees their mark and hold.

```sh
lobby-verify fixture wish-old-keys
lobby-verify buyer-keys --units 1 --holds 1 --old 2
lobby-verify browser open /wish
lobby-verify browser click --role button --name "Owner"
lobby-verify browser expect --role paragraph --text "1 of 3 purchased, 1 by you" --in "region=Owner's list"
lobby-verify browser expect --role paragraph --text "Held for you until" --in "region=Owner's list"
lobby-verify browser expect --role button --name "Release hold : A book" --in "region=Owner's list"
grep -cE '"operation":"(Put|Update|Delete|TransactWrite|BatchWrite)Items?"' "$(lobby-verify where)/table-stand-in.log" > "$(lobby-verify where)/writes-before-check.txt"
lobby-verify cli --expect-exit 1 --expect-line '^lists read: 1$' --expect-line '^lists to change: 1$' --expect-line '^units to move: 1$' --expect-line '^holds to move: 1$' --expect-line '^unknown units: 0$' --expect-line '^unknown holds: 0$' --expect-no-line '^(?!(lists read|lists to change|units to move|holds to move|unknown units|unknown holds): [0-9]+$)' -- site wish rekey --check
grep -cE '"operation":"(Put|Update|Delete|TransactWrite|BatchWrite)Items?"' "$(lobby-verify where)/table-stand-in.log" > "$(lobby-verify where)/writes-after-check.txt"
cmp "$(lobby-verify where)/writes-before-check.txt" "$(lobby-verify where)/writes-after-check.txt"
lobby-verify cli --expect-exit 0 --expect-line '^lists read: 1$' --expect-line '^lists changed: 1$' --expect-line '^units moved: 1$' --expect-line '^holds moved: 1$' --expect-line '^unknown units: 0$' --expect-line '^unknown holds: 0$' --expect-no-line '^(?!(lists read|lists changed|units moved|holds moved|unknown units|unknown holds): [0-9]+$)' -- site wish rekey
grep -cE '"operation":"(Put|Update|Delete|TransactWrite|BatchWrite)Items?"' "$(lobby-verify where)/table-stand-in.log" > "$(lobby-verify where)/writes-after-rekey.txt"
test "$(cat "$(lobby-verify where)/writes-after-rekey.txt")" -gt "$(cat "$(lobby-verify where)/writes-after-check.txt")"
lobby-verify cli --expect-exit 0 --expect-line '^lists read: 1$' --expect-line '^lists changed: 0$' --expect-line '^units moved: 0$' --expect-line '^holds moved: 0$' --expect-line '^unknown units: 0$' --expect-line '^unknown holds: 0$' --expect-no-line '^(?!(lists read|lists changed|units moved|holds moved|unknown units|unknown holds): [0-9]+$)' -- site wish rekey
grep -cE '"operation":"(Put|Update|Delete|TransactWrite|BatchWrite)Items?"' "$(lobby-verify where)/table-stand-in.log" > "$(lobby-verify where)/writes-after-second.txt"
cmp "$(lobby-verify where)/writes-after-rekey.txt" "$(lobby-verify where)/writes-after-second.txt"
lobby-verify cli --expect-exit 0 --expect-line '^lists read: 1$' --expect-line '^lists to change: 0$' --expect-line '^units to move: 0$' --expect-line '^holds to move: 0$' --expect-line '^unknown units: 0$' --expect-line '^unknown holds: 0$' --expect-no-line '^(?!(lists read|lists to change|units to move|holds to move|unknown units|unknown holds): [0-9]+$)' -- site wish rekey --check
lobby-verify buyer-keys --units 1 --holds 1 --old 0
lobby-verify browser open /wish
lobby-verify browser click --role button --name "Owner"
lobby-verify browser expect --role paragraph --text "1 of 3 purchased, 1 by you" --in "region=Owner's list"
lobby-verify browser expect --role paragraph --text "Held for you until" --in "region=Owner's list"
lobby-verify browser expect --role button --name "Release hold : A book" --in "region=Owner's list"
```

  As the Owner on their own list, confirm that no purchase and no hold appear, and that `GET /api/wish` matches byte for byte the answer kept before Shopper 1 marked anything. Shopper 1's page, which shows both, is the control. The five saved outputs of `site wish rekey` and `site.log` hold no address, buyer key, list name or ID.

```sh
lobby-verify browser fresh
lobby-verify browser open /wish
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "owner@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser expect --role heading --name "Kites" --in "region=Owner's list"
lobby-verify browser expect --role paragraph --text "purchased" --in "region=Owner's list" --absent --timeout 1000
lobby-verify browser expect --role paragraph --text "hold" --in "region=Owner's list" --absent --timeout 1000
lobby-verify browser expect --role paragraph --text "Held" --in "region=Owner's list" --absent --timeout 1000
lobby-verify browser expect --role button --text "Mark purchased" --in "region=Owner's list" --absent --timeout 1000
lobby-verify browser expect --role button --text "Hold for 24 hours" --in "region=Owner's list" --absent --timeout 1000
lobby-verify http GET /api/wish --as-browser --expect-status 200 --save owner-rekey-after.json
cmp "$(lobby-verify where)/http/owner-rekey-before.json" "$(lobby-verify where)/http/owner-rekey-after.json"
lobby-verify file site.log --match "@" --none
lobby-verify file site.log --match "Owner" --none
test "$(grep -cE '[0-9a-f]{32}' "$(lobby-verify where)/site.log")" = 0
test "$(cat "$(lobby-verify where)"/*-cli-wish-rekey*.txt | grep -c '^lists read: 1$')" = 5
test "$(cat "$(lobby-verify where)"/*-cli-wish-rekey*.txt | grep -cE '@|Owner|Kites|A book|[0-9a-f]{32}')" = 0
```

- **Proof.** For each sub-feature, report the control's files and the files after the action. For `wish-buyer-key`, report Shopper 1's files before the fixture, after `fixture wish-old-keys` and after `site wish rekey`, the five saved outputs of `site wish rekey`: `--check` before the fixture (exit 0) and after it (exit 1), the write, the second write and the last `--check` (exit 0), `writes-before-check.txt`, `writes-after-check.txt`, `writes-after-rekey.txt` and `writes-after-second.txt`, which show that only the first write wrote, the three `buyer-keys` lines, whose `old` goes from 0 to 2 to 0, `owner-rekey-before.json` and `owner-rekey-after.json` with `cmp`, and the `site.log` leak checks. Say that `fixture wish-old-keys` rewrote the stand-in's records straight into the table stand-in. For `wish-editors`, report Organizer's files before and after each save, Mom's and Uncle's files on Robin's list, and the two refused saves. Uncle's first page and Mom's last one show no edit controls, and Mom's page while they were an editor is the control for both. Report too the Editors panel before and after Mom and Uncle are Members, the `400` for a save that names Organizer with `choices-before.json`, `choices-after.json` and the result of `cmp`, and each form for a new list, with no **Also edited by** line, beside the page before it and after **Cancel**, which have the line. For `wish-hold`, report Holder's files before and after the hold, Buyer's, the guest's and Gardener's, the `409` of the guest's purchase request, `gardener-before.json` and `gardener-after.json` with the result of `cmp`, the files of Your purchases before and after the release, and the files of the two quantities. Say that the fixture `wish-hold-ends` moved the hold to a past instant, and that a request, not the page, was the guest's refused purchase. For `wish-purchase`, report both shoppers' files, the family's and the owner's on both pages. The owner's show nothing by themselves: the family's, with the mark on them, are their control. For `wish-added`, report the editor's files, the family's and the shopper's, the two answers the owner's page read and the four files of titles and dates that `cmp` compared. Say that the fixture `wish-added` wrote the dates of A yo-yo and A puzzle and took A ball's away. For `wish-external-links`, report the shopper's files before the links, the editor's, the family's and the shopper's with them, the editor's and the shopper's after the removal, and the answers saved as `book-links-before.json` and `links-removed.json`. For `wish-find`, report the files of the control on Gifter's own list, the default and Under $25 views, each `--state focused` check, the empty match after the purchase, Cousin's list opened from the same ID, the views after the removal, and `find-same-id.json` and `find-after-remove.json`. Say that a request saved Niece's Paint set ID on Cousin's list. For `wish-focus`, report the file of each check with `--state focused` and of the check beside it without, `puts-before.txt` and the `file` check of `site.log` after the slow save, and say that the slow save stopped the run's table stand-in with a signal.

## Gotchas

- The Share links' secrets are in the run's evidence, in the snapshots and in `kite.link` and `book.link`, and mean nothing once the run ends. Never paste a real one.
- `browser fresh` stands for another person's browser. The same browser that made a mark can undo it, because it holds the shopper's cookie.
- A second `/wish/shared#...` address opened while the page is open changes only what follows the `#`. Open `/lobby` in between, as the steps do.
- The paragraph about marking says `Other shoppers see Purchased without your name.` It is not in the list, so `--in list` keeps it from being taken for a mark.
- The two refusals here are the site's. That the store holds a write to what was read, when two writes race, is not driven: the browser has one tab. `lobby-verify guards` asks the store and the table stand-in the same questions one after the other, which does not show a race either.
- A run cannot wait a day, so `lobby-verify fixture wish-hold-ends` writes a past instant over every hold on a wish, straight into the table stand-in. It proves nothing about how long the site holds for, which the Go tests prove with a clock they set, only what the site does with a hold that has ended. The table's own removal of an expired item (TTL) is not driven.
- A run cannot make a wish added on another day, or one saved before the site kept dates, so `lobby-verify fixture wish-added` writes those dates straight into the table stand-in. It proves nothing about how a date came to be, only what the site does with it.
- A signed-in run always gets a random `WISH_BUYER_KEY` and writes keyed buyer keys, so `lobby-verify fixture wish-old-keys` rewrites a run's keyed marks and holds back under unkeyed SHA-256 keys straight in the table stand-in to drive pre-rekey reads and `site wish rekey`. It proves nothing about how old records were created, only what the site and `site wish rekey` do with them.
- The fixtures' instants are at midday UTC, so the page shows the same day from UTC−11 to UTC+11. The recipe writes those days as the helper's browser shows them, in US English. Today's day differs between runs and between time zones, so a check finds it by the word `Added` alone.
- From 2027 on, A puzzle shows its year too. `Added Nov 20` still matches it then, and the check for no year asks only for this year's.
- The order of the wishes is read from a snapshot: the titles of its level 3 headings, in page order, with the list notes' heading first. On a Share link, whose page heading is the list's own, the wishes and the list notes are level 2. The files kept for `cmp` hold the headings and the `Added` lines of the page, without their indentation.
- Returning to a tab, on `/wish` with an open draft or on a Share link, is not in this recipe: the browser here hides a page only when its window is minimized, which no command does. Neither is the skip link at the top of `/wish`.
- The slow save stops the run's table stand-in with `kill -STOP`, by the process id `run.json` keeps for it, and starts it again with `kill -CONT`. Until then the site waits on every request it makes of its table, and after 8 seconds it gives up on the save's session lookup and answers `503`, so the checks in between wait at most a second each. Send `-CONT` even when one of them fails. The step comes last, so a failure there leaves the steps before it alone. `lobby-verify cleanup` stops a stopped stand-in too.
- Saving a rename, editing a wish beyond its title, a paste into Wish title, removing a Member's own list, Replace link, individual wish notes, tags, filters and the sorts by a tag, a managed list beyond adding and removing one and choosing its editors, an editor taken off while their page is open, Purchase marks from `/wish` beyond the one mark, its undoing and the refusals above, a move refused because the list was saved from somewhere else since, and the limits on external wish lists (four links, 1,024 bytes together) are reachable but not in this recipe. Neither is the order of two wishes added in the same second, which sorting newest first leaves in the saved order.
- No wish here has a Product link. When a wish is saved with a new or changed one, the site itself asks that page for a picture, through no proxy, so a link to a real page makes the run reach another computer. The site takes a picture only from a public address, so no stand-in on this computer can answer it, and the browser here cannot load a picture from another site. A wish's picture is not covered by a local run.
- The Amazon link is a real store's address, so the page draws Amazon's logo. The site never asks it for anything, no step chooses a logo, and the browser here can look up only this computer's own address, so the run never reaches Amazon.
- The helper's browser window is 1280 pixels wide, so Find a gift's phone layout, where the picker folds behind **Change list** and the filters stack, is not driven here.
- The stand-ins are not what they stand in for. Name the ones `lobby-verify doctor` lists when you report.
- `--as-browser` sends the cookies the browser holds from its own sign-in. It is a second view only. The sign-in itself is always the press of Sign in.
