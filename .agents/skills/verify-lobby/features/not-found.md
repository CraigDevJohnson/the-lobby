# Not found

A person who follows an address the site has no page for, or one that a chat app or autocorrect changed, lands on a page that says so and leads to The Lobby and Let's Plan Soccer. A page's own address with a slash on the end or the wrong case goes to the page, with its query.

## Sub-features

- `not-found-page` answers an unknown address with a `404` HTML page, that no cache keeps, with the site's header, a link to `/` and a link to `/soccer`, and no other Cabinet.
- `not-found-redirect` sends a known page's address with a trailing slash or capitals to the page's own address with `308`, keeping the query, for a GET and a HEAD.
- `not-found-no-open-redirect` shows the page, and never redirects, for an address that starts with two slashes or a backslash, or encodes them.
- `not-found-unchanged` leaves the API, the built files, a calendar link, the health check, the sign-out route and a Share link's page as they were.

## How to get to it (user POV)

- Follow or type an address the site has no page for, such as `/nope`.
- Follow a link in which a chat app or autocorrect added a slash or a capital, such as `/lobby/`, `/Lobby`, `/vip/`, `/VIP`, `/soccer/` or `/Soccer`, or a Team link whose address became `/Soccer/?team=910101`.

## Driving it with lobby-verify

Preconditions:

- A run is up and `lobby-verify doctor` exits 0. Any launch will do.

- **Control.** A page that exists answers without a redirect: `lobby-verify http GET /soccer --expect-status 200`.
- **The page.** Run `lobby-verify http GET /nope --expect-status 404 --expect-header 'Content-Type: text/html; charset=utf-8' --expect-header 'Cache-Control: no-store' --expect-body 'We can’t find that page'`. Run `lobby-verify browser open /nope`, then `lobby-verify browser expect --role heading --name "We can’t find that page" --title "Page not found · The Lobby" --url /nope`, `lobby-verify browser expect --role link --name "Go to The Lobby" --href /`, `lobby-verify browser expect --role link --name "Let’s Plan Soccer" --href /soccer` and `lobby-verify browser expect --role link --count 4`: the header's name, the two links and Privacy. The console line `404 (Not Found)` is the page's own status.
- **Home.** Run `lobby-verify browser click --role link --name "Let’s Plan Soccer"` and `lobby-verify browser expect --role heading --name "Let’s Plan Soccer" --url /soccer`.
- **Redirects.** Run `lobby-verify http GET /lobby/ --expect-status 308 --expect-header 'Location: /lobby' --expect-header 'Cache-Control: no-store'`, `lobby-verify http GET /Lobby --expect-status 308 --expect-header 'Location: /lobby' --expect-header 'Cache-Control: no-store'`, `lobby-verify http GET '/Lobby/?signin=failed' --expect-status 308 --expect-header 'Location: /lobby?signin=failed' --expect-header 'Cache-Control: no-store'`, `lobby-verify http GET /vip/ --expect-status 308 --expect-header 'Location: /vip' --expect-header 'Cache-Control: no-store'`, `lobby-verify http GET /VIP --expect-status 308 --expect-header 'Location: /vip' --expect-header 'Cache-Control: no-store'`, `lobby-verify http GET '/VIP/?from=bookmark' --expect-status 308 --expect-header 'Location: /vip?from=bookmark' --expect-header 'Cache-Control: no-store'`, `lobby-verify http GET /soccer/ --expect-status 308 --expect-header 'Location: /soccer'`, `lobby-verify http GET /Soccer --expect-status 308 --expect-header 'Location: /soccer'`, `lobby-verify http HEAD /soccer/ --expect-status 308 --expect-header 'Location: /soccer'` and `lobby-verify http GET '/soccer/?team=910101' --expect-status 308 --expect-header 'Location: /soccer?team=910101'`. Each is answered with `Cache-Control: no-store`. A browser lands where a person should: `lobby-verify browser open '/Soccer/?team=910101'` shows `url: /soccer?team=910101`.
- **No open redirect.** Run `lobby-verify http GET //evil.example/ --expect-status 404 --expect-body 'We can’t find that page'` and the same for `/%2F%2Fevil.example/` and `'/\evil.example'`. None has a `Location` header.
- **Left alone.** Run `lobby-verify http GET /api/nope --expect-status 404 --expect-body '404 page not found'`, `lobby-verify http GET /assets/missing.js --expect-status 404 --expect-body '404 page not found'`, `lobby-verify http GET '/soccer/link/not*valid.ics' --expect-status 404 --expect-body '"code":"invalid_link"'`, `lobby-verify http GET /healthz --expect-status 200 --expect-body ok` and `lobby-verify http GET /signout --expect-status 405`. A Share link's page has no slash form: `lobby-verify http GET /wish/shared/ --expect-status 404`.
- **Proof.** For `not-found-page`, report the files of the open step. For the rest, report the saved `http` answers.

## Gotchas

- The page is prerendered, so the checks need the screens built, as every launch does.
- A HEAD has no body. `lobby-verify http HEAD` checks the status and headers only.
- `lobby-verify guards` opens `/nope` as the page that has no address of its own in `pages.ts`, and checks that it fits a phone.
