#!/usr/bin/env bash
# Tests the PR credential check and the deployment scripts offline.
# A stand-in tofu on PATH logs each call, prints a made-up plan
# and apply, and answers "show -json" with the plan the test chose, so nothing
# here reaches AWS or Cloudflare. jq is the real one.
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

mkdir -p "$work/bin" "$work/dist" "$work/tmp"
: >"$work/dist/site.zip"

# The stand-in. plan writes STUB-PLAN-FILE to the file -out names; show -json
# and apply take only such a file, and show prints the JSON in STUB_JSON. The
# verb STUB_FAIL names fails. Each made-up value that the script must never
# print starts with STUB-.
cat >"$work/bin/tofu" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
echo "$*" >>"$STUB_LOG"
verb=$2
shift 2
if [ "${STUB_FAIL:-}" = "$verb" ]; then
  echo "stand-in tofu: $verb failed for ${STUB_CONTEXT:-data.aws_s3_object.admin_list} with STUB-PRIVATE@example.test" >&2
  exit 1
fi
case "$verb" in
  init) ;;
  plan)
    for arg in "$@"; do
      case "$arg" in
        -out=*) echo STUB-PLAN-FILE >"${arg#-out=}" ;;
      esac
    done
    cat <<'PLAN'
module.site.aws_lambda_function.server: Refreshing state... [id=site-dev-server]

OpenTofu will perform the following actions:

  # module.site.aws_lambda_function.server will be updated in-place
  ~ resource "aws_lambda_function" "server" {
      ~ source_code_hash = "STUB-ATTRIBUTE" -> "STUB-ATTRIBUTE"
    }

Plan: 0 to add, 1 to change, 0 to destroy.
PLAN
    ;;
  show)
    if [ "$1" != -json ] || ! grep -q STUB-PLAN-FILE "$2"; then
      echo "stand-in tofu: show takes -json and a plan that plan saved" >&2
      exit 2
    fi
    cat "$STUB_JSON"
    ;;
  apply)
    if ! grep -q STUB-PLAN-FILE "${!#}"; then
      echo "stand-in tofu: apply takes a plan that plan saved" >&2
      exit 2
    fi
    echo 'module.site.aws_lambda_function.server: Modifying... [id=site-dev-server]'
    echo 'Apply complete! Resources: 0 added, 1 changed, 0 destroyed.'
    ;;
  *)
    echo "stand-in tofu: unexpected $verb" >&2
    exit 2
    ;;
esac
STUB
chmod +x "$work/bin/tofu"

export PATH="$work/bin:$PATH"
export STUB_LOG="$work/tofu.log" STUB_JSON="$work/plan.json"
export GITHUB_OUTPUT="$work/outputs"
revision=$(printf "%064d" 1)
export GITHUB_WORKSPACE="$work" GITHUB_STEP_SUMMARY="$work/summary" TMPDIR="$work/tmp"
unset STUB_FAIL STUB_CONTEXT

api=module.site.aws_apigatewayv2_api.http
domain=module.site.aws_apigatewayv2_domain_name.site
route=module.site.aws_apigatewayv2_route.default

fail() {
  echo "tofu_test: $1" >&2
  exit 1
}

# GitHub supplies only the presence of the read-only token to this step.
if out=$(HAS_PLANNER_TOKEN=false bash "$here/check-plan-token.sh" 2>&1); then
  fail "plan credential check passed without the token"
fi
[[ $out == *CLOUDFLARE_API_TOKEN_READ_ONLY* ]] || fail "missing token was not identified"
HAS_PLANNER_TOKEN=true bash "$here/check-plan-token.sh" || fail "present token was rejected"

# plan_json ADDRESS=ACTIONS... writes the JSON that show will print: one
# change per argument, with its actions separated by commas. A resource's
# type is the part of its address before its name.
plan_json() {
  printf '%s\n' "$@" | jq -R 'split("=") | {
    address: .[0],
    type: (.[0] | split("[")[0] | split(".") | .[-2]),
    change: {actions: (.[1] | split(",")), after: {value: "STUB-JSON-VALUE"}}
  }' | jq -s --arg revision "$revision" '{resource_changes: ., planned_values: {outputs: {admin_list_revision: {value: $revision}}}}' >"$STUB_JSON"
}

