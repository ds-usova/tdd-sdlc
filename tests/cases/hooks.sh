#!/usr/bin/env bash
# The two PreToolUse hooks that refuse a command: a commit message naming a framework id, and an
# archive of a task whose stabilization stubs still carry their marker. Each is fed the JSON the
# harness sends and either prints a deny decision or prints nothing.
. "$(dirname "${BASH_SOURCE[0]}")/../lib.sh"

COMMIT="$R/scripts/hooks/deny-plan-step-in-commit-message.sh"
ARCHIVE="$R/scripts/hooks/deny-archive-with-stubs.sh"
ASSIGN="$R/scripts/hooks/validate-agent-assignment.sh"
P="$(fixture hooks/good proj)"; repo "$P"

# hook SCRIPT COMMAND -> prints "deny: <reason>" or "allow"
hook() {
  local out
  out="$(printf '{"tool_input":{"command":%s},"cwd":%s}' "$(printf '%s' "$2" | jq -Rs .)" \
    "$(printf '%s' "$P" | jq -Rs .)" | bash "$1")"
  if [ -z "$out" ]; then echo allow
  else echo "deny: $(printf '%s' "$out" | jq -r '.hookSpecificOutput.permissionDecisionReason')"; fi
}

agent_hook() {
  local type="$1" description="$2" prompt="$3"
  printf '{"tool_name":"Agent","tool_input":{"subagent_type":%s,"description":%s,"prompt":%s},"cwd":%s}' \
    "$(printf '%s' "$type" | jq -Rs .)" "$(printf '%s' "$description" | jq -Rs .)" \
    "$(printf '%s' "$prompt" | jq -Rs .)" "$(printf '%s' "$P" | jq -Rs .)" | bash "$ASSIGN"
}

# --- the assignment hook
out="$(agent_hook stabilize 'widget stabilization' \
  $'Apply docs/4-widget/mod/plan.md.\n- [ ] ST01 — stabilize')"
check "a framework assignment is allowed" allow "$(printf '%s' "$out" | jq -r \
  '.hookSpecificOutput.permissionDecision')"
header="$(printf '%s' "$out" | jq -r '.hookSpecificOutput.updatedInput.prompt' | head -4)"
check_match "the hook prepends the workflow" '^Workflow: implement-plan$' "$header"
check_match "the hook prepends the work file" '^Work file: docs/4-widget/mod/plan.md$' "$header"
check_match "the hook records the assigned item" '^Assigned items: ST01$' "$header"
check_match "the Agent description becomes the basis" '^Assignment basis: widget stabilization$' "$header"
check_no_match "a first launch has no reason line" '^Reason:' "$(printf '%s' "$out" | jq -r \
  '.hookSpecificOutput.updatedInput.prompt')"

out="$(printf '{"tool_name":"Agent","tool_input":{"agent_type":"tdd-sdlc:stabilize","description":%s,"prompt":%s,"mode":"sync"},"cwd":%s}' \
  "$(printf '%s' 'widget stabilization' | jq -Rs .)" \
  "$(printf '%s' $'Apply docs/4-widget/mod/plan.md.\n- [ ] ST01 — stabilize' | jq -Rs .)" \
  "$(printf '%s' "$P" | jq -Rs .)" | bash "$ASSIGN")"
check_match "Copilot's agent_type is checked like subagent_type" '^Assigned items: ST01$' \
  "$(printf '%s' "$out" | jq -r '.hookSpecificOutput.updatedInput.prompt' | head -4)"
check "Copilot's own fields pass through" sync "$(printf '%s' "$out" | jq -r '.hookSpecificOutput.updatedInput.mode')"

out="$(agent_hook stabilize 'widget stabilization' \
  $'Reason: ST02 left the stub throwing the wrong error. See RL3.\nApply docs/4-widget/mod/plan.md.\n- [ ] ST01 — stabilize')"
relaunch="$(printf '%s' "$out" | jq -r '.hookSpecificOutput.updatedInput.prompt')"
check "a relaunch's reason is the header's fifth line" \
  'Reason: ST02 left the stub throwing the wrong error. See RL3.' "$(printf '%s\n' "$relaunch" | sed -n 5p)"
