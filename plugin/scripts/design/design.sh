#!/usr/bin/env bash
# Reads a task's spec by decision ID and says whether it is settled and approved. The code is
# plugin/scripts/src/formats/design.ts, built into scripts/dist/sdlc.mjs. See the README next to this script.
command -v node >/dev/null 2>&1 || { echo "design.sh needs Node.js 20 or later on PATH" >&2; exit 127; }
here=${BASH_SOURCE[0]//\\//}; [[ $here == */* ]] && here=${here%/*} || here=.
exec node "$here/../dist/sdlc.mjs" design "$@"
