# Shared wish list

A Share link opens one Wish list for anyone who has the link, so they can shop from it. The link's page lives at `/wish/shared` and carries the link's secret after a `#`. This recipe is the other half: the page tells a person plainly when their link is not active, and gives nothing away.

## Sub-features

- `share-inactive-none` says `This link isn't active.` when the address carries no link.
- `share-inactive-malformed` says the same, without asking the server, when what follows the `#` is not a link's secret.
- `share-inactive-unknown` says the same when the server does not know the link.
- `share-private-page` serves the page with headers that keep it out of search engines and keep its address out of other sites' logs.
- `share-api-refusals` answers a request about an unknown link with `404 not_found`, a request from another site with `403 cross_site`, and one that is not JSON with `415`.

## How to get to it (user POV)

- Follow a Share link someone sent: `/wish/shared#` and then 64 letters and digits.
- Open `/wish/shared` with nothing after it, as a cut-off link does.
- Open a Share link after its editor turned sharing off or replaced the link.

## Driving it with lobby-verify

Preconditions:

- A run is up and `lobby-verify doctor` exits 0. Any launch options will do.
- The link in these commands, 64 zeros, is invented. No list in any run has it, so it is not active.

- **Control.** The Landing page says nothing about links. Run `lobby-verify browser open /lobby`, then `lobby-verify browser expect --text "This link isn't active." --absent --timeout 1000`.
- **No link.** Open the page with nothing after it. Run `lobby-verify browser open /wish/shared`. The requests line shows no request to `/api/wish/shared`. Check with `lobby-verify browser expect --role heading --name "This link isn't active." --title "Shared wish list · The Lobby" --url /wish/shared`, `lobby-verify browser expect --role link --name "The Lobby" --in banner --href /`, `lobby-verify browser expect --text "Ask the person who shared it for a new link."` and `lobby-verify browser expect --role heading --name "This link isn't active." --state focused`.
- **Malformed link.** Arrive from elsewhere with a link that is too short to be one. Run `lobby-verify browser open /lobby`, then `lobby-verify browser open "/wish/shared#not-a-link"` and `lobby-verify browser expect --role heading --name "This link isn't active." --url "/wish/shared#not-a-link"`. The requests line again shows no request to `/api/wish/shared`.
- **Unknown link.** Arrive from elsewhere with a well-formed link the server does not know. Run `lobby-verify browser open /lobby`, then `lobby-verify browser open "/wish/shared#0000000000000000000000000000000000000000000000000000000000000000"`. The requests line shows `404 POST /api/wish/shared`. Run `lobby-verify browser expect --role heading --name "This link isn't active."`, `lobby-verify browser expect --text "Ask the person who shared it for a new link."` and `lobby-verify browser expect --role button --absent --timeout 1000`: there is no Retry, because trying again cannot help.
- **Private page.** Ask for the page as a browser does. Run `lobby-verify http GET /wish/shared --expect-status 200 --expect-header "X-Robots-Tag: noindex, nofollow" --expect-header "Referrer-Policy: no-referrer" --expect-header "Cache-Control: no-store"`.
- **The server's answers.** Ask about the unknown link directly. Run `lobby-verify http POST /api/wish/shared --header "Content-Type: application/json" --data '{"token":"0000000000000000000000000000000000000000000000000000000000000000"}' --expect-status 404 --expect-body '"code":"not_found"'`. From another site it is refused before the link is read: `lobby-verify http POST /api/wish/shared --header "Content-Type: application/json" --header "Sec-Fetch-Site: cross-site" --data '{"token":"0000000000000000000000000000000000000000000000000000000000000000"}' --expect-status 403 --expect-body '"code":"cross_site"'`. Without JSON it is refused too: `lobby-verify http POST /api/wish/shared --header "Content-Type: text/plain" --data 'token' --expect-status 415 --expect-body '"code":"bad_request"'`. A Purchase mark on an unknown link is refused the same way: `lobby-verify http POST /api/wish/shared/purchase --header "Content-Type: application/json" --data '{"token":"0000000000000000000000000000000000000000000000000000000000000000","wish_id":"00000000000000000000000000000000","purchased":true}' --expect-status 404 --expect-body '"code":"not_found"'`.
- **Proof.** For each inactive state, report the files its open step saved. The snapshot shows the heading and no list. For `share-private-page` and `share-api-refusals`, report the saved `http` answers.

## Gotchas

- Opening an active Share link, reading the list, and marking a wish purchased are in [Wish Lists](./wish-lists.md), because only a signed-in editor can make a Share link. So is the unknown link while lists are shared. This recipe proves the closed side only, in a run where no link is active.
- The link's secret sits after the `#`, so the browser never sends it in the page's address. The page sends it in the body of `POST /api/wish/shared`. That is why the page's own requests line is the place to look.
- An unknown link and a link turned off look the same on purpose. Neither says whether the link ever existed.
- The page moves focus to the heading when it shows the problem. `--state focused` checks that.
- Opening a second `/wish/shared#...` address while the page is open changes only what follows the `#`. The page does not load again. Open `/lobby` in between to arrive as a person following a link does.
- Never paste a real Share link into a command. The evidence files keep the address, and a real link opens a family's list to whoever reads them.
