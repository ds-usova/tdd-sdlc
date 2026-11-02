#!/usr/bin/env bash
# Writes and checks a review's review/findings.md. The code is plugin/scripts/src/formats/findings.ts,
# built into scripts/dist/sdlc.mjs. See the README next to this script.
command -v node >/dev/null 2>&1 || { echo "findings.sh needs Node.js 20 or later on PATH" >&2; exit 127; }
here=${BASH_SOURCE[0]//\\//}; [[ $here == */* ]] && here=${here%/*} || here=.
exec node "$here/../dist/sdlc.mjs" findings "$@"
