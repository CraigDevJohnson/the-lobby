# Landing page

The Landing page welcomes a Visitor to The Lobby, offers Sign in, and says plainly when a sign-in did not work. Its footer leads to the two pages that need no sign-in: Let's Plan Soccer and Privacy.

## Sub-features

- `landing-open` shows the public welcome to a Visitor at `/lobby`: the name, the purpose line, Sign in, and that access is by invitation.
- `landing-redirects` sends a Visitor at `/` or `/vip` to `/lobby` with `303`, `Cache-Control: no-store` and the query string kept, while `/lobby` answers `200`.
- `landing-home-screen` gives a phone the name, start page (`/`) and icons for The Lobby. A browser tab keeps the invitation guidance. The app tells the Visitor to enter the emailed code there.
- `landing-signin-unavailable` brings a Visitor who presses Sign in back to the Landing page at `/lobby` with a notice, when the site cannot sign anyone in. The notice leads on to Let's Plan Soccer, which needs no sign-in.
- `landing-signin-notices` shows a notice of its own for each sign-in outcome the site sends a person back with (and for old `/?signin=…` links through the redirect), and none for an outcome it does not know. The not-invited notice names the address the site sent, masked, and says `That address` for anything else in its place.
- `landing-links` leads from the footer to Let's Plan Soccer, with a sentence on what it does, and to Privacy, from a Visitor's header directly to `/lobby`, and from Privacy through `/` to `/lobby`.
- `landing-privacy` shows Privacy to anyone, with a part for each kind of information the site keeps.
- `landing-signed-out-guard` sends anyone who opens `/signed-out` without having just signed out to the Landing page at `/lobby`.

## How to get to it (user POV)

- Open `/lobby`, or open the site's address `/` (or `/vip` while signed out), which redirects to `/lobby`.
- Add The Lobby to the Home Screen and tap the robot icon. The app starts at `/` and follows the redirect.
- Press `Sign in` on the Landing page while sign-in cannot finish. The site sends the person back to `/lobby?signin=unavailable`, `/lobby?signin=failed` or `/lobby?signin=not-invited`. The last carries the address masked, as in `&as=j%E2%80%A6%40example.test` for `j…@example.test`. An old `/?signin=…` link redirects to `/lobby?signin=…` and shows the same notice.
- Choose `The Lobby` in the header of `/lobby` or `/soccer` (goes straight to `/lobby`), or `Back to The Lobby` on Privacy (goes through `/` to `/lobby`).
- Choose `Privacy` in the footer of any page, or open `/privacy`.
- Open `/signed-out` in a browser that has not just signed out.

## Driving it with lobby-verify

Preconditions:

- A run is up and `lobby-verify doctor` exits 0. Any launch options but `--sign-in` will do: with it, Sign in works.

