#!/usr/bin/env bash
# PreToolUse hook on Agent: derives and prepends a checked assignment header for framework
# implementation agents. Other agents pass unchanged.
set -u

command -v jq >/dev/null 2>&1 || exit 0
input="$(cat)"

tool="$(printf '%s' "$input" | jq -r '.tool_name // ""' | tr -d '\r')"
[ "$tool" = "Agent" ] || exit 0
# Copilot CLI reports its `task` tool as Agent too, with the agent under `agent_type`.
agent="$(printf '%s' "$input" | jq -r '.tool_input.subagent_type // .tool_input.agent_type // ""' | tr -d '\r')"
agent="${agent##*:}"

case "$agent" in
    implement-plan-module|stabilize|red-unit|red-integration|\
    red-system|green-unit|green-integration|\
    green-system|fix-bug-module|rework-module|rework-step|rework-move|upgrade-deps-module) ;;
    *) exit 0 ;;
esac

prompt="$(printf '%s' "$input" | jq -r '.tool_input.prompt // ""' | tr -d '\r')"
description="$(printf '%s' "$input" | jq -r '.tool_input.description // ""' | tr -d '\r\n')"
cwd="$(printf '%s' "$input" | jq -r '.cwd // ""' | tr -d '\r' | tr '\134' '/')"
# A relaunch names its cause on a `Reason:` first line. It leaves the prompt before anything is derived from it.
launch_reason=""
first_line="$(printf '%s\n' "$prompt" | awk 'NF { print; exit }')"
case "$first_line" in
    "Reason: "*)
        launch_reason="${first_line#Reason: }"
        prompt="$(printf '%s\n' "$prompt" | awk '!moved && NF { moved = 1; next } { print }')" ;;
esac
launch_reason="$(printf '%s' "$launch_reason" | sed -E 's/^[[:space:]]+|[[:space:]]+$//g')"
[ -n "$prompt" ] || reason="Assignment header could not be derived: the Agent prompt is empty."

repo_root="$(cd "${cwd:-.}" 2>/dev/null && git rev-parse --show-toplevel 2>/dev/null)" || repo_root="${cwd:-.}"
repo_root="$(printf '%s' "$repo_root" | tr '\134' '/')"

work_file=""
paths="$(printf '%s' "$prompt" | tr '\134' '/' \
    | grep -Eo '(^|[^A-Za-z0-9_])docs/[0-9]+-[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*'\
'/(plan|fix|steps|rework|upgrade|bug)\.md' \
    | sed -E 's|^.*(docs/)|\1|' | awk '!seen[$0]++')"

pick_path() {
    local pattern="$1"
    printf '%s\n' "$paths" | grep -E "$pattern" | head -1
}

workflow=""
case "$agent" in
    implement-plan-module|stabilize|green-unit|\
    green-integration|green-system)
        workflow="implement-plan"; work_file="$(pick_path '/plan\.md$')" ;;
    fix-bug-module)
        workflow="fix-bug"; work_file="$(pick_path '/(shared/)?fix\.md$')" ;;
    rework-module|rework-step|rework-move)
        workflow="rework"; work_file="$(pick_path '/steps\.md$')"
        [ -n "$work_file" ] || work_file="$(pick_path '/rework\.md$')" ;;
    upgrade-deps-module)
        workflow="upgrade-deps"; work_file="$(pick_path '/steps\.md$')"
        [ -n "$work_file" ] || work_file="$(pick_path '/upgrade\.md$')" ;;
    red-unit|red-integration|red-system)
        if work_file="$(pick_path '/plan\.md$')" && [ -n "$work_file" ]; then
            workflow="implement-plan"
        elif work_file="$(pick_path '/(shared/)?fix\.md$')" && [ -n "$work_file" ]; then
            workflow="fix-bug"
        elif work_file="$(pick_path '/steps\.md$')"
            [ -n "$work_file" ] || work_file="$(pick_path '/(rework|upgrade)\.md$')"
            [ -n "$work_file" ]; then
            # A steps file's workflow is the main file its task directory holds, not a word in the prompt.
            task_dir="$(printf '%s' "$work_file" | cut -d/ -f1-2)"
            if [ -f "$repo_root/$task_dir/upgrade.md" ]; then workflow="upgrade-deps"
            else workflow="rework"; fi
        else
            workflow="small-change"; work_file="none"
        fi ;;
esac

