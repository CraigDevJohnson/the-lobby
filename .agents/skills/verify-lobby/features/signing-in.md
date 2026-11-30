# Signing in

A person the Owner has invited presses Sign in, says who they are, and lands in The VIP Lobby with the Tools they were given. The site keeps recognising them until they sign out or are removed. Someone who was not invited is told so, and stays a Visitor.

## Sub-features

- `signin-not-invited` turns away an address that has no Member record, after it has said who it is, with the Landing page's notice.
- `signin-owner-exists` gives the Owner a Member record with the site's own Owner command, which the running instance reads at once.
- `signin-session` starts a Sign-in session for a Member and shows The VIP Lobby.
- `signin-recognised` answers `/api/me` with the Member and their Tools while the browser holds the Sign-in session, and `visitor` without it.
- `signin-return` brings a Member who pressed Sign in on a Tool's page back to that page.
- `signin-origin` refuses a request that reached the site around the stand-in for Cloudflare.
- `signin-removed` makes a Member's Sign-in session count for nothing as soon as the Owner removes them.
- `signout-both` ends the site's Sign-in session and the stand-in's Access sign-in, and shows the signed-out notice.
- `signout-hold` sends a Sign in pressed in the minute after signing out back to the signed-out page.

## How to get to it (user POV)

- Press `Sign in` on the Landing page. Cloudflare Access asks for an address and a code. In a local run its stand-in asks for the address alone.
- Press `Sign in` on a Tool's page while signed out. After signing in, the person lands on that page.
- Press `Sign out` in the header of The VIP Lobby or of a Tool's page.
- Open any page with a Sign-in session whose Member has since been removed.

## Driving it with lobby-verify

Preconditions:

- The run was launched with `lobby-verify launch --sign-in`, and `lobby-verify doctor` exits 0. Its `sign-in` line reads `on, as launched`.
- `owner@example.test` and `leaver@example.test` are not Members yet. Every address is invented.