run() {
  : >"$STUB_LOG"
  status=0
  out=$(bash "$here/tofu.sh" "$1" "${2:-dev}" 2>&1) || status=$?
  echo "$out" >>"$work/printed"
  [ -z "$(ls -A "$TMPDIR")" ] || fail "$1 left a temporary file behind"
}

says() { grep -Fq -- "$1" <<<"$out" || fail "expected \"$1\" in: $out"; }

called() { grep -Eq -- "^-chdir=infra/environments/(dev|prod) $1 " "$STUB_LOG"; }

# plan: one plan without the lock. Nothing is saved, read back or applied,
# whatever the plan holds.
plan_json "$api=delete,create"
run plan
[ "$status" -eq 0 ] || fail "plan failed: $out"
called 'plan -lock=false' || fail "plan did not run tofu plan -lock=false"
if grep -Eq -- ' -out=| show | apply ' "$STUB_LOG"; then
  fail "plan saved, read or applied a plan"
fi
says '# module.site.aws_lambda_function.server will be updated in-place'
says 'Plan: 0 to add, 1 to change, 0 to destroy.'

# apply: the plan that was saved is the one applied. The API and the domain
# may change in place, and what sits under them may be deleted or replaced.
plan_json "$api=update" "$domain=no-op" "$route=delete,create" \
  module.site.aws_apigatewayv2_integration.server=create,delete \
  module.site.aws_apigatewayv2_stage.default=delete \
  module.site.aws_apigatewayv2_api_mapping.site=delete
run apply
[ "$status" -eq 0 ] || fail "apply failed: $out"
saved=$(sed -n 's/.* plan -out=\([^ ]*\) .*/\1/p' "$STUB_LOG")
[ -n "$saved" ] || fail "apply did not save its plan"
grep -Fxq -- "-chdir=infra/environments/dev apply -input=false -no-color $saved" "$STUB_LOG" ||
  fail "apply did not apply exactly the plan it saved"
says '# module.site.aws_lambda_function.server will be updated in-place'
says 'Apply complete! Resources: 0 added, 1 changed, 0 destroyed.'
grep -Fq 'Apply complete!' "$GITHUB_STEP_SUMMARY" || fail "the job summary lacks the apply's totals"

[ "$(cat "$GITHUB_OUTPUT")" = "admin_list_revision=$revision" ] || fail "dev did not record just the applied revision"
DEV_ADMIN_LIST_REVISION="$revision" run apply prod
[ "$status" -eq 0 ] || fail "production refused the same list: $out"
called apply || fail "production did not apply a matching list"
for tested in "" "$(printf "%064d" 2)"; do
  DEV_ADMIN_LIST_REVISION="$tested" run apply prod
  [ "$status" -ne 0 ] || fail "production accepted an unverified list"
  ! called apply || fail "production applied an unverified list"
  says 'Family devices list differs'
done
for invalid in "" "bad" "$revision"$'\nextra'; do
  revision="$invalid" plan_json "$api=update"
  run apply
  [ "$status" -ne 0 ] || fail "dev accepted an unidentified list"
  ! called apply || fail "dev applied an unidentified list"
  says 'saved plan does not identify'
done
: >"$GITHUB_OUTPUT"

# apply refuses a plan that creates, deletes or replaces the API or a domain.
# It names the resource and points to the administrator's steps.
for change in "$api=delete,create" "$api=delete" "$domain=create,delete" "$domain=delete" 'module.site.aws_apigatewayv2_domain_name.site["craigdevjohnson.com"]=create'; do
  plan_json "$route=update" "$change"
  run apply
  [ "$status" -ne 0 ] || fail "apply went ahead with $change"
  ! called apply || fail "apply ran tofu apply with $change"
  says "::error::Nothing was applied to dev: the plan would create, delete or replace ${change%%=*}."
  says 'infra/README.md'
done

