#!/usr/bin/env bash
# PreToolUse hook on Bash: refuses a `git commit` whose message names an id from one of the framework's
# files - a plan step, a decision, a finding, a run-log entry, a backlog row.
# The code is plugin/scripts/src/hooks/commit-message.ts, built into scripts/dist/sdlc.mjs.
# Without Node the hook is silent, never one that fails every matched tool call.
command -v node >/dev/null 2>&1 || exit 0
here=${BASH_SOURCE[0]//\\//}; [[ $here == */* ]] && here=${here%/*} || here=.
exec node "$here/../dist/sdlc.mjs" hook deny-plan-step-in-commit-message
