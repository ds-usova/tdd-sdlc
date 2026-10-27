#!/usr/bin/env bash
# PreToolUse hook on Bash: allows a call to one of this plugin's format scripts without a prompt, when
# the user turned on `allowScripts` in /config, or, on Copilot CLI, which has no plugin options, in the
# user's own tdd-sdlc.json. Off, it is silent and the call prompts as before. It allows only a single
# command - optional `bash` or the git alias the Copilot host file names, the absolute script path quoted
# or not, plain arguments inside the project, run from inside the project - whose script resolves to this
# plugin's own scripts/<name>/<name>.sh. `design.sh approve`, `cost.sh refresh-pricing` and a `wontfix` closing
# a finding are never allowed. Anything else is left to the user's own rules. A consumer without jq
# gets a hook that is silent, never one that fails.
set -u
# Every pattern below is matched byte by byte.
export LC_ALL=C

command -v jq >/dev/null 2>&1 || exit 0

input="$(cat)"
command_text="$(printf '%s' "$input" | jq -r '.tool_input.command // empty')"
cwd="$(printf '%s' "$input" | jq -r '.cwd // empty')"
[ -n "$command_text" ] || exit 0

# A directory resolved, in one spelling: on Windows `c:/x` in lower case, whether it was reached as C:/X, /c/x
# or a mount such as /tmp.
resolved() {
    (cd "$1" 2>/dev/null && cd "$(pwd -P)" \
        && if w="$(pwd -W 2>/dev/null)"; then printf '%s\n' "$w" | tr 'A-Z' 'a-z'; else pwd; fi)
}

# The command runs where the Bash tool stands, which a `cd` may have moved out of the project.
[ -n "$cwd" ] && [ -n "${CLAUDE_PROJECT_DIR:-}" ] || exit 0
project="$(resolved "$CLAUDE_PROJECT_DIR")" || exit 0
here="$(resolved "$cwd")" || exit 0
case "$here/" in
    "$project"/*) ;;
    *) exit 0 ;;
esac

# The option decides wherever the host has one. Copilot CLI has none, so the user's own file stands in,
# outside every project.
case "${CLAUDE_PLUGIN_OPTION_ALLOWSCRIPTS:-}" in
    true) ;;
    "")
        [ -n "${COPILOT_CLI:-}" ] \
            && jq -e '.allowScripts == true' "${COPILOT_HOME:-$HOME/.copilot}/tdd-sdlc.json" >/dev/null 2>&1 \
            || exit 0
        ;;
    *) exit 0 ;;
esac

# One command only: a trailing `2>&1` is the one shell construct let through. Glob characters are
# refused too, since an older bash expands `.?` to `..`.
command_text="${command_text% 2>&1}"
case "$command_text" in
    *[\;\&\|\<\>\$\`\(\)\{\}\\\*\?\[\]]* | *$'\n'* | *$'\r'*) exit 0 ;;
esac
# PowerShell takes typographic quotes for quotes and Unicode spaces for spaces, so either would hide a
# word from the checks below.
case "$command_text" in
    *$'\xe2\x80\x98'* | *$'\xe2\x80\x99'* | *$'\xe2\x80\x9a'* | *$'\xe2\x80\x9b'*) exit 0 ;;
    *$'\xe2\x80\x9c'* | *$'\xe2\x80\x9d'* | *$'\xe2\x80\x9e'*) exit 0 ;;
    *$'\xc2\xa0'* | *$'\xc2\x85'* | *$'\xe1\x9a\x80'* | *$'\xe3\x80\x80'* | *$'\xe2\x81\x9f'*) exit 0 ;;
    *$'\xe2\x80'[$'\x80'-$'\x8a']* | *$'\xe2\x80\xa8'* | *$'\xe2\x80\xa9'* | *$'\xe2\x80\xaf'*) exit 0 ;;
esac

# On Windows the Copilot host file runs a script through git, whose own bash can open a Windows path.
# Git runs it from the repository's top level, so that must be inside the project too.
rest="${command_text#"git -c alias.run-script='!bash' run-script "}"
if [ "$rest" != "$command_text" ]; then
    top="$(cd "$here" && git rev-parse --show-toplevel 2>/dev/null)" || exit 0
    top="$(resolved "$top")" || exit 0
    case "$top/" in
        "$project"/*) ;;
        *) exit 0 ;;
    esac
else
    rest="${command_text#bash }"
fi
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
# The path itself, not only the directory it resolves to: no `..`, and plain characters or text outside ASCII.
case "$path" in
    *..*) exit 0 ;;
esac
case "$(printf '%s' "$path" | tr -d '\200-\377')" in
    *[!A-Za-z0-9._/:\ -]*) exit 0 ;;
esac

# A human gate and a network call stay with the user, and so does any argument that reaches outside the
# project: an absolute path, a home path, a `..` or zsh's `=cmd`. An argument is plain ASCII letters,
# digits and `._/:=,+-`, or text outside ASCII: no shell, PowerShell (`@`, `#`) or cmd syntax.
case "$(printf '%s' "$args" | tr -d '"'"'" | tr -d '\200-\377')" in
    *[!A-Za-z0-9._/:=,+\ -]*) exit 0 ;;
esac
# Windows PowerShell splits an unquoted word at a comma, so a comma is plain only inside quotes.
case "$(printf '%s' "$args" | sed -e 's/"[^"]*"//g' -e "s/'[^']*'//g")" in
    *,*) exit 0 ;;
esac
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
root="$(resolved "$(dirname "${BASH_SOURCE[0]}")/../..")" || exit 0
script_dir="$(resolved "$(dirname -- "$path")")" || exit 0
[ "$script_dir" = "$root/scripts/$name" ] || exit 0
[ -f "$path" ] || exit 0

jq -nc --arg reason "tdd-sdlc: $name.sh, allowed by the plugin's allowScripts setting" '{hookSpecificOutput: {
    hookEventName: "PreToolUse", permissionDecision: "allow", permissionDecisionReason: $reason}}'