# Both at once are both named.
plan_json "$domain=delete,create" "$api=delete,create"
run apply
! called apply || fail "apply ran tofu apply with both replaced"
says "create, delete or replace $api, $domain."

# A saved plan that cannot be read is not applied: show failing, and show
# printing something that is not a plan.
plan_json "$api=update"
STUB_FAIL=show run apply
[ "$status" -ne 0 ] || fail "apply succeeded although show failed"
! called apply || fail "apply ran tofu apply although show failed"
echo '{"resource_changes": "STUB-JSON-VALUE"}' >"$STUB_JSON"
run apply
[ "$status" -ne 0 ] || fail "apply succeeded on JSON that is not a plan"
! called apply || fail "apply ran tofu apply on JSON that is not a plan"
says 'the saved plan could not be read'

# A plan that fails is an error, and nothing is read back or applied.
plan_json "$api=update"
STUB_FAIL=plan run plan
[ "$status" -ne 0 ] || fail "read-only plan succeeded with an unreadable list"
says 'Check read access to the-lobby/config/admin-emails.json'
STUB_FAIL=plan STUB_CONTEXT='Check the-lobby/config/admin-emails.json. Remove duplicate addresses.' run plan
[ "$status" -ne 0 ] || fail "plan accepted an invalid list"
says 'Check read access to the-lobby/config/admin-emails.json'
STUB_FAIL=plan STUB_CONTEXT='cloudflare_zero_trust_access_application.admin[0]: One-time PIN provider missing' run plan
[ "$status" -ne 0 ] || fail "plan accepted a missing identity provider"
says 'tofu plan failed for dev'
[[ $out != *admin-emails.json* ]] || fail "an unrelated Access error pointed to the S3 list"
STUB_FAIL=plan run apply
[ "$status" -ne 0 ] || fail "apply succeeded although the plan failed"
says 'tofu plan failed for dev'
says 'Check read access to the-lobby/config/admin-emails.json'
says 'application/json'
if called show || called apply; then
  fail "apply went on after a plan that failed"
fi

# An apply that fails is an error.
STUB_FAIL=apply run apply
[ "$status" -ne 0 ] || fail "apply succeeded although tofu apply failed"
says 'tofu apply failed for dev'

# Nothing the script printed or put in the job summary came from inside a
# plan: not an attribute's value, not the saved plan and not its JSON.
if grep -F 'STUB-' "$work/printed" "$GITHUB_STEP_SUMMARY"; then
  fail "the script printed what a plan holds"
fi

[ ! -s "$GITHUB_OUTPUT" ] || fail "failed dev apply reported a verified list"

# The stand-in for Cloudflare, the site and API Gateway. It fills in the format
# that -w asks for. STUB_STALE is how many times the home page still comes from
# the last version, whose script is gone. The stand-in sleep only logs.
cat >"$work/bin/curl" <<'STUB'
#!/usr/bin/env bash
set -eu
echo "$*" >>"$STUB_CURL_LOG"
url=${!#} out=/dev/null format='' loud='' header=''
while [ $# -gt 1 ]; do
  case "$1" in
    -o) out=$2; shift ;;
    -w) format=$2; shift ;;
    -H) header=$2; shift ;;
    -sS) loud=yes ;;
  esac
  shift
