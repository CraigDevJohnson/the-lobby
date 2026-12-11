# Landing page

The Landing page welcomes a Visitor to The Lobby, offers Sign in, and says plainly when a sign-in did not work. Its footer leads to the two pages that need no sign-in: Let's Plan Soccer and Privacy.

## Sub-features

- `landing-open` shows the public welcome to a Visitor at `/`: the name, the purpose line, Sign in, and that access is by invitation.
- `landing-signin-unavailable` brings a Visitor who presses Sign in back to the Landing page with a notice, when the site cannot sign anyone in.
- `landing-signin-notices` shows a notice of its own for each sign-in outcome the site sends a person back with, and none for an outcome it does not know.
- `landing-links` leads from the footer to Let's Plan Soccer and to Privacy, and from a page's header back to the Landing page.
- `landing-privacy` shows Privacy to anyone, with a part for each kind of information the site keeps.
- `landing-signed-out-guard` sends anyone who opens `/signed-out` without having just signed out to the Landing page.

## How to get to it (user POV)

- Open the site's address, `/`.
- Press `Sign in` on the Landing page while sign-in cannot finish. The site sends the person back to `/?signin=unavailable`, `/?signin=failed` or `/?signin=not-invited`.
- Choose `The Lobby` in the header of any page.
- Choose `Privacy` in the footer of any page, or open `/privacy`.
- Open `/signed-out` in a browser that has not just signed out.

## Driving it with lobby-verify

Preconditions:

- A run is up and `lobby-verify doctor` exits 0. Any launch options but `--sign-in` will do: with it, Sign in works.

- **Open.** Go to the Landing page. Run `lobby-verify browser open /`. The requests line shows `200 GET /`. Check the welcome with `lobby-verify browser expect --role heading --name "Welcome to The Lobby" --title "Welcome to The Lobby" --url /`, `lobby-verify browser expect --text "A shared place for family and friends."` and `lobby-verify browser expect --text "Access is by invitation."`.
- **Control.** No notice shows before Sign in is pressed. Run `lobby-verify browser expect --role paragraph --in status --absent --timeout 1000`. The status is always on the page, empty, and a notice is the paragraph in it, so this passes only while the page has no notice. Then ask the server yourself what Sign in answers: `lobby-verify http GET /signin --expect-status 303 --expect-header "Location: /?signin=unavailable"`. That request is now the newest one for `/signin` in `site.log`, and it carries the helper's name, not the browser's: `lobby-verify file site.log --match '"path":"/signin"' --last '"ua":"lobby-verify/'`.
- **Sign in.** Press `Sign in`. Run `lobby-verify browser click --role link --name "Sign in"`. The requests line shows `303 GET /signin` and then `200 GET /?signin=unavailable`.
- **Notice.** Run `lobby-verify browser expect --role status --text "Sign-in isn't available right now. Please try again later." --url /`. The notice sits above Sign in, and the address is `/` again.
- **Second view.** The site logged the press. The newest request for `/signin` in `site.log` is now the browser's, answered with 303: `lobby-verify file site.log --match '"path":"/signin"' --last '"ua":"Mozilla/' --last '"status":303'`. Run it straight after the Notice step.
- **Not invited.** Arrive as the site sends an address that has no Member record. Run `lobby-verify browser open "/?signin=not-invited"`, then `lobby-verify browser expect --role status --text "That address hasn't been invited to The Lobby." --url /`.
- **Failed.** Arrive as the site sends a sign-in that did not finish. Run `lobby-verify browser open "/?signin=failed"`, then `lobby-verify browser expect --role status --text "Sign-in didn't finish. Please try again." --url /`.
- **Unknown outcome.** Arrive with an outcome the page does not know. Run `lobby-verify browser open "/?signin=bogus"`, then `lobby-verify browser expect --role paragraph --in status --absent --timeout 1000` and `lobby-verify browser expect --role link --name "Sign in" --url /`. No notice shows and the address is cleaned.
- **To Let's Plan Soccer.** Choose the footer's first link. Run `lobby-verify browser click --role link --name "Let's Plan Soccer"`, then `lobby-verify browser expect --role heading --name "Let's Plan Soccer" --url /soccer`.
- **Back by the header.** Choose `The Lobby`. Run `lobby-verify browser click --role link --name "The Lobby"`, then `lobby-verify browser expect --role heading --name "Welcome to The Lobby" --url /`.
- **To Privacy.** Choose the footer's `Privacy`. Run `lobby-verify browser click --role link --name "Privacy"`, then `lobby-verify browser expect --role heading --name "Privacy" --title "Privacy · The Lobby" --url /privacy`.
- **Privacy's parts.** Each kind of information has a part. Run `lobby-verify browser expect --role region --name "Signing in"`, `lobby-verify browser expect --role region --name "Wish Lists"`, `lobby-verify browser expect --role region --name "Session links and downloads"`, `lobby-verify browser expect --role region --name "Remembered teams"`, `lobby-verify browser expect --role region --name "Add to Google Calendar"`, `lobby-verify browser expect --role region --name "Add to iCloud Calendar"`, `lobby-verify browser expect --role region --name "Minecraft and Foundry"`, `lobby-verify browser expect --role region --name "Running the site"` and `lobby-verify browser expect --role region --name "Questions"`. Keep the whole page in one screenshot with `lobby-verify browser snapshot --full-page`.
- **Back from Privacy.** Choose the header's way back. Run `lobby-verify browser click --role link --name "Back to The Lobby" --in banner`, then `lobby-verify browser expect --role heading --name "Welcome to The Lobby" --url /`.
- **Signed-out guard.** Open the signed-out page without having signed out. Run `lobby-verify browser open /signed-out`. The requests line shows `303 GET /signed-out` and then `200 GET /`. Run `lobby-verify browser expect --role heading --name "Welcome to The Lobby" --url /` and `lobby-verify browser expect --role paragraph --in status --absent --timeout 1000`.
- **Proof.** For `landing-signin-unavailable`, report the files the Control, Sign in and Notice steps saved, and the browser's `/signin` line that the Second view found in `site.log`. For `landing-privacy`, report the full-page snapshot.

## Gotchas

- A plain run can only produce `unavailable` by pressing Sign in. `failed` and `not-invited` are reached by address, the address the site redirects to after a sign-in through Cloudflare Access goes wrong. [Signing in](./signing-in.md) covers the sign-in itself.
- The site's warning `sign-in attempted but Access is not configured` does not show that Sign in was pressed. `lobby-verify doctor` and every `lobby-verify http GET /signin` write it too. The Second view looks for the browser's own request instead.
- The Second view reads the newest `/signin` line. A `doctor` or an `http GET /signin` between the press and the Second view becomes the newest line, and the check then exits 1. Start again from the Open step.
- The page reads `?signin=` and then removes it from the address. Check the notice, not the address.
- The footer's tagline reads `LINK. PLAN. SCORE` in the snapshot. The page prints it in capitals.
- Privacy has `Back to The Lobby` in its header and in its footer. Name one with `--in banner` or `--in contentinfo`.
- With a Sign-in session cookie, `/` serves The VIP Lobby instead of the Landing page. A plain run never has that cookie. [Signing in](./signing-in.md) shows The VIP Lobby.
- The signed-out page itself shows only for a minute after a real sign-out, so `You're signed out on this browser` is in [Signing in](./signing-in.md).
