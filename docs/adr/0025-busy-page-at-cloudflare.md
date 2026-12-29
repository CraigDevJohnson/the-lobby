---
status: accepted
date: 2026-12-28
---

# Show a busy page when API Gateway refuses a document

If every reserved execution of the Site Lambda is busy, API Gateway can refuse the request before Go runs. A person opening a page sees the gateway's JSON. The code that retries files and API reads has not arrived yet. Cloudflare cannot serve an earlier copy of the HTML. Pages use `no-store`, and the same address can give a Visitor and a Member different pages.

A [Cloudflare Worker](../../edge/busy-page/worker.js) now runs in the path of page requests. This changes [ADR 0005](0005-api-gateway-between-cloudflare-and-lambda.md), which chose to keep code out of that path. The Worker considered there called Lambda directly with a long-lived AWS key. This one forwards the original request to the existing origin through API Gateway. It needs no AWS credentials, bindings or access to the site's data. Access still checks `/signin` and `/admin`.

Cover both [front pages](0024-separate-lobby-and-vip-addresses.md), `/lobby` and `/vip`, and the redirect from `/` that chooses between them. Keep the old `/foundry/admin` bookmark working.

For a GET on a known page address or `/signin`, replace only an unmarked JSON 503 whose body is exactly `{"message":"Service Unavailable"}`. Preserve the status and any `Retry-After`. A redirect, a site error or a request that changes something keeps the original answer. If inspecting the response fails, return that answer without asking the site again.

The page needs no other requests. Its only button reloads the current address when pressed. The browser keeps the query and fragment, so a shared wish list still opens and a sign-in can finish at the requested Cabinet. Neither the HTML nor a Worker log contains the address. A second refusal gives the person the same choice again.

## Routing and limits

[Cloudflare matches the query as part of the route](https://developers.cloudflare.com/workers/configuration/routing/routes/#matching-behavior) and forbids a query in the pattern. A hostname route ending in `/*` covers even `/?signin=failed`. [More specific routes](../../edge/busy-page/bypass.json) with no script bypass the Worker for APIs, app files, health checks, calendar links, calendar connections, profile downloads, sign-out and Cloudflare's own paths. The Worker checks the pathname exactly. Other addresses can count against the quota but keep their original responses, including 404s.

The Worker is optional. Use [fail open at the daily limit](https://developers.cloudflare.com/workers/platform/limits/#daily-requests) so the site still works without the fallback. The [pinned provider](https://github.com/cloudflare/terraform-provider-cloudflare/blob/v5.30.0/docs/resources/workers_route.md) cannot set that flag. During apply, the site module sets and verifies the flag when it creates, updates or replaces the route, or when the quota helper changes. This covers an in-place repair of the route. A plan cannot detect a dashboard change to the flag alone. Runtime exceptions and quota exhaustion are separate cases.

This does not raise the Lambda limit, change the cache, or require a paid plan. The local checks exercise the Worker and the browsers. Only a dev deployment can show how Cloudflare routes the request and what the real gateway returns (#429).
