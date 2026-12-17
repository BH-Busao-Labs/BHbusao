#!/usr/bin/env bash
# Runs a Gradle command in CI, retrying ONLY transient dependency-resolution
# failures (e.g. Maven Central HTTP 429 rate limiting). Real build/test failures
# are reported immediately with the full log tail.
set -o pipefail
log=$(mktemp)
for i in 1 2 3; do
  if "$@" 2>&1 | tee "$log"; then
    rm -f "$log"
    exit 0
  fi
  if grep -qE "429|Could not resolve|Could not GET|Read timed out|Connection reset" "$log"; then
    echo "Transient dependency-resolution failure (attempt $i/3); retrying in 30s..." >&2
    sleep 30
  else
    echo "Gradle failed for a non-transient reason:" >&2
    tail -120 "$log" >&2
    rm -f "$log"
    exit 1
  fi
done
echo "Gradle still failing after 3 attempts:" >&2
tail -120 "$log" >&2
rm -f "$log"
exit 1
