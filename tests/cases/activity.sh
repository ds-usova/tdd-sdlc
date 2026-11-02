#!/usr/bin/env bash
# The activity page per workflow: tests/tools/activity-render.js runs the page's own script over each flow's
# data.json under a minimal DOM and prints what it rendered. The golden beside the data is that outline.
# tests/fixtures/activity/README.md lists the flows.
. "$(dirname "${BASH_SOURCE[0]}")/../lib.sh"

TEMPLATE="$R/scripts/cost/activity-template.html"
RENDER="$TESTS_DIR/tools/activity-render.js"
FX="$TESTS_DIR/fixtures/activity"

for flow in implement-plan rework; do
  out="$WORK/$flow.txt"
  TZ=UTC node "$RENDER" "$TEMPLATE" "$FX/$flow/data.json" > "$out" 2> "$WORK/$flow.err"
  check "the $flow page renders without an error" "" "$(cat "$WORK/$flow.err")"
  check_golden "the $flow page matches its golden" "$FX/$flow/page.golden.txt" "$out"
done

out="$(cat "$WORK/rework.txt")"
# The no-match below passes on an empty page too, so the page has to have rendered something first.
check "the rework page rendered rows" yes "$(grep -q 'span.name-main' "$WORK/rework.txt" && echo yes)"
check_match "a rework's steps have their own phase" 'span.name-main "Rework steps"' "$out"
check_match "each rework step is its own row" 'span.name-main "WK06"' "$out"
check_match "one bundled agent makes both copies" 'span.name-main "WK03 WK04"' "$out"
check_no_match "a cover wave between steps is not a return" 'return-mark' "$out"
check_match "a step escalated after its retries is named" 'Escalated to Opus 5 \| Rework step · WK05' "$out"

finish
