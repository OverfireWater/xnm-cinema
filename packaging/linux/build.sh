#!/usr/bin/env bash
# Build an Ubuntu Noble package independently of Windows, Android and app/dist.
set -euo pipefail
umask 022
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"
version=${QINGJU_VERSION:-$(tr -d '\r\n' < version.txt)-1}
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+-[0-9]+$ ]] || { echo 'Expected major.minor.patch-revision' >&2; exit 2; }
[[ $(dpkg --print-architecture) == amd64 ]] || { echo 'Only amd64 is supported' >&2; exit 1; }
compression=${QINGJU_DEB_COMPRESS:-zstd}
[[ $compression == xz || $compression == zstd ]] || { echo 'QINGJU_DEB_COMPRESS must be xz or zstd' >&2; exit 2; }
export SOURCE_DATE_EPOCH=${SOURCE_DATE_EPOCH:-$(git log -1 --format=%ct)}
out=${QINGJU_OUT:-$root/release/linux/ubuntu-24.04/amd64/$version}
out=$(realpath -m "$out")
if [[ -n ${QINGJU_TEST_PUBLIC_KEY:-} ]]; then
    [[ -n ${QINGJU_OUT:-} && $out != "$root/release" && $out != "$root/release/"* && $QINGJU_TEST_PUBLIC_KEY =~ ^[A-Za-z0-9+/]{43}=$ ]] || { echo 'Use an isolated QINGJU_OUT and a base64 test key' >&2; exit 2; }
fi
mkdir -p "$out"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
pkg=$work/pkg
appdir=$pkg/usr/lib/qingju
www=$pkg/usr/share/qingju/www
doc=$pkg/usr/share/doc/qingju
base=packaging/linux
id=top.gzykzy.QingJu
name=qingju_${version}_amd64.deb
mkdir -p "$pkg/DEBIAN" "$appdir" "$www" "$doc"
VITE_QINGJU_PLATFORM=linux VITE_QINGJU_DEB_VERSION=$version npm --prefix app run build -- --outDir "$work/web"
# Keep local branding and artwork. Stream the two example MP4s and catalog posters on demand.
cp -R "$work/web/assets" "$www/"
install -m644 "$work/web/"{index.html,avatar.svg,logo.png} "$www/"
mkdir "$www/media" "$www/posters"
install -m644 "$work/web/media/"{*.jpg,qingju.svg} "$www/media/"
install -m644 "$work/web/posters/xianni.webp" "$www/posters/"
(
    cd desktop
    export CGO_ENABLED=0 GOOS=linux GOARCH=amd64
    flags=(-trimpath -buildvcs=false)
    ld='-s -w'
    if [[ -n ${QINGJU_TEST_PUBLIC_KEY:-} ]]; then
        flags+=(-tags=qingju_testkey)
        ld+=" -X xnm/desktop/internal/update.testPublicKey=$QINGJU_TEST_PUBLIC_KEY"
    fi
    go build "${flags[@]}" -ldflags="$ld -X main.version=$version" -o "$appdir/qingju-server" ./cmd/qingju
    go build "${flags[@]}" -ldflags="$ld" -o "$appdir/qingju-update" ./cmd/linuxupdate
)
install -Dm644 "$base/$id.policy" "$pkg/usr/share/polkit-1/actions/$id.policy"
sed "s/@VERSION@/$version/g" "$base/preinst" > "$pkg/DEBIAN/preinst"
chmod 755 "$pkg/DEBIAN/preinst"
install -Dm755 "$base/qingju" "$pkg/usr/bin/qingju"
install -m644 desktop/linux/window.js "$appdir/window.js"
install -Dm644 "$base/$id.desktop" "$pkg/usr/share/applications/$id.desktop"
install -m755 "$base/"{postinst,postrm} "$pkg/DEBIAN/"
icons=$pkg/usr/share/icons/hicolor
install -Dm644 "$www/media/qingju.svg" "$icons/scalable/apps/$id.svg"
# Render directly from vector paths so HiDPI icons keep crisp edges.
for size in 16 24 32 48 64 128 256 512; do
    target=$icons/${size}x${size}/apps
    mkdir -p "$target"
    rsvg-convert -w "$size" -h "$size" -o "$target/$id.png" "$icons/scalable/apps/$id.svg"
done
desktop-file-validate "$pkg/usr/share/applications/$id.desktop"
install -m644 LICENSE "$doc/copyright"
printf '\nLogo: Twemoji Tangerine, Copyright 2019 Twitter, Inc and other contributors.\nRecolored and modified with a play symbol under CC BY 4.0.\nhttps://github.com/twitter/twemoji/blob/master/assets/svg/1f34a.svg\nhttps://creativecommons.org/licenses/by/4.0/\n' >> "$doc/copyright"
# Ensure files created under a restrictive developer ACL can be read by normal users.
chmod -R u=rwX,go=rX "$pkg"
sed -e "s/@VERSION@/$version/" -e "s/@SIZE@/$(du -sk "$pkg/usr" | cut -f1)/" "$base/control" > "$pkg/DEBIAN/control"
(cd "$pkg" && LC_ALL=C find usr -type f -print0 | LC_ALL=C sort -z | xargs -0 md5sum > DEBIAN/md5sums)
dpkg-deb -Z"$compression" -z6 --root-owner-group --build "$pkg" "$work/$name"
install -m644 "$work/$name" "$out/$name"
(cd "$out" && sha256sum "$name" > "$name.sha256" && sha256sum -c "$name.sha256")
printf 'Package: %s/%s\n' "$out" "$name"
