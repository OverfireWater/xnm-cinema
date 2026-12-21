#!/usr/bin/env bash
# Isolated Ubuntu amd64 test. No rootless --force-script-chrootless shortcut:
# preinst must see a real private /run, /usr and dpkg database.
set -euo pipefail
umask 022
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
# Provide a private sink for maintainer-script redirections, without mounting /dev.
mkdir -p "$root/dev"
: > "$root/dev/null"
# Only include the executables needed by the maintainer script and their libs.
for bin in /bin/sh /usr/bin/{mkdir,rm,stat,date,dpkg,gtk-update-icon-cache}; do
    cp -L --parents "$bin" "$root"
    while read -r lib; do cp -L --parents "$lib" "$root"; done < <(ldd "$bin" | awk '$2 == "=>" && $3 ~ /^\// {print $3} $1 ~ /^\// {print $1}')
done
id=top.gzykzy.QingJu
theme=$root/usr/share/icons/hicolor
cache=$theme/icon-theme.cache
# dpkg runs the outgoing postrm before deleting obsolete PNGs on downgrade.
# Recreate Noble's hicolor package with its real file trigger, so cache refresh
# runs again after unpacking, even when the older DEB has no postinst.
fixture=$root/hicolor
mkdir -p "$fixture/DEBIAN"
printf 'Package: hicolor-icon-theme\nVersion: 0.17-2\nArchitecture: all\nMaintainer: Local test <test@example.invalid>\nDescription: Isolated hicolor trigger test\n' > "$fixture/DEBIAN/control"
install -m755 /var/lib/dpkg/info/hicolor-icon-theme.postinst "$fixture/DEBIAN/postinst"
install -m644 /var/lib/dpkg/info/hicolor-icon-theme.triggers "$fixture/DEBIAN/triggers"
install -Dm644 /usr/share/icons/hicolor/index.theme "$fixture/usr/share/icons/hicolor/index.theme"
cp -L /usr/bin/which "$root/usr/bin/which"
dpkg-deb --build "$fixture" "$root/hicolor.deb"
dpkg --root="$root" --log="$root/var/log/dpkg.log" --install "$root/hicolor.deb"
profile=$root/home/test/.local/share/qingju/webkit/profile
config=$root/home/test/.config/qingju/window.json
mkdir -p "$(dirname "$config")"
printf 'preserve-history\n' > "$profile"
printf '{"width":1024,"height":640}\n' > "$config"
sha256sum "$profile" "$config" > "$root/user.sha256"
sha256sum "$old" "$new"
check_icons() {
    local pkg=$1 size file field
    local desktop=$root/usr/share/applications/$id.desktop
    desktop-file-validate "$desktop"
    for field in "Icon=$id" "StartupWMClass=$id" 'TryExec=qingju' 'Exec=qingju'; do
        grep -Fxq "$field" "$desktop"
    done
    [[ -s $theme/scalable/apps/$id.svg ]]
    # Compare the actual icon set to this exact DEB, including the SVG-only
    # predecessor, to catch stale files left behind on downgrade.
    dpkg-deb --fsys-tarfile "$pkg" | tar -tf - | sed -n 's|^\./usr/share/icons/hicolor/||p' | sed '/\/$/d; /^$/d' | LC_ALL=C sort > "$root/want"
    (cd "$theme" && printf '%s\n' */apps/"$id".* | LC_ALL=C sort) > "$root/got"
    diff -u "$root/want" "$root/got"
    [[ -s $cache && $(stat -c '%a' "$cache") == 644 ]]
    grep -aFq "$id" "$cache"
    if [[ $pkg == "$new" ]]; then
        [[ $(wc -l < "$root/got") == 9 ]]
        for size in 16 24 32 48 64 128 256 512; do
            file=$theme/${size}x${size}/apps/$id.png
            [[ $(identify -format '%m %wx%h' "$file") == "PNG ${size}x${size}" ]]
        done
    fi
    gtk-update-icon-cache --validate "$theme"
    # A freshly generated cache must match the one maintained by dpkg.
    cp "$cache" "$root/maintained.cache"
    chroot "$root" /usr/bin/gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor
    cmp "$cache" "$root/maintained.cache"
    sha256sum "$desktop" "$theme/scalable/apps/$id.svg" "$root/var/lib/dpkg/info/qingju.md5sums"
}
# GTK and media dependencies are intentionally absent from this minimal root.
install_isolated() {
    local package=$1 expected=$2
    [[ $root == /tmp/qingju-dpkg.???????? ]]
    dpkg --root="$root" --log="$root/var/log/dpkg.log" --force-depends --install "$package" 2>"$root/dpkg.stderr" || { sed -n '1,80p' "$root/dpkg.stderr" >&2; return 1; }
    [[ $(dpkg-query --admindir="$root/var/lib/dpkg" -W -f='${Version} ${db:Status-Status}' qingju:amd64) == "$expected installed" ]]
    [[ -x $root/usr/bin/qingju && -x $root/usr/lib/qingju/qingju-server && -x $root/usr/lib/qingju/qingju-update && -f $root/usr/share/polkit-1/actions/$id.policy ]]
    (cd "$root" && md5sum --quiet -c var/lib/dpkg/info/qingju.md5sums)
    sha256sum -c "$root/user.sha256"
    check_icons "$package"
    printf 'Verified qingju %s, payload, desktop, %s icons, config and WebKit profile\n' "$expected" "$(wc -l < "$root/got")"
}
install_isolated "$old" "$from"
receipt=$root/run/qingju-update/upgrade
[[ ! -e $receipt ]]
identity=$(stat -Lc '%d:%i' "$root/usr/lib/qingju/qingju-update")
install_isolated "$new" "$to"
[[ $(<"$receipt") == "$from $to $identity "* && $(stat -c '%u:%a' "$receipt") == 0:600 ]]
install_isolated "$old" "$from"
[[ ! -e $receipt ]]
identity=$(stat -Lc '%d:%i' "$root/usr/lib/qingju/qingju-update")
install_isolated "$new" "$to"
[[ $(<"$receipt") == "$from $to $identity "* ]]
# Both maintainer scripts must tolerate unavailable or broken cache tools.
printf '#!/bin/sh\nexit 1\n' > "$root/usr/bin/gtk-update-icon-cache"
for script in postinst postrm; do
    chroot "$root" /var/lib/dpkg/info/qingju.$script
done
rm "$root/usr/bin/gtk-update-icon-cache"
for script in postinst postrm; do
    chroot "$root" /var/lib/dpkg/info/qingju.$script
done
printf 'PASS isolated dpkg upgrade, downgrade and re-upgrade, including cache and user data\n'
