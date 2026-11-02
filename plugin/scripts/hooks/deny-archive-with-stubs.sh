#!/usr/bin/env bash
# PreToolUse hook on Bash: refuses to move a task directory into docs/implemented/ while a file the
# task's stabilization stubbed still carries the stub marker, as `plan.sh stubs` finds it.
# The code is plugin/scripts/src/hooks/archive.ts, built into scripts/dist/sdlc.mjs.
# Without Node the hook is silent, never one that fails every matched tool call.
command -v node >/dev/null 2>&1 || exit 0
here=${BASH_SOURCE[0]//\\//}; [[ $here == */* ]] && here=${here%/*} || here=.
exec node "$here/../dist/sdlc.mjs" hook deny-archive-with-stubs
