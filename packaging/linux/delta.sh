#!/usr/bin/env bash
# Usage: bash packaging/linux/delta.sh <target.deb> <previous.deb> [...]
#
# Generates QJDP1 incremental patches from one or more older amd64 DEB builds to
# the target DEB using the cross-platform Go tool (desktop/cmd/release delta).
# Windows clients have no zstd, so the same Go patch format and applier are
# used for every platform. Keep each release in its own directory.
set -euo pipefail
umask 022
[[ $# -ge 2 && $# -le 4 ]] || { echo 'Expected target.deb and 1 to 3 previous builds' >&2; exit 2; }
root=$(cd "$(dirname "$0")/../.." && pwd)
target=$(realpath "$1")
shift
out=$(dirname "$target")
version_of() {
    [[ $(dpkg-deb -f "$1" Package) == qingju && $(dpkg-deb -f "$1" Architecture) == amd64 ]] || return 1
    local ver
    ver=$(dpkg-deb -f "$1" Version)
    [[ $ver =~ ^[0-9]+\.[0-9]+\.[0-9]+-[0-9]+$ ]] || return 1
    printf '%s' "$ver"
}
to=$(version_of "$target")
last=$to
tool=$(mktemp -d "$out/.delta-tool.XXXXXX")
trap 'rm -rf -- "$tool"' EXIT
(cd "$root/desktop" && go build -buildvcs=false -o "$tool/release" ./cmd/release)
for base in "$@"; do
    base=$(realpath "$base")
    from=$(version_of "$base")
    dpkg --compare-versions "$from" lt "$last" || { echo 'Expected strictly decreasing base versions' >&2; exit 2; }
    last=$from
    "$tool/release" delta -base "$base" -target "$target" -out "$out"
    name="qingju_${from}_to_${to}_amd64.qjpatch"
    [[ -s $out/$name ]] || { echo "Missing patch $name" >&2; exit 1; }
    printf 'Verified %s → %s (%s bytes)\n' "$from" "$to" "$(stat -c %s "$out/$name")"
done
