#!/usr/bin/env bash
# rework.sh and rework-parse.awk: every subcommand on a two-file rework (rework.md above mod/steps.md), the
# happy path first and then each failure validate guards. Fixtures live under tests/fixtures/rework/.
. "$(dirname "${BASH_SOURCE[0]}")/../lib.sh"

PROJ="$(fixture rework/good repo)"
repo "$PROJ"
DIR="$PROJ/docs/3-widget"
SF="docs/3-widget/mod/steps.md"
STEPS="$DIR/mod/steps.md"
LOG="$DIR/mod/steps-log.md"

# Runs the script from inside a fixture repo, where the rework is located from git's root.
rw() { (cd "$PROJ" && bash "$R/scripts/rework/rework.sh" "$@"); }
# In-place edits that run on GNU and BSD sed alike: the file is the last argument.
sedi() { local f="${*: -1}"; sed "${@:1:$#-1}" "$f" > "$f.tmp" && mv "$f.tmp" "$f"; }
# Replaces the first line equal to $2 with $3; with a fourth argument, keeps it and adds $3 after it.
first_line() {
  awk -v old="$2" -v new="$3" -v keep="${4:-}" \
    '!done && $0 == old { if (keep != "") print; print new; done = 1; next } { print }' "$1" > "$1.tmp" \
    && mv "$1.tmp" "$1"
}

# --- validate and status on a sound rework ---------------------------------------------------------
check_ok "validate of the rework directory passes" rw validate docs/3-widget
out="$(rw validate docs/3-widget 2>&1)"
check_match "validate counts the module's steps" 'steps\.md: 4 steps, 0 run-log entries, no problems' "$out"
check_match "validate counts rework.md's zero steps as no fault" 'rework\.md: 0 steps, 0 run-log entries, no problems' "$out"

out="$(rw status "$SF" 2>&1)"
check_match "status counts the ticked step" '^  1/4$' "$out"
check_match "status lists the open ids" '^  open: WK01 WK03$' "$out"
check_match "status lists the abandoned id apart" '^  abandoned: WK04$' "$out"
check_fails "status of the stepless rework.md fails" rw status
check_match "status names the stepless file" 'defines no steps' "$(rw status 2>&1)"

# --- show ------------------------------------------------------------------------------------------
expected='- [ ] WK03 · pin · enforce the layering rule
  - test-files:
    - `test/ArchTest.java`
  - needs: WK02
  - proves: removing the rule fails ArchTest'
check "show prints the step's header and its block" "$expected" "$(rw show WK03 --file "$SF")"
check "show separates several ids with a blank line" \
  "$(rw show WK04 "$SF")"$'\n\n'"$(rw show WK03 "$SF")" "$(rw show WK04 WK03 "$SF")"
check_fails "show of an unknown id fails" rw show WK99 "$SF"

# --- tick ------------------------------------------------------------------------------------------
check_fails "tick with an unknown id in the batch fails" rw tick WK01 WK99 "$SF"
check_match "the batch with the unknown id ticked nothing" '^- \[ \] WK01' "$(cat "$STEPS")"
check "tick reports what it ticked" "ticked: WK01" "$(rw tick WK01 "$SF")"
check_match "tick marks the box in the file" '^- \[x\] WK01' "$(cat "$STEPS")"
check "tick of a ticked step names it" "already ticked: WK02" "$(rw tick WK02 "$SF")"
check_rc "tick of a ticked step exits 0" 0 rw tick WK02 "$SF"
check_match "status counts the new tick" '^  2/4$' "$(rw status "$SF")"

# --- block -----------------------------------------------------------------------------------------
check "block records the first entry" "WK03 left open; recorded as RL01 in docs/3-widget/mod/steps-log.md" \
  "$(rw block WK03 "waiting on the db, see notes.md" "$SF")"
log="$(cat "$LOG")"
check_match "block created the Run Log heading" '^## Run Log$' "$log"
check_match "block wrote the entry" 'RL01 \(WK03\):\*\* waiting on the db, see notes\.md$' "$log"
check "block put an empty Resolved line beneath it" "  - Resolved:" "$(grep -A1 'RL01 (WK03)' "$LOG" | tail -1)"
check_match "block leaves the step open" '^- \[ \] WK03' "$(cat "$STEPS")"
rw block WK01 "second note" "$SF" > /dev/null
check "block appends the next entry below the one before" "RL01 RL02" \
  "$(grep -o 'RL0[0-9]' "$LOG" | tr '\n' ' ' | sed 's/ $//')"
