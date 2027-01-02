---
name: verify-lobby
description: "Start The Lobby (the site behind craigdevjohnson.com) from this checkout on this computer, drive its pages in a headless browser the way a Visitor would, or a signed-in Member when launched with --sign-in, and keep evidence. Use it to prove that a change to the screens or the Go server works in the real site, to look at a page as it renders, or when asked to verify, run or screenshot the site locally."
---

# Verify The Lobby

This skill builds the site from this checkout, runs it on this computer, drives its pages in a headless browser, and keeps evidence of what happened. Use it after a change to the screens (`web/`) or the Go server (`cmd/`, `internal/`) to show the change working in the real site, not only in tests.

One helper does everything: `scripts/lobby-verify`, next to this file. From the root of the checkout, put it on `PATH` in each shell command that uses it:

```sh
export PATH="$PWD/.agents/skills/verify-lobby/scripts:$PATH"
```

Every command below is written as `lobby-verify ...`. A whole pass looks like this:

```sh
lobby-verify launch
lobby-verify doctor
lobby-verify browser open /lobby
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser expect --role status --text "Sign-in isn't available right now"
lobby-verify cleanup
```

Before driving, read [features/README.md](features/README.md). It maps the features a local run can reach, gives a recipe for each, and lists the features a local run cannot reach.

## What a local run is

- **Your working tree.** The site is built from this checkout as it stands, uncommitted changes included, with the screens built in, as `task run` builds them.
- **A Visitor's site.** The store is memory and starts empty. Sign-in is disabled. No Member exists and none can be added: the `site member` commands act on a memory store of their own, which ends with the command. So everything behind a Sign-in session is out of reach: The VIP Lobby, Wish Lists, Lobby Admin, Minecraft, Foundry and My calendar. A launch with `--sign-in` brings them into reach: see [Sign-in](#sign-in).
- **Closed off.** The site gets an environment the helper writes from nothing, so no AWS profile, table name or backend address on this computer reaches it. Every AWS address in it is this computer, and the AWS keys are words. It has no settings for email, for Google or for iCloud. The browser can look up only this computer's own address. The site asks one thing of another computer by itself: the page at a wish's Product link, for a picture, when that wish is saved with a new or changed Product link. So a wish in a run has no Product link, unless that request is what you are checking: see [Wish Lists](features/wish-lists.md). The site's program is built from this checkout alone: flags, a workspace and a settings file that would change what `go build` builds are left out. No command here reads or changes AWS, Cloudflare or the deployed site, with one exception that is yours to make: a backend you name at launch. The site does what a person presses on that backend, and what that program can reach, the run can change. See [Launch](#launch).
- **Stand-ins.** The family device profiles get invented settings, and Let's Plan Soccer gets a stand-in backend with invented Teams. A proof made against a stand-in shows what the site and its screens do. It shows nothing about the real filter or the real soccer backend. The run's `stand-ins.txt` names each stand-in that answered, what it replaces, and what it proves nothing about. `doctor` prints it. Put those lines in your report.

The deployed site is not this skill's subject. The Deploy workflow checks it with `.github/scripts/smoke.sh`. To see what a signed-in Member sees on deployed dev, use the [inspect-dev](../inspect-dev/SKILL.md) skill.

## Launch

```sh
lobby-verify launch
```

It builds the screens with `task ui:build`, builds the site with `go build ./cmd/site` into a scratch folder, and starts it on a free port. Then it waits until the site is usable: `/healthz` answers, the answer comes from the process this run started, and `/lobby` serves the built Landing page. It prints the run id, the site's address and the evidence folder. The first launch in a fresh checkout also installs the screens' packages from the lockfile, which needs the network.

A plain launch gives the site everything a local run can have:

| Setting | A plain launch | Option |
|---|---|---|
| Family device profiles | Invented Gateway addresses and a throwaway certificate, so `/admin` serves both profiles | `--no-profiles` leaves them unset, as `task run` does |
| Let's Plan Soccer backend | The skill's stand-in, `scripts/soccer-stand-in.js`, which never calls the league | `--no-soccer` gives the site no backend. `--soccer-backend http://127.0.0.1:8081` uses one you already run on this computer, such as the soccer repo's `task run`, which does call the league |
| Sign-in | Disabled. The store is memory, and nobody can sign in | `--sign-in` puts stand-ins for Cloudflare, the site's table and the Minecraft and Foundry backends beside the site, so Members can exist, sign in and use their Cabinets. See [Sign-in](#sign-in) |
| Minecraft and Foundry backends | None | With `--sign-in`, the skill's stand-ins, `scripts/minecraft-stand-in.js` and `scripts/foundry-stand-in.js`. `--minecraft-backend URL` and `--foundry-backend URL` name one you already run on this computer, such as the one the minecraft or foundry repo's own verification skill starts. The word `none` in place of a URL leaves it out, and the Cabinet's page says no server is set up |

**A backend you name.** It must be on this computer, and be written as `http://127.0.0.1:8081` (`localhost` and `[::1]` will do for the number). Another way of writing the same address is refused, because the site may read it as an address somewhere else. Nothing here can tell what is behind it. A Minecraft backend or a controller that holds real credentials, or a tunnel to a deployed one, would start, stop and restore the real servers when a recipe presses the buttons. So name only a program that holds no credentials and leads to no other computer, and run the Minecraft, Foundry and Cabinet access recipes only against the skill's stand-ins. `launch`, `doctor` and `stand-ins.txt` say `NAMED BACKEND` for each, and `doctor`'s `closed off` line is a `WARN` then. Put that line in your report.

A launch that fails exits 1, stops what it started and removes its scratch folder. Its `build.log` and `site.log` stay in the evidence folder and say why. It never becomes the run that commands go to: they still reach the run they reached before, and the last line of the error names that run. Do not run `lobby-verify cleanup` for a launch that failed. It would stop that earlier run.