check "the reason line leaves the body" 1 "$(printf '%s\n' "$relaunch" | grep -c '^Reason:')"
check "an item the reason names is not assigned" 'Assigned items: ST01' "$(printf '%s\n' "$relaunch" | sed -n 3p)"

out="$(agent_hook stabilize 'widget stabilization' \
  $'Apply docs/4-widget/mod/plan.md.\nReason: quoted from a log\n- [ ] ST01 — stabilize')"
check "a reason line after the first stays out of the header" "" "$(printf '%s' "$out" | jq -r \
  '.hookSpecificOutput.updatedInput.prompt' | sed -n 5p)"

out="$(agent_hook implement-plan-module 'whole plan' 'Run without naming a work file.')"
check "a missing work file is denied" deny "$(printf '%s' "$out" | jq -r \
  '.hookSpecificOutput.permissionDecision')"
check_match "the denial tells the model what is missing" 'name the work file' "$(printf '%s' "$out" | jq -r \
  '.hookSpecificOutput.permissionDecisionReason')"

out="$(agent_hook red-unit 'one test' 'Write docs/4-widget/mod/plan.md without an RU item.')"
check "a plan step without a matching id is denied" deny "$(printf '%s' "$out" | jq -r \
  '.hookSpecificOutput.permissionDecision')"

out="$(agent_hook stabilize 'widget stabilization' \
  'Apply docs/4-widget/mod/plan.md. Your item: ST01, read it with `plan.sh show ST01`.')"
header="$(printf '%s' "$out" | jq -r '.hookSpecificOutput.updatedInput.prompt' | head -4)"
check_match "an id named in prose is assigned" '^Assigned items: ST01$' "$header"

out="$(agent_hook stabilize 'widget stabilization' \
  'Apply docs/4-widget/mod/plan.md. Step context: `- [ ] ST01 — stabilize`')"
header="$(printf '%s' "$out" | jq -r '.hookSpecificOutput.updatedInput.prompt' | head -4)"
check_match "a backticked item line is assigned" '^Assigned items: ST01$' "$header"

out="$(agent_hook stabilize 'widget stabilization' \
  $'Apply docs/4-widget/mod/plan.md.\n- [ ] ST01 — stabilize · after: ST02')"
header="$(printf '%s' "$out" | jq -r '.hookSpecificOutput.updatedInput.prompt' | head -4)"
check_match "an item's after: is not assigned" '^Assigned items: ST01$' "$header"

out="$(agent_hook stabilize 'widget stabilization' 'Apply docs/4-widget/mod/plan.md. Your items: ST01 ST99.')"
check_match "an id the plan lacks is denied" 'ST99 is not an item' "$(printf '%s' "$out" | jq -r \
  '.hookSpecificOutput.permissionDecisionReason')"

out="$(agent_hook red-unit 'reproduction brief' 'Write one focused regression test.')"
small_header="$(printf '%s' "$out" | jq -r '.hookSpecificOutput.updatedInput.prompt' | head -4)"
check_match "an unplanned reproduction records no work file" '^Work file: none$' "$small_header"
check_match "an unplanned reproduction records no items" '^Assigned items: none$' "$small_header"

out="$(agent_hook grill-design 'review' 'Review this design.')"
check "an agent without implementation items is ignored" "" "$out"

mkdir -p "$P/docs/5-fix" "$P/docs/6-upgrade/module-a" "$P/docs/7-rework/module-a"
cp "$TESTS_DIR/fixtures/fix/good/docs/3-double-charge/fix.md" "$P/docs/5-fix/fix.md"
cp "$TESTS_DIR/fixtures/upgrade/good/docs/3-bump-libs/module-a/steps.md" \
  "$P/docs/6-upgrade/module-a/steps.md"
cp "$TESTS_DIR/fixtures/rework/good/docs/3-widget/mod/steps.md" \
  "$P/docs/7-rework/module-a/steps.md"