done
echo "$url${header:+ $header}" >>"$STUB_CURL_LOG.requests"
code=200 type='text/html; charset=utf-8' cache=no-store mitigated='' redirect='' text='' cf=''
immutable='public, max-age=31536000, immutable'
case "$url" in
  https://dev.example.test/healthz)
    code=${STUB_HEALTH:-200} text=ok
    [ "$code" = 200 ] || { mitigated=challenge text='STUB-BODY'; }
    ;;
  https://api.example.test/healthz)
    code=${STUB_API:-403}
    if [ "$code" = 000 ] && [ -n "$loud" ]; then
      echo 'curl: (6) Could not resolve host: api.example.test' >&2
    fi
    ;;
  https://dev.example.test/admin*)
    read -r code redirect <<<"${STUB_ACCESS:-302 https://family.cloudflareaccess.com/login}"
    ;;
  https://dev.example.test/)
    code=${STUB_ROOT:-303} redirect=${STUB_LOCATION:-/lobby} cache=${STUB_ROOT_CACHE:-no-store} ;;
  https://dev.example.test/vip)
    code=${STUB_VIP:-303} redirect=${STUB_VIP_LOCATION:-/lobby} cache=${STUB_VIP_CACHE:-no-store} ;;
  https://dev.example.test/lobby)
    code=${STUB_PAGE:-200} name=new-_1
    if [ "$(grep -c 'test/lobby$' "$STUB_CURL_LOG")" -le "${STUB_STALE:-0}" ]; then
      name=old
    fi
    # Cloudflare adds its challenge-platform script to every page.
    text="<script src=\"/assets/${STUB_SCRIPT:-index-$name.js}\"></script><script>/cdn-cgi/challenge-platform/</script>"
    ;;
  https://dev.example.test/assets/index-new-_1.js) type='text/javascript' cache=${STUB_CACHE:-$immutable} ;;
  https://dev.example.test/assets/fonts/test.woff2) cf=HIT ;;
  https://dev.example.test/assets/offline.js) exit 7 ;;
  https://dev.example.test/assets/*) code=404 type=text/plain cf='STUB-PRIVATE' text='STUB-BODY' ;;
  'https://dev.example.test/soccer/link/smoke-check!.ics')
    code=404 type=application/json text='{"code":"invalid_link","message":"this calendar link is not valid"}'
    case "${STUB_LINK:-}" in
      header) code=403 type=text/html mitigated=challenge text='STUB-BODY' ;;
      header-only) mitigated=challenge ;;
      body) code=403 type=text/html text='STUB-BODY /cdn-cgi/challenge-platform/' ;;
      blocked) code=403 type=text/plain text='STUB-BODY error code: 1010' ;;
      other) text='{"code":"STUB-BODY"}' ;;
    esac
    ;;
  *) exit 2 ;;