## Sign-in

```sh
lobby-verify launch --sign-in
lobby-verify cli -- site member add owner@example.test soccer minecraft foundry wish minecraft-admin foundry-admin lobby-admin
lobby-verify browser open /lobby
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "owner@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser expect --role heading --name "The VIP Lobby" --url /vip
lobby-verify browser expect --role link --count 4 --in "region=Your Cabinets"
lobby-verify browser expect --role link --name "Manage Lobby" --in banner --href /lobby/admin
```

The VIP Lobby lists each destination once. Open Foundry for its server controls or Minecraft for its Admin tab. Only Members with Lobby Admin see **Manage Lobby** before **Your devices** in this header.

The site is not changed for this and has no test sign-in. The launch gives the same binary stand-ins, through settings it already reads:

| Stand-in | What it replaces | How the site is pointed at it | What it proves nothing about |
|---|---|---|---|
| `scripts/access-stand-in.js` | Cloudflare in front of the site, and Cloudflare Access on `/signin` and `/admin` | `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, `ACCESS_ADMIN_AUD`, `ORIGIN_SECRET` | Cloudflare, its sign-in page, its emailed code, its policies, its own sign-in behind both applications, a change of its keys, the limit of the site's real Lambda |
| `scripts/table-stand-in.js` | The site's DynamoDB table | `SESSIONS_TABLE`, `AWS_ENDPOINT_URL`, `AWS_ENDPOINT_URL_DYNAMODB` | DynamoDB, AWS, the site role's permissions |
| `scripts/minecraft-stand-in.js` | The minecraft repo's Launcher | `MINECRAFT_BACKEND_URL` | The Launcher, Crafty Controller, any game |
| `scripts/foundry-stand-in.js` | The foundry repo's controller | `FOUNDRY_BACKEND_URL` | The controller, the Foundry host |

What runs for real is the site: its check of the token, its Sign-in session, its DynamoDB code, and everything behind them.

- **The Access stand-in** is the address pages and requests use, as Cloudflare is for the deployed site. It asks who the person is, with a page of its own that takes an address and no code, and passes the site a token the site checks against the stand-in's keys. For page requests, it then runs [the busy-page Worker](../../../edge/busy-page/worker.js) before the origin. The sign-in prompt is at `http://localhost`, another site than the run's own `http://127.0.0.1`, so the browser comes back to `/signin` from elsewhere, as it does from Cloudflare. It also ends the Access sign-in when a person signs out. A recipe can make it forward only a few requests at a time and refuse the rest, as the site's Lambda does, or refuse one of the page's files or answer it wrongly. The [Minecraft gotchas](features/minecraft.md#gotchas) describe both controls.
- **The table stand-in** holds the table in memory, so the running instance and `lobby-verify cli` share one store. `site member add` makes the Owner exist, as `task member:add` does for a deployed environment. From there the Owner invites Members in Lobby Admin. It answers a Scan in a hash order and two items a page, and a read that does not ask to be strong misses the last write to an item once, as DynamoDB's may. It refuses the operations, parameters and expressions `internal/store/dynamo.go` does not send, and what DynamoDB refuses: an empty map of placeholders, a key or an item that is too large, a number that is not one, an empty set. It does not know every rule DynamoDB has. A change to the store that sends something new is refused here first, with the reason in `table-stand-in.log`. Add it to the stand-in with DynamoDB's own behavior.
- **The backends' stand-ins** answer what the soccer, minecraft and foundry repos' own code answers: the routes, what is refused, the codes and the shapes. Each names at its top the files it was checked against and their commit. A change in one of those repos changes nothing here, so a stand-in goes out of date without a sound. After a change to `internal/soccer`, `internal/minecraft`, `internal/foundry`, `docs/minecraft-backend.md` or `docs/foundry-backend.md`, and before you rely on an answer that matters, compare the named files with that repo's newest (`git log <commit>.. -- <files>` there), change the stand-in, and write the new commit at its top. A recipe can make the Minecraft one slow, as a Launcher is when it has to start first. The [Minecraft gotchas](features/minecraft.md#gotchas) describe that control.

Rules for a run with sign-in:

