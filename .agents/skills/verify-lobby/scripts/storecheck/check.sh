#!/usr/bin/env bash
# Runs storecheck for the three seeds that `lobby-verify guards` uses, at the
# same time and each against a table stand-in of its own, so every seed starts
# from an empty table. `task store:check` runs it. It reaches nothing off this
# computer.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"
work=$(mktemp -d)
stands=()
trap 'kill ${stands[@]+"${stands[@]}"} 2>/dev/null || true; rm -rf "$work"' EXIT

go build -o "$work/storecheck" .

for seed in 1 2 3; do
  node ../table-stand-in.js --table storecheck --port-file "$work/port-$seed" >"$work/stand-in-$seed.log" 2>&1 &
  stands+=("$!")
done

checks=()
for seed in 1 2 3; do
  for _ in $(seq 100); do
    if [ -s "$work/port-$seed" ] || ! kill -0 "${stands[seed - 1]}" 2>/dev/null; then break; fi
    sleep 0.1
  done
  if [ ! -s "$work/port-$seed" ]; then
    echo "The table stand-in did not start:" >&2
    cat "$work/stand-in-$seed.log" >&2
    exit 1
  fi
  "$work/storecheck" -endpoint "http://127.0.0.1:$(cat "$work/port-$seed")" -table storecheck -seed "$seed" -steps 3000 &
  checks+=("$!")
done

status=0
for each in "${checks[@]}"; do
  wait "$each" || status=1
done
exit "$status"
