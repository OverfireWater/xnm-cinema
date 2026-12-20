#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
cache=$root/mobile/.build
bt=$cache/android-15
platform=$cache/android.jar
mkdir -p "$cache" release
export TMPDIR="$cache"
work=$(mktemp -d "$cache/build.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
[[ -s app/dist/index.html ]] || { echo 'Missing app/dist/index.html' >&2; exit 1; }
if [[ ! -f $platform ]]; then
  curl --fail -LSs --retry 3 https://dl.google.com/android/repository/platform-35_r02.zip -o "$work/platform.zip"
  unzip -p "$work/platform.zip" '*/android.jar' > "$work/android.jar"
  mv "$work/android.jar" "$platform"
fi
echo "4566663c3876e022b4fa4ced8c8697c4ab1688267f090114fd92d027b32e619b  $platform" | sha256sum -c -
mkdir -p tools
if [[ ! -f tools/build.zip ]]; then
  curl --fail -LSs --retry 3 https://dl.google.com/android/repository/build-tools_r35_linux.zip -o "$work/build.zip"
  mv "$work/build.zip" tools/build.zip
fi
echo 'bd3a4966912eb8b30ed0d00b0cda6b6543b949d5ffe00bea54c04c81e1561d88  tools/build.zip' | sha256sum -c -
if [[ ! -f tools/local.jks ]]; then
  (umask 077
   openssl rand -hex 24 >tools/pass
   keytool -genkeypair -keystore tools/local.jks -storepass:file tools/pass -alias local -keyalg RSA -keysize 3072 -validity 3650 -dname CN=XNM-Local)
fi
unzip -qo tools/build.zip 'android-15/aapt2' 'android-15/zipalign' 'android-15/lib64/libc++.so*' 'android-15/lib/*.jar' -d "$cache"
export LD_LIBRARY_PATH="$bt/lib64${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
mkdir "$work/classes"
cp -R app/dist "$work/www"
# Keep module names and imports intact while lowering unsupported syntax on WebView 83.
app/node_modules/.bin/esbuild app/dist/assets/*.js --target=chrome83 --minify --outdir="$work/www/assets"
python3 - "$work/www/index.html" <<'PY'
import sys
from pathlib import Path
page = Path(sys.argv[1])
html = page.read_text()
script = '<meta charset="utf-8"><script>' + Path('mobile/compat.js').read_text() + '</script>'
page.write_text(html.replace('<script', script + '<script', 1))
PY
"$bt/aapt2" compile --dir mobile/res -o "$work/resources.zip"
"$bt/aapt2" link -o "$work/base.apk" --manifest mobile/AndroidManifest.xml -I "$platform" -A "$work/www" -0 mp4 "$work/resources.zip"
javac --release 8 -encoding UTF-8 -cp "$platform" -d "$work/classes" mobile/src/*.java
jar cf "$work/classes.jar" -C "$work/classes" .
java -cp "$bt/lib/d8.jar" com.android.tools.r8.D8 --release --min-api 26 --lib "$platform" --output "$work" "$work/classes.jar"
zip -qj "$work/base.apk" "$work/classes.dex"
"$bt/zipalign" -f 4 "$work/base.apk" "$work/aligned.apk"
signer=(java -jar "$bt/lib/apksigner.jar")
"${signer[@]}" sign --ks tools/local.jks --ks-pass file:tools/pass --v4-signing-enabled false --out "$work/mobile.apk" "$work/aligned.apk"
"${signer[@]}" verify --verbose "$work/mobile.apk"
"$bt/zipalign" -c 4 "$work/mobile.apk"
version=$(<version.txt)
out=${QINGJU_APK:-release/qingju_${version}_android_adfree.apk}
mkdir -p "$(dirname "$out")"
mv "$work/mobile.apk" "$out"
sha256sum "$out"
