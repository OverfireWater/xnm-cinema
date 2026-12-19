#!/usr/bin/env bash
# Usage: bash packaging/linux/delta.sh <target.deb> [<previous.deb> ...]
# Pass up to three older builds, newest first. Keep each release in its own directory.
set -euo pipefail
umask 022
[[ $# -ge 1 && $# -le 4 ]] || { echo 'Expected target.deb and 0 to 3 previous builds' >&2; exit 2; }
target=$(realpath "$1")
shift
out=$(dirname "$target")
work=$(mktemp -d "$out/.delta.XXXXXX")
trap 'rm -rf -- "$work"' EXIT
version_of() {
    [[ $(dpkg-deb -f "$1" Package) == qingju && $(dpkg-deb -f "$1" Architecture) == amd64 ]] || return 1
    local ver
    ver=$(dpkg-deb -f "$1" Version)
    [[ $ver =~ ^[0-9]+\.[0-9]+\.[0-9]+-[0-9]+$ ]] || return 1
    printf '%s' "$ver"
}
verify() {
    local digest
    digest=$(awk 'NR==1 {print $1}' "$1.sha256")
    [[ $digest =~ ^[0-9a-f]{64}$ && $digest == "$(sha256sum "$1" | cut -d' ' -f1)" ]]
}
verify "$target"
to=$(version_of "$target")
last=$to
for base in "$@"; do
    base=$(realpath "$base")
    verify "$base"
    from=$(version_of "$base")
    dpkg --compare-versions "$from" lt "$last" || { echo 'Expected strictly decreasing base versions' >&2; exit 2; }
    last=$from
    name="qingju_${from}_to_${to}_amd64.deb.zstpatch"
    zstd -q --patch-from="$base" "$target" -o "$work/$name"
    zstd -q -d --patch-from="$base" "$work/$name" -o "$work/restored-$from.deb"
    cmp "$target" "$work/restored-$from.deb"
    if [[ -f $out/$name ]]; then cmp "$out/$name" "$work/$name"; fi
    install -m644 "$work/$name" "$out/$name"
    (cd "$out" && sha256sum "$name" > "$name.sha256")
    printf 'Verified %s → %s (%s bytes)\n' "$from" "$to" "$(stat -c %s "$out/$name")"
done
