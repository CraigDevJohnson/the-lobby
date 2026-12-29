# The Lobby

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The primary audience is people using the Cabinets: Craig, family, friends, and public Visitors using Let's Plan Soccer. They come to complete a task or reach something they use. Technical readers exploring how the Cabinets are built are a secondary audience. Craig confirmed this priority on 2026-10-07.

A Visitor is not signed in. A Member is someone Craig has invited to The Lobby. Craig grants access per Cabinet. Admin access includes access to the Cabinet. Craig is the Owner and the only person who invites Members and grants access.

## Product Purpose

The Landing page and shared links describe The Lobby in one sentence.

> A shared place for family and friends to check schedules, share wish lists, and get into games.

The public Landing page at `/lobby` is a general welcome to The Lobby. Signing in brings a Member to The VIP Lobby at `/vip`, showing only the Cabinets they have access to. Requests to `/` redirect to `/lobby` for Visitors and to `/vip` for browsers with a Sign-in session cookie (ADR 0024). Craig confirmed this welcome direction on 2026-10-07, replacing the earlier public Cabinet catalog. Visitors cannot request access for now. Let's Plan Soccer remains publicly usable at `/soccer` without signing in.

Craig added Lobby Admin on 2026-11-15 and Wish Lists for invited family Members on 2026-11-27. Manage Lobby and Your devices are pages outside Your Cabinets.

