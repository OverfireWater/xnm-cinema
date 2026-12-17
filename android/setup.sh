#!/bin/bash
set -euo pipefail
mkdir -p tools samples
curl --retry 3 -fsSL https://repo.maven.apache.org/maven2/org/apktool/apktool-cli/2.11.1/apktool-cli-2.11.1.jar -o tools/cli.jar
curl --retry 3 -fsSL https://dl.google.com/android/repository/build-tools_r35_linux.zip -o tools/build.zip
sha256sum -c <<'SUM'
4920d21254ab9275d402f8cc30e5cef55a4e726c434daeaa487a238457efbfb5  tools/cli.jar
bd3a4966912eb8b30ed0d00b0cda6b6543b949d5ffe00bea54c04c81e1561d88  tools/build.zip
SUM
unzip -jo tools/build.zip '*/lib/apksigner.jar' '*/zipalign' '*/lib64/libc++.so' -d tools