- **Sign in the way a person does.** Press Sign in, give the address on the stand-in's page, press Sign in there. `http`, with or without `--as-browser` or `--direct`, and a cookie of your own making are controls and second views. None of them is a sign-in. `browser return --as EMAIL` signs another Member in through the same stand-in, as if in another tab.
- **Only invented addresses.** Every address must end in `.test`. In every run the helper refuses to type, send or give the Owner command another, however it is encoded. With sign-in, the Access stand-in refuses to sign one in, and the table stand-in refuses to keep a record that holds one.
- **Another person is another browser.** `lobby-verify browser fresh` forgets every cookie and all storage. It plants nothing. Use it to become a second Member, or a Visitor.
- `launch` prints two addresses. The first is the site's own. Pages, `http` and `doctor` use the second, the stand-in's. `http --direct` goes around the stand-in, and the site refuses it.
- `http --as-browser` sends the cookies the run's browser would send with that route, so the answer is the site's view of whoever is signed in there. The cookies are sent and never printed or saved.
- `/admin` asks for an address first. The stand-in's list for it holds one: `adult@example.test`.
- After a sign-out the site holds Sign in for a minute in that browser, and the signed-out page shows Sign in as `[disabled]` until the hold ends.
- A fixture writes straight into the table stand-in a state the site cannot make in a run. It proves nothing about how its state came to be. Say in your report that you used it, and for what. There are six:
  - `lobby-verify fixture member-link EMAIL` writes an old Member link, because the site no longer makes one.
  - `lobby-verify fixture admin-only EMAIL` takes `minecraft` off a Member who holds `minecraft-admin`, and `foundry` off one who holds `foundry-admin`. A record saved before 2026-12-25 can be like that. Granting admin access now includes the Cabinet (#356). The next change to that Member's grants gives the missing one back.
  - `lobby-verify fixture member-removing EMAIL` marks a Member as being removed, as a removal that stopped part way leaves them. Everything else of theirs stays, their Sign-in sessions included. A run cannot make a removal stop there.
  - `lobby-verify fixture wish-added EMAIL TITLE WHEN` sets when the wish with that title on the Member's own list was added. `WHEN` is an RFC 3339 instant, such as `2025-06-15T12:00:00Z`, or `none` for a wish saved before the site kept dates. A run dates every wish it adds today, so it can make neither. Nothing else in the list changes, its revision included.
  - `lobby-verify fixture wish-hold-ends EMAIL TITLE WHEN` sets the end of every hold on the wish with that title on the Member's own list, to a past instant such as `2026-12-01T00:00:00Z`. A hold lasts 24 hours and a run cannot wait that long. The list and its revision do not change.
  - `lobby-verify fixture wish-old-keys` rewrites every current Member's keyed Wish Lists purchase marks and holds back under their unkeyed SHA-256 buyer keys straight in the table stand-in, using the run's random `WISH_BUYER_KEY`. A signed-in run always writes keyed buyer keys, so it cannot create pre-rekey records on its own. The list revisions do not change, and only counts are printed.

`lobby-verify buyer-keys --units N --holds N --old N` reads the table stand-in and writes nothing. It counts the units marked purchased, the holds, and the places anywhere in the table that hold a buyer key made from a Member's record alone, and exits 0 when all three are as given. It prints counts only.

`lobby-verify cli -- site member ...` writes this run's stand-in and nothing else. `task member:add` changes a deployed environment and needs Craig's go-ahead.

What keeps it on this computer: each stand-in listens on 127.0.0.1 only, and answers only requests made to its own address, so a page open in your own browser cannot reach one through a name of its own. The Access stand-in will not start for a site that is not on this computer, and whatever a target names, what it dials is 127.0.0.1. It takes a sign-in only from its own page, and leads nowhere but the site. Its signing key is made in memory and never written, and every token names the stand-in's own address as its issuer, so no token from a run means anything to another run or to the deployed site. The run's origin secret and its two Access audiences begin with `verify-lobby-`, are kept in the scratch folder for you alone, are in no process's arguments, and are gone after cleanup: the evidence never holds them. To check all of this:

```sh
lobby-verify guards
lobby-verify guards --read-matrix
lobby-verify guards --mutate
lobby-verify guards --mutate --only "a World's goal arrives" --times 20
```

`guards` starts stand-ins and a site of its own beside the run, on a copy of the scripts, and checks:

- what the stand-ins must refuse: a target that is not this computer, a request made to another name or sent by a page, an address off the `/admin` list or not ending in `.test`, an AWS call to any other service, and what the table stand-in does not implement or DynamoDB refuses;
- what they must answer as the real thing does: a read that is not strong, a Scan's pages, each backend's codes and shapes, a request past the limit a recipe sets, a file one spoils, a file the site answers after a delay set with `file-late?path=/assets/NAME&ms=N`, and the wait one sets on the Minecraft backend;
- what the **site** must refuse. A token with the wrong audience, another key's signature or none, at `/signin`, and on `/admin`, a profile's address and `/api/devices/profiles`. A Sign-in session it has ended, and one its store does not know. A request that went around the stand-in. A recipe can show few of these, because there the stand-in refuses first, or the browser no longer holds the cookie;
- that **front-page routing** redirects `/` and `/vip` without a Sign-in session cookie to `/lobby`, and `/` and `/lobby` with one to `/vip`, each with `303`, `Cache-Control: no-store` and the query kept; that a browser opening `/vip` with a cookie the site does not know ends on the Landing page at `/lobby` after one document request; and that every sign-in notice renders at `/lobby` both with and without that cookie;
- that the site it starts stays on this computer. It asks another AWS service, Parameter Store, for the Google settings, and the call must arrive at the table stand-in. Its proxy is a server of the checks' own, which names a request to another computer, refuses it and sends nothing on, and there must be none. Adding a Member must try to send no email;
- that the **store** does on the table stand-in what it does in memory. `scripts/storecheck` makes the same 9000 calls, chosen at random from fixed seeds, on `internal/store`'s memory store and on its DynamoDB code, and compares every answer and, every 20 calls, all that both hold. It notices a condition, an update or a transaction that is wrong, in the store or in the stand-in. It makes those calls one at a time, so they show nothing about two writes racing. Then it puts a change to the draft, publisher or group between a read of the recap and a grant change. It checks that a save cannot block the grant change and that a card comes down only when its publisher loses the right to write;
- what the helper must refuse: a backend address written another way, a real address, a run record that is not the run's own, a proxy. It must also wait when this computer has no port to give, and not take a port it could not ask for a closed one;
- that every page **fits a phone**, and a phone with larger text. A browser of the checks' own opens each page in `web/src/pages.ts` as a Visitor and as a Member who has every Cabinet, at 320 by 640 and 390 by 844 px, with a default text size of 16 and of 32 px. A page fails when it is wider than the window, or when a link, button or field it shows is under 24 by 24 px. A link or button in a header must be at least 44 by 44 px, and each header has a tallest height (the `HEADERS` table in `scripts/lib/fit.js`), so the lines that start `fit: the header on` name the limit and a failure gives the height. The Landing page and the signed-out page are the exception: their header has neither rule. The VIP Lobby is also opened with the lights playing, because Pause lights makes its header taller. A skip link that is not showing is let off, and so is a link among other words. The line names the page, who opened it, the window, the text size and the element. Each page is measured as it opens, with every answer in and, but for that one, reduced motion, so a form, menu or question that a press brings up is not covered. A page added to `pages.ts` is opened by itself. One with no `path` fails a control until `fit()` in `scripts/lib/checks.js` gives it an address;
- that a Visitor's **load layout shift** stays below 0.1 on each Cabinet page, Lobby Admin and Your devices. The `shift:` checks use the four phone and text sizes above. Each starts with no cookies or cached files and reduced motion. Chromium holds each API request for 1.5 seconds. The check verifies that the first content painted before the answers and sums all layout shifts without recent input. The mutation sends the Member opening of Wish Lists to a Visitor.
- that Minecraft Admin **leaves a Member where they are** while the backend is slow. A browser of the checks' own opens it at 1280 by 900 and 390 by 844 px with the browser's scroll anchoring off, and fails when a focused control or a section heading in view moves more than 2 px as an answer arrives above it. It also checks that a Member without the grant is never shown a section. At 320 by 640 px with 32 px text it opens the kept copies in Backups, takes a release question back with Escape, and checks that a refusal stays in its row and that a released copy leaves the list. Then somebody signs out in another tab while the page's reads are on their way. After the return, no list from before is drawn and no restore's result is said. A Member who has signed in again has the mods back before an older read of them answers;
- that **Foundry** keeps joining on the page when a Member loses admin access. The checks revoke a grant before a tab return, a status check, Start and Stop. They count live announcements and check focus and requests after both ways to cancel a stop. The browser simulates an offline agent and a failed stop for those two checks. After a failed draft save, the checks make the identity read fail, verify that the hidden form still guards the unsaved words, then retry the save as the same writer. A named writer who loses admin access keeps the editor and loses Group settings. An admin outside the group loses both, even if the roster arrives late. A separate check makes the writer save first, then verifies that the admin still sees the saved draft and their own unsaved words during the conflict. A failed group read leaves the admin’s words and the server controls in place.
- that Lobby Admin **keeps its word on the Foundry recap** while the site's answers are slow, lost or refused, which the checks do in the page itself. The recap card waits while a grant is given, and the Members wait while the card saves. The group is read again after a grant. A save whose answer is lost is said only once the card shows what the site has. While the group can't be read, Remove and the Foundry tick ask with an "if". At 320 by 640 px with 32 px text the recap card and its questions fit, its controls are at least 2.75rem tall, and Add Member is the one custard control;
- that Lobby Admin's **open Member rows fit a phone**. Rows load closed, so the phone checks above measure none of them open. The `rows:` checks press **Change access** for two Members who hold all that the page offers, one signed in on a device and one on none, so that every control a row can have is there but Email invite. At the four phone and text sizes above, the page must be exactly as wide as the window, and every control in both rows at least 2.75rem tall;
- that every page **opens on a first view**. The site's Lambda can answer ten requests at once. The Access stand-in gives one page half that capacity and returns a 503 for requests beyond its five slots. The browser opens each page in `pages.ts` with nothing cached, including both openings for pages with a `memberFile`. The first answer of each of the five takes 400 ms, as a Lambda that has to start does, and later ones 20 ms. It opens each page again while three of the five are taken, and once more with each of its scripts and its stylesheet refused twice. A page is open when React has taken it over, something is drawn in it and its stylesheet is in. This browser asks the stand-in for at most six files at a time, where a person's browser asks Cloudflare for all of them at once. So the most files a page can wait for is also counted, and must be five or fewer. The count takes the scripts and stylesheets the page's HTML names, the fonts, and every other file the browser asks the site for until the page has loaded, such as a picture. A script or a stylesheet asked for later than that still counts when React hasn't started, since a screen can ask for more of them as it starts. The API's answers are not in the count. Each page must also link the manifest once it has loaded. And with a script refused for good, each must say that it didn't finish loading, and nothing in it may still say that it is at work;
- that every page **finishes its API reads**. Chromium opens a fresh context for each applicable Visitor and Member view with the same five-slot page budget, including a ten-Team link, Next Session, both together, an active Share link made in the stand-in, a Foundry Admin with the draft, group settings and party portraits, a Foundry player without admin access and five pages without the required grant. Each view must send at most four reads at once, get every expected response and show the expected data or access panel. A separate visit answers each read with the gateway’s refusal twice before allowing it through. `--read-matrix` repeats the ordinary first views 20 times each. The per-page results appear under `reads:` in the guards file. These checks run only in Chromium.
- that a page **recovers from a refused file**. Each script and stylesheet of Minecraft Admin is refused twice, and the page must open without being loaded again. One refused for good must end in a message whose button opens the page at the first press once the file is back. The message must also come, within 12 seconds, for a file that comes back as a page or as text, comes with nothing in it, isn't answered or never ends. It must take nothing from a page that has started. If the replacement stylesheet is empty, the message must stay when React starts. When a script arrives after the message appears, Minecraft Admin must open without a reload and the message must disappear. On `/admin`, **Reload the page** must reach the sign-in form after the Access sign-in ends. A file that comes back as a page once must not keep the page from opening. Two more pages in the same tab, soon after, must do as the first did. Files that somebody added to the page, as Cloudflare or an extension may, must change nothing when they fail, and must not keep a page from opening after a refusal. A page that may not store anything must open. Three checks need what only Chrome can be told to do. A page that waits for a script somebody added must open. A link pressed while the page asks again must lead where it says. The message's button must keep the page while the site refuses the page itself;
- the same in **WebKit**, the engine of Safari and of every browser on an iPhone, which keeps a refused file where Chrome asks again. macOS ships it. The checks build `scripts/lib/webkit.swift` in a second, and open the pages in windows off the screen that can reach this computer and nothing else. The site uses `127.0.0.1` and the Access stand-in's sign-in page uses `localhost`. What WebKit stores stays in the scratch folder, but for a preferences file that macOS may write to `~/Library/Preferences` under the driver's name. The file is removed when the driver ends, unless it was there before. macOS also keeps a few small folders for the driver in the user's temporary and cache folders, which stay. The driver needs macOS 14 or later. On an older one, on another system and without a Swift compiler, one `SKIP` line says why, and a break that only WebKit's checks notice is skipped too;
- that a **refused page** gives a Visitor or Member one way to retry in Chromium and WebKit. The [Worker](../../../edge/busy-page/worker.js) runs after Access. With five slots occupied, every page and `/signin` must show **The Lobby is busy** without requesting any files. The checks press the button while the site is full and after it recovers, including a shared wish list and a sign-in return. They check the response headers, original bytes on other requests, privacy, a Worker exception, and keyboard focus and fit in both colour schemes. No local check proves how Cloudflare routes traffic or handles its daily limit.

`--mutate` then breaks the guards listed in `scripts/lib/mutations.js`, one break in each scratch copy and two copies at a time, and fails unless the check that should notice does, while a control beside it still holds. A check with no mutation of its own is only run. A break in the screens is built into a site of its own. A guard that is broken must have nowhere to lead, so the checks aim a stand-in only at this computer or at an address set aside for documentation, and refuse anything else before it starts. The site that `guards` starts has no settings for email, so nothing a broken stand-in answers can make it dial Fastmail. Its settings are held to doctor's `closed off` line before it starts, and only then are the Google settings' path and the checks' proxy added. Not covered: a site changed so that it dials another computer by itself, without any of those settings and through no proxy, as its email does. Nothing here prevents that, and `guards` notices it only when the site logs it as an email. Read such a change before you launch it. The site dials out this way in one place already: when a wish is saved with a new or changed Product link, it asks that page for a picture. No check and no recipe here saves a wish with a Product link through the site. `storecheck` saves such wishes straight into the store, which looks nothing up. The helper stops `guards` after 20 minutes, or 75 minutes with `--mutate`. Run nothing heavy beside it. Run `guards` after a change to `edge/`, `web/`, `internal/access`, `internal/app`, `internal/devices`, `internal/session`, `internal/origin` or `internal/store`, and `guards --mutate` after changing a stand-in or anything in `scripts/lib`. `guards` refuses to run when the checkout's source has changed since the launch, as doctor's `build` line does: the store it would build and the site it would ask would not be the same. When `storecheck` no longer builds, or says that the Store has new methods, the store has changed: add the new calls to `scripts/storecheck/main.go`.

The Minecraft restore check sends `POST /cdn-cgi/stand-in/slow?ms=2000&path=/server/restore&world=survival` to the stand-in. The optional `world` filter matches the request’s query string. Requests without a World in the query, such as `/mods`, still answer at once. An empty or unknown World in the filter returns `400`.

To repeat one break, use `guards --mutate --only TEXT --times N`. Each option also works on its own with `--mutate`.

- `--only TEXT` selects entries whose file or check name contains the exact text. The command first runs only the sections those entries name, with the code as written. The guards file marks the run as partial. The command fails if nothing matches or this computer skips every selected break.
- `--times N` tries each selected break `N` times, once by default. Each attempt has its own scratch copy. One miss fails the command. For a long series, name one check at a time to stay within the time limit.

## Doctor

```sh
lobby-verify doctor
```

Run it after a launch, and again whenever something looks off. It changes nothing in the site. It exits 0 when the instance is worth driving and 1 when it is not, with one `PASS` or `FAIL` line for each of these:

- **run**: the run has not been cleaned up. The line gives the run's id. It also says when the run was named with `--run` or `LOBBY_VERIFY_RUN` and is not the one `.verify/latest` names.
- **site process**: the process this run started is still the one running.
- **port**: the port is ours. Doctor asks `/healthz` with a one-time name and finds that request in this run's own `site.log`. Another program on the port fails this.
- **screens**: the binary carries the built screens.
- **sign-in**: disabled, as launched. `/api/me` answers `visitor`, and `/signin` sends the helper back to `/lobby?signin=unavailable`. After `--sign-in` it reads on, as launched: `/api/me` answers `visitor` to the helper, which holds no session, `/signin` goes to the stand-in's sign-in page, and the site refuses a request that went around the stand-in.
- **table stand-in** and **Access stand-in**, after `--sign-in`: each is the process this run started, and answers. A look-up the site makes shows in the table stand-in's own log, so the site's store is this run's.
- **minecraft backend** and **foundry backend**, when the run has one: it answers. One you named is a `WARN`.
- **closed off**: every AWS address and backend address in the site's environment is on this computer and written the one way every program reads alike, the AWS keys are the invented words, and no AWS profile, no proxy and no settings for email, Google or iCloud are named. It is a `WARN` when you named a backend: this line says nothing about what that program can reach.
- **binary**: what `go version -m` says about the site binary, which the run also keeps as `go-version-m.txt`. It fails when the stamp is missing or the binary was built with `-tags`, which the deployed site is not. `vcs.modified=true` is a `WARN`: the checkout had changes, so the binary is not the commit's own. Put the line in your report.
- **device profiles** and **soccer backend**: as launched.
- **build**: the commit and every changed file under `cmd/`, `internal/`, `web/`, `edge/`, `go.mod`, `go.sum` and `Taskfile.yaml` are what they were at launch. Edit the site after launching and this fails: clean up and launch again.
- **browser**: once started, it still answers. A dead browser is only a `WARN`: the next browser command starts a new one. A browser whose tab is stuck still answers here. The command that meets it waits a minute, says so, stops the browser and exits 1. The new browser that the next command starts is nobody's and on a blank page, so do not go on with the recipe in it: clean up, launch again, and start the recipe from its first step.

A `STAND-IN` line follows for each stand-in in the run: what it replaces, and what it proves nothing about. A `WARN` line that begins `NAMED BACKEND` follows for each backend you named.

These are all the requests doctor makes in a plain launch. It asks the site for `/healthz`, `/lobby`, `/api/me`, `/signin` and `/api/devices/profiles`, and for `/api/soccer/divisions` when the run has no soccer backend. Each leaves a line in `site.log`, and the one for `/signin` also leaves the site's warning `sign-in attempted but Access is not configured`. It asks the soccer backend itself for `/healthz`, which with the stand-in leaves a line in `soccer-stand-in.log`, and it asks a started browser for its version. `launch` asks the site for `/healthz` and `/lobby` while it waits. With `--sign-in` doctor also asks the site for `/healthz` around the stand-in and for `/api/me` with a made-up session, and each stand-in for its health. It follows no redirect.

So `site.log` holds lines that no person caused. Tell them apart by the name at the end of each request line, its `"ua"`. The helper's own requests, from `launch`, `doctor` and `http`, carry `lobby-verify/` and the run id. The browser's carry the browser's own name, which starts with `Mozilla/`. A line with the helper's name shows what the helper asked. Only a line with the browser's name shows what was done in the page.

## Drive

The surface a person touches is the pages. The helper drives one tab of a headless Chromium. It finds an element by its role and name in the page's accessibility tree, the same handles a screen reader gets, and acts on it with real mouse and key events.

```sh
lobby-verify browser open /soccer
lobby-verify browser fill --role textbox --name "Team name" --value "rovers"
lobby-verify browser click --role button --name "Search"
lobby-verify browser expect --role status --text "2 teams found"
```

Each browser command prints the page as it is afterwards, one node a line: `role "name" [state] -> address: text`. It also prints the requests the page made. Take roles, names and text from that snapshot, not from the source.

| Command | What it does |
|---|---|
| `browser open <route>` | Goes to a route of this instance, such as `/wish`. It cannot open another site. |
| `browser snapshot` | Prints and saves the page as it is. `--full-page` makes the screenshot as tall as the page. |
| `browser click` | Clicks the element. With `--download` it waits for the file the click starts and saves it. |
| `browser fill --value TEXT` | Clicks the field and types the text over what it holds. |
| `browser select --option LABEL` | Chooses an option of a dropdown by its label. |
| `browser fresh` | Becomes another person's browser: no cookies, no storage, a blank page. |
| `browser return` | Goes to another tab and comes back, so the page is hidden and then shown again. It fails in a browser that does not hide a tab behind another. With `--as EMAIL`, that Member signed in on the other tab. |
| `browser device` | Becomes another device from here on: `--width 320 --height 640` is a phone's window, `--text 32` a larger default text size, `--time-zone Pacific/Auckland` a device set to that zone, `--user-agent "Mozilla/5.0 ..."` a browser that describes itself so. What is left out stays as it was. `--reset` is the run's own browser again: 1280 by 900, 16 px text, this computer's zone, its own User-Agent. The page loads again as that device, and the command prints what the page then reads. |
| `browser press --key KEY` | Presses `Enter`, `Tab`, `Escape`, `Space`, an arrow key, one character, or one with a modifier, as in `Shift+Tab`. |
| `browser expect` | Checks the page and exits 0 or 1. It waits up to `--timeout` milliseconds (5000 unless set) for the page to get there. |

Naming an element, for `click`, `fill`, `select` and `expect`:

- `--role` is the role as the snapshot prints it: `link`, `button`, `textbox`, `checkbox`, `radio`, `combobox`, `heading`, `status`, `alert`.
- `--name` is the whole name. `--text` is any part of the name or of the text inside. Use `--text` for a long name or one with a date in it.
- `--in banner` or `--in "region=Kids iPad"` keeps the search to one part of the page. `--nth 2` picks the second match to act on. It follows page order, so use it last. `expect` takes `--count N` in its place: exactly that many.
- A straight quote matches the page's curly one, and `...` matches `…`. Capitals must match what the page shows: The VIP Lobby prints Let's Plan Soccer's tagline as `LINK. PLAN. SCORE`.

A step that cannot be done exits 1, says why, prints the page and saves it as `NNN-<command>-failed`. Read the snapshot it printed: the role or the name is usually not quite what was typed.

`browser expect` can also check `--state` (`checked`, `unchecked`, `disabled`, `enabled`, `expanded`, `collapsed`, `pressed`, `selected`, `focused`, `invalid`, `busy`), the whole of what a field holds with `--value` or a part of it with `--value-contains`, the address a link leads to with `--href`, the page's `--url` and `--title`, and with `--absent` that no such element is shown. It fails on a blank page, where no page was opened and everything is absent, and on the browser's own error page. It prints the address it looked at. Use `--value-contains` for a value that holds this run's address, such as a Session link: the port differs in every run.

Where the helper is not quite a person, so you can judge a proof:

- `fill` puts the whole value in at once, as a paste does.
- `select` sets the option on the dropdown and sends the events a choice sends. A headless browser has no list to click.
- A field that the page draws through its label, such as the radio buttons under Get your calendar, is clicked on that label. The output says "through its label".
- A Copy button never reaches this computer's clipboard: the page is refused it and shows what it shows when copying fails.
- The browser has no share sheet, so a Share button copies, and that copy is refused too.
- There is one tab to drive. `browser return` opens a blank one in front of it and closes it again. A link to another site cannot be followed. Check its address in the snapshot.
- `browser device` sets the window, the text size, the time zone and the User-Agent the way a browser's own device mode does. The browser stays Chromium: a run that says it is Safari shows what the site does with those words, and nothing about Safari. Take a plain `snapshot` of a phone: `--full-page` makes the window as tall as the page, which moves anything held to the window, such as a sheet over the page.
- No command runs script in the page. A proof made by calling the page's code is not a user's path.

Three more surfaces, for what a page cannot show:

```sh
lobby-verify http GET /api/me --expect-status 200 --expect-body '"role":"visitor"'
lobby-verify cli -- site profile kids
lobby-verify file site.log --match '"path":"/api/me"' --last '"status":200'
```

`http` sends one plain request to this run's instance and prints the status, the headers and the body. Use it for an API's answer, a redirect, or what a calendar app fetches. `--expect-status`, `--expect-header 'Name: value'` and `--expect-body` make it a check that exits 0 or 1, and `--save NAME` keeps the body as a file. `cli` runs the site binary's Owner commands in the same closed environment as the instance and keeps what they print and write. It exits 0 when the command does, or when the command exits with the code `--expect-exit` names. `--expect-line REGEX` and `--expect-no-line REGEX` check the lines it printed.

`file` checks a file of the run's evidence: a log, a download, a saved body. It counts the lines that hold every `--match`, as plain text. There must be at least one, or as many as `--count` says, or none with `--none`. With `--last`, the last of them must hold those words too. With `--missing` there must be no such file. It prints what it found and the last lines, exits 0 or 1, and waits up to `--timeout` milliseconds (3000 unless set) for a line that is still to be written. A check that nothing is there fails when the file is not there: a log that was never written shows nothing.

## Evidence

Each run writes to `.verify/<run id>/` at the root of the checkout. `.verify/latest` links to the run that commands go to when none is named: the newest one still up, or the last one cleaned up when none is. Git ignores the folder. Never commit anything from it.

To check what a file of the run holds, use `lobby-verify file`. To read one yourself, ask the helper where the folder is:

```sh
grep '"path":"/api/me"' "$(lobby-verify where)/site.log"
```

`lobby-verify where` prints the full path of the evidence folder of the run that commands go to, and nothing else. It follows `--run` and `LOBBY_VERIFY_RUN` as every command does, and it still works after cleanup, as `file` does. The recipes read every file in one of these two ways. A path through `.verify/latest/` is right only while no run is named.

| File | What it holds |
|---|---|
| `run.json` | The run: commit, changed files, the settings the site was given without the run's secrets, addresses, process ids. |
| `steps.jsonl` | One line for each command, in order: what it did, whether it passed, the requests the page made, the files it saved. |
| `NNN-<command>.aria.txt`, `NNN-<command>.png` | The page after step `NNN`: its snapshot and a screenshot. |
| `NNN-http-*.txt`, `NNN-cli-*.txt` | A request and its answer; an Owner command and its output. |
| `NNN-guards.txt`, `NNN-fit/` | What `guards` checked, and a picture of each page at each phone size, such as `lobby-admin-member-390-text-32.png`. |
| `downloads/`, `http/`, `cli/` | Files a click downloaded, bodies kept with `--save`, and files a command wrote, under the names the site gave them. A second file of the same name replaces the first. |
| `site.log`, `soccer-stand-in.log`, `browser.log`, `build.log` | What each process logged. `site.log` has a line for every request, with the name of who asked. `soccer-stand-in.log` has every request the site forwarded, with its body. |
| `stand-ins.txt`, `go-version-m.txt` | What stood in for what in this run, and the stamp in the site binary. |
| `gateway-root.crt` | The throwaway certificate this launch gave the site as the Gateway root certificate. Not there after `--no-profiles`. |
| `access-stand-in.log`, `table-stand-in.log`, `minecraft-stand-in.log`, `foundry-stand-in.log` | After `--sign-in`: each request the stand-in for Cloudflare saw and what it did with it, and each call the site made on its table, by the kind of record and the outcome. Neither of those two holds a token, a cookie or a whole key. The other two have every request the site forwarded, with the Member it named and the body. |

What counts as proof:

1. **The user's path.** Open the page, click and type. Do not call an API to do what the person would do in the page, and do not offer an `http` answer as proof of what a page shows.
2. **The action and its result.** Run the check before the action and see it fail. Act. Run it again and see it pass. A check that already passes before the action proves nothing. The recipes write this control the other way round, with `--absent` for the page and with `--none` or `--missing` for a log or a file, so every command in a recipe exits 0 when the feature works. A check that something is absent needs one beside it that shows it could have been there: the same page, read the same way, where it is.
3. **The side effect too.** Open the file that was downloaded. Find the forwarded request in the stand-in's log and the browser's own request in `site.log`. Ask again through a second view, such as `http` or `cli`. A second view that answers the same before the action, such as an `http` request to a route that keeps nothing, backs what the server says. It does not show that the action happened.
4. **Every entry point.** A feature file lists each way in. Drive them all, or name the ones you skipped.
5. **Nothing passed off.** A signed-out page is not proof of a signed-in feature, and a stand-in is not the real backend. Report an unreachable feature as not covered, with the reason.

When you report, give the run id, the files that show the action and the result, doctor's `binary` line, the `STAND-IN` line of every stand-in that answered, and every `NAMED BACKEND` line.

## Cleanup

```sh
lobby-verify cleanup
```

It stops the site, the browser and the stand-ins that this run started, and removes the run's scratch folder with the binary and the browser profile. It leaves `.verify/<run id>/` alone, so the evidence survives. It never stops a process by name: only the process ids the run recorded, each one only while its command line still points into the run's scratch folder, and the browser's own helper processes.

Then it checks every port the run listened on, and prints a line for each: the site's, each stand-in's and the browser's. Each should read `closed`. If one still answers, or cannot be asked, cleanup prints a `WARNING` line with the port, leaves whatever holds it alone, and exits 1. Find out what it is with the `lsof` command the line gives. Stop it only if it is yours. A process of the run that will not end is a `WARNING` too. The run is marked as cleaned up only when nothing of it is left, so the next `cleanup` looks again.

It finds the run's processes with `ps`. Where `ps` cannot run, as in a sandbox that forbids it, cleanup stops and removes nothing, says so, and exits 1. So does every other command that needs to know whether a process is the run's. Run it again where `ps` can run.

Run it after every attempt at driving, failed ones included. The one exception is a launch that failed: it has already stopped what it started, and a cleanup would go to the run before it. Evidence stays until you delete it: `rm -r .verify/20261129-151336-2c6f` removes that one run's folder.

`lobby-verify cleanup --all` cleans every run of this checkout that is still up, whoever launched it. Use it only when every run here is yours. If another agent may be working in this checkout, clean up your own runs by id: `lobby-verify --run 20261129-151336-2c6f cleanup`.

## Two runs side by side

Two runs can be up at once, from this checkout or from two. Each launch is a run of its own, with its own port, binary, memory store, stand-in, browser profile and evidence folder, so they share no state. Two things in one checkout are shared:

- **The screens' build folder**, `internal/web/dist`. Launches take turns building, behind a lock at `.verify/build.lock`, and each binary carries its own copy of the screens, so a later build does not change a running instance. Do not run `task run`, `task ui:build` or `task lambda` in this checkout while a launch is building.
- **`.verify/latest`**, which names the run that commands go to when you name none. Every launch from this checkout takes it, another agent's launch too. Cleaning that run up gives it back to the newest run still up.

A command goes to the first of these that is set: the run named with `--run`, as in `lobby-verify --run 20261129-151336-2c6f doctor`, then the run named in `LOBBY_VERIFY_RUN`, then `.verify/latest`. `launch` is the exception. It always starts a new run, prints the new id on its first line, and lists the runs that are still up.

Which to use:

- **One run at a time, and nobody else launching from this checkout.** Name nothing. Commands follow `.verify/latest`.
- **A short run inside a longer one.** Some recipes ask for one. Launch the second run, drive it, clean it up. `.verify/latest` goes to the second run and comes back to the first, so the recipes write these steps with no run named.
- **Two runs driven in turn, or another agent that may launch from this checkout.** Name your run on every command, with `--run` or with `export LOBBY_VERIFY_RUN=20261129-151336-2c6f` at the start of each shell command. A named run outranks `.verify/latest`, so a run you launch later is not reached until you name that one instead. `launch` says so when it happens, and prints the name to use. In a recipe step that launches a run of its own, name the new run on every command of that step, its cleanup too. Left as written, those commands would drive your first run, and the step's cleanup would stop it. Each such step first checks that commands reach the new run, and says to stop when they do not.

The helper talks only to the address in its own run record, and `doctor` proves that address is ours. It reads a record only for an id that looks like one, and only when the program and the scratch folder it names are that run's own, under this shell's `TMPDIR`. Do not point anything from this skill at an instance it did not start.

## Helpers

- `scripts/lobby-verify` is the one command. It is executable. `lobby-verify help` lists its commands and options.
- `scripts/soccer-stand-in.js` is the stand-in soccer backend. `launch` starts it as `node scripts/soccer-stand-in.js <file to write its port to>`. Do not start it yourself. The Teams, games and Team IDs it knows are listed in [features/lets-plan-soccer.md](features/lets-plan-soccer.md). It serves a Session link only after the site has asked it to make that link in the same run. It does not answer `POST /events`, which the site asks for only with a Connected calendar. A recipe can make it fail for one Team it knows, as the league's outage does: `POST /cdn-cgi/stand-in/team-down?team=910403` to the stand-in's own address, which `run.json` holds as `soccer.url`, and `team-up` to end it. `league-down` and `league-up` do it for the whole league, and `archive?days=2` gives it last known games checked that many days ago. The site never forwards a request there.
- `scripts/access-stand-in.js`, `scripts/table-stand-in.js`, `scripts/minecraft-stand-in.js` and `scripts/foundry-stand-in.js` are what `launch --sign-in` starts. Do not start them yourself. Each says at its top what it answers, and which controls a recipe has over it.
- `scripts/lib/` holds the helper's parts: the run record, the site, sign-in, what keeps a run closed off, what the stand-ins share, the guard checks, the measure of a page on a phone, the first view of a page, its API reads, the driver for WebKit, the mutations that show the checks notice, the browser, the page, the snapshot, the checks of a file.
- `scripts/storecheck/` is the Go program that `guards` builds to compare the site's two stores. Its `check.sh` makes the same calls without a run: `task store:check` runs it, in `task ci` and in CI. Its folder is under one that begins with a dot, so `go build ./...`, `go vet ./...` and `go test ./...` pass over it. It has no dependency the site does not have.

There are no packages to install or keep current. The helper needs Node 22 or later (`guards` needs 22.18 or later, which reads `pages.ts` as it is, and `lsof`), `git`, `task`, `go` and `npm`, and `openssl` unless you launch with `--no-profiles`. On a Mac with macOS 14 or later, `guards` also uses the Swift compiler of Xcode or its command line tools. For the browser it takes the first of these it finds: the Playwright headless shell in `~/Library/Caches/ms-playwright` or `~/.cache/ms-playwright`, Playwright's Chromium there, then Google Chrome or Chromium on this computer. Set `LOBBY_VERIFY_BROWSER` to the path of another Chromium-family browser to use that one.
