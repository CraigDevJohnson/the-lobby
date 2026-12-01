#!/usr/bin/env bash
if [[ ${HAS_PLANNER_TOKEN:-} != true ]]; then
  echo "::error::Set the repository secret CLOUDFLARE_API_TOKEN_READ_ONLY to a read-only Cloudflare token for the dev plan." >&2
  exit 1
fi
