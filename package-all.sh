#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
version=2.4.1
out="$PWD/release/v${version}-adfree"
mkdir -p release
stage=$(mktemp -d "$PWD/release/.stage-XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
bash build.sh
mv "release/qingju_${version}_windows_x64_setup.exe" "$stage/"
QINGJU_APK="$stage/qingju_${version}_android_adfree.apk" bash mobile/build.sh
QINGJU_VERSION="$version-1" QINGJU_OUT="$stage/linux" bash packaging/linux/build.sh
mv "$stage/linux/qingju_${version}-1_amd64.deb" "$stage/"
rm -r "$stage/linux"
python3 verify-release.py "$stage"
mkdir -p "$out"
for file in "$stage"/*; do mv "$file" "$out/"; done
printf 'Release: %s\n' "$out"
