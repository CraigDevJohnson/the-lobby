#!/usr/bin/env bash
# Usage: smoke.sh <hostname> <api_endpoint> <admin_aud>
#
# Checks after a deploy. Through Cloudflare, /healthz must answer 200 with the
# body "ok". Straight at API Gateway, without the secret header, it must answer
# 403: nothing reaches the site around Cloudflare (ADR 0005). Both /admin and a
# profile download must redirect to Access (ADR 0020). / and /vip without a
# cookie must redirect 303 to /lobby without caching, and /lobby must load and
# name a script that loads and can be cached for good. And a calendar app
# must get the site's own answer to a calendar link, not a Cloudflare
# challenge, which would stop every subscribed calendar and never reach the
# site's log.
#
# The log is public, so it gets only the site's own addresses and status codes:
# never the API's address or an answer's body.
set -euo pipefail

host=${1:?hostname}
api=${2:?api_endpoint}
: "${3:?Missing Family devices Access audience}"
api=${api%/}

body=$(mktemp)
trap 'rm -f "$body"' EXIT

# get <path> [curl option...] asks the site and sets code, type, cache,
# mitigated and location. The answer's body goes to $body.
get() {
  local path=$1 answer
  shift
  : >"$body"
  answer=$(curl -sS --max-time 20 -o "$body" \
    -w '%{http_code}|%{content_type}|%header{cache-control}|%header{cf-mitigated}|%header{location}' \
    "$@" "https://$host$path" || true)
  IFS='|' read -r code type cache mitigated location <<<"$answer"
}

fail() {
  echo "::error::$1${mitigated:+ (Cloudflare challenged the request)}" >&2
  exit 1
}

# The alias may take a moment to point at the new version; allow a short wait.
attempt=0
until
  attempt=$((attempt + 1))
  get /healthz
  [ "$code" = 200 ] && [ "$(cat "$body")" = ok ]
do
  if [ "$attempt" -ge 6 ]; then
    fail "https://$host/healthz answered $code, expected 200 with the body ok"
  fi
  sleep 10
done
echo "https://$host/healthz: 200 ok"

# No -S: curl's own error would name the API's address.
code=$(curl -s --max-time 20 -o /dev/null -w '%{http_code}' "$api/healthz" || true)
if [ "$code" != 403 ]; then
  echo "::error::/healthz straight at API Gateway answered $code, expected 403 (Cloudflare only)" >&2
  exit 1
fi
echo "/healthz straight at API Gateway: 403, as it should be without Cloudflare"

for path in /admin /admin/profiles/kids-ipad.mobileconfig; do
  answer=$(curl -sS --max-time 20 -o /dev/null -w '%{http_code} %{redirect_url}' "https://$host$path" || echo "000")
  code=${answer%% *}
  redirect=${answer#* }
  case "$code $redirect" in
    30[1278]\ https://*.cloudflareaccess.com/*)
      echo "https://$host$path: $code to Cloudflare Access, as it should be without a token"
      ;;
    *)
      echo "::error::https://$host$path answered $code, expected a redirect to Cloudflare Access" >&2
      exit 1
      ;;
  esac
done

# page_and_script sets problem when it fails.
page_and_script() {
  local path
  for path in / /vip; do
    get "$path"
    if [ -n "$mitigated" ] || [ "$code" != 303 ] || [ "$cache" != "no-store" ] || [ "$location" != "/lobby" ]; then
      problem="https://$host$path answered $code, expected 303 to /lobby with cache-control: no-store"
      return 1
    fi
  done
  get /lobby
  if [ -n "$mitigated" ] || [ "$code" != 200 ] || [[ $type != text/html* ]] ||
    ! [[ $(cat "$body") =~ /assets/index-[A-Za-z0-9_-]+\.js ]]; then
    problem="https://$host/lobby answered $code, expected 200 and HTML that names an /assets/index-*.js file"
    return 1
  fi
  script=${BASH_REMATCH[0]}
  get "$script"
  if [ -n "$mitigated" ] || [ "$code" != 200 ] || [ "$cache" != "public, max-age=31536000, immutable" ]; then
    problem="https://$host$script, which /lobby names, answered $code, expected 200 with cache-control: public, max-age=31536000, immutable"
    return 1
  fi
}

# While the alias moves, the last version's page can name a script that the new
# version does not have, so each try reads the page again.
attempt=0
until
  attempt=$((attempt + 1))
  page_and_script
do
  if [ "$attempt" -ge 6 ]; then
    fail "$problem"
  fi
  sleep 10
done
echo "https://$host/: 303 to /lobby, not cached"
echo "https://$host/lobby: 200 HTML"
echo "https://$host$script: 200, cached for good"
echo "https://$host/vip: 303 to /lobby, not cached"

# The site refuses this malformed link itself, without asking the soccer
# backend, so its 404 proves that Cloudflare let a calendar app through.
link='/soccer/link/smoke-check!.ics'
get "$link" -A Google-Calendar-Importer
if grep -q challenge-platform "$body"; then
  mitigated=challenge
fi
if [ -n "$mitigated" ] || [ "$code" != 404 ] || [[ $type != application/json* ]] ||
  ! grep -q '"code":"invalid_link"' "$body"; then
  fail "https://$host$link answered $code to a calendar app, expected the site's own 404 invalid_link. If Cloudflare stopped it, check Browser Integrity Check and Bot Fight Mode against infra/bootstrap/cloudflare.tf"
fi
echo "https://$host$link: 404 invalid_link from the site, as a calendar app should get"