- **Redirects** (`landing-redirects`). Check the three front-page addresses as a Visitor before opening the browser. Run `lobby-verify http GET / --expect-status 303 --expect-header "Location: /lobby" --expect-header "Cache-Control: no-store"`, `lobby-verify http GET /lobby --expect-status 200 --expect-header "Cache-Control: no-store"` and `lobby-verify http GET /vip --expect-status 303 --expect-header "Location: /lobby" --expect-header "Cache-Control: no-store"`. Check that both redirects keep the query string: `lobby-verify http GET "/?signin=failed" --expect-status 303 --expect-header "Location: /lobby?signin=failed" --expect-header "Cache-Control: no-store"` and `lobby-verify http GET "/vip?signin=failed" --expect-status 303 --expect-header "Location: /lobby?signin=failed" --expect-header "Cache-Control: no-store"`.
- **Open** (`landing-open`). Open `/` as a Visitor so the browser follows the redirect. Run `lobby-verify browser open /`. The requests line shows `303 GET /` and then `200 GET /lobby`. Check the welcome with `lobby-verify browser expect --role heading --name "Welcome to The Lobby" --title "Welcome to The Lobby" --url /lobby`, `lobby-verify browser expect --role link --name "The Lobby" --in banner --href /lobby`, `lobby-verify browser expect --text "A shared place for family and friends to check schedules, share wish lists, and get into games."` and `lobby-verify browser expect --text "Access is by invitation. Sign in with a code we email you."`. The footer says what Let's Plan Soccer is for: `lobby-verify browser expect --text "Your team's games, in your calendar." --in contentinfo`. Opening `/vip` while signed out ends on the same page: `lobby-verify browser open /vip` (requests line shows `303 GET /vip` and `200 GET /lobby`) and `lobby-verify browser expect --role heading --name "Welcome to The Lobby" --url /lobby`.
- **Control.** No notice shows before Sign in is pressed. Run `lobby-verify browser expect --role paragraph --in status --absent --timeout 1000`. The status is always on the page, empty, and a notice is the paragraph in it, so this passes only while the page has no notice. Then ask the server yourself what Sign in answers: `lobby-verify http GET /signin --expect-status 303 --expect-header "Location: /lobby?signin=unavailable"`. That request is now the newest one for `/signin` in `site.log`, and it carries the helper's name, not the browser's: `lobby-verify file site.log --match '"path":"/signin"' --last '"ua":"lobby-verify/'`.
- **Sign in.** Press `Sign in`. Run `lobby-verify browser click --role link --name "Sign in"`. The requests line shows `303 GET /signin` and then `200 GET /lobby?signin=unavailable`.
- **Notice.** Run `lobby-verify browser expect --role status --text "Sign-in isn't available right now. Please try again later. Let's Plan Soccer still works without signing in." --url /lobby`. The notice sits above Sign in, and the address is `/lobby` again.
- **Second view.** The site logged the press. The newest request for `/signin` in `site.log` is now the browser's, answered with 303: `lobby-verify file site.log --match '"path":"/signin"' --last '"ua":"Mozilla/' --last '"status":303'`. Run it straight after the Notice step.
- **On from the notice.** The notice's own link leads to Let's Plan Soccer. Run `lobby-verify browser expect --role link --name "Let's Plan Soccer" --in status --href /soccer`, `lobby-verify browser click --role link --name "Let's Plan Soccer" --in status` and `lobby-verify browser expect --role heading --name "Let's Plan Soccer" --url /soccer`.
- **Not invited.** Arrive as the site sends an address that has no Member record. Run `lobby-verify browser open "/lobby?signin=not-invited"`, then `lobby-verify browser expect --role status --text "That address hasn't been invited to The Lobby. Sign in with the address your invitation went to, or ask Craig to invite this one." --url /lobby`.
- **Masked address.** Arrive as the site sends it with the address masked. Run `lobby-verify browser open "/lobby?signin=not-invited&as=j%E2%80%A6%40example.test"`, then `lobby-verify browser expect --role status --text "j...@example.test hasn't been invited to The Lobby." --url /lobby`. [Signing in](./signing-in.md) shows the site sending it after a real sign-in.
- **Made-up address.** Anyone can write such a link, so the page shows only a masked address. Run `lobby-verify browser open "/lobby?signin=not-invited&as=%3Cscript%3Ealert(1)%3C%2Fscript%3E"`, `lobby-verify browser expect --role status --text "That address hasn't been invited to The Lobby." --url /lobby` and `lobby-verify browser expect --text "alert(1)" --absent --timeout 1000`. Then the same with words: `lobby-verify browser open "/lobby?signin=not-invited&as=Craig%20says%20this%20link%20is%20safe"`, `lobby-verify browser expect --role status --text "That address hasn't been invited to The Lobby." --url /lobby` and `lobby-verify browser expect --text "Craig says" --absent --timeout 1000`.
- **Failed.** Arrive as the site sends a sign-in that did not finish. Run `lobby-verify browser open "/lobby?signin=failed"`, then `lobby-verify browser expect --role status --text "Sign-in didn't finish. Please try again." --url /lobby`. An old root notice link shows the same notice through the redirect: `lobby-verify browser open "/?signin=failed"` (requests line shows `303 GET /?signin=failed` and `200 GET /lobby?signin=failed`), then `lobby-verify browser expect --role status --text "Sign-in didn't finish. Please try again." --url /lobby`.
- **Unknown outcome.** Arrive with an outcome the page does not know. Run `lobby-verify browser open "/lobby?signin=bogus"`, then `lobby-verify browser expect --role paragraph --in status --absent --timeout 1000` and `lobby-verify browser expect --role link --name "Sign in" --url /lobby`. No notice shows and the address is cleaned.
- **To Let's Plan Soccer.** Choose the footer's first link. Run `lobby-verify browser click --role link --name "Let's Plan Soccer"`, then `lobby-verify browser expect --role heading --name "Let's Plan Soccer" --url /soccer`.
- **Back by the header.** Choose `The Lobby`, which points directly to `/lobby` with no redirect. Run `lobby-verify browser expect --role link --name "The Lobby" --in banner --href /lobby`, `lobby-verify browser click --role link --name "The Lobby"`, then `lobby-verify browser expect --role heading --name "Welcome to The Lobby" --url /lobby`.
- **To Privacy.** Choose the footer's `Privacy`. Run `lobby-verify browser click --role link --name "Privacy"`, then `lobby-verify browser expect --role heading --name "Privacy" --title "Privacy · The Lobby" --url /privacy`.
- **Privacy's parts.** Each kind of information has a part. Run `lobby-verify browser expect --role region --name "Signing in"`, `lobby-verify browser expect --role region --name "Wish Lists"`, `lobby-verify browser expect --role region --name "Session links and downloads"`, `lobby-verify browser expect --role region --name "Remembered teams"`, `lobby-verify browser expect --role region --name "Add to Google Calendar"`, `lobby-verify browser expect --role region --name "Add to iCloud Calendar"`, `lobby-verify browser expect --role region --name "Minecraft and Foundry"`, `lobby-verify browser expect --role region --name "Running the site"` and `lobby-verify browser expect --role region --name "Questions"`. Keep the whole page in one screenshot with `lobby-verify browser snapshot --full-page`.
- **Back from Privacy.** Privacy is identical for Visitors and Members, so its return links keep `/` and let the server redirect. Run `lobby-verify browser expect --role link --name "Back to The Lobby" --in banner --href /`, `lobby-verify browser click --role link --name "Back to The Lobby" --in banner`, then `lobby-verify browser expect --role heading --name "Welcome to The Lobby" --url /lobby`.
- **Signed-out guard.** Open the signed-out page without having signed out. Run `lobby-verify browser open /signed-out`. The requests line shows `303 GET /signed-out` and ends on `200 GET /lobby`. Run `lobby-verify browser expect --role heading --name "Welcome to The Lobby" --url /lobby` and `lobby-verify browser expect --role paragraph --in status --absent --timeout 1000`.
- **Proof.** For `landing-redirects`, report the saved `http` answers of `/`, `/lobby` and `/vip`. For `landing-signin-unavailable`, report the files the Control, Sign in and Notice steps saved, and the browser's `/signin` line that the Second view found in `site.log`. For `landing-signin-notices`, report the files of the Masked address, Made-up address and old-root Failed steps. For `landing-privacy`, report the full-page snapshot.

