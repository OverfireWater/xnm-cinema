#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
npm --prefix app run build
mkdir -p release
rm -rf desktop/www
cp -R app/dist desktop/www
rm -f release/xnm-web.zip
(cd app/dist && zip -qr ../../release/xnm-web.zip .)
(cd desktop && GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags='-s -w -H windowsgui' -o ../release/xnm-win-x64.exe .)