out="$(agent_hook fix-bug-module 'whole work file' 'Apply docs/5-fix/fix.md.')"
fix_header="$(printf '%s' "$out" | jq -r '.hookSpecificOutput.updatedInput.prompt' | head -4)"
check_match "a bug fix records its workflow" '^Workflow: fix-bug$' "$fix_header"
check_match "a bug fix records every open item" '^Assigned items: FS01 FR01 FG01$' "$fix_header"
out="$(agent_hook upgrade-deps-module 'whole work file' \
  'Apply docs/6-upgrade/module-a/steps.md for docs/6-upgrade/upgrade.md.')"
upgrade_header="$(printf '%s' "$out" | jq -r '.hookSpecificOutput.updatedInput.prompt' | head -4)"
check_match "an upgrade steps file records its workflow" '^Workflow: upgrade-deps$' "$upgrade_header"
check_match "an upgrade records every open item" '^Assigned items: UP05$' "$upgrade_header"
out="$(agent_hook rework-module 'whole work file' \
  'Apply docs/7-rework/module-a/steps.md for docs/7-rework/rework.md.')"
rework_header="$(printf '%s' "$out" | jq -r '.hookSpecificOutput.updatedInput.prompt' | head -4)"
check_match "a rework steps file records its workflow" '^Workflow: rework$' "$rework_header"
check_match "a rework omits abandoned items" '^Assigned items: WK01 WK03$' "$rework_header"
out="$(agent_hook rework-step 'one step' "Apply this step of docs/7-rework/module-a/steps.md:
- [ ] WK03 · pin · enforce the layering rule
  - needs: WK02")"
step_header="$(printf '%s' "$out" | jq -r '.hookSpecificOutput.updatedInput.prompt' | head -4)"
check_match "a rework step records its workflow" '^Workflow: rework$' "$step_header"
check_match "a rework step records only its pasted step" '^Assigned items: WK03$' "$step_header"
out="$(agent_hook red-unit 'cover of one copy' "Steps: WK01
Write the covers in docs/7-rework/module-a/steps.md.")"
cover_header="$(printf '%s' "$out" | jq -r '.hookSpecificOutput.updatedInput.prompt' | head -4)"
out="$(agent_hook rework-move 'one copy' "Apply this step of docs/7-rework/module-a/steps.md:
- [ ] WK01 · copy · copy the parser into Parser")"
move_header="$(printf '%s' "$out" | jq -r '.hookSpecificOutput.updatedInput.prompt' | head -4)"
check_match "a rework copy records only its pasted step" '^Assigned items: WK01$' "$move_header"
check_match "a rework cover records its workflow" '^Workflow: rework$' "$cover_header"
check_match "a rework cover records the step it covers" '^Assigned items: WK01$' "$cover_header"
out="$(agent_hook red-unit 'cover of one copy' "For docs/7-rework/rework.md, write the cover of this step of
docs/7-rework/module-a/steps.md, whose class came from the upgrade of the parser:
Steps: WK01")"
cover_header="$(printf '%s' "$out" | jq -r '.hookSpecificOutput.updatedInput.prompt' | head -4)"
check_match "a rework cover naming rework.md first is read from its steps file" \
  '^Work file: docs/7-rework/module-a/steps.md$' "$cover_header"
check_match "and the word upgrade in its text does not make it an upgrade" '^Workflow: rework$' "$cover_header"
touch "$P/docs/6-upgrade/upgrade.md"
out="$(agent_hook red-unit 'cover of one migration' "Write the test for this step of docs/6-upgrade/module-a/steps.md:
- [ ] UP05 · bump · junit")"
cover_header="$(printf '%s' "$out" | jq -r '.hookSpecificOutput.updatedInput.prompt' | head -4)"
check_match "a red agent on an upgrade's steps file records the upgrade" '^Workflow: upgrade-deps$' "$cover_header"
rm "$P/docs/6-upgrade/upgrade.md"

out="$(agent_hook rework-step 'one step' "Steps: WK03
Apply docs/7-rework/module-a/steps.md. It waited on WK01.
- [ ] WK01 · extract · move the parser into Parser")"
check_match "a Steps line assigns only its IDs" '^Assigned items: WK03$' \
  "$(printf '%s' "$out" | jq -r '.hookSpecificOutput.updatedInput.prompt' | head -4)"
