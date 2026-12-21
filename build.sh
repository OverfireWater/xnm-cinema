#!/usr/bin/env bash
# Build the Windows installer from the same source as the Android frontend.
set -euo pipefail
cd "$(dirname "$0")"
version=${QINGJU_DESKTOP_VERSION:-$(<version.txt)}
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 2
out=${QINGJU_OUT:-$PWD/release}
mkdir -p "$out"
out=$(realpath "$out")
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
webout="$work/web"
VITE_QINGJU_DESKTOP_VERSION=$version VITE_QINGJU_PLATFORM=windows \
  npm --prefix app run build -- --outDir "$webout" --emptyOutDir
# Pin Microsoft's bootstrapper. It only downloads the runtime on machines missing WebView2.
bootstrap="$work/MicrosoftEdgeWebview2Setup.exe"
if [[ -n ${WEBVIEW2_BOOTSTRAPPER:-} ]]; then
  cp "$WEBVIEW2_BOOTSTRAPPER" "$bootstrap"
else
  curl -fsSL --retry 3 --proto '=https' 'https://msedge.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/4bc20d94-f9f6-4fe1-bc75-0d3a6987e74e/MicrosoftEdgeWebview2Setup.exe' -o "$bootstrap"
fi
echo "8d44f412d5e751fa5b8c894c4454897f575a9be2872d6a50a50df41bf9639309  $bootstrap" | sha256sum -c -
cp -a desktop "$work/desktop"
rm -rf "$work/desktop/www"
cp -a "$webout" "$work/desktop/www"
convert app/public/logo.png -define icon:auto-resize=256,128,64,48,32,24,16 "$work/qingju.ico"
(
  cd "$work/desktop"
  # Build host tools first. Each main package gets its own resource in the
  # disposable module copy, including on interrupt or failed compilation.
  go build -buildvcs=false -o "$work/winres" ./cmd/winres
  for spec in 'QingJu.exe:.' 'Updater.exe:cmd/updater'; do
    "$work/winres" -icon "$work/qingju.ico" -version "$version" -name "${spec%:*}" \
      -backend "${QINGJU_WINRES:-auto}" -out "${spec#*:}/rsrc_windows_amd64.syso"
  done
  export GOOS=windows GOARCH=amd64 CGO_ENABLED=0
  flags="-s -w -H windowsgui -X main.version=$version -X xnm/desktop/internal/winupdate.version=$version"
  go build -buildvcs=false -trimpath -ldflags="$flags" -o "$work/QingJu.exe" .
  go build -buildvcs=false -trimpath -ldflags="$flags" -o "$work/Updater.exe" ./cmd/updater
)
setup="qingju_${version}_windows_x64_setup.exe"
makensis -V3 -DVERSION="$version" -DWORK="$work" -DOUTPUT="$work/$setup" packaging/windows/setup.nsi
7z x -tNsis -y "-o$work/check" "$work/$setup" QingJu.exe Updater.exe >/dev/null
for file in QingJu.exe Updater.exe; do cmp "$work/$file" "$work/check/$file"; done
install -m644 "$work/$setup" "$out/$setup"
sha256sum "$out/$setup"