**Home Screen.** After the Open step, run `lobby-verify browser expect --text "This Home Screen app" --absent --timeout 1000`. Both the Landing page at `/lobby` and a Cabinet page should link the same manifest and touch icon. The page's own script adds the manifest link once the page has loaded (ADR 0003). Check that the manifest keeps `id`, `start_url` and `scope` at `/` so installed apps start at `/` and keep all Cabinets in scope (ADR 0024).

```sh
lobby-verify http GET /lobby --expect-status 200 --save landing.html
lobby-verify http GET /soccer --expect-status 200 --save soccer.html
lobby-verify http GET /manifest.webmanifest --expect-status 200 --expect-header 'Content-Type: application/manifest+json' --save manifest.webmanifest
node - "$(lobby-verify where)/http" <<'JS'
const assert = require("node:assert/strict");
const read = name => require("node:fs").readFileSync(`${process.argv[2]}/${name}`, "utf8");
for (const file of ["landing.html", "soccer.html"]) {
  const head = read(file).split("</head>")[0];
  assert.match(head, /<script>[^]*"\/manifest\.webmanifest"/);
  assert.match(head, /<link rel="apple-touch-icon"[^>]*href="\/apple-touch-icon\.png"/);
}
const app = JSON.parse(read("manifest.webmanifest"));
assert.equal(app.name, "The Lobby");
assert.ok(app.short_name);
for (const key of ["id", "start_url", "scope"]) assert.equal(app[key], "/", key);
assert.equal(app.display, "standalone");
assert.equal(app.theme_color, "#74CEBF");
for (const size of [192, 512]) {
  assert.ok(app.icons.some(i => i.src === `/icon-${size}.png` && i.sizes === `${size}x${size}` && i.type === "image/png"));
}
assert.ok(app.icons.some(i => i.src === "/icon-maskable-512.png" && i.sizes === "512x512" && i.type === "image/png" && i.purpose === "maskable"));
JS
for icon in apple-touch-icon icon-192 icon-512 icon-maskable-512; do
  lobby-verify http GET "/$icon.png" --expect-status 200 --expect-header 'Content-Type: image/png'
done
```