out="$(agent_hook red-unit 'covers' "Steps: WK01, WK03
Write the covers in docs/7-rework/module-a/steps.md.")"
check_match "a Steps line assigns every ID on it" '^Assigned items: WK01 WK03$' \
  "$(printf '%s' "$out" | jq -r '.hookSpecificOutput.updatedInput.prompt' | head -4)"

out="$(agent_hook red-unit 'reproduction brief' "Reproduce the case docs/7-rework/module-a/steps.md noticed on WK03.")"
check_match "a rework reproduction brief is assigned no step" '^Assigned items: none$'   "$(printf '%s' "$out" | jq -r '.hookSpecificOutput.updatedInput.prompt' | head -4)"
out="$(agent_hook rework-step 'one step' "**Steps:** WK03
Apply docs/7-rework/module-a/steps.md. It waited on WK01.")"
check_match "a bold Steps line is read too" '^Assigned items: WK03$'   "$(printf '%s' "$out" | jq -r '.hookSpecificOutput.updatedInput.prompt' | head -4)"
for line in '- Steps: WK03' '**Steps**: WK03' 'steps: WK03'; do
  out="$(agent_hook red-unit 'cover' "$line
Write the covers in docs/7-rework/module-a/steps.md. It waited on WK01.")"
  check_match "a Steps line written as '$line' is read" '^Assigned items: WK03$' \
    "$(printf '%s' "$out" | jq -r '.hookSpecificOutput.updatedInput.prompt' | head -4)"
done
out="$(agent_hook rework-step 'steps' "Steps: WK01-WK03
Apply docs/7-rework/module-a/steps.md.")"
check_match "a range on the Steps line assigns every ID in it" '^Assigned items: WK01 WK02 WK03$' \
  "$(printf '%s' "$out" | jq -r '.hookSpecificOutput.updatedInput.prompt' | head -4)"
# --- the commit-message hook
# Each pair is a command and the ids the hook must name for it, separated by a pipe.
for pair in "git commit -m 'Implements ST01 and GU07'|ST01, GU07" \
            'git commit -m "closes DN03"|DN03' \
            "git commit -m'RL12 resolved'|RL12" \
            'git commit --message="see BB01"|BB01' \
            'git commit --message=FS01|FS01' \
            'git -C sub commit -m "UP01"|UP01' \
            'git add -A && git commit -m "after WK02"|WK02' \
            "git commit -am 'RQ01 met'|RQ01" \
            'git commit -m "scripts by hand, CV01"|CV01' \
            'git commit -m "closes BC02"|BC02' \
            'git commit -m "measured PM01"|PM01' \
            'git commit -m "tuned PX01, closes BP01"|PX01, BP01'; do
  c="${pair%|*}"; ids="${pair##*|}"
  check_match "refused: $c" "^deny: .*names $ids\\. " "$(hook "$COMMIT" "$c")"
done
for c in 'git commit -m "Q3 planning, A4 paper, P1 incident, D1 done"' \
         'git commit -m "rq01 is not an id"' \
         'git commit -m "ST1 is one digit"' \
         'git commit -m "aST01b is inside a word"' \
         'git commit -m "Fix the widget" -- docs/7-add-widget/plan.md' \
         'git log --grep ST01' \
         'echo ST01 > note.txt'; do
  check "allowed: $c" allow "$(hook "$COMMIT" "$c")"
done
check_match "a message file is read" '^deny: .*names RF02\.' "$(hook "$COMMIT" 'git commit -F msg.txt')"
check_match "a --file= message file is read" '^deny: .*names RF02\.' "$(hook "$COMMIT" 'git commit --file=msg.txt')"
check_match "a heredoc body is read" '^deny: .*names AT01\.' \
  "$(hook "$COMMIT" $'git commit -F - <<EOF\nRetry\n\nsee AT01\nEOF')"