check_match "validate counts the appended entries" '2 run-log entries, no problems' "$(rw validate "$SF" 2>&1)"
printf '%s\n' "" "## Caveats" "" "- **CV01:** rework.sh refused from WK01 on. Ticks by hand." >> "$LOG"
check_ok "a Caveats section in the log still validates" rw validate "$SF"
check_match "and the counts are unchanged" '2 run-log entries, no problems' "$(rw validate "$SF" 2>&1)"
check_fails "block of an unknown id fails" rw block WK99 "a note" "$SF"
check_fails "block with an unquoted note is bad usage" rw block WK03 two words

# --- usage, on the sound copy. It sits here because the variants below are broken copies, where a
# call fails whatever it is given, so a refusal there would prove nothing. ----------------------
check_rc "an unknown option exits 2" 2 rw status --flie "$SF"
check_match "and names the option" "^unknown option '--flie'" "$(rw status --flie "$SF" 2>&1)"
check_rc "an unknown command exits 2" 2 rw next "$SF"
check_match "and names the command" "^unknown command 'next'" "$(rw next "$SF" 2>&1)"

# --- what validate guards ------------------------------------------------------------------------
# Each variant is a fresh copy of good/ with the file from bad/<name>/ laid over it; pointing PROJ
# at it is what makes rw run there.
validate_bad() { rw validate "$SF" 2>&1; }

PROJ="$(variant rework no-format-line)"
check_fails "a file without a Format line fails validate" validate_bad
check_match "and is reported as pre-format 2" 'no \*\*Format:\*\* line' "$(validate_bad)"
PROJ="$(variant rework format-1)"
check_match "another format number is named" 'Format:\*\* 1, and this plugin reads format 2' "$(validate_bad)"
PROJ="$(variant rework duplicate-wk01)"
check_match "a duplicate id is reported with its first line" 'duplicate ID WK01 \(first at line 9\)' "$(validate_bad)"
PROJ="$(variant rework needs-names-nothing)"
check_match "a needs: naming no step is reported" 'WK03 names WK77, which no step defines' "$(validate_bad)"
PROJ="$(variant rework frozen-placeholder)"
check_match "a placeholder value is reported" 'WK01.s "frozen:" is empty or still a placeholder' "$(validate_bad)"
PROJ="$(variant rework files-on-tests-step)"
check_match "a line the kind does not take is reported" 'WK02 is a tests step and cannot carry "files:"' "$(validate_bad)"
PROJ="$(variant rework model-unknown)"
check_match "a model: naming no tier is reported" 'WK01.s "model:" is not one of mechanical, executing, deciding' \
  "$(validate_bad)"
PROJ="$(variant rework unanswered-oq01)"
check_match "an unanswered open question is reported" 'OQ01 has no answer' "$(validate_bad)"
PROJ="$(variant rework missing-log)"
check_match "a missing log is reported with its path" 'no rework log at docs/3-widget/mod/orphan-log.md' \
  "$(rw validate docs/3-widget/mod/orphan.md 2>&1)"

PROJ="$(variant rework unclosed-fence)"
check_fails "an unclosed fence refuses status" rw status "$SF"
check_match "and says what was not read" 'never closes' "$(rw status "$SF" 2>&1)"

# --- copy, switch and moved: a one-module rework whose Baseline commit holds the source ------------
PROJ="$WORK/split"
mkdir -p "$PROJ/src" "$PROJ/docs/4-split"
cat > "$PROJ/src/Pricing.java" <<'EOF'
class Pricing {
    Rule lookup(String key) {
        Rule rule = rules.get(key);
        if (rule == null) {
            throw new MissingRule(key);
        }
        return rule;
    }
    int total() {
        return 0;
    }
    Rule fallback() {
        return Rule.NONE;
    }
}
EOF
repo "$PROJ"
BASE="$(git -C "$PROJ" rev-parse HEAD)"
cat > "$PROJ/docs/4-split/rework.md" <<EOF
# Rework: split pricing

