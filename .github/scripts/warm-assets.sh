#!/usr/bin/env bash
# Usage: warm-assets.sh <site origin> <asset list>
# Cloudflare keeps separate copies with and without Origin. Finish each GET
# before starting the next so the warm-up uses at most one Lambda slot.
set -euo pipefail

origin=${1:-}
list=${2:-}
if ! [[ $origin =~ ^https://[A-Za-z0-9.-]+$ || $origin =~ ^http://127\.0\.0\.1:[0-9]+$ ]]; then
  echo "::warning::Skipping cache warm-up for an invalid site origin"
  exit 0
fi
if [[ ! -f $list || ! -r $list || ! -s $list ]]; then
  echo "::warning::No asset list for $origin"
  exit 0
fi

warm() {
  local url=$1 answer code cache warning=''
  shift
  answer=$(curl -q -s --max-time 20 -o /dev/null \
    -w '%{http_code}|%header{cf-cache-status}' "$@" "$url") || answer=000
  IFS='|' read -r code cache <<<"$answer"
  case "$cache" in
    HIT|MISS|EXPIRED|STALE|BYPASS|REVALIDATED|UPDATING|DYNAMIC|NONE|UNKNOWN) ;;
    *) cache='' ;;
  esac
  if [ "$code" != 200 ]; then
    warning='::warning::'
  fi
  echo "$warning$url: $code${cache:+ cf-cache-status: $cache}"
}

part='[A-Za-z0-9_-][A-Za-z0-9_.-]*'
while IFS= read -r asset || [ -n "$asset" ]; do
  if ! [[ $asset =~ ^assets/($part/)*$part$ ]]; then
    echo "::warning::Skipping an invalid asset path for $origin"
    continue
  fi
  warm "$origin/$asset"
  warm "$origin/$asset" -H "Origin: $origin"
done <"$list"