check_match "a PowerShell here-string body is read" '^deny: .*names AT01\.' \
  "$(hook "$COMMIT" $'git commit -m @\'\nRetry\n\nsee AT01\n\'@')"
check_match "a double-quoted here-string body is read" '^deny: .*names AT01\.' \
  "$(hook "$COMMIT" $'git commit -m @"\nRetry\n\nsee AT01\n"@')"
check "an email in a message is not a here-string" allow "$(hook "$COMMIT" 'git commit -m "mail me@host"')"
check_match "each id is named once" 'names DF01, DF02\.' \
  "$(hook "$COMMIT" 'git commit -m "DF01 DF02 DF01"')"
check "an empty command is ignored" allow "$(hook "$COMMIT" '')"

# --- the archive hook
(cd "$P" && bash "$R/scripts/plan/plan.sh" stub src/Widget.java --file docs/4-widget/mod/plan.md \
  --log docs/4-widget/mod/plan-log.md > /dev/null)
check_match "the fixture's log records the stub" '^- `src/Widget.java`$' "$(cat "$P/docs/4-widget/mod/plan-log.md")"
check_match "mv into docs/implemented with a marker left is refused" \
  '^deny: The task is not finished.*plan-log.md: .*Widget' "$(hook "$ARCHIVE" 'mv docs/4-widget docs/implemented/')"
check_match "git mv is refused the same way" '^deny: ' "$(hook "$ARCHIVE" 'git mv docs/4-widget docs/implemented/4-widget')"
check_match "a chained archive is refused" '^deny: ' "$(hook "$ARCHIVE" 'git add -A && mv docs/4-widget/ docs/implemented/')"
check_match "PowerShell's Move-Item is refused the same way" '^deny: ' \
  "$(hook "$ARCHIVE" 'Move-Item docs/4-widget docs/implemented/')"
check_match "named parameters, backslashes and any case are refused too" '^deny: ' \
  "$(hook "$ARCHIVE" 'move-item -Path docs\4-widget -Destination docs\implemented\')"
check_match "the mi alias is refused" '^deny: ' "$(hook "$ARCHIVE" 'mi docs/4-widget docs/implemented/')"
check "a word that merely starts with mi is not a move" allow "$(hook "$ARCHIVE" 'mkdir docs/implemented/x')"
check "a move elsewhere is not the hook's business" allow "$(hook "$ARCHIVE" 'mv docs/4-widget docs/old/')"
check "a commit is not the hook's business" allow "$(hook "$ARCHIVE" 'git commit -m "archive docs/implemented"')"
check "a directory the tree does not hold is ignored" allow "$(hook "$ARCHIVE" 'mv docs/9-none docs/implemented/')"
overlay hooks/clean "$P"
check "the archive is allowed once the marker is gone" allow "$(hook "$ARCHIVE" 'mv docs/4-widget docs/implemented/')"

# --- the allow hook: prints "allow" or nothing, so the plain hook() reading does not apply
ALLOW="$R/scripts/hooks/allow-plugin-scripts.sh"
# allow_hook OPTION COMMAND [CWD [PROJECT]] - the cwd defaults to the fixture's docs/, the project to the fixture
allow_hook() {
  printf '{"tool_input":{"command":%s},"cwd":%s}' "$(printf '%s' "$2" | jq -Rs .)" \
    "$(printf '%s' "${3:-$P/docs}" | jq -Rs .)" \
    | CLAUDE_PLUGIN_OPTION_ALLOWSCRIPTS="$1" CLAUDE_PROJECT_DIR="${4-$P}" bash "$ALLOW" \
    | jq -r '.hookSpecificOutput.permissionDecision'
}
allowed=("bash $R/scripts/plan/plan.sh validate docs/4-widget/mod/plan.md"
         "$R/scripts/design/design.sh settled docs/4-widget"
         "bash $R/scripts/findings/findings.sh add-bug docs/4-widget --summary \"a 'quoted' crash\""
         "bash $R/scripts/findings/findings.sh close docs/4-widget RX01 --status fixed"
         "bash \"$R/scripts/fix/fix.sh\" task docs/4-widget/"
         "bash '$R/scripts/rework/rework.sh' status docs/4-widget/"
         "bash $R/scripts/cost/cost.sh report 2>&1")
