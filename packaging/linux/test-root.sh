#!/usr/bin/env bash
# Isolated Ubuntu amd64 test. No rootless --force-script-chrootless shortcut:
# preinst must see a real private /run, /usr and dpkg database.
set -euo pipefail
[[ $# == 2 && $EUID == 0 ]] || { echo 'Usage (root in disposable build environment): bash packaging/linux/test-root.sh OLD.deb NEW.deb' >&2; exit 2; }
old=$(realpath "$1")
new=$(realpath "$2")
for package in "$old" "$new"; do
    [[ $(dpkg-deb -f "$package" Package) == qingju && $(dpkg-deb -f "$package" Architecture) == amd64 ]]
done
from=$(dpkg-deb -f "$old" Version)
to=$(dpkg-deb -f "$new" Version)
dpkg --compare-versions "$from" lt "$to"
root=$(mktemp -d /tmp/qingju-dpkg.XXXXXXXX)
trap 'rm -rf -- "$root"' EXIT
mkdir -p "$root"/{bin,usr/bin,run,var/lib/dpkg/{updates,info},var/log,home/test/.local/share/qingju/webkit}
: > "$root/var/lib/dpkg/status"
# Only include the executables needed by the maintainer script and their libs.
for bin in /bin/sh /usr/bin/{mkdir,rm,stat,date,dpkg}; do
    cp -L --parents "$bin" "$root"
    while read -r lib; do cp -L --parents "$lib" "$root"; done < <(ldd "$bin" | awk '$2 == "=>" && $3 ~ /^\// {print $3} $1 ~ /^\// {print $1}')
done
profile=$root/home/test/.local/share/qingju/webkit/profile
printf 'preserve-history\n' > "$profile"
# GTK and media dependencies are intentionally absent from this minimal root.
install_isolated() {
    local package=$1 expected=$2
    [[ $root == /tmp/qingju-dpkg.???????? ]]
    dpkg --root="$root" --log="$root/var/log/dpkg.log" --force-depends --install "$package" 2>"$root/dpkg.stderr" || { sed -n '1,80p' "$root/dpkg.stderr" >&2; return 1; }
    [[ $(dpkg-query --admindir="$root/var/lib/dpkg" -W -f='${Version} ${db:Status-Status}' qingju:amd64) == "$expected installed" ]]
    [[ -x $root/usr/bin/qingju && -x $root/usr/lib/qingju/qingju-update && -f $root/usr/share/polkit-1/actions/top.gzykzy.QingJu.policy ]]
    (cd "$root" && md5sum --quiet -c var/lib/dpkg/info/qingju.md5sums)
    [[ $(<"$profile") == preserve-history ]]
    printf 'Verified qingju %s, payload and WebKit profile\n' "$expected"
}
install_isolated "$old" "$from"
receipt=$root/run/qingju-update/upgrade
[[ ! -e $receipt ]]
identity=$(stat -Lc '%d:%i' "$root/usr/lib/qingju/qingju-update")
install_isolated "$new" "$to"
[[ $(<"$receipt") == "$from $to $identity "* && $(stat -c '%u:%a' "$receipt") == 0:600 ]]
install_isolated "$old" "$from"
[[ ! -e $receipt ]]
printf 'PASS isolated dpkg upgrade and downgrade, receipt consumed\n'