On 2026-12-26 Craig chose one collection in The VIP Lobby (#338). **Your Cabinets** shows one tile per destination, A to Z. Every Member sees Let's Plan Soccer, even without its extra Member features. Foundry, Minecraft Launcher and Wish Lists each need their own grant. Admin access adds controls inside Foundry or Minecraft Launcher. Only Members with `lobby-admin` see **Manage Lobby** in the header, just before **Your devices** (#442).

The agreed purpose of Let's Plan Soccer is to put a Team's games into a person's calendar. Members with Let's Plan Soccer access can keep following Remembered teams across Sessions without repeatedly finding new Team IDs.

## Positioning

The Lobby centers the people using it. Its Cabinets address needs Craig and the people around him actually have. Let's Plan Soccer exists because the league offers no calendar export. It is unofficial and not affiliated with Let's Play Soccer.

The public Landing page welcomes people to the shared place. The signed-in experience helps each Member reach the Cabinets available to them. It does not advertise inaccessible Cabinets as locked or upgradeable choices. The location of technical explanations, diagrams, code links, and Craig's bio from the earlier catalog plan remains open.

## Operating Context

Let's Plan Soccer starts with Boise and is designed for phones first. People find a Team by Team ID, name search, or browsing divisions at its Facility. Several Teams can share one calendar output. Remaining games are selected by default, with 45-minute events.

Calendar delivery must account for Apple Calendar, Google Calendar, and Outlook. The first-release baseline specifies instructions for each, including when a computer is required. Real-client behavior still needs the proof listed in the baseline; the instructions must not imply that those checks have already passed.

The league assigns new Team IDs each Session. A Remembered team follows on to the next Session by itself only when exactly one Team in the earliest later Session has the same name and the same coach, leaving out one-day events. Otherwise the Member chooses a Team or supplies its Team ID. The site never guesses. A Remembered team can move on before the last games of its Session. Until those are played, the Member still sees them: the soccer tile's live line and Next games read the Session before as well as the newest, and choosing the team adds both while the Session before has a game left (#381).

## Capabilities and Constraints

### Existing Cabinet and sign-in requirements

The requirements below come from the earlier first-release baseline. The 2026-10-07 welcome-page direction supersedes its public catalog. Craig confirmed that the Let's Plan Soccer web interface remains public at `/soccer`; calendar subscription links also work without interactive sign-in.

- A public Landing page and Let's Plan Soccer for Visitors, with a calendar download or a Session link. Anyone with a Session link can use it for that Session.
- Members with Let's Plan Soccer access can remember Teams across Sessions. Their preferred delivery is a Connected calendar. Google Calendar and iCloud Calendar both offer a one-time Add and an opt-in daily update for upcoming games, moves and Session handoffs. Existing Member links can be stopped. Saving Teams no longer creates a subscription address (ADR 0018).
- The Connected calendar changes only events the site added. Pressing Add again rewrites them and adds games posted since; a checked game the Member deleted comes back. The daily update rewrites a game only when the league moves it: it replaces that game whole, the Member's own changes to it included, and emails the Member what changed (ADR 0017). A game the Member deleted after the update added it or found it there stays deleted (one deleted before that comes back once, ADR 0015). When scores come, they belong in the title, so the Member's notes survive.
- Disconnecting or switching calendars leaves the games already added (Craig, 2026-11-05). Preserve the disconnect and Google consent behavior recorded in the baseline and ADR 0007.
- A one-day calendar notice tells a Member when a Team cannot be followed. A league outage gets a plain message and a link to the league, with an email alert to Craig. The page also shows the last known games from the archive, with the date they were last checked, up to seven days old (Craig, 2026-12-24, #342). Downloads, calendar links and calendar updates never use them.
- Sign-in is invite-only. Members currently sign in with an emailed code. The 90-day Sign-in session renews on visits. Access is per Cabinet, with one rule Craig set on 2026-12-25 (#356): Minecraft Admin also gives Minecraft Launcher and Foundry Admin also gives Foundry, never the reverse. The Member keeps the Cabinet when admin access ends. To take away the Cabinet, remove admin access first. The first release used Owner commands instead of an Owner screen; since 2026-11-15, Lobby Admin (`/lobby/admin`, the `lobby-admin` grant) is that screen, and the commands remain (ADR 0013).
- A short privacy note explains the relevant data use. Removing a Member deletes their access record and Remembered teams. Output-button and calendar-client counts come from the site's own log lines, with no analytics service, and the page reports nothing. Only the totals outlast the logs, as a CloudWatch metric, for up to 15 months (Craig, 2026-12-25, #344). Member-link secrets must stay out of logs.

These are agreed requirements, not a claim that all these capabilities are implemented. Detailed behavior remains in [the first-release baseline](docs/baseline.md) and [accepted decisions](docs/adr/).

### Minecraft

Minecraft Launcher opens on the World controls. Members with both grants can switch between **Worlds** and **Admin** in the same Cabinet (#338, #441). The VIP Lobby tile opens **Worlds**. Bookmarks at `/minecraft/admin` open **Admin** and keep the requested section through sign-in.

Only a confirmed `minecraft-admin` grant opens the management sections or starts their reads. When it goes, remove the sections, drafts and pending announcements. Keep the World controls for Members who retain `minecraft`. Older records can have admin access alone. They can still manage Worlds without player controls.

### Foundry

Members check availability and join at `/foundry`. With `foundry-admin`, the same status card shows host times, a failed stop and the control the confirmed state allows (#338, #440). A stop always asks for confirmation. The question shows the connected count when known. Bookmarks at `/foundry/admin` lead to Foundry, including after sign-in.

Check the grants before choosing the status route and again on tab return. If admin access ends, remove the controls and admin details and say so once. Keep joining for anyone who can still open Foundry. An older record with only `foundry-admin` allows joining and server controls. The recap and party require `foundry` and either a place in the group or `foundry-admin`. Foundry Admins share the draft with the named writer and manage the group on Foundry (ADR 0027).

### Family Wish Lists

A Member with the `wish` grant can read all family wish lists and edit their own. The Owner also manages named lists for family members who do not sign in, and can choose Members to edit each one. Each person has one ongoing list for gift ideas, with optional links and notes. Grant removal ends access. Membership removal deletes the personal list. The [design brief](.impeccable/surfaces/route-wish.md) records the full flow.

### Technical and release constraints

One site owns the screens and sign-in. The accepted interface is React and TypeScript built by Vite, served by Go/Chi, with Landing page HTML generated at build time. Cabinet backends generally have their own repository and data. Saved soccer calendars, Wish Lists and a Foundry group’s recap use the site’s store (ADR 0011, ADR 0019, ADR 0023). The server enforces access on Member actions.

The agreed hosting uses AWS Lambda and DynamoDB behind Cloudflare and API Gateway. Keep operations small and affordable, with low Lambda concurrency caps and the site's planned $5 monthly cost alert. Code is public under the MIT licence and is not taking outside contributions.

This is a new implementation. The domain, `/soccer` address, and two existing Google projects carry over. Preserve `/soccer` links. Production cutover and retirement of the old site remain separate release decisions.

### Deliberately open or deferred

The baseline's unruled assumptions remain open, including six-hour league-data reuse, duplicate calendar games during migration, behavior when Google calendar-list access is refused, and notice delivery when a chosen calendar disappears. Do not treat them as approved behavior.

Calendar-client fetching through Cloudflare, Android file handling, and Google's permission classification remain proof gates. The Google consent and audience-limit assumptions in the baseline require confirmation before the Connected calendar is presented as ready.

Calendar events are titled with the person's Team first, then its opponent, then the field (`ROVERS vs KICKERS - Field 3`), and their description repeats the field and the matchup. After kickoff, a score from the league replaces `vs` and keeps the person's Team first, so a ROVERS loss away reads `ROVERS 3-5 BANDITS - Field 1`; the description ends with `Final: BANDITS 5, ROVERS 3`, Home first. A result in words adds only a last line such as `Result: Forfeit`, and upcoming games and games without a result stay unchanged. A game already in a Connected calendar gets its score only when the Member checks it and presses Add again; the daily update writes only upcoming games. The soccer repo's README records the rules behind that. Additional email/notification design is deferred. The explicitly agreed sign-in codes, the invite email when Craig adds a Member and when he sends it again from Lobby Admin (ADR 0014), outage alert, calendar notices, the email when the league moves a game in a Member's iCloud calendar (ADR 0017) and the email when a Member's daily update stops (ADR 0022) remain in scope. Other Facilities, league-account linking, per-game Google buttons, and a direct Outlook connection are deferred. The named Minecraft Cabinets await requirements discovery and release planning. Further Foundry content and controls remain open.

## Brand Commitments

The name is The Lobby. The approved shared-place framing is "The Lobby centers the people using it," with "Meet me in The Lobby" as a spoken invitation. Copy should welcome the people using the Cabinets and explain what they can do. "Welcome to The Lobby" is the public page's framing at `/lobby`. "The VIP Lobby" is the confirmed name for the signed-in experience at `/vip`, recorded in the [landing-page brief](.impeccable/surfaces/route.md) on 2026-10-07. Craig chose on 2026-12-24 that a signed-in Member's header reads The VIP Lobby on The VIP Lobby, every Cabinet page, Lobby Admin and Your devices (#333). Visitors' headers, tab titles and the Home Screen name stay The Lobby. A Member's header name and **Back to Cabinets** link to `/vip`, a Visitor's header name links to `/lobby`, and shared pages link to `/` (#332, ADR 0024).

[CONTEXT.md](CONTEXT.md) owns the vocabulary: Landing page, Cabinet, Visitor, Member, Owner, Sign-in session, and Connected calendar. A Soccer Session is one run of league play and is distinct from a Sign-in session. Preserve the meanings and avoided terms documented there.

## Evidence on Hand

- [docs/baseline.md](docs/baseline.md) records the first-release scope confirmed on 2026-10-05, its assumptions, deferred work, and historical dev proofs from 2026-10-06.
- [docs/adr/](docs/adr/) records the accepted architecture and Connected calendar decisions.
- [internal/web/web.go](internal/web/web.go) currently implements the trial placeholder, health endpoint, identity endpoint, sign-in, and sign-out. The React interface and Let's Plan Soccer screens are not present in this checkout as inspected on 2026-10-07.
- The repository contains no committed finished UI captures or brand artwork. Product usage metrics, testimonials, and a completed production release are not established by these sources; do not invent them.

## Product Principles

1. Put the person using a Cabinet first. Keep the technical explanation available to readers who want it.
2. Make calendar continuity dependable. Resolve ambiguous Teams with the Member and preserve their calendar edits.
3. Make the public welcome inviting and the signed-in selection relevant. Show each person only the Cabinets they have access to.
4. State limitations and failures plainly. Distinguish agreed behavior, implemented behavior, and behavior proven with real clients.
5. Keep the site affordable for Craig to operate and maintain. Add infrastructure or services only for a demonstrated need.