if command -v cygpath >/dev/null 2>&1; then
  allowed+=("bash $(cygpath -m "$R")/scripts/upgrade/upgrade.sh status docs/4-widget/")
fi
for c in "${allowed[@]}"; do
  check "allowScripts on allows: $c" allow "$(allow_hook true "$c")"
done
mkdir -p "$P/scripts/plan" && cp "$R/scripts/plan/plan.sh" "$P/scripts/plan/"
check "allowScripts off says nothing" "" "$(allow_hook false "bash $R/scripts/plan/plan.sh validate x")"
check "allowScripts unset says nothing" "" "$(allow_hook '' "bash $R/scripts/plan/plan.sh validate x")"
check "a cwd outside the project says nothing" "" "$(allow_hook true "bash $R/scripts/plan/plan.sh validate x" "$R")"
check "no project dir says nothing" "" "$(allow_hook true "bash $R/scripts/plan/plan.sh validate x" "$P" '')"
check "no jq says nothing" "" "$(printf '{"tool_input":{"command":"bash %s/scripts/plan/plan.sh validate x"}}' "$R" \
  | CLAUDE_PLUGIN_OPTION_ALLOWSCRIPTS=true PATH=/nonexistent "$BASH" "$ALLOW" 2>&1)"

# The user's own file turns it on where the host has no plugin options; a project file does nothing
GITRUN="git -c alias.run-script='!bash' run-script"
export COPILOT_HOME="$WORK/copilot-home"
mkdir -p "$COPILOT_HOME"
printf '{"allowScripts": true}\n' > "$COPILOT_HOME/tdd-sdlc.json"
check "on Claude Code the user's file alone allows nothing" "" \
  "$(allow_hook '' "bash $R/scripts/plan/plan.sh validate x")"
export COPILOT_CLI=1
check "on Copilot the user's file allows" allow \
  "$(allow_hook '' "bash $R/scripts/plan/plan.sh validate x")"
check "an option set to false beats the user's file" "" \
  "$(allow_hook false "bash $R/scripts/plan/plan.sh validate x")"
check "the user's file allows the Copilot git form" allow \
  "$(allow_hook '' "$GITRUN \"$R/scripts/plan/plan.sh\" validate docs/4-widget/mod/plan.md")"
if command -v cygpath >/dev/null 2>&1; then
  check "the git form with the project and the cwd spelled differently is allowed" allow \
    "$(allow_hook '' "$GITRUN \"$R/scripts/plan/plan.sh\" validate x" "$P/docs" "$(cygpath -m "$P")")"
fi
check "the git form still refuses a human gate" "" \
  "$(allow_hook '' "$GITRUN \"$R/scripts/design/design.sh\" approve x docs/4-widget")"
check "another git alias is left to the user" "" \
  "$(allow_hook '' "git -c alias.x='!bash' x \"$R/scripts/plan/plan.sh\" validate x")"
check "a second -c is left to the user" "" \
  "$(allow_hook '' "git -c core.pager=evil -c alias.run-script='!bash' run-script \"$R/scripts/plan/plan.sh\" x")"
check "the git form still refuses a pricing refresh" "" \
  "$(allow_hook '' "$GITRUN \"$R/scripts/cost/cost.sh\" refresh-pricing")"
# Git runs the alias from the repository's top level: a project below it is left to the user
mkdir -p "$P/docs/sub"
check "the git form from a project inside a larger repository is left to the user" "" \
  "$(allow_hook '' "$GITRUN \"$R/scripts/plan/plan.sh\" validate x" "$P/docs/sub" "$P/docs/sub")"
check "the bash form there is allowed" allow \
  "$(allow_hook '' "bash $R/scripts/plan/plan.sh validate x" "$P/docs/sub" "$P/docs/sub")"