reason="${reason:-}"
if [ "$work_file" != "none" ]; then
    [ -n "$work_file" ] || reason="Assignment header could not be derived: name the work file in the Agent prompt."
    if [ -z "$reason" ]; then
        case "$work_file" in
            docs/*) ;;
            *) reason="Assignment header could not be derived: the work file must be under docs/." ;;
        esac
    fi
    if [ -z "$reason" ] && [ ! -f "$repo_root/$work_file" ]; then
        reason="Assignment header could not be derived: $work_file does not exist."
    fi
fi

prefix=""
case "$agent" in
    stabilize) prefix="ST" ;;
    red-unit) prefix="RU" ;;
    red-integration) prefix="RI" ;;
    red-system) prefix="RS" ;;
    green-unit) prefix="GU" ;;
    green-integration) prefix="GI" ;;
    green-system) prefix="GS" ;;
    rework-step|rework-move) prefix="WK" ;;
esac
# A red agent writing a rework copy's cover is assigned the copy steps on its `Steps:` line, and nothing else:
# a reproduction brief in a rework names steps in prose without covering them.
steps_only=""
case "$agent" in red-*) [ "$workflow" = "rework" ] && prefix="WK" && steps_only=1 ;; esac

items=""
if [ "$work_file" != "none" ] && [ -f "$repo_root/$work_file" ]; then
    if [ -n "$prefix" ]; then
        # A `Steps:` line wins: the rest of the prompt may name other items. Without one, pasted item lines win,
        # even indented or backticked: their `after:` names other items. Without those, any ID in prose counts.
        # The line may be bulleted, bold either side of the colon, or lowercase. A range lists every ID in it.
        items="$(printf '%s\n' "$prompt" \
            | sed -n -E 's/^[[:space:]>]*([-*][[:space:]]+)?(\*\*)?[Ss][Tt][Ee][Pp][Ss](:\*\*|\*\*:|:)(.*)$/\4/p' \
            | head -1 | awk -v p="$prefix" '{
                gsub(/–/, "-"); gsub(/[ \t]*-[ \t]*/, "-")
                n = split($0, t, /[^A-Za-z0-9-]+/)
                for (i = 1; i <= n; i++) {
                    if (t[i] ~ ("^" p "[0-9][0-9]+-" p "[0-9][0-9]+$")) {
                        split(t[i], r, "-"); a = substr(r[1], length(p) + 1); b = substr(r[2], length(p) + 1)
                        for (k = a + 0; k <= b + 0; k++) printf "%s%0" length(a) "d\n", p, k
                    } else if (t[i] ~ ("^" p "[0-9][0-9]+$")) print t[i]
                }
            }')"
        [ -n "$items" ] || [ -n "$steps_only" ] || items="$(printf '%s\n' "$prompt" \
            | sed -n -E "s/^[[:space:]>\`]*- \[[ x]\] (${prefix}[0-9]+)([^0-9].*)?$/\1/p")"
        [ -n "$items" ] || [ -n "$steps_only" ] || items="$(printf '%s\n' "$prompt" | grep -Eow "${prefix}[0-9]{2,}")"
        items="$(printf '%s\n' "$items" | awk 'NF && !seen[$0]++' | tr '\n' ' ' | sed 's/ $//')"
    else
        items="$(grep -Ev 'abandoned —|kept back —' "$repo_root/$work_file" \
            | sed -n -E 's/^- \[ \] ([A-Z]+[0-9]+) .*/\1/p' \
            | tr '\n' ' ' | sed 's/ $//')"
    fi
fi

if [ -z "$reason" ] && [ -z "$items" ]; then
    case "$agent" in
        red-unit|red-integration|red-system)
            if [ "$workflow" = "implement-plan" ]; then
                reason="Assignment header could not be derived: no assigned item IDs match $agent."
            else
                items="none"
            fi ;;
        *)
            reason="Assignment header could not be derived: no assigned item IDs match $agent." ;;
    esac
fi

if [ -z "$reason" ] && [ "$items" != "none" ] && [ -f "$repo_root/$work_file" ]; then
    for id in $items; do
        if ! grep -Eq "^- \[[ x]\] ${id} ([·—]|$)" "$repo_root/$work_file"; then
            reason="Assignment header could not be derived: $id is not an item in $work_file."
            break
        fi
    done
fi

if [ -n "$reason" ]; then
    jq -nc --arg reason "$reason" '
        {hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "deny",
                              permissionDecisionReason: $reason}}'
    exit 0
fi

[ -n "$description" ] || description="$agent assignment"
header="Workflow: $workflow
Work file: $work_file
Assigned items: $items
Assignment basis: $description"
if [ -n "$launch_reason" ]; then
    header="$header
Reason: $launch_reason"
fi
normalized="$header

$prompt"

printf '%s' "$input" | jq -c --arg prompt "$normalized" '
    {hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "allow",
        updatedInput: (.tool_input + {prompt: $prompt})
    }}'
