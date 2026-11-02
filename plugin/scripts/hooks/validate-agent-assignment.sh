#!/usr/bin/env bash
# PreToolUse hook on Agent: derives and prepends a checked assignment header for framework
# implementation agents. Other agents pass unchanged.
# The code is plugin/scripts/src/hooks/assignment.ts, built into scripts/dist/sdlc.mjs.
# Without Node the hook is silent, never one that fails every matched tool call.
command -v node >/dev/null 2>&1 || exit 0
here=${BASH_SOURCE[0]//\\//}; [[ $here == */* ]] && here=${here%/*} || here=.
exec node "$here/../dist/sdlc.mjs" hook validate-agent-assignment