rm -r "$P/docs/sub"
# PowerShell strips typographic quotes, splits at Unicode spaces, and reads @ and # itself
for q in $'\xe2\x80\x98' $'\xe2\x80\x99' $'\xe2\x80\x9a' $'\xe2\x80\x9b' \
         $'\xe2\x80\x9c' $'\xe2\x80\x9d' $'\xe2\x80\x9e'; do
  check "a typographic quote is left to the user: ${q}approve${q}" "" \
    "$(allow_hook '' "$GITRUN \"$R/scripts/design/design.sh\" ${q}approve${q} x docs/4-widget")"
done
for s in $'\xc2\xa0' $'\xc2\x85' $'\xe1\x9a\x80' $'\xe2\x80\x80' $'\xe2\x80\x83' $'\xe2\x80\x8a' \
         $'\xe2\x80\xa8' $'\xe2\x80\xa9' $'\xe2\x80\xaf' $'\xe2\x81\x9f' $'\xe3\x80\x80'; do
  check "a Unicode space is left to the user: $(printf '%s' "$s" | od -An -tx1 | tr -d ' ')" "" \
    "$(allow_hook '' "$GITRUN \"$R/scripts/design/design.sh\" ${s}approve x docs/4-widget")"
done
check "a Unicode space in the script path is left to the user" "" \
  "$(allow_hook '' "bash \"$R/scripts"$'\xc2\xa0'"/plan/plan.sh\" validate x")"
check "a .. in the script path is left to the user" "" \
  "$(allow_hook '' "bash $R/scripts/hooks/../plan/plan.sh validate x")"
for c in "$GITRUN \"$R/scripts/plan/plan.sh\" validate @PWD" \
         "$GITRUN \"$R/scripts/plan/plan.sh\" validate x #y" \
         "bash $R/scripts/plan/plan.sh validate x!y" \
         "bash $R/scripts/plan/plan.sh validate %TEMP%"; do
  check "a word outside the plain set is left to the user: $c" "" "$(allow_hook '' "$c")"
done
check "text outside ASCII in a quoted argument is allowed" allow "$(allow_hook '' \
  "bash $R/scripts/findings/findings.sh add-bug docs/4-widget --summary \"падает при входе\"")"
# Windows PowerShell splits an unquoted word at a comma
for c in "bash $R/scripts/design/design.sh ,approve x" \
         "$GITRUN \"$R/scripts/cost/cost.sh\" ,refresh-pricing" \
         "bash $R/scripts/findings/findings.sh close docs/4-widget RX01 --status ,wontfix," \
         "bash $R/scripts/plan/plan.sh validate x,/etc/passwd"; do
  check "an unquoted comma is left to the user: $c" "" "$(allow_hook '' "$c")"
done
check "a comma inside quotes is allowed" allow "$(allow_hook '' \
  "bash $R/scripts/findings/findings.sh add-bug docs/4-widget --summary \"slow, then fails\"")"
if command -v cygpath >/dev/null 2>&1; then
  lower() { cygpath "$1" "$2" | tr 'A-Z' 'a-z'; }
  check "a cwd and a script path in another case are allowed" allow \
    "$(allow_hook '' "bash \"$(lower -m "$R")/scripts/plan/plan.sh\" validate x" "$(lower -w "$P/docs")")"
fi
# Copilot's own payload: the shell tool reported as Bash, its extra fields, a Windows cwd
cwd="$P"; command -v cygpath >/dev/null 2>&1 && cwd="$(cygpath -w "$P")"
check "Copilot's payload is allowed" allow "$(printf '{"hook_event_name":"PreToolUse","cwd":%s,"tool_name":"Bash",
  "tool_input":{"command":%s,"description":"Run plan","mode":"sync","initial_wait":600}}' \
  "$(printf '%s' "$cwd" | jq -Rs .)" "$(printf '%s' "$GITRUN \"$R/scripts/plan/plan.sh\" status" | jq -Rs .)" \
  | CLAUDE_PROJECT_DIR="$cwd" bash "$ALLOW" | jq -r '.hookSpecificOutput.permissionDecision')"
