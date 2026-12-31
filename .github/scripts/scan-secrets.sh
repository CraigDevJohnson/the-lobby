#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."

version=$(sed -n 's|.*/gitleaks/releases/download/\(v[0-9.]*\)/.*|\1|p' .github/workflows/security.yml)
if [ -z "$version" ]; then
  echo 'No Gitleaks version found in .github/workflows/security.yml' >&2
  exit 1
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
GOBIN="$work/bin" go install "github.com/zricethezav/gitleaks/v8@$version"

# Even with --redact, verbose findings can include nearby secrets and the
# commit author's email. Keep only the redacted secret and its location.
redacted_findings() {
  awk '/^(Secret: +REDACTED$|RuleID:|File:|Line:|Commit:|$)/'
}

# Gitleaks reads Git's default log format. With a format.pretty of your own it
# reports 0 commits and cannot name the commit that holds a secret.
GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=format.pretty GIT_CONFIG_VALUE_0=medium \
  "$work/bin/gitleaks" git --redact --verbose --no-banner --no-color --log-opts='--full-history -m HEAD' . |
  redacted_findings

mkdir "$work/files"
git ls-files -z --cached --others --exclude-standard |
  while IFS= read -r -d '' file; do
    [[ -f "$file" && ! -L "$file" ]] || continue
    dest="$work/files/$file"
    mkdir -p "${dest%/*}"
    cp -- "$file" "$dest"
  done
cd "$work/files"
"$work/bin/gitleaks" dir --redact --verbose --no-banner --no-color . | redacted_findings
