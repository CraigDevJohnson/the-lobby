---
status: accepted
date: 2026-12-14
---

# One Family devices access list for both hostnames

Dev and production keep their separate Cloudflare Access applications, audiences and one-time code policies (ADR 0010). Both need the same set of email rules. The site module reads the current version of `the-lobby/config/admin-emails.json` from the private state bucket on every plan. A missing, unreadable or invalid list blocks the plan. Device enrollment stays in Zero Trust.

Two GitHub secrets and two local copies could disagree. Reusing enrollment would couple permission to enroll a device with permission to download profiles. Reading the private input files would expose unrelated settings to the pipeline (ADR 0016).

The dedicated key contains only the list. The three pipeline roles can read the object, its versions and its current tags. They cannot write it. The private input tree and other roots' state remain out of reach. Treat every version, state and saved plan as private.

An upload changes no Access policy until a deployment applies it. Dev and production plan separately. Production must use the list version that dev applied in the same Deploy run. The workflow compares fingerprints of the S3 version IDs in the saved plans. If they differ, [start a fresh Deploy](../../infra/README.md#the-family-devices-page). The site needs no S3 permission at runtime.
