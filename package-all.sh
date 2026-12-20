#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
version=$(<version.txt)
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 2
out="$PWD/release/v${version}-adfree"
mkdir -p release
stage=$(mktemp -d "$PWD/release/.stage-XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
unset QINGJU_TEST_PUBLIC_KEY VITE_QINGJU_PLATFORM VITE_QINGJU_DESKTOP_VERSION VITE_QINGJU_DEB_VERSION
QINGJU_DESKTOP_VERSION="$version" QINGJU_OUT="$stage" bash build.sh
npm --prefix app run build
QINGJU_APK="$stage/qingju_${version}_android_adfree.apk" bash mobile/build.sh
QINGJU_VERSION="$version-1" QINGJU_OUT="$stage/linux" bash packaging/linux/build.sh
mv "$stage/linux/qingju_${version}-1_amd64.deb" "$stage/"
rm -r "$stage/linux"
python3 verify-release.py "$stage"
if [[ -e "$out" ]]; then
  echo "已有同版本安装包，请先将旧构建移至发行目录之外。" >&2
  exit 1
fi
mv "$stage" "$out"
printf 'Release: %s\n' "$out"
