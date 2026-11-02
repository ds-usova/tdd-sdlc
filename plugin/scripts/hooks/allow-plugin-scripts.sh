#!/usr/bin/env bash
# PreToolUse hook on Bash: allows a call to one of this plugin's format scripts without a prompt, when
# the user turned on `allowScripts`. It never denies; whatever it does not allow is left to the user's rules.
# The code is plugin/scripts/src/hooks/allow-scripts.ts, built into scripts/dist/sdlc.mjs.
# Without Node the hook is silent, never one that fails every matched tool call.
command -v node >/dev/null 2>&1 || exit 0
here=${BASH_SOURCE[0]//\\//}; [[ $here == */* ]] && here=${here%/*} || here=.
exec node "$here/../dist/sdlc.mjs" hook allow-plugin-scripts
