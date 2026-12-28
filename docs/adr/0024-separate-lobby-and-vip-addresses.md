---
status: accepted
date: 2026-12-27
---

# Give the Landing page and The VIP Lobby separate addresses

When both pages shared `/`, Members could not bookmark The VIP Lobby at its own address. Each page now has one address (#332). The catalog reserves both paths for the site. Lobby Admin keeps `/lobby/admin`.

## How the server chooses a page

All three routes use `sentSession` in `internal/web`. It checks for a non-empty Sign-in session cookie without reading the session store.

| GET | Missing or empty cookie | Non-empty cookie |
| --- | --- | --- |
| `/` | 303 to `/lobby` | 303 to `/vip` |
| `/lobby` | 200 Landing page | 303 to `/vip` |
| `/vip` | 303 to `/lobby` | 200 checking page |

Signing in or out changes the destination. A permanent redirect could keep sending the browser to the previous page. Each redirect uses `303 See Other` and `Cache-Control: no-store`. The server preserves the full query string on a fixed local path so old sign-in notices still work. Case and trailing slash variants still use `308` because their canonical spelling never changes.

A Member's header and **Back to Cabinets** link directly to `/vip`. A Visitor's header links to `/lobby`. Shared pages and invitations keep `/`. Sign-in returns to `/vip` unless the site accepts a specific destination. Failed sign-ins go to `/lobby` with the notice.

## Why an ended session changes the address in place

Only `/api/me` and the existing access checks determine what a Member may see. A stale cookie opens the checking page. If `/api/me` answers Visitor, the app shows the Landing page with any sign-in notice and uses `history.replaceState` to set the address to `/lobby`.

If deleting the session fails, `Sessions.End` leaves the cookie in place. Requesting `/lobby` would send the browser back to `/vip` indefinitely. Replacing the history entry makes no document request, even when the cookie survives.

## Installed apps

The manifest keeps `id`, `start_url` and `scope` at `/`. Changing the ID could create a separate app. Starting at `/` keeps both destinations in scope and lets the server choose the page. Craig checks this on an iPhone against dev before approving production (#456).
