# Baseline

Confirmed by Craig on 2026-10-05, at the end of the design discussion. This is the shared understanding that design and build start from. Terms are defined in [CONTEXT.md](../CONTEXT.md); the decisions that earned a record are in [docs/adr/](adr/); the infrastructure sketch is in [docs/infrastructure.md](infrastructure.md).

## Landing-page amendment, 2026-10-07

Craig replaced the public Cabinet catalog below with a general "Welcome to The Lobby" page. Signing in changes the page substantially to a Member's own selection, showing only Cabinets they have access to. Craig confirmed "The VIP Lobby" as the name for that experience.

The planned inventory is Let's Plan Soccer, Minecraft Launcher, Minecraft Admin, Foundry, and Foundry Admin. Their release order and the detailed Minecraft and Foundry workflows remain open. The older catalog's diagrams, code links, and bio have no newly agreed location. Craig confirmed that `/soccer` remains publicly usable without sign-in and that Visitors cannot request access for now. Calendar subscription links also work without interactive sign-in. [PRODUCT.md](../PRODUCT.md) carries the current product direction. The sections below retain the original baseline and its evidence.

## Connected calendar amendment, 2026-11-25

Members can opt into daily updates for either Google or iCloud. The same Remembered teams follow into the next Session for both providers. Setup now emphasizes the connected calendar and offers revocation for existing Member links. Visitor Session links remain available. [ADR 0018](adr/0018-daily-google-calendar-and-remembered-teams.md)

## Member link amendment, 2026-11-05

Craig confirmed the Member link's build (#53). A Remembered team follows on to the next Session by itself only when exactly one Team in the earliest later Session has the same name and the same coach, leaving out one-day events, which is stricter than the identical name below. Otherwise its Session-over notice leads the Member to pick next Session's Team on `/soccer`, and the pick joins the same link. A Member link holds every game of each Remembered team's current Session and the Session before. Remembered teams and the link's secret are kept in the site's own table, not the soccer backend's ([ADR 0011](adr/0011-member-soccer-calendar-in-the-site-table.md)), and a Member keeps up to ten.

## What it is

- A personal site fronting Cabinets Craig builds for family and friends, on `craigdevjohnson.com`.
- Readers: Craig, the people who use each Cabinet, and a technical stranger looking at how it is built.
- Entirely new: new repos, design and code. Only the domain, the `/soccer` address and the two existing Google projects carry over from the previous site.

## First release, shipped together, then the switch

### Landing page

- Public. An entry per Cabinet: what it is and how it is built, with a diagram and a link to the code. Two sentences about Craig and a GitHub link.
- The Let's Plan Soccer entry says why it exists (the league offers no way to get a schedule into a calendar) and that it is unofficial and not affiliated with Let's Play Soccer.

### Let's Plan Soccer for Visitors

