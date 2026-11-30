# Family devices behind Access

On the deployed site an adult proves who they are to Cloudflare Access before `/admin` opens. With `--sign-in` the stand-in asks in Cloudflare's place and lets only the address on its list through, and the site makes its own check of the token it is sent. Those are two checks by two programs. Only the site's is the site.

## Sub-features

- `devices-access-asks` asks for an address before the page or a file. The stand-in does this, not the site.
- `devices-access-list` refuses an address that is not on the list. The stand-in does this, not the site.
- `devices-access-adult` gives the listed adult the page and a profile, once the site has accepted the token.
- `devices-access-own` is the site's own refusal: the token of the other Access application, the one for signing in to The Lobby, does not open the family devices.

## How to get to it (user POV)

- Open `/admin`, or a profile's address under it.

## Driving it with lobby-verify

Preconditions:

- The run was launched with `lobby-verify launch --sign-in`, and `lobby-verify doctor` exits 0. Its `sign-in` line reads `on, as launched`. Its `device profiles` line reads `configured with invented values, behind the /admin application`.
- The stand-in's list for `/admin` holds one address, `adult@example.test`. It needs no Member record.
- `devices@example.test` is not a Member yet.

- **Control.** Run `lobby-verify browser fresh` and `lobby-verify browser open /admin`, then `lobby-verify browser expect --role heading --name "Sign in to Family devices"` and `lobby-verify browser expect --role heading --name "Family devices" --absent --timeout 1000`. A file is not given either: `lobby-verify http GET /admin/profiles/kids-ipad.mobileconfig --expect-status 302` and `lobby-verify file downloads/kids-ipad.mobileconfig --missing`. The site itself refuses what comes with no token: `lobby-verify http GET /api/devices/profiles --expect-status 403 --expect-body '"code":"forbidden"'`.
- **Off the list.** Run `lobby-verify browser fill --role textbox --name "Email" --value "devices@example.test"` and `lobby-verify browser click --role button --name "Sign in"`, then `lobby-verify browser expect --role alert --text "That account does not have access."`, and `lobby-verify browser open /admin`, which asks again: `lobby-verify browser expect --role heading --name "Sign in to Family devices"`.
- **Not an invented address.** Run `lobby-verify browser fill --role textbox --name "Email" --value "somebody@example.com" 2>&1 | tee /dev/stderr | grep -c "not an invented address"`.
- **The adult.** Run `lobby-verify browser fill --role textbox --name "Email" --value "adult@example.test"` and `lobby-verify browser click --role button --name "Sign in"`, then `lobby-verify browser expect --role heading --name "Family devices" --url /admin` and `lobby-verify browser expect --role status --text "Both profiles are ready to install."`. The site accepts this token: `lobby-verify http GET /api/devices/profiles --as-browser --expect-status 200 --expect-body 'kids-ipad.mobileconfig'`.
- **A profile.** Run `lobby-verify browser click --role link --name "Download kids-ipad.mobileconfig" --download` and `lobby-verify file downloads/kids-ipad.mobileconfig --match "https://verify-kids.cloudflare-gateway.com/dns-query"`.
- **Around Cloudflare.** A control, not a way in. The browser holds a token the site accepts, so only where the request came from can be what is refused: run `lobby-verify http GET /admin --as-browser --direct --expect-status 403`.
- **The other application's token.** A Member signs in to The Lobby, in a browser of their own. Run `lobby-verify cli -- site member add devices@example.test wish`, `lobby-verify browser fresh`, `lobby-verify browser open /`, `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser expect --role heading --name "Sign in to The Lobby sign-in"`, `lobby-verify browser fill --role textbox --name "Email" --value "devices@example.test"` and `lobby-verify browser click --role button --name "Sign in"`, then `lobby-verify browser expect --role heading --name "The VIP Lobby" --url /`. The browser now holds a token the site accepts for signing in. The stand-in does not stand in front of `/api/devices/profiles`, so the site decides, and it refuses: `lobby-verify http GET /api/devices/profiles --as-browser --expect-status 403 --expect-body '"code":"forbidden"'`. The control, that this browser is signed in and its token is sent: `lobby-verify http GET /api/me --as-browser --expect-status 200 --expect-body '"email":"devices@example.test"'` and `lobby-verify file site.log --match "family devices access token rejected" --match "expected audience"`.
- **Proof.** For `devices-access-own`, report the saved answers of `/api/devices/profiles` from Control, The adult and The other application's token, and say whether `lobby-verify guards` held. For the rest, report the files of the Control, Off the list and The adult steps and the downloaded file, and say that the stand-in did the asking.

## Gotchas

- The list is the stand-in's, and so is the asking. Who is on the real one, and what Cloudflare asks them, is not covered.
- Cloudflare keeps one cookie for the hostname, as the stand-in does, and it holds the token of the application last opened. Unlike the stand-in, Cloudflare does not ask a person it already knows again: its own sign-in covers both applications, and it makes the other token without a page. So that the stand-in asks again when a person goes from one application to the other shows nothing about the deployed site.
- What the site checks is the token. `lobby-verify guards` sends `/admin`, a profile's address and `/api/devices/profiles` no token, the sign-in application's, one another key signed and one with no signature, beside one the site accepts.
- [Family devices](./family-devices.md) covers the page itself, in a plain launch.
