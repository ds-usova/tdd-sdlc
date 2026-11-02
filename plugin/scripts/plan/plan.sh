#!/usr/bin/env bash
# Reads and updates a plan's checklist by item ID. The code is plugin/scripts/src/formats/plan.ts,
# built into scripts/dist/sdlc.mjs. See the README next to this script.
command -v node >/dev/null 2>&1 || { echo "plan.sh needs Node.js 20 or later on PATH" >&2; exit 127; }
here=${BASH_SOURCE[0]//\\//}; [[ $here == */* ]] && here=${here%/*} || here=.
exec node "$here/../dist/sdlc.mjs" plan "$@"