- Boise only, designed for phones first.
- Find a Team by Team ID, by name search, or by browsing the divisions at the Facility (which Let's Play Soccer calls leagues).
- Several Teams combine into one calendar, remaining games selected by default, 45-minute events.
- Output is a download or a Session link, with steps per calendar app: Apple Calendar is one tap on the link; Outlook pastes the link into Outlook on the web; Google Calendar is told plainly that it needs a computer.

### Let's Plan Soccer for Members

- Remembered teams, re-found each Session only when exactly one current Team has the identical name; otherwise the Member picks or pastes a Team ID. The site never guesses.
- A secret, replaceable Member link that follows the Member's Remembered teams from Session to Session.
- A Connected calendar: a Google calendar the Member picks, main one preselected. Changed by #52 (Craig, 2026-11-05): the site writes the checked games when the Member presses Add, rewriting them and adding games posted since on each press, and a checked game the Member deleted comes back. A daily update with scores comes later; scores then live in the title so notes, reminders and colour survive. The site touches only events it added.
- Added by Craig, 2026-11-14: the Connected calendar can also be an iCloud calendar, written the same way on each press. Apple has no consent screen, so the Member gives the site an app-specific password (ADR 0012).
- Added by Craig, 2026-11-16 (#103): a Member can turn on a daily update for their iCloud calendar. Once a day the site adds the upcoming games of their Remembered teams that aren't in it yet, and the notice when a Team cannot be followed, and changes nothing already there (ADR 0015). A daily update for Google, and scores, still come later.
- Changed by Craig, 2026-11-16 (#105): when the league moves a game the daily update added or found there, the update moves it in the iCloud calendar, replacing the game whole, and the site emails the Member what changed. A game the Member deleted stays deleted, and the email says so (ADR 0017).
- Added by Craig, 2026-12-24 (#266): when Apple or Google no longer accepts a Member's connection, the daily update turns itself off and the site emails the Member once with the steps to connect again (ADR 0022).
- Disconnecting or switching calendar leaves the games already added (#52). Disconnecting also gives up access at Google, which cancels the Member's Google sign-in consent too; they consent again at their next Google sign-in.
- A one-day notice in the calendar, through the Member link or the Connected calendar, when a Team cannot be followed.

### Sign-in

- Invite-only, by emailed code or Google, with a 90-day Sign-in session renewed on each visit.
- Craig adds Members in two steps: the Access invite list, kept in OpenTofu, then a command in the site that grants Cabinet access. There is no Owner screen in the first release.

### Also

- A short plain-language privacy note linked from the footer. Removing a Member deletes their Remembered teams and access record.
- A plain message, with a link to the league's site, when the league's schedule service is not answering. Craig gets an email alert. No automatic workarounds.
- Changed by Craig, 2026-12-24 (#342): during an outage `/soccer` may show the last known games from the archive, always with the date they were last checked, on the page only and up to seven days old, counted from when the Team's division was last checked. Downloads, Session links, Member links, calendar adds and the daily update still wait for the league. Built in #395 and CraigDevJohnson/soccer#114.
- Counts of which output button people press and which calendar app fetches each link, kept as log lines and queried when wanted. No analytics service. The Member link's secret stays out of the logs. Mentioned in the privacy note.
- Changed by Craig, 2026-12-25 (#344): the counts still come from the site's own log lines, and the page still reports nothing. The totals are now also kept as a CloudWatch metric for up to 15 months, with nothing about who, and `task soccer:usage` prints them. Craig counts for one whole Session before he reads them. Still no analytics service.

## How it is built

- One site owns every screen and sign-in: a React app served by a Go/Chi server. Each Cabinet has its own Go/Chi backend in its own repo with its own data (ADR 0001, 0003).
- Everything runs on AWS Lambda in Oregon, in the AWS account Craig already uses for his other workloads (ADR 0002), with DynamoDB for data.
- Cloudflare sits in front and proves identity through Access, with Cognito as the fallback. API Gateway connects Cloudflare to the site; the site calls Cabinet backends with signed requests (ADR 0004, 0005, 0006).
- The calendar link addresses sit outside Access. Browser Integrity Check is off for them and Bot Fight Mode is off for the domain, all set in OpenTofu.
- Google projects: the two that exist, split by environment (dev and production), each serving both sign-in and calendars. The production one is published "In production", unverified. Members see Google's one-time warning when connecting a calendar; the project carries a lifetime cap of 100 people (ADR 0007).
- The landing page's HTML is generated at build time.

## How it is run

- Public repos, MIT licence, no outside contributions. Pull requests from other people's copies only ever run tests.
- OpenTofu and GitHub Actions. Each program is built once; the same build goes to `dev.craigdevjohnson.com`, then to production on Craig's approval.
- Pull-request checks use a read-only AWS role; deploys use a separate role per environment. No AWS keys are stored in GitHub. One Cloudflare token is, because Cloudflare offers no keyless option.
- OpenTofu state sits in a private bucket that only the pipeline's roles can read.
- Cost controls: a $5 monthly alert on this site's tagged resources, and a low concurrency cap on every Lambda.

## Switching over

- Production serves `craigdevjohnson.com`. `/soccer` stays at the same path.
- The old site is removed about two weeks after the switch, when Craig says so.
- Target: as soon as possible. The old site serves until then.

## Proven

- 2026-10-06, on `dev.craigdevjohnson.com`: Cloudflare Access hands a signed-in person to the site's own Sign-in session. Craig signed in by emailed code; the site verified Access's token, found his Member record and issued a 90-day session; `/api/me` then reported him a Member.
- 2026-10-06: Cloudflare proxies to API Gateway, and the secret header works: the raw API Gateway address answers 403.
- 2026-12-25, on `dev.craigdevjohnson.com`, in Chrome on a computer signed in to Google: **Add to Google Calendar** subscribes in 2 actions after the Session link is made (#276). The link opened Google Calendar's **Add calendar** prompt with the `webcal:` Session link filled in, and **Add** created the calendar. Within a minute Google named it after the Team and showed the Team's remaining game.

## To prove before building on them

- Google, Apple and Outlook.com each fetching a link through Cloudflare.
- What an Android phone does with the downloaded file.
- **Add to Outlook.com** on a computer, signed in, with a Session link from dev: it opens with the link filled in and adds the calendar (#277). The Owner checks this and records it under Proven.
- How Google's console classes the calendar permission (expect "sensitive").

## Assumptions Craig has seen but not ruled on

- The site's repo is `the-lobby` (Craig created it); the Soccer backend's repo is assumed to be `soccer`.
- Members' Google access is stored encrypted, with the key in AWS's free parameter store rather than a paid managed key.
- Links reuse league data for up to six hours.
- A Member who used the previous site's "Add" sees this Session's remaining games twice in that calendar until they delete the old ones. Add to Google Calendar into the same calendar avoids this, since both use the league's game ID as the event ID (#52).
- A Member who grants event access but refuses the calendar list gets their main calendar.
- If a Member's picked calendar disappears, there is nowhere to put the notice; they learn of it on their next visit.

## Left for later on purpose

Visual design, calendar event wording, emails and notifications, an Owner screen, other Facilities, the league-account link, per-game Google buttons, a direct Outlook connection, and Minecraft, which gets its own round of questions.

## Facts this rests on

Checked against the sources on 2026-10-05. Nothing was tested against a real account.

- The league posts the first game of a Session about a week before it starts and the rest the day after that first game (Craig). Team names carry over between Sessions under new Team IDs; nothing in the data links the old ID to the new one. Name search works per Facility. Times are local but labelled UTC. Boise game slots are 45 minutes. The league offers no calendar export.
- A Google project in "Testing" status issues calendar access that expires after seven days; an unverified project "In production" shows the "This app isn't verified" screen for sensitive permissions and is capped at 100 people for its lifetime. https://support.google.com/cloud/answer/15549945
- Revoking one Google token removes every permission that person granted to the whole Google project. https://developers.google.com/identity/protocols/oauth2/web-server
- Google's Calendar API is free within quotas of 600 requests a minute per person and 10,000 a minute per project. Google has said that use beyond the quotas is planned to be charged later in 2026. https://developers.google.com/workspace/calendar/api/guides/quota
- Google Calendar's phone apps cannot subscribe to a calendar address or import a file; both need a computer. https://support.google.com/calendar/answer/37100 and https://support.google.com/calendar/answer/37118
- Tapping a link to a calendar subscribes in Apple Calendar on iPhone (https://support.apple.com/guide/iphone/iph3d1110d4/ios), and a subscription stored in iCloud appears on all the person's devices (https://support.apple.com/en-us/102301).
- Outlook.com and Outlook on the web subscribe by pasting the address (Add calendar, Subscribe from web) and refresh every few hours, sometimes more than a day. https://support.microsoft.com/en-us/office/import-or-subscribe-to-a-calendar-in-outlook-com-or-outlook-on-the-web-cff1429c-5af6-41ec-a5b4-74f2c278e98c
- Google and Microsoft document no address that opens their add page with a link filled in. Other sites' subscribe buttons use `https://calendar.google.com/calendar/r?cid=` with the `webcal:` address (https://github.com/discourse/discourse/blob/main/frontend/discourse/app/components/calendar-subscription-url.gjs) and `https://outlook.live.com/calendar/0/addfromweb` with `url` and `name` (https://github.com/add2cal/add-to-calendar-button/blob/main/src/generators/outlook.ts). Checked 2026-12-18, signed out in a new browser: both show a product page with **Sign in**. Outlook.com's keeps the link in its address. Google's drops it, so a person who signs in there opens **Add to Google Calendar** again (#277).
- Microsoft documents that the Windows Outlook app can fail silently, with no error, against some servers, naming AWS, and points people to Outlook on the web. https://learn.microsoft.com/en-us/outlook/troubleshoot/calendaring/cannot-add-an-internet-calendar
- On Cloudflare's free plan, Bot Fight Mode covers the whole domain and cannot be skipped for a path or a user agent; Browser Integrity Check is on by default and can be switched off per path with a Configuration Rule. https://developers.cloudflare.com/bots/get-started/bot-fight-mode/ and https://developers.cloudflare.com/waf/tools/browser-integrity-check/
- A client that cannot sign in gets a redirect from Cloudflare Access (https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/); a path can be left open with a Bypass policy (https://developers.cloudflare.com/cloudflare-one/access-controls/policies/).
- CloudWatch's free allowance covers 5 GB of logs a month and 10 custom metrics; at a few hundred requests a day, counting costs nothing. https://aws.amazon.com/cloudwatch/pricing/
