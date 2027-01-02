---
name: inspect-dev
description: "Look at the deployed dev site (dev.craigdevjohnson.com) as a signed-in Member, in an isolated browser, with the approved dev-only test Member: the signed-out prompt, a real sign-in that a person completes, Your devices, The VIP Lobby, the granted Cabinets and a refused Lobby Admin page, on desktop and phone. Use it when asked to check, inspect or screenshot what a Member sees on deployed dev, or when a change must be shown working through Cloudflare, Access and AWS and not only in a local run."
---

# Inspect deployed dev as a Member

This skill is a walk through `https://dev.craigdevjohnson.com` in a browser, first as a Visitor and then as the test Member. It shows what a Member sees through the deployed stack: Cloudflare, Cloudflare Access, API Gateway, the Lambda, the dev table and the dev Cabinet backends.

It has no helper. You drive whatever browser your session gives you. The real Cloudflare Access emails a code, and only a person can read that mailbox, so a person completes the sign-in in the browser and you carry on from there.

For a change to the screens or the Go server, use [verify-lobby](../verify-lobby/SKILL.md) first. It runs this checkout on this computer with stand-ins. This skill shows the deployed build, which is `main` as last deployed, never your working tree.

## Results

Every pass ends as one of three results. Say which in the first line of your report.

| Result | When |
|---|---|
| `passed` | Every step below was done on dev in this pass, signed in as the test Member, and held. |
| `failed` | A step was done and the site did something else. Say which step, and what it did. |
| `blocked` | The pass could not sign in, or lost its sign-in part way. Say where it stopped and why. |

A blocked pass is not a pass. Do not put a public page, a signed-out page, a `verify-lobby` run or an earlier pass in the place of a step you could not do. Report the Visitor steps you did as Visitor steps, and the rest as not done.

## Rules

