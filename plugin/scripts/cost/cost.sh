#!/usr/bin/env bash
# Writes a task's cost report and activity page, and refreshes the rates table. The code is
# plugin/scripts/src/cost/, built into scripts/dist/sdlc.mjs. See the README next to this script.
command -v node >/dev/null 2>&1 || { echo "cost.sh needs Node.js 20 or later on PATH" >&2; exit 127; }
here=${BASH_SOURCE[0]//\\//}; [[ $here == */* ]] && here=${here%/*} || here=.
exec node "$here/../dist/sdlc.mjs" cost "$@"
