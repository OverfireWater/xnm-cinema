#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
bash build.sh
bash mobile/build.sh
rm -f release/xnm-sync.zip
zip -q release/xnm-sync.zip sync/server.mjs sync/catalog.json sync/README.md
(cd release && sha256sum xnm-mobile.apk xnm-web.zip xnm-win-x64.exe xnm-sync.zip > SHA256SUMS && sha256sum -c SHA256SUMS)
