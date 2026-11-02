#!/usr/bin/env bash
# PreToolUse hook on Bash: maps the session to the task directory a framework script call names.
# On Windows, COPILOT_HOME reaches Node as written: the mapping keeps the transcript path the way bash spells it.
# The code is plugin/scripts/src/hooks/session-map.ts, built into scripts/dist/sdlc.mjs.
# Without Node the hook is silent, never one that fails every matched tool call.
command -v node >/dev/null 2>&1 || exit 0
export MSYS2_ENV_CONV_EXCL=COPILOT_HOME
here=${BASH_SOURCE[0]//\\//}; [[ $here == */* ]] && here=${here%/*} || here=.
exec node "$here/../dist/sdlc.mjs" hook map-session-to-task