printf '{"allowScripts": true}\n' > "$P/.tdd-sdlc.json"
printf '{"allowScripts": false}\n' > "$COPILOT_HOME/tdd-sdlc.json"
check "a user's file set to false says nothing, whatever the project holds" "" \
  "$(allow_hook '' "bash $R/scripts/plan/plan.sh validate x")"
rm "$P/.tdd-sdlc.json"
printf 'allowScripts: true\n' > "$COPILOT_HOME/tdd-sdlc.json"
check "a malformed user's file says nothing" "" "$(allow_hook '' "bash $R/scripts/plan/plan.sh validate x")"
rm -r "$COPILOT_HOME"
check "no user's file says nothing" "" "$(allow_hook '' "bash $R/scripts/plan/plan.sh validate x")"
unset COPILOT_CLI COPILOT_HOME
for c in "bash $R/scripts/plan/plan.sh validate x; rm -rf docs" \
         "bash $R/scripts/plan/plan.sh validate x && git push" \
         "bash $R/scripts/plan/plan.sh validate \$(whoami)" \
         "bash $R/scripts/plan/plan.sh validate x | tee y" \
         "bash $R/scripts/hooks/record-agent-cost.sh" \
         "bash $R/scripts/plan/../design/plan.sh x" \
         "bash $P/scripts/plan/plan.sh validate x" \
         "bash $R/scripts/plan/plan.shx validate" \
         "bash scripts/plan/plan.sh validate x" \
         "bash $R/scripts/design/design.sh approve \"ds-usova\" docs/4-widget" \
         "bash $R/scripts/cost/cost.sh refresh-pricing" \
         "bash $R/scripts/findings/findings.sh init /c/Users/x/evil.md --title x" \
         "bash $R/scripts/findings/findings.sh init C:/Users/x/evil.md" \
         "bash $R/scripts/findings/findings.sh init ~/evil.md" \
         "bash $R/scripts/findings/findings.sh init docs/../../evil.md" \
         "bash $R/scripts/plan/plan.sh stubs --file=/etc/plan.md" \
         "bash $R/scripts/plan/plan.sh validate \`whoami\`" \
         "bash $R/scripts/plan/plan.sh validate x > out.md" \
         "bash $R/scripts/plan/plan.sh validate < in.md" \
         "bash $R/scripts/plan/plan.sh validate {a,b}" \
         "bash $R/scripts/plan/plan.sh validate x\\ y" \
         $'bash '"$R"$'/scripts/plan/plan.sh validate x\nrm -rf docs' \
         $'bash '"$R"$'/scripts/plan/plan.sh validate x\r' \
         $'bash '"$R"$'/scripts/plan/plan.sh\tvalidate x' \
         "bash -c '$R/scripts/plan/plan.sh validate x'" \
         "bash --rcfile x $R/scripts/plan/plan.sh validate x" \
         "X=1 bash $R/scripts/plan/plan.sh validate x" \
         "BASH_ENV=evil.sh bash $R/scripts/plan/plan.sh validate x" \
         "bash \"$R/scripts/plan/plan.sh\"x validate" \
         "bash \"$R/scripts/plan/plan.sh validate x" \
         "bash $R/scripts/plan/plan.sh validate x 2>&1 " \
         "bash $R/scripts/plan/plan validate x" \
         "bash $R/scripts/plan/plan.sh tick RU01 --file .?/other/plan.md" \
         "bash $R/scripts/plan/plan.sh tick RU01 --file [.][.]/x.md" \
         "bash $R/scripts/plan/plan.sh validate docs/*" \
         "bash $R/scripts/design/design.sh appr?ve x docs/4-widget" \
         "bash $R/scripts/plan/plan.sh validate =bash" \
         "bash $R/scripts/plan/plan.sh stubs --file=~/plan.md" \
         "bash $R/scripts/plan/plan.sh stubs --file=C:/plan.md" \
         "bash $R/scripts/findings/findings.sh close docs/4-widget RX01 --status wontfix" \
         "bash $R/scripts/findings/findings.sh close docs/4-widget RX01 --status=wontfix"; do
  check "allowScripts on leaves to the user: $c" "" "$(allow_hook true "$c")"
done

finish
