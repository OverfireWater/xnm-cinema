#!/bin/bash
set -euo pipefail
mkdir -p release tools analysis
if [ ! -d tools/apk ]; then java -jar tools/cli.jar d -j 4 samples/original.apk -o tools/apk; fi
python3 android/prepare.py
python3 android/dependencies.py
java -jar tools/cli.jar b -j 4 tools/modified -o tools/unsigned.apk
LD_LIBRARY_PATH=$PWD/tools tools/zipalign -f -P 16 4 tools/unsigned.apk tools/aligned.apk
umask 077
if [ ! -f tools/local.jks ]; then
 openssl rand -hex 24 >tools/pass
 keytool -genkeypair -keystore tools/local.jks -storepass:file tools/pass -alias local -keyalg RSA -keysize 3072 -validity 3650 -dname CN=XNM-Local
fi
java -jar tools/apksigner.jar sign --ks tools/local.jks --ks-pass file:tools/pass --out release/xnm-test.apk tools/aligned.apk
java -jar tools/apksigner.jar verify --verbose --print-certs release/xnm-test.apk > analysis/test-signature.txt
