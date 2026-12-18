#!/bin/sh
set -e
(while true; do node /app/relay.mjs || true; sleep 1; done) &
exec nginx -g 'daemon off;'