**Chrome.** Separately, run `task run` and open `http://127.0.0.1:8080/` in a fresh Chrome profile. In DevTools, open **Application**, then **Manifest**. Check for The Lobby, its icons and no installability errors. **Service workers** should have no registration for this site. In a standalone app window, check that the accessibility tree contains the Home Screen hint once and the invitation guidance is gone.

## Gotchas

- A plain run can only produce `unavailable` by pressing Sign in. `failed` and `not-invited` are reached by address, the address the site redirects to after a sign-in through Cloudflare Access goes wrong. [Signing in](./signing-in.md) covers the sign-in itself.
- The helper opens a tab. After merge, the Owner checks dev on an iPhone with Safari signed in. Add The Lobby to the Home Screen and open it. Check that VoiceOver reads the code instructions once. Sign in there by typing the emailed code. Check for The VIP Lobby in the app after sign-in, after a force-quit and again the next day without another code. Open Let's Plan Soccer and Wish Lists from their tiles and check that neither shows a URL bar. Sign out in the app and check that Safari stays signed in.
- The site's warning `sign-in attempted but Access is not configured` does not show that Sign in was pressed. `lobby-verify doctor` and every `lobby-verify http GET /signin` write it too. The Second view looks for the browser's own request instead.
- The Second view reads the newest `/signin` line. A `doctor` or an `http GET /signin` between the press and the Second view becomes the newest line, and the check then exits 1. Start again from the Open step.
- The page reads `?signin=` and `as=` and then removes both from the address. Check the notice, not the address.
- While the unavailable notice shows, the page has two `Let's Plan Soccer` links. Name the notice's with `--in status` and the footer's with `--in contentinfo`.
- Privacy has `Back to The Lobby` in its header and in its footer. Name one with `--in banner` or `--in contentinfo`.
- With a Sign-in session cookie, `/` and `/lobby` redirect (`303`, `Cache-Control: no-store`) to `/vip`, where The VIP Lobby opens. A plain run never has that cookie. [Signing in](./signing-in.md) shows The VIP Lobby.
- The signed-out page itself shows only for a minute after a real sign-out, so `You're signed out on this browser` is in [Signing in](./signing-in.md).
