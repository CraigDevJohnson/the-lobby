# Your devices

A Member, whatever Tools they hold, opens Your devices at `/account` to see how many other devices they are signed in on and the day each was last used, and signs those devices out with one press while the one they are using stays signed in. A Visitor is asked to sign in.

## Sub-features

- `devices-gate` answers a Visitor `401 signed_out` on both routes, and shows the page as a request to sign in that comes back to `/account`.
- `devices-list` shows This device and the other devices, each with the day it was last used, to a Member with no Tool as well as one with every Tool.
- `devices-sign-out` asks first, with Keep them signed in focused, then signs the other devices out, keeps this one, and says so on a line that takes focus.
- `devices-admin` makes Lobby Admin count one device fewer for that Member.
- `devices-refused` refuses the sign-out from another site with `403 cross_site`, and a body that is not JSON with `415`.
- `devices-link` shows Your devices beside Sign out in the header of The VIP Lobby and of the Tools' pages, and not as a Tool's tile.

## How to get to it (user POV)

- Choose `Your devices` beside `Sign out` in the header of The VIP Lobby or a Tool's page.
- Choose `Your devices` in Privacy's Signing in and Signing out and leaving topics.
- Open `/account` while signed out, or press `Sign in` on it, which comes back to it.

## Driving it with lobby-verify

Preconditions:

- The run was launched with `lobby-verify launch --sign-in` and no other option, and `lobby-verify doctor` exits 0. Its `sign-in` line reads `on, as launched`.
- `owner@example.test` and `plain@example.test` are not Members yet. Every address is invented.

- **Control.** Nobody is signed in. Run `lobby-verify http GET /api/me/devices --expect-status 401 --expect-body '"code":"signed_out"'` and `lobby-verify http POST /api/me/devices/sign-out-others --header "Content-Type: application/json" --data '{}' --expect-status 401 --expect-body '"code":"signed_out"'`. Run `lobby-verify browser open /account`, then `lobby-verify browser expect --role alert --text "Sign in to see your devices." --title "Your devices · The Lobby" --url /account`, `lobby-verify browser expect --role link --name "Sign in" --href "/signin?next=/account"` and `lobby-verify browser expect --role button --absent --timeout 1000`.
- **Members.** Run `lobby-verify cli -- site member add owner@example.test soccer minecraft foundry wish minecraft-admin foundry-admin lobby-admin` and `lobby-verify cli -- site member add plain@example.test`.
- **The first device.** The Owner signs in from the page. Run `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "owner@example.test"` and `lobby-verify browser click --role button --name "Sign in"`. The requests line shows `303 GET /signin?next=/account` and `200 GET /api/me/devices`. Run `lobby-verify browser expect --role paragraph --text "No other devices are signed in." --url /account`.
- **The second device.** Another browser is `lobby-verify browser fresh`, which forgets the first one's cookies and leaves its Sign-in session in the table. Run it, then `lobby-verify browser open /account`, `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "owner@example.test"` and `lobby-verify browser click --role button --name "Sign in"`. Run `lobby-verify browser expect --role paragraph --text "1 other device is signed in."`, `lobby-verify browser expect --role listitem --text "Last used today"` and, as the control for Lobby Admin, `lobby-verify http GET /api/lobby/members --as-browser --expect-status 200 --expect-body '"devices":2'`.
- **Asking first.** Run `lobby-verify browser click --role button --name "Sign out other devices"`. Run `lobby-verify browser expect --role button --name "Keep them signed in" --state focused`, `lobby-verify browser click --role button --name "Keep them signed in"` and `lobby-verify browser expect --role button --name "Sign out other devices" --state focused`. Nothing was sent: `lobby-verify http GET /api/lobby/members --as-browser --expect-status 200 --expect-body '"devices":2'`.
- **Sign out other devices.** Run `lobby-verify browser click --role button --name "Sign out other devices"` and `lobby-verify browser click --role button --name "Yes, sign out"`. The requests line shows `200 POST /api/me/devices/sign-out-others`. Run `lobby-verify browser expect --role status --text "Your other devices are signed out." --state focused` and `lobby-verify browser expect --role paragraph --text "No other devices are signed in."`. This browser is still signed in: `lobby-verify http GET /api/me --as-browser --expect-status 200 --expect-body '"email":"owner@example.test"'`.
- **Lobby Admin.** `lobby-verify http GET /api/lobby/members --as-browser --expect-status 200 --expect-body '"devices":1'`.
- **Refused.** Run `lobby-verify http POST /api/me/devices/sign-out-others --as-browser --header "Content-Type: application/json" --header "Sec-Fetch-Site: cross-site" --data '{}' --expect-status 403 --expect-body '"code":"cross_site"'` and `lobby-verify http POST /api/me/devices/sign-out-others --as-browser --header "Content-Type: text/plain" --data '{}' --expect-status 415`.
- **A Member with no Tool.** Run `lobby-verify browser fresh`, `lobby-verify browser open /`, press Sign in as `plain@example.test`, then `lobby-verify browser expect --role link --name "Your devices" --href /account --in banner`, `lobby-verify browser open /account` and `lobby-verify browser expect --role paragraph --text "No other devices are signed in."`. The VIP Lobby shows no tile for it: `lobby-verify browser open /` and `lobby-verify browser expect --role heading --name "Your devices" --absent --timeout 1000`.
- **Privacy.** Run `lobby-verify browser open /privacy` and `lobby-verify browser expect --role link --name "Your devices" --href /account --count 2`.
- **Proof.** For `devices-sign-out`, report the files of The second device, Asking first and Sign out other devices, and the `site.log` line `lobby-verify file site.log --match '"path":"/api/me/devices/sign-out-others"' --match '"status":200'`. For `devices-admin`, report both `devices` counts. For `devices-gate` and `devices-refused`, report the saved `http` answers.

## Gotchas

- The helper drives one browser, and `fresh` forgets its cookies, so the first device's browser is gone once the second signs in. That its next request is a Visitor's cannot be driven here: `go test ./internal/account` asks with the ended session's cookie, and Lobby Admin's count and `table-stand-in.log` show the session deleted.
- The sign-out ends The Lobby's Sign-in sessions and not Cloudflare Access's, which the stand-in does not model for a second device. ADR 0021 says what that leaves.
- `Last used today` is said against this computer's calendar. A run that goes past midnight reads `yesterday`.
- Run it in a run of its own: the `devices` counts hold only while the Owner has no other session in the run.
