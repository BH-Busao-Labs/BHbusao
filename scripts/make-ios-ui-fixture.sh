#!/usr/bin/env bash
# Rebuilds the iOS UI-test GTFS archive bundled in the app from the CSV sources.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root/tests/fixtures/ios-ui-test-gtfs"
python3 - "$root/apps/ios/BHBusao/Resources/ios-ui-test-gtfs.zip" <<'PY'
import os, sys, zipfile
out = sys.argv[1]
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for f in sorted(os.listdir(".")):
        z.write(f, f)
print(f"wrote {out}")
PY
