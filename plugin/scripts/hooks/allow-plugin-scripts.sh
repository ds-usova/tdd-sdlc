#!/usr/bin/env bash
# PreToolUse hook on Bash: allows a call to one of this plugin's format scripts without a prompt, when
# the user turned on `allowScripts` in /config, or the project's .tdd-sdlc.json sets "allowScripts": true.
# Off, it is silent and the call prompts as before. It allows only a single command - optional `bash` or
# the git alias the Copilot host file names, the absolute script path quoted or not, plain arguments
# inside the project, run from inside the project - whose script resolves to this plugin's
# own scripts/<name>/<name>.sh. `design.sh approve`, `cost.sh refresh-pricing` and a `wontfix` closing
# a finding are never allowed. Anything else is left to the user's own rules. A consumer without jq
# gets a hook that is silent, never one that fails.
set -u

command -v jq >/dev/null 2>&1 || exit 0

input="$(cat)"
command_text="$(printf '%s' "$input" | jq -r '.tool_input.command // empty')"
cwd="$(printf '%s' "$input" | jq -r '.cwd // empty')"
[ -n "$command_text" ] || exit 0

# The command runs where the Bash tool stands, which a `cd` may have moved out of the project.
[ -n "$cwd" ] && [ -n "${CLAUDE_PROJECT_DIR:-}" ] || exit 0
project="$(cd "$CLAUDE_PROJECT_DIR" 2>/dev/null && pwd -P)" || exit 0
here="$(cd "$cwd" 2>/dev/null && pwd -P)" || exit 0
case "$here/" in
    "$project"/*) ;;
    *) exit 0 ;;
esac

# Copilot has no plugin options, so a project file stands in for /config.
[ "${CLAUDE_PLUGIN_OPTION_ALLOWSCRIPTS:-}" = "true" ] \
    || jq -e '.allowScripts == true' "$project/.tdd-sdlc.json" >/dev/null 2>&1 || exit 0

# One command only: a trailing `2>&1` is the one shell construct let through. Glob characters are
# refused too, since an older bash expands `.?` to `..`.
command_text="${command_text% 2>&1}"
case "$command_text" in
    *[\;\&\|\<\>\$\`\(\)\{\}\\\*\?\[\]]* | *$'\n'* | *$'\r'*) exit 0 ;;
esac

# On Windows the Copilot host file runs a script through git, whose own bash can open a Windows path.
rest="${command_text#"git -c alias.run-script='!bash' run-script "}"
[ "$rest" != "$command_text" ] || rest="${command_text#bash }"
case "$rest" in
    \"*) path="${rest#\"}"; path="${path%%\"*}"; args="${rest#\""$path"\"}" ;;
    \'*) path="${rest#\'}"; path="${path%%\'*}"; args="${rest#\'"$path"\'}" ;;
    *)   path="${rest%% *}"; args="${rest#"$path"}" ;;
esac
[ -z "$args" ] || [ "${args# }" != "$args" ] || exit 0

name="$(basename -- "$path" .sh)"
case "$name" in
    plan | design | rework | fix | upgrade | findings | cost) ;;
    *) exit 0 ;;
esac
[ "$(basename -- "$path")" = "$name.sh" ] || exit 0
case "$path" in
    /* | [A-Za-z]:/*) ;;
    *) exit 0 ;;
esac

# A human gate and a network call stay with the user, and so does any argument that reaches outside the
# project: an absolute path, a home path, a `..` or zsh's `=cmd`.
read -r -a words <<< "$(printf '%s' "$args" | tr -d '"'"'")"
case "$name ${words[0]:-}" in
    "design approve" | "cost refresh-pricing") exit 0 ;;
esac
for word in ${words[@]+"${words[@]}"}; do
    case "$word" in
        *..* | /* | \~* | =* | [A-Za-z]:* | *=/* | *=~* | *=[A-Za-z]:*) exit 0 ;;
    esac
    case "$name $word" in
        "findings wontfix" | "findings "*=wontfix) exit 0 ;;
    esac
done

# The script's directory must be this plugin's own: both resolved, so C:/x and /c/x compare equal.
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
script_dir="$(cd "$(dirname -- "$path")" 2>/dev/null && pwd -P)" || exit 0
[ "$script_dir" = "$root/scripts/$name" ] || exit 0
[ -f "$script_dir/$name.sh" ] || exit 0

jq -nc --arg reason "tdd-sdlc: $name.sh, allowed by the plugin's allowScripts setting" '{hookSpecificOutput: {
    hookEventName: "PreToolUse", permissionDecision: "allow", permissionDecisionReason: $reason}}'