- **Control.** The Owner's address is not a Member. Run `lobby-verify browser open /`, `lobby-verify browser expect --role heading --name "Welcome to The Lobby" --url /` and `lobby-verify browser click --role link --name "Sign in"`. The requests line shows `302 GET /signin` and the stand-in's page, which is on `http://localhost` and so on another site than the run's own address. Run `lobby-verify browser expect --role heading --name "Sign in to The Lobby sign-in"`, `lobby-verify browser fill --role textbox --name "Email" --value "owner@example.test"` and `lobby-verify browser click --role button --name "Sign in"`. The requests line shows `303 GET /signin`. Run `lobby-verify browser expect --role status --text "That address hasn't been invited to The Lobby." --url /` and `lobby-verify http GET /api/me --as-browser --expect-status 200 --expect-body '{"role":"visitor"}'`. The site has started no Sign-in session: `lobby-verify file table-stand-in.log --match '"operation":"PutItem","kinds":"session"' --none`.
- **The Owner exists.** Run `lobby-verify cli -- site member add owner@example.test soccer minecraft foundry wish minecraft-admin foundry-admin lobby-admin`. It prints `member owner@example.test: tools [...]`.
- **Sign in.** Run `lobby-verify browser click --role link --name "Sign in"`. The stand-in still knows the browser, so it asks nothing. The requests line shows `303 GET /signin`, `200 GET /` and `200 GET /api/me`. Run `lobby-verify browser expect --role heading --name "The VIP Lobby" --url /` and `lobby-verify browser expect --role link --name "Open Lobby Admin" --in "region=Admin Tools"`. The site kept a Sign-in session: `lobby-verify file table-stand-in.log --match '"operation":"PutItem","kinds":"session"' --match '"outcome":"ok"'`.
- **Recognised.** Ask as the browser, then as nobody. Run `lobby-verify http GET /api/me --as-browser --expect-status 200 --expect-body '"role":"member","email":"owner@example.test"'`, then `lobby-verify http GET /api/me --expect-status 200 --expect-body '{"role":"visitor"}'`.
- **Around Cloudflare.** A control, not a way in: run `lobby-verify http GET /api/me --as-browser --direct --expect-status 403`. The site refuses even the Owner's browser when the request did not come through the stand-in.
- **Return.** Another person, in another browser, presses Sign in on a Tool's page. Run `lobby-verify cli -- site member add leaver@example.test wish`, `lobby-verify browser fresh`, `lobby-verify browser open /wish`, `lobby-verify browser expect --role heading --name "Sign in to use Wish Lists."`, `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "leaver@example.test"` and `lobby-verify browser click --role button --name "Sign in"`. The requests line shows `303 GET /signin?next=/wish`. Run `lobby-verify browser expect --role region --name "Family lists" --url /wish`.
- **Removed.** The Owner removes them while they are signed in. First the control: `lobby-verify http GET /api/me --as-browser --expect-status 200 --expect-body '"email":"leaver@example.test"'`. Run `lobby-verify cli -- site member remove leaver@example.test`, then `lobby-verify browser open /wish`, `lobby-verify browser expect --role heading --name "Sign in to use Wish Lists."` and `lobby-verify http GET /api/me --as-browser --expect-status 200 --expect-body '{"role":"visitor"}'`.
- **Sign out control.** The Owner signs in again in a browser of their own. Run `lobby-verify browser fresh`, `lobby-verify browser open /`, `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "owner@example.test"` and `lobby-verify browser click --role button --name "Sign in"` and `lobby-verify browser expect --role heading --name "The VIP Lobby"`. Nobody has signed out yet: `lobby-verify file access-stand-in.log --match "ended the Access sign-in" --none`.
- **Sign out.** Run `lobby-verify browser click --role button --name "Sign out"`. The requests line shows `303 POST /signout`, `200 GET /signed-out` and `200 GET /cdn-cgi/access/logout`. The site ended the Sign-in session in its store, and did not only clear the cookie. Straight after the press, the last thing it did with any session is to delete one: `lobby-verify file table-stand-in.log --match '"kinds":"session"' --last '"operation":"DeleteItem"' --last '"outcome":"ok"'`. Run `lobby-verify browser expect --role status --text "You're signed out on this browser" --url /signed-out` and `lobby-verify http GET /api/me --as-browser --expect-status 200 --expect-body '{"role":"visitor"}'`. Both ends of it reached the stand-in, the button's own request and the page's hidden frame: `lobby-verify file access-stand-in.log --match "ended the Access sign-in" --count 2`.
- **Hold.** Straight after, within a minute, run `lobby-verify browser click --role link --name "Sign in"`. The stand-in asks again: `lobby-verify browser expect --role heading --name "Sign in to The Lobby sign-in"`. Run `lobby-verify browser fill --role textbox --name "Email" --value "owner@example.test"` and `lobby-verify browser click --role button --name "Sign in"`, then `lobby-verify browser expect --role status --text "You can sign in again in a minute" --url /signed-out`.
- **Proof.** For `signin-session`, report the files of the Control and Sign in steps, both `http` answers of Recognised, and the session's `PutItem` line in `table-stand-in.log`. For `signout-both`, report the Sign out step's files, the session's `DeleteItem` line in `table-stand-in.log` and both counts, and say whether `lobby-verify guards` held: it checks that the site refuses a session it has ended, and one its store does not know.

## Gotchas

- The stand-in is not Cloudflare Access. It asks for an address and no code, sends no email, and its page is its own. The run shows what the site does with a token it can check. It shows nothing about Cloudflare's sign-in page, its emails or its policies.
- `lobby-verify cli -- site member add` is not `task member:add`. It writes this run's table stand-in and nothing else. `task member:add` changes a deployed environment and needs Craig's go-ahead.
- Run this recipe first in a run, or in a run of its own. Its Control and its two counts of sign-outs hold only while nobody has signed in or out.
- After a sign-out the site holds Sign in for a minute in that browser. `lobby-verify browser fresh` is another browser, so it is not held. Do not use it to show that a hold ended.
- After a sign-out the browser holds no Sign-in session cookie, so nothing done in it can show that the site would refuse the old one. `lobby-verify guards` keeps a cookie, ends its session, and asks again.
- The browser comes back from the stand-in's page as it comes back from Cloudflare's: from another site. A check of `Sec-Fetch-Site` that is too strict fails the Control step, and a cookie that is not sent then fails the Sign out control step, which shows the Landing page. The Sign in step cannot show either: there the stand-in asks nothing, so the browser never leaves the site.
- The browser keeps the stand-in's Access sign-in for 24 hours, so a second Sign in asks nothing. Signing out ends it.
- `--as-browser` sends the cookies the browser holds from its own sign-in. It is a second view only. The sign-in itself is always the press of Sign in.
- A Sign-in session's renewal after a day and its end after 90 days are not covered: a run has no way to move the clock.
