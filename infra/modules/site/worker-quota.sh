#!/usr/bin/env bash
set -euo pipefail

: "${CLOUDFLARE_API_TOKEN:?missing Cloudflare token}"
routes="https://api.cloudflare.com/client/v4/zones/$ZONE_ID/workers/routes"

cloudflare() {
  printf 'Authorization: Bearer %s\n' "$CLOUDFLARE_API_TOKEN" |
    curl -q --silent --fail --max-time 30 --header @- "$@"
}

mode() {
  cloudflare "$routes" | jq -er --arg id "$ROUTE_ID" --arg pattern "$ROUTE_PATTERN" --arg script "$ROUTE_SCRIPT" '
    select(.success == true)
    | [.result[] | select(.id == $id)] | select(length == 1) | .[0]
    | select(.pattern == $pattern and .script == $script)
    | if .request_limit_fail_open == true then "open" else "closed" end' 2>/dev/null
}

current=$(mode) || { echo "Cannot confirm the Workers route and script." >&2; exit 1; }
if [ "$current" = open ]; then
  exit 0
fi

body=$(jq -cn --arg pattern "$ROUTE_PATTERN" --arg script "$ROUTE_SCRIPT" \
  '{pattern: $pattern, script: $script, request_limit_fail_open: true}')
cloudflare -X PUT --header 'Content-Type: application/json' --data "$body" "$routes/$ROUTE_ID" |
  jq -e '.success == true' >/dev/null 2>&1 || { echo "Could not set the Workers quota failure mode." >&2; exit 1; }

if [ "$(mode)" != open ]; then
  echo "Cloudflare did not confirm fail-open for the Workers route." >&2
  exit 1
fi
