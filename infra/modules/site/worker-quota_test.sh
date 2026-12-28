#!/usr/bin/env bash
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export PATH="$work:$PATH"
export CLOUDFLARE_API_TOKEN=example-only ROUTE_ID=example-route ZONE_ID=example-zone
export ROUTE_SCRIPT=site-dev-busy-page ROUTE_PATTERN='dev.example.test/*'
export calls="$work/calls"

cat >"$work/curl" <<'STUB'
#!/usr/bin/env bash
set -eu
[[ "$*" != *"$CLOUDFLARE_API_TOKEN"* && "$(cat)" == "Authorization: Bearer $CLOUDFLARE_API_TOKEN" ]] || exit 3
url="https://api.cloudflare.com/client/v4/zones/$ZONE_ID/workers/routes"
if [[ "${!#}" == "$url" ]]; then
  echo GET >>"$calls"
  flag=false script=$ROUTE_SCRIPT
  case "$scenario" in
    open) flag=true ;;
    changed) script=another ;;
    missing) echo '{"success":true,"result":[]}'; exit ;;
    ok) if grep -q PUT "$calls"; then flag=true; fi ;;
    denied) exit 22 ;;
  esac
  jq -cn --arg id "$ROUTE_ID" --arg p "$ROUTE_PATTERN" --arg s "$script" --argjson open "$flag" \
    '{success:true,result:[{id:$id,pattern:$p,script:$s,request_limit_fail_open:$open}]}'
elif [[ "${!#}" == "$url/$ROUTE_ID" && "$*" == *"-X PUT"* ]]; then
  while [[ "$1" != --data ]]; do shift; done
  jq -e --arg p "$ROUTE_PATTERN" --arg s "$ROUTE_SCRIPT" \
    '. == {pattern:$p,script:$s,request_limit_fail_open:true}' <<<"$2" >/dev/null
  echo PUT >>"$calls"
  if [[ "$scenario" == rejected ]]; then echo '{"success":false}'; else echo '{"success":true}'; fi
else
  exit 2
fi
STUB
chmod +x "$work/curl"

check_quota() {
  export scenario="$1"
  : >"$calls"
  if bash "$here/worker-quota.sh" >"$work/out" 2>&1; then result=ok; else result=failed; fi
  if [[ "$result" != "$2" || "$(paste -sd, "$calls")" != "$3" ]] || grep -q "$CLOUDFLARE_API_TOKEN" "$work/out"; then
    echo "Unexpected result setting the Workers quota mode for $scenario" >&2
    exit 1
  fi
}

check_quota ok ok GET,PUT,GET
check_quota open ok GET
check_quota changed failed GET
check_quota missing failed GET
check_quota denied failed GET
check_quota rejected failed GET,PUT
check_quota ignored failed GET,PUT,GET
echo "Worker quota checks passed."
