---
status: accepted
date: 2026-11-25
---

# Follow Remembered teams in a Member's Google or iCloud calendar

Members can remember up to ten Teams and turn on **Add new games every day** for a Google or iCloud calendar. Each connection has its own switch and destination. Existing Google connections start with the switch off. A one-time copy to another calendar leaves the daily destination in place. If that destination becomes unavailable, the Member can stop updates or explicitly choose another calendar. **Add N games** still copies the games the Member checked.

Each daily run sends the Member's saved Team IDs to the soccer backend's `POST /feeds`. When the league identifies a single successor by team name and coach in the earliest eligible later Session, the site saves the new Team ID alongside the previous one. When a Team cannot be followed, the feed can supply an all-day notice linking to the next-Session picker. Choosing a successor there updates the same Remembered team. Neither path requires a calendar subscription.

Both providers use the same daily update rules. The site asks for upcoming games after resolving the Teams. It also selects tracked games whose time or field changed, so a game moved earlier than today’s run can still be corrected. Google gets its game bodies from `POST /events`, as on a button press.

**Changed on 2026-12-31 (#420)**

Each daily run now makes one `POST /feeds` request per Member. Only the Google run sends `"google_events": true`. The site matches the backend's Google events to the games it selects by game ID and builds Session-over notices from the calendar. If the list is missing, invalid or lacks a selected game, the site counts one failure and continues with the next Member. It saves no Team changes and writes no events for the affected Member (#419). **Add** still uses `POST /events` for Google.

Each destination keeps the identity, league start and field of the games it has added or recognized. An unchanged game needs no provider call. A changed start or field updates the existing event and can overwrite personal edits. A tracked game the Member deleted stays deleted. After saving the change, the site emails the Member which games moved and which were missing. A game disappearing from a league answer never authorizes deleting the Member's event. When the league omits a game ID, its fallback key uses the start and field. Moving such a game can leave the old copy behind because the new listing has a different identity. Scores and changes made in a calendar do not flow back to the league.

The existing 16:00 UTC EventBridge rule sends a separate event to the site's Lambda for each provider. This gives each its own 25-second work budget and isolates a provider outage. A run saves successful writes before it stops. The next run retries unfinished games. Google uses stable event IDs on insert and checks its ownership marker and the stored event's ETag before replacing a game. A connection or destination change invalidates an older run's checkpoint. [Google Calendar conditional updates](https://developers.google.com/workspace/calendar/api/guides/version-resources)

Each connection keeps a revision for its daily progress. A change of destination or daily switch advances it. Pausing and resuming the same calendar keeps its game history. Selecting another daily destination starts a fresh history, including when the Member returns to an earlier calendar. Repeating the same settings or making a one-time copy while daily updates are on preserves the revision.

A run checks the revision before each event write and again when saving its progress. Saving advances the revision in the same write, so the first run to save wins. A provider write already in flight can finish. A run whose save is refused sends no moved-game email, and the next daily run reconciles upcoming games and tracked moves using the saved history. A run with no changes leaves the revision alone. Existing connections without a revision start at zero and keep their history.

Remembering Teams no longer creates a public address. Previously issued Member links continue serving the same Teams. A Member can revoke their old address without affecting either connected calendar. Public Session links and file downloads remain available.

Changed on 2026-12-23 (#343): Craig raised the limit from five Remembered teams to ten. Each can hold two Team IDs, so a daily run and a Member link can ask the backend for 20. A person's own pick (a download, an Add, a Session link or a Team link) stays at ten Teams. The backend takes 20 on the routes that the daily run uses, so the site refuses an eleventh Team in a download or an Add itself.
