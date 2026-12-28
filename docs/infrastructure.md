# How the site runs

Working sketch, drawn during the baseline discussion. Not a decision record.

## 1. Where the reactivity lives

"Static" describes how the files are delivered, not how the page behaves. The React app is a set of files that are the same for everyone (HTML, JavaScript, CSS). Once the browser has them, the JavaScript runs **in the browser**: ticking a Team, switching between Visitor and Member views, filtering games, all happen there instantly, with no server involved. The server is only called when the page needs data (search Teams, fetch a schedule, who am I) or something only the server may do (sign-in, build a calendar, write to Google).

```mermaid
flowchart LR
    subgraph browser["Person's browser"]
        app["React app<br/>(JavaScript running locally)<br/>renders what is shown<br/>from current state + role"]
    end
    subgraph edge["Cloudflare"]
        cache["Cache of app files"]
        access["Access<br/>(sign-in paths and /admin)"]
        busy["Busy-page Worker"]
    end
    subgraph aws["AWS, Oregon"]
        apigw["API Gateway"]
        site["Site Lambda (Go/Chi)<br/>serves app files + landing HTML<br/>sign-in session, who-am-I<br/>API for every Cabinet<br/>link addresses"]
    end
    app -- "app files, once" --> cache
    app -- "page" --> busy
    app -- "/signin or /admin" --> access --> busy
    busy --> apigw --> site
    app -- "JSON requests" --> apigw
    cache -. "miss" .-> apigw
```

Two consequences:

