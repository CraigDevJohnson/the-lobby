#!/usr/bin/env bash
# Usage: tofu.sh plan|apply <environment>
#
# Runs OpenTofu for infra/environments/<environment> with the Lambda zip at
# dist/site.zip. The full plan or apply output goes to a temporary file, not
# the log: this repository is public, so its logs are public, and the full
# output and provider diagnostics can include personal data. Only resource
# names, progress lines, totals and fixed error messages reach the log.
#
# Deploy saves a plan and applies it only after checking the Family devices
# list revision and whether it would create, delete or replace the HTTP API
# or one of its custom domains. A deployer role may delete those two but cannot
# create them (infra/bootstrap/github_actions.tf), and OpenTofu deletes
# before it creates, so that apply would take the site offline and then fail.
# It is refused before anything changes, and an administrator makes the change
# instead (infra/README.md, "Replacing or removing an API or its custom
# domain"). What sits under the API and the domain (routes, integrations,
# stages, mappings) may still be deleted. The saved plan holds secret values,
# so it is never printed or uploaded, and it is removed when the script ends.
set -euo pipefail

mode=${1:-}
env_name=${2:-}
case "$mode" in
  plan | apply) ;;
  *)
    echo "usage: $0 plan|apply <environment>" >&2
    exit 2
    ;;
esac
if [ -z "$env_name" ]; then
  echo "usage: $0 plan|apply <environment>" >&2
  exit 2
fi

root="infra/environments/$env_name"
zip="${GITHUB_WORKSPACE:-$PWD}/dist/site.zip"
if [ ! -f "$zip" ]; then
  echo "::error::$zip is missing; build it first (task lambda)" >&2
  exit 1
fi

tofu -chdir="$root" init -input=false -no-color

out=$(mktemp)
err=$(mktemp)
saved=$(mktemp)
trap 'rm -f "$out" "$err" "$saved"' EXIT

if [ "$mode" = plan ]; then
  args=(plan -lock=false) # read-only role: no lock, no state write
else
  args=(plan -out="$saved")
fi

status=0
tofu -chdir="$root" "${args[@]}" -input=false -no-color \
  -var-file="$env_name.tfvars" -var "site_zip_path=$zip" >"$out" 2>>"$err" || status=$?

# A jq error can quote the input that caused it. Extract only the protected
# resource addresses and the fingerprint of the list version.
refused=''
phase=plan
if [ "$mode" = apply ] && [ "$status" -eq 0 ]; then
  if ! summary=$(tofu -chdir="$root" show -json "$saved" 2>>"$err" | jq -ce '
    {
      revision: .planned_values.outputs.admin_list_revision.value,
      protected: ([
        (.resource_changes // [])[]
        | select(.type == "aws_apigatewayv2_api" or .type == "aws_apigatewayv2_domain_name")
        | select(any(.change.actions[]; . == "create" or . == "delete"))
        | .address
      ] | unique | join(", "))
    }' 2>/dev/null); then
    refused="the saved plan could not be read (tofu show or jq failed), so it was not checked"
  elif guarded=$(jq -er '.protected | select(length > 0)' <<<"$summary"); then
    refused="the plan would create, delete or replace $guarded. A deployer role cannot create an API or a custom domain, so an administrator makes this change: see \"Replacing or removing an API or its custom domain\" in infra/README.md"
  elif ! revision=$(jq -er '.revision | select(type == "string" and length == 64 and test("^[0-9a-f]+$"))' <<<"$summary" 2>/dev/null); then
    refused="the saved plan does not identify the Family devices list"
  elif [ "$env_name" = prod ] && [ "$revision" != "${DEV_ADMIN_LIST_REVISION:-}" ]; then
    refused="the Family devices list differs from the version deployed to dev. Start a fresh Deploy from main"
  else
    phase=apply
    tofu -chdir="$root" apply -input=false -no-color "$saved" >>"$out" 2>>"$err" || status=$?
  fi
fi

# Keep: the "# address will be ..." headers, apply progress lines, and the
# totals. Drop everything indented deeper, which is where attribute values are.
trimmed=$(grep -E '^(Plan:|Apply complete!|No changes\.|  # |[^ ]+: (Creating|Modifying|Destroying|Refreshing state|Reading|Read complete|Still |Creation complete|Modifications complete|Destruction complete))' "$out" || true)

{
  echo "## OpenTofu $mode: $env_name"
  echo
  echo '```text'
  echo "${trimmed:-(nothing to report)}"
  echo '```'
} | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"

if [ -n "$refused" ]; then
  echo "::error::Nothing was applied to $env_name: $refused" >&2
  exit 1
fi
if [ "$status" -ne 0 ]; then
  if grep -Eq 'admin-emails[.]json|aws_s3_object[.]admin_list|cloudflare_zero_trust_access_application[.]admin' "$err"; then
    echo "::error::Check read access to the-lobby/config/admin-emails.json and its current version. Expected application/json with a nonempty array of distinct plain email addresses. See infra/README.md." >&2
  fi
  echo "::error::tofu $phase failed for $env_name (exit $status). Check resource progress above and review a fresh plan privately before retrying." >&2
  exit "$status"
fi
if [ "$mode" = apply ] && [ "$env_name" = dev ] && [ -n "${GITHUB_OUTPUT:-}" ]; then
  printf 'admin_list_revision=%s\n' "$revision" >> "$GITHUB_OUTPUT"
fi