- **Dev only.** Every page is on `dev.craigdevjohnson.com`, and the sign-in page is on `craigdevjohnson.cloudflareaccess.com` under the heading `Log in to site-dev-signin`. If a page is on `craigdevjohnson.com` without `dev.`, or the heading names another application, stop.
- **The test Member only.** Nobody else's sign-in is used, least of all Craig's. If the browser is already signed in when the pass starts, it is not isolated: close it without pressing Sign out, which would end that person's sign-in, and start in one that is.
- **A person signs in.** You never type, read or ask for the address or the code. Do not read the test Member's mailbox, even when a mail tool is at hand. Do not ask for the code in chat.
- **Nothing is added to the site.** Read with your browser tool's own views: the accessibility tree, a screenshot, the console and the requests. A script that only reads a page, such as its width or its text, is fine. Run no script that changes a page, set no header or cookie, and do not start Impeccable Live or any development overlay against dev. Do not change an Access policy, a Cloudflare setting or the site's configuration to get in.
- **No request of your own making as the Member.** Do not copy the browser's cookies into `curl` or any other program. What the Member's requests answered is what the browser's request list shows.
- **Only what is undone in the pass.** The Cabinet steps below leave the test Member as they found them. Never connect a calendar or press Add to a calendar. On the Minecraft page and on Foundry, read the page and press nothing: Start, Stop and every other button there act on real dev servers. In Wish Lists, change no list but the test Member's own, mark nothing purchased, hold nothing and make no Share link.
- **Keep secrets and people out of every record.** See [Evidence](#evidence).

## The test Member

The test Member is one address on dev that Craig set up for this and can read the mail of. It is a Member on dev only, and what it has saved is made up. It holds the four Cabinets a Member can be given, `soccer`, `wish`, `minecraft` and `foundry`, and no admin grant (Craig's choice, 2026-12-24). The address is in no file in this repository, because the repository is public. You do not need it: the person types it.

Craig sets it up once. It is a live change, so an agent runs it only with his go-ahead for that change:

```sh
aws sso login --profile workloads-admin
task member:add ENV=dev MEMBER=<the test address> TOOLS="soccer wish minecraft foundry"
```

- `ENV` is `dev`, never `prod` and never both.
- `TOOLS` is those four and never an admin grant. `lobby-admin` would show every dev Member's address and could change them, and the two other admin grants let a Member change real dev servers. With `minecraft` and `foundry` the pages can be read, and the rules above keep their buttons unpressed. With `wish` the test Member sees the lists others keep on dev, so those lists stay out of the evidence.
- The address is used for nothing else and belongs to nobody but Craig.
- The first sign-in takes one of the 50 Cloudflare Access seats ([Inviting Members](../../../infra/README.md#inviting-members)).

Until that is done, every pass is `blocked` at the sign-in step, with `no test Member on dev` as the reason. The same holds when the sign-in comes back to the welcome page saying the address hasn't been invited.

### Ending it

- **Each pass** ends by pressing Sign out. That ends the site's Sign-in session in that browser and the test Member's Access sign-in.
- **Left alone**, a Sign-in session lasts 90 days from its last visit, and Access's own sign-in lasts 24 hours (ADR 0004). So a browser that was closed without Sign out stays signed in. Use a browser that keeps nothing, and sign out anyway.
- **To end every session at once**, Craig presses Sign out everywhere for the test Member on dev's Lobby Admin. Do this when a cookie or a screenshot may have gone somewhere it should not.
- **To take the access away**, Craig runs `task member:remove ENV=dev MEMBER=<the test address>`, or presses Remove on dev's Lobby Admin. The Member's Sign-in sessions end at once, and a pass that is under way gets `401 signed_out` on its next request. Removing the person from Zero Trust's users frees the seat.

## The browser

Use a browser that starts with no cookies and keeps none: an incognito or temporary profile, or a fresh browser context. It must be one that a person can see and type into, since they complete the sign-in. In T3 Code that is a preview tab opened with the `incognito` profile, which shows in the thread's browser panel. Once the person types in that tab it is theirs, and you can read it but not act in it. Open a second tab with the same profile, which shares the sign-in, and carry on there. Close both at the end. A headed Playwright or Chrome DevTools browser on the person's own screen also works.

A browser that only you can see cannot be signed in. That pass is `blocked`, with `no person can reach this browser` as the reason.

Two sizes are used: desktop at 1280 by 900 px and phone at 390 by 844 px.

## The pass

Do the steps in order. Each says what to look for. Keep a note of each step's result as you go. Do steps 1 to 4 in a window wider than 768 px, such as 1280 by 900. Step 5 names its own sizes. At 768 px and narrower the header doesn't show `Back to Cabinets`, and its name, `The VIP Lobby`, leads to `/vip`.

### 1. Visitor

1. Open `https://dev.craigdevjohnson.com/account`. Check the address the browser ended on.
2. Wait until `Checking your devices…` is gone. With no session cookie, the page opens with **The Lobby** and that line. Wait for the answer before checking the sign-in prompt.
3. Look for the alert `Sign in to see your devices.`, the link `Sign in` to `/signin?next=/account`, and the header's name `The Lobby`. There is no `This device` heading and no `Sign out`.
4. The request list shows `401 GET /api/me/devices`. The console's one error is that 401. This is what a Visitor gets.

If the page shows `This device` here, the browser is not isolated. Stop, as the rules say.

### 2. Sign in

1. Press `Sign in`. The browser goes to `craigdevjohnson.cloudflareaccess.com`, to a page headed `Log in to site-dev-signin` with an `Email` field and a `Send login code` button. Check the host and the heading, then read nothing more of this page.
2. Hand over to the person. Tell them, in your own words: the tab is at Cloudflare's sign-in for dev, type the test Member's address and then the code from its mailbox there, and say when the page is back on The Lobby. Do not ask them to send you either one.
3. Wait for them. While the tab is on the Cloudflare host, take no snapshot and no screenshot of it, since the page holds the address and then the code. Check only the tab's host.
4. When they say it is done, check the address. It should be `https://dev.craigdevjohnson.com/account`.

The pass is `blocked` when nobody answers, when the code ran out or was refused, when the page is still on the Cloudflare host, or when it came back to the welcome page with a notice in place of `/account`. Say which. Then close the browser.

### 3. Your devices

1. On `/account`, wait until `Checking your devices…` is gone.
2. Look for the heading `This device`, the header's name `The VIP Lobby`, and `Sign out` beside `Back to Cabinets`. Under `This device` are the browser this pass uses, such as `Mac · Chrome`, and `Signed in today`.
3. The request list shows `200 GET /api/me/devices`. The console may still hold the Visitor's 401 from step 1 and lines logged while the tab was on the Cloudflare host. Those are not this page's.
4. `Other devices` reads `No other devices are signed in.` when every earlier pass signed out. A row there is a session that an earlier pass left behind. It says the system and browser, the day it signed in and the day it was last used, and has a `Sign out` of its own. With two or more rows there is also `Sign out other devices`. Press none of them unless you are asked to. Say what each row read.

### 4. The VIP Lobby

1. Follow `Back to Cabinets` (which links to `/vip`), or open `/vip`. Opening `/` while signed in also redirects to `/vip`.
2. Check that the address is `https://dev.craigdevjohnson.com/vip`. Under `Your Cabinets` there are four links: `Open Foundry`, `Open Let's Plan Soccer`, `Open Minecraft` and `Open Wish Lists`, in that order. The header has Your devices and Sign out.
3. If the header shows `Manage Lobby` or a tile is missing, stop, press Sign out, and report the step as `failed`. The signed-in Member or their grants may differ from the test setup.

### 5. Granted Cabinets

**Wish Lists: open a form and cancel it.** Do this at the desktop size, then again at the phone size.

1. Follow `Open Wish Lists`. The page is `/wish` and has the region `Family lists`. The request list shows `200 GET /api/wish`.
2. Press `Start your list`. A form opens with the field `Name your family will see`.
3. Press `Cancel`. The form closes, and focus is back on `Start your list`.
4. The request list shows no `PUT /api/wish/lists`: nothing was saved, and the test Member still has no list of its own.

If the test Member already has a list, an earlier check left it. Use `Add a wish` and its `Cancel` in the same way, and say so in the report.

**Let's Plan Soccer: a change that is undone.** Do this once, at the desktop size.

1. Open `/soccer`. It has the region `Remembered teams`, which only a Member with the grant gets. It should hold no Team. If it does, an earlier pass stopped part way: note it, and forget those Teams at the end of this step.
2. Search for a Team by name, with any word of two or more letters, and add one of the results. It appears under `Selected teams`.
3. Press `Remember 1 selected team`. The status line says `Remembered 1 Team.`, and the request list shows `200 POST /api/soccer/me/teams`.
4. Open `/soccer` again. The Team is under `Remembered teams`.
5. Press `Forget` for that Team. The status line says it was removed from your remembered teams. Open `/soccer` again. `Remembered teams` holds no Team, as at the start.

**Minecraft and Foundry: read only.** Open `/minecraft`, then `/foundry`, at both sizes. Each shows its servers' status and not `You don't have access to this Cabinet.` The request list shows `200 GET /api/minecraft/server` and `200 GET /api/foundry/server`, which the site asked of the dev backends with signed requests. Press nothing on either page.

For each page, at each size, check:

- **The rendered result.** The lines above read as written, and after a page is opened again it shows what was left: no list started, no Team remembered.
- **The layout.** Nothing is cut off, nothing overlaps, and the page is no wider than the window. At the phone size every control you pressed can be reached without scrolling sideways.
- **The console.** No error from a page on the dev hostname.
- **The requests.** Every request to the dev hostname answered below 400. Leave out Cloudflare's own under `/cdn-cgi/`.

A check Craig asks for can go further in a Cabinet, under the same rule: only what the pass itself undoes, and nothing on a real server.

### 6. Lobby Admin without a grant

1. Open `/lobby/admin`.
2. Look for the alert `You don't have access to Lobby Admin.`, no list of Members, and the header's way back to `/vip`. At the phone size that is its name, `The VIP Lobby`, and `Back to Cabinets` isn't shown. At the desktop size it is `Back to Cabinets`.
3. Any request the page sent under `/api/lobby` answered `403`. A `200` there is a `failed` pass, and a serious one: say so first.

The page names the address that is signed in. Keep no screenshot of it.

### 7. Sign out

1. Press `Sign out`. The browser lands on `/signed-out`.
2. Open `/account`. It shows `Sign in to see your devices.` again, and the request list shows `401 GET /api/me/devices`.
3. Close the browser.

For a minute after a sign-out, `Sign in` in that browser leads back to `/signed-out` (ADR 0004).

### A second pass

A second pass starts in a new isolated browser, at step 1. It gets the signed-out prompt, because nothing is carried from the first, and its sign-in needs a new code from the person. A second pass that finds itself signed in at step 1 is a `failed` first pass: its sign-out or its browser left something behind.

## When the sign-in ends part way

A page that turns back into a sign-in prompt, or a request that answers `401 signed_out`, means the Sign-in session ended: the Member was removed, signed out everywhere, or the session ran out. Do not press Sign in again by yourself. The pass is `blocked` from that step. Report the steps that held before it, the step it stopped at, and the request that answered 401.

## Evidence

Keep it under `.verify/dev/<date and time>/` in this checkout. Git ignores `.verify/`. It stays on this computer: none of it goes into an issue, a pull request, a commit or a chat with anyone but the person who asked.

Never keep, in a file or in your report:

- the test Member's address, or any other person's. Write `the test Member`.
- a sign-in code, a cookie, a token, or a request's or an answer's headers.
- an address on the Cloudflare host beyond its host and path. Its query holds a token.
- a calendar link, a Share link, or any other private link.
- a screenshot of the Cloudflare sign-in pages, of the welcome page's notice about an address, or of a page that names who is signed in.
- the names, wishes or notes on a wish list that someone else keeps on dev, in words or in a screenshot. Say only that the family's lists showed.

For a request, keep its method, its path without the query, and its status. For a page, keep its text with any address taken out, and a screenshot only after you have looked at it and it shows no address. Look at every screenshot before you keep it.

What goes in an issue or a pull request is the result and the steps in words: `passed`, the date, and what each step showed. No file from `.verify/`.

## The report

```
Deployed dev as the test Member: passed | failed | blocked
When: <date and time>
Browser: <what it was, and that it started with no cookies>
1 Visitor: <what /account showed, and the devices request's status>
2 Sign in: <done by a person | blocked: why>
3 Your devices: <This device shown, the request's status, what Other devices read>
4 The VIP Lobby: <the Cabinets listed>
5 Granted Cabinets: <Wish Lists, Let's Plan Soccer, Minecraft, Foundry: result, layout, console, requests, at which sizes>
6 Lobby Admin without a grant: <what /lobby/admin showed, and the request's status>
7 Sign out: <what /account showed afterwards>
Not done: <steps, and why>
Evidence: <the folder under .verify/dev/>
```