- Cloudflare caches the app files. After the smoke test passes, each [deploy](pipeline.md#on-main) requests every file under `/assets/` through Cloudflare to warm the cache. In the eight days to December 24, 2026, 734 of 1,364 missed the cache, crawlers and tests included. A page has to open when Cloudflare holds none of its files (ADR 0003).
- The browser is never trusted. `/` redirects (`303`, `Cache-Control: no-store`) to `/vip` when a Sign-in session cookie is present and to `/lobby` otherwise (ADR 0024). The cookie chooses the address only: the browser *shows* Member sections because the server told it the role, and every Member action is checked again on the server using the Sign-in session cookie.

Dev and production each reserve ten concurrent executions of the Site Lambda (ADR 0002). Requests for pages, uncached files and API calls share those slots. Each page asks for at most five files at once and sends at most four API reads at once (ADR 0003).

When all ten slots are busy, API Gateway can refuse a page before Go or any browser recovery code can run. The [busy-page Worker](adr/0025-busy-page-at-cloudflare.md) replaces that JSON 503 with **The Lobby is busy**. The page loads no files. **Try again** reloads the current address once, including a shared link. On `/signin`, **Continue signing in** retries the sign-in request. A refusal after a successful sign-in retries only the destination.

The [bootstrap root](../infra/bootstrap/cloudflare.tf) sets [Smart Tiered Cache](https://developers.cloudflare.com/cache/how-to/tiered-cache/) to `on` for the `craigdevjohnson.com` zone. A separate `bootstrap` apply with the Owner's approval turns it on for dev and production together. When a Cloudflare location lacks a cached app file, it asks an upper tier. Only if that tier also misses does it fetch the file from the Site Lambda.

The configuration omits the AWS `us-west-2` region hint. Cloudflare's dashboard accepts a hostname, but the [pinned provider](https://github.com/cloudflare/terraform-provider-cloudflare/blob/v5.30.0/docs/resources/origin_cloud_region.md) requires an `origin_ip`. Each environment points to a regional API Gateway hostname whose [IP addresses can change](https://repost.aws/knowledge-center/api-gateway-manage-ip-changes). Without a hint, Cloudflare [can use several upper tiers](https://blog.cloudflare.com/smart-tiered-cache-for-public-clouds/) when it cannot identify the closest one.

## 2. The whole picture

```mermaid
flowchart TB
    person["Person's browser<br/>(React app)"]
    calapps["Calendar apps<br/>Apple · Google · Outlook<br/>fetch Session and Member links"]

    subgraph cf["Cloudflare"]
        dns["DNS + TLS + cache"]
        worker["Busy-page Worker"]
        acc["Access: proves identity on sign-in paths and /admin<br/>emailed one-time code"]
        bots["Bot Fight Mode off<br/>Browser Integrity Check off on link paths"]
    end

    subgraph aws["AWS, Oregon (the account Craig uses for his other workloads)"]
        apigw["API Gateway (HTTP)"]
        site["Site Lambda (Go/Chi)<br/>repo: the-lobby<br/>React files · landing HTML<br/>sign-in sessions · who-am-I<br/>calls Cabinet backends<br/>Add to Google Calendar<br/>Add to iCloud Calendar"]
        siteDb[("DynamoDB<br/>sign-in sessions, Members, grants,<br/>Remembered teams, Member links,<br/>Google and iCloud access (encrypted),<br/>the games the daily update has added,<br/>each with its time and field")]
        ssm[("Parameter Store<br/>Google client and token key<br/>SMTP login for the site's emails")]
        soccer["Let's Plan Soccer backend Lambda (Go/Chi)<br/>repo: soccer<br/>teams · schedules · calendars<br/>Google event bodies"]
        sched["EventBridge rule<br/>once a day"]
        mc["Minecraft backend Lambda<br/>(later, own repo)"]
    end

    lps["League's schedule service<br/>(undocumented)"]
    google["Google Calendar API"]
    icloud["iCloud Calendar (CalDAV)"]
    fastmail["Fastmail SMTP"]
    shops["The page at a wish's product link<br/>(any public site)"]

    person --> dns
    dns -- "/signin or /admin" --> acc --> worker
    dns -- "pages" --> worker --> apigw
    dns -- "API, files on a miss, calendar links" --> apigw --> site
    acc -- "profile downloads" --> apigw
    calapps --> dns
    site --> siteDb
    site --> ssm
    site -- "signed request<br/>(Member named in a header)" --> soccer
    site -. "signed request" .-> mc
    site -- "on the Member's press" --> google
    site -- "on the Member's press,<br/>and once a day with the daily update on" --> icloud
    site -- "invite, when Craig adds a Member<br/>or sends it again,<br/>and a moved game or a stopped update,<br/>with the daily update on" --> fastmail
    site -- "for a picture, when an editor saves<br/>a new or changed link" --> shops
    soccer --> lps
    sched -- "daily calendar updates" --> site
```

Each request that API Gateway admits runs on Lambda until the site sends its response. The site makes every Google call itself, when a Member presses Add or has opted into daily updates (ADR 0007, ADR 0018); the soccer backend only builds the event bodies and never sees a Google token. Add to iCloud Calendar works the same way over CalDAV with the Member's app-specific password (ADR 0012); the soccer backend only writes the calendar file. When Craig adds a Member on Lobby Admin, the site emails them their invite through Fastmail's SMTP server with an app password from Parameter Store (ADR 0014), and again when Craig presses Email invite there. When a list editor saves a wish with a new or changed product link, the site asks the page at that link once for a picture of the product, within the bounds in ADR 0019. The daily EventBridge rule invokes the site separately for Google and iCloud. Each invocation adds upcoming games for opted-in Members, replaces tracked games that moved, turns off an update whose connection no longer works, emails the affected Members through the same SMTP server, and stops work within 25 seconds (ADR 0018, ADR 0022). If the Access trial fails, Cognito takes Access's place; nothing else in the picture moves.

## 3. The soccer page, step by step

```mermaid
sequenceDiagram
    participant B as Browser (React app)
    participant CF as Cloudflare
    participant W as Busy-page Worker
    participant G as API Gateway
    participant S as Site Lambda
    participant SB as Let's Plan Soccer backend
    participant L as League service

    B->>CF: GET /soccer
    CF->>W: Page request
    W->>G: Same request
    break All executions in use
        G-->>W: 503 JSON
        W-->>B: 503 busy page, no files
    end
    G->>S: Page request
    S-->>G: HTML
    G-->>W: HTML
    W-->>B: Unchanged HTML
    B->>CF: App files
    CF-->>B: App files (from cache when available)
    Note over B,S: API calls still cross Cloudflare and API Gateway, bypassing the Worker
    Note over B: App starts, asks who it is talking to
    B->>S: GET /api/me (cookie if any)
    S-->>B: visitor, or member + Cabinets granted
    Note over B: App shows the Visitor view,<br/>or the Member view with Remembered teams
    B->>S: GET /api/soccer/teams?q=rovers
    S->>SB: signed request
    SB->>L: search
    L-->>SB: teams
    SB-->>S: JSON
    S-->>B: JSON
    Note over B: Person ticks Teams, unticks games:<br/>rendered locally, no requests
    B->>S: POST /api/soccer/calendar (chosen games)
    S->>SB: signed request
    SB-->>S: .ics or Session link
    S-->>B: download / link
```

A Member's actions (add a Remembered team, revoke an existing Member link) go to the Site Lambda alone, which refuses them without a Sign-in session holding the `soccer` grant and keeps Remembered teams and the link in its own table ([ADR 0011](adr/0011-member-soccer-calendar-in-the-site-table.md)). Adding a Team reads it through the backend first. When a calendar app fetches a Member link, the Site Lambda finds the Member from the link's secret and sends their Remembered teams to the backend, which answers the calendar and any Team it moved on to its next Session; the backend never learns who the Member is. Both daily calendar updates use the same call to follow Teams across Sessions.

## 4. Lambda or a container

| | Lambda (chosen) | ECS Fargate container |
|---|---|---|
| Runs | per request, then stops | 24 hours a day |
| Cost at this traffic | about $0 (free tier covers it) | about $9 a month for the smallest task, plus about $16 for a load balancer or a few dollars for a public address |
| Idle | nothing to keep alive | process always up |
| Cold start | a few hundred ms for Go after a quiet spell | none |
| Fits | short requests, scheduled jobs | long-lived connections, long-running processes |

Nothing in the site needs a process that stays up. Highly interactive pages are not the deciding factor: the interaction happens in the browser either way. A container would start to make sense only for something like streaming a live Minecraft console over an open connection, and even then API Gateway's WebSocket mode is the serverless answer. The Minecraft Server itself runs on its own Machine and is outside this picture.