esac
echo "$text" >"$out"
format=${format//'%{http_code}'/$code}
format=${format//'%{content_type}'/$type}
format=${format//'%{redirect_url}'/$redirect}
format=${format//'%header{cache-control}'/$cache}
format=${format//'%header{location}'/$redirect}
format=${format//'%header{cf-mitigated}'/$mitigated}
format=${format//'%header{cf-cache-status}'/$cf}
printf '%s' "$format"
STUB
cat >"$work/bin/sleep" <<'STUB'
#!/usr/bin/env bash
echo "$*" >>"$STUB_SLEEP_LOG"
STUB
chmod +x "$work/bin/curl" "$work/bin/sleep"
export STUB_CURL_LOG="$work/curl.log" STUB_SLEEP_LOG="$work/sleep.log"

# smoke [audience] runs the smoke test and leaves its output in out, its exit
# status in status, and the number of waits in waits.
smoke() {
  : >"$STUB_CURL_LOG"
  : >"$STUB_SLEEP_LOG"
  status=0
  out=$(bash "$here/smoke.sh" dev.example.test https://api.example.test "${1-audience}" 2>&1) || status=$?
  waits=$(grep -c . "$STUB_SLEEP_LOG" || true)
  # The log is public: no API address, no answer's body.
  if [[ $out == *api.example.test* || $out == *STUB-BODY* || $out == *cloudflareaccess.com* ]]; then
    fail "smoke printed an address or an answer's body: $out"
  fi
}

smoke
[ "$status" -eq 0 ] || fail "smoke refused a healthy site: $out"
[ "$waits" -eq 0 ] || fail "smoke waited for a healthy site"
says 'https://dev.example.test/: 303 to /lobby'
says 'https://dev.example.test/vip: 303 to /lobby'
says 'https://dev.example.test/lobby: 200'
says 'https://dev.example.test/assets/index-new-_1.js: 200'
says 'https://dev.example.test/soccer/link/smoke-check!.ics: 404 invalid_link'
grep -q -- '-A Google-Calendar-Importer .*smoke-check!' "$STUB_CURL_LOG" ||
  fail "smoke did not ask for the link as a calendar app"

STUB_STALE=2 smoke
[ "$status" -eq 0 ] || fail "smoke did not wait for the new version's page: $out"
[ "$waits" -eq 2 ] || fail "smoke waited $waits times for the new version's page"

# smoke_refuses <variable=value> <what it must say>
smoke_refuses() {
  export "${1?}"
  smoke
  unset "${1%%=*}"
  [ "$status" -ne 0 ] || fail "smoke accepted $1"
  says "$2"
}
smoke_refuses STUB_HEALTH=403 '/healthz answered 403, expected 200 with the body ok (Cloudflare challenged the request)'
smoke_refuses STUB_API=200 'straight at API Gateway answered 200'
smoke_refuses STUB_API=000 'straight at API Gateway answered 000'
# Before the shared list, a missing Access application and a 503 counted as success.
smoke_refuses STUB_ACCESS=503 '/admin answered 503'
smoke ""
[ "$status" -ne 0 ] || fail "smoke accepted a missing Access application"
smoke_refuses STUB_ROOT=200 '/ answered 200, expected 303'
smoke_refuses STUB_LOCATION=/vip '/ answered 303, expected 303 to /lobby'
smoke_refuses STUB_ROOT_CACHE=public '/ answered 303, expected 303 to /lobby with cache-control: no-store'
smoke_refuses STUB_VIP=308 '/vip answered 308, expected 303'
smoke_refuses STUB_VIP_LOCATION=/ '/vip answered 303, expected 303 to /lobby'
smoke_refuses STUB_VIP_CACHE=public '/vip answered 303, expected 303 to /lobby with cache-control: no-store'
smoke_refuses STUB_PAGE=503 'https://dev.example.test/lobby answered 503'
smoke_refuses STUB_SCRIPT=main.js 'names an /assets/index-*.js file'
smoke_refuses STUB_SCRIPT=index-gone.js '/assets/index-gone.js, which /lobby names, answered 404'
[ "$waits" -eq 5 ] || fail "smoke waited $waits times for a script that never came"
smoke_refuses STUB_CACHE=no-store 'expected 200 with cache-control: public, max-age=31536000, immutable'
smoke_refuses STUB_LINK=header 'answered 403 to a calendar app'
says 'Cloudflare challenged the request'
smoke_refuses STUB_LINK=header-only 'Cloudflare challenged the request'
smoke_refuses STUB_LINK=body 'Cloudflare challenged the request'
smoke_refuses STUB_LINK=blocked 'check Browser Integrity Check and Bot Fight Mode'
smoke_refuses STUB_LINK=other 'answered 404 to a calendar app'

cat >"$work/assets.txt" <<'ASSETS'
assets/missing.css
assets/../STUB-PRIVATE
assets/offline.js
https://elsewhere.example.test/STUB-PRIVATE
assets/fonts/test.woff2
ASSETS
: >"$STUB_CURL_LOG.requests"
out=$(bash "$here/warm-assets.sh" https://dev.example.test "$work/assets.txt" 2>&1) ||
  fail "a warm-up warning failed the deploy"
diff -u - "$STUB_CURL_LOG.requests" <<'REQUESTS' || fail "unexpected warm-up requests"
https://dev.example.test/assets/missing.css
https://dev.example.test/assets/missing.css Origin: https://dev.example.test
https://dev.example.test/assets/offline.js
https://dev.example.test/assets/offline.js Origin: https://dev.example.test
https://dev.example.test/assets/fonts/test.woff2
https://dev.example.test/assets/fonts/test.woff2 Origin: https://dev.example.test
REQUESTS
says '::warning::https://dev.example.test/assets/missing.css: 404'
says '::warning::https://dev.example.test/assets/offline.js: 000'
says 'https://dev.example.test/assets/fonts/test.woff2: 200 cf-cache-status: HIT'
[[ $out != *STUB-* ]] || fail "warm-up printed private data"

out=$(bash "$here/warm-assets.sh" https://dev.example.test "$work/missing" 2>&1) ||
  fail "a missing list failed the deploy"
says '::warning::'
echo "tofu_test: ok"