**Format:** 2
**Affected Modules:** \`mod\`
**Source:** the request
**Baseline:** $BASE

## Steps

- [x] WK01 · stabilize · stub PriceRules
  - files:
    - \`src/PriceRules.java\`

- [ ] WK02 · copy · copy the rule lookup and the fallback into PriceRules
  - files:
    - \`src/PriceRules.java\`
  - test-files:
    - \`test/PriceRulesTest.java\`
  - from: \`src/Pricing.java\` · 3-7
  - from: \`src/Pricing.java\` · 13-13
  - cover: \`PriceRulesTest\` · given no rule for a key, when looked up, then MissingRule is thrown
  - needs: WK01

- [ ] WK03 · switch · Pricing delegates the lookup to PriceRules
  - files:
    - \`src/Pricing.java\`
  - frozen: \`PricingTest\`
  - needs: WK02
EOF
printf '# Rework log\n' > "$PROJ/docs/4-split/rework-log.md"
SPLIT=docs/4-split/rework.md
check_ok "validate passes copy and switch steps" rw validate "$SPLIT"

cat > "$PROJ/src/PriceRules.java" <<'EOF'
class PriceRules {
    private final Map<String, Rule> rules;
    PriceRules(Map<String, Rule> rules) { this.rules = rules; }
    Rule lookup(String key) {
            Rule rule = rules.get(key);

            if (rule == null) {
                throw new MissingRule(key);
            }
            return rule;
    }
    Rule fallback() {
        return Rule.NONE;
    }
}
EOF
check_ok "moved passes a copy that re-indents and adds the fields its lines use" rw moved WK02 "$SPLIT"
out="$(rw moved WK02 "$SPLIT")"
check_match "and counts the lines of the first range" 'WK02: all 5 lines of src/Pricing.java 3-7 found in order' "$out"
check_match "and of the second" 'WK02: all 1 lines of src/Pricing.java 13-13 found in order' "$out"
sedi 's/return Rule.NONE;/return Rule.DEFAULT;/' "$PROJ/src/PriceRules.java"
check_fails "moved fails a copy whose second range was rewritten" rw moved WK02 "$SPLIT"
check_match "and names the line it lost there" 'src/Pricing.java:13: return Rule.NONE;' "$(rw moved WK02 "$SPLIT" 2>&1)"
sedi 's/return Rule.DEFAULT;/return Rule.NONE;/' "$PROJ/src/PriceRules.java"
sedi 's/throw new MissingRule(key);/throw new MissingRule("no rule: " + key);/' "$PROJ/src/PriceRules.java"
check_fails "moved fails a copy with a rewritten line" rw moved WK02 "$SPLIT"
check_match "and names the source line it lost" 'src/Pricing.java:5: throw new MissingRule\(key\);' \
  "$(rw moved WK02 "$SPLIT" 2>&1)"
check_fails "moved refuses a step that is not a copy" rw moved WK03 "$SPLIT"
cp "$PROJ/$SPLIT" "$PROJ/$SPLIT.bak"
awk '{ printf "%s\r\n", $0 }' "$PROJ/$SPLIT.bak" > "$PROJ/$SPLIT"
check_match "moved reads a steps file with CRLF line ends" 'src/Pricing.java:5: throw new MissingRule\(key\);' \
  "$(rw moved WK02 "$SPLIT" 2>&1)"
mv "$PROJ/$SPLIT.bak" "$PROJ/$SPLIT"
sedi 's/^\*\*Baseline:\*\* /**Baseline:** commit /' "$PROJ/$SPLIT"
check_match "moved takes the SHA from a Baseline written after a word" 'src/Pricing.java:5: throw' \
  "$(rw moved WK02 "$SPLIT" 2>&1)"
sedi 's/^\*\*Baseline:\*\* commit /**Baseline:** /' "$PROJ/$SPLIT"

# A module's steps file nested deeper than one directory still finds rework.md above it.
mkdir -p "$PROJ/docs/4-split/services/api"
{ printf '# Steps: api\n\n**Format:** 2\n\n'
  sed -n '/^- \[ \] WK02/,/^  - needs: WK01/p' "$PROJ/docs/4-split/rework.md"; } \
  > "$PROJ/docs/4-split/services/api/steps.md"
printf '# Steps log\n' > "$PROJ/docs/4-split/services/api/steps-log.md"
out="$(rw moved WK02 docs/4-split/services/api/steps.md 2>&1)"
check_no_match "moved finds the Baseline above a nested module" 'no rework.md above' "$out"
check_match "and checks the copy there" 'src/Pricing.java:5: throw new MissingRule\(key\);' "$out"

sedi 's/· 13-13/· 13-99/' "$PROJ/docs/4-split/rework.md"
check_match "moved reports a range past the end of the source" 'src/Pricing.java has 15 lines at the Baseline' \
  "$(rw moved WK02 "$SPLIT" 2>&1)"
sedi 's/· 13-99/· 13-12/' "$PROJ/docs/4-split/rework.md"
check_match "a reversed from: range is reported" 'WK02.s "from:" range ends before it starts' \
  "$(rw validate "$SPLIT" 2>&1)"
sedi 's/· 13-12/· 13-13/; s/  - needs: WK01/  - needs: WK01, other\/steps.md · WK04/' "$PROJ/docs/4-split/rework.md"
check_match "a needs: on a sibling module's steps file is reported" \
  'WK02.s "needs:" names other/steps.md - only shared/steps.md may be needed' "$(rw validate "$SPLIT" 2>&1)"
sedi 's/other\/steps.md · WK04/`other\/steps.md` · WK04/' "$PROJ/docs/4-split/rework.md"
check_match "and so is one written in backticks" 'names other/steps.md - only shared/steps.md may be needed' \
  "$(rw validate "$SPLIT" 2>&1)"
sedi 's/`other\/steps.md` · WK04/shared\/steps.md · WK04/' "$PROJ/docs/4-split/rework.md"
sedi 's/shared\/steps.md · WK04/WK01 once the README.md example is fixed/' "$PROJ/docs/4-split/rework.md"
check_no_match "a needs: merely mentioning a file is not" 'only shared/steps.md may be needed' \
  "$(rw validate "$SPLIT" 2>&1)"
sedi 's/WK01 once the README.md example is fixed/shared\/steps.md · WK04/' "$PROJ/docs/4-split/rework.md"
check_no_match "a needs: on shared/steps.md is not" 'only shared/steps.md may be needed' "$(rw validate "$SPLIT" 2>&1)"
cp "$PROJ/$SPLIT" "$PROJ/$SPLIT.bak"
first_line "$PROJ/$SPLIT" '    - `src/PriceRules.java`' '    - `src/Pricing.java`' keep
check_match "a step before a copy that edits its source is reported" \
  'WK01 edits src/Pricing.java, which WK02 copies from' "$(rw validate "$SPLIT" 2>&1)"
check_no_match "a switch after the copy is not" 'WK03 edits' "$(rw validate "$SPLIT" 2>&1)"
mv "$PROJ/$SPLIT.bak" "$PROJ/$SPLIT"
cp "$PROJ/$SPLIT" "$PROJ/$SPLIT.bak"
first_line "$PROJ/$SPLIT" '    - `src/PriceRules.java`' '    - `src/Pricing.java`'
first_line "$PROJ/$SPLIT" '    - `src/PriceRules.java`' '    - `src/Pricing.java`'
check_match "a copy into its own source file is reported" \
  'WK02 copies from src/Pricing.java into the same file' "$(rw validate "$SPLIT" 2>&1)"
mv "$PROJ/$SPLIT.bak" "$PROJ/$SPLIT"
sedi 's/, shared\/steps.md · WK04//' "$PROJ/docs/4-split/rework.md"
sedi 's/^  - needs: WK01$/  - after: WK01/' "$PROJ/docs/4-split/rework.md"
check_match "a copy with no needs: is reported" 'WK02 is a copy step and owes "needs:"' "$(rw validate "$SPLIT" 2>&1)"
sedi 's/^  - after: WK01$/  - needs: WK01/' "$PROJ/docs/4-split/rework.md"
sedi '/^  - test-files:/,/PriceRulesTest.java/d' "$PROJ/docs/4-split/rework.md"
check_match "a copy with a cover and no test-files: is reported" \
  'WK02 is a copy step with a cover and owes "test-files:"' "$(rw validate "$SPLIT" 2>&1)"
sedi 's/  - from: `src\/Pricing.java` · 3-7/  - from: `src\/Pricing.java`/; /  - needs: WK02/d' \
  "$PROJ/docs/4-split/rework.md"
out="$(rw validate "$SPLIT" 2>&1)"
check_match "a from: with no line range is reported" 'WK02.s "from:" names no line range' "$out"
check_match "a switch with no needs: is reported" 'WK03 is a switch step and owes "needs:"' "$out"
check_fails "moved refuses a from: with no line range" rw moved WK02 "$SPLIT"
check_match "and says so" 'WK02: from: .* names no line range' "$(rw moved WK02 "$SPLIT" 2>&1)"
sedi '/^  - from:/d' "$PROJ/$SPLIT"
check_fails "moved refuses a copy with no from: line" rw moved WK02 "$SPLIT"
check_match "and says so" 'WK02 names no from: line' "$(rw moved WK02 "$SPLIT" 2>&1)"

finish
