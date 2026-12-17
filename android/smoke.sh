#!/bin/bash
# Run only on the dedicated empty emulator.
set -euo pipefail
variant=${1:?original or test}
case $variant in original) apk=samples/original.apk;; test) apk=release/xnm-test.apk;; *) exit 2;; esac
adb=(tools/sdk/platform-tools/adb -s emulator-5574)
pkg=com.jinrisyxj.measure.xnme
[ "$("${adb[@]}" emu avd name | head -1 | tr -d '\r')" = xnm ]
"${adb[@]}" shell getprop ro.product.cpu.abilist
"${adb[@]}" install --no-streaming --abi armeabi-v7a "$apk"
"${adb[@]}" logcat -c
"${adb[@]}" shell am start -W -n "$pkg/.MainActivity"
sleep 10
"${adb[@]}" exec-out screencap -p >"analysis/$variant.png"
"${adb[@]}" logcat -d >"tools/$variant.log"
"${adb[@]}" shell pidof "$pkg"
