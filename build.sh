#!/usr/bin/env bash
# Build the Windows installer from the same source as the Android frontend.
set -euo pipefail
cd "$(dirname "$0")"
version=2.4.1
npm --prefix app run build
mkdir -p release
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
rm -rf desktop/www
cp -R app/dist desktop/www
(cd desktop && GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -buildvcs=false -trimpath -ldflags='-s -w -H windowsgui' -o "$work/QingJu.exe" .)
convert app/public/logo.png -define icon:auto-resize=128,64,48,32,16 "$work/qingju.ico"
setup="$PWD/release/qingju_${version}_windows_x64_setup.exe"
makensis -V3 -DVERSION="$version" -DWORK="$work" -DOUTPUT="$setup" packaging/windows/setup.nsi
7z x -tNsis -y "-o$work/check" "$setup" QingJu.exe >/dev/null
cmp "$work/QingJu.exe" "$work/check/QingJu.exe"
sha256sum "$setup"
