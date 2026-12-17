#!/bin/bash
set -eu
mkdir -p release
awk '{print "||" $1 "^"}' android/ads.txt >release/xnm-adguard.txt
awk '{print "0.0.0.0 "$1"\n:: "$1}' android/ads.txt >release/xnm-hosts.txt
(cd release && zip -q xnm-filters.zip xnm-{adguard,hosts}.txt)
