#!/usr/bin/env bash
# SubagentStop hook: appends one line to the task's review/cost.jsonl for a framework agent that
# stopped.
# The code is plugin/scripts/src/hooks/agent-cost.ts, built into scripts/dist/sdlc.mjs.
# Without Node the hook is silent, never one that fails every matched tool call.
command -v node >/dev/null 2>&1 || exit 0
here=${BASH_SOURCE[0]//\\//}; [[ $here == */* ]] && here=${here%/*} || here=.
exec node "$here/../dist/sdlc.mjs" hook record-agent-cost
