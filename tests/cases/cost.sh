#!/usr/bin/env bash
# The two cost hooks and cost.sh on the cost fixture. good/ is copied to $WORK: a git repository under
# repo/ holding docs/7-add-widget, and the session's transcripts under projects/sess-1/. The agent
# transcripts the recorder is fed sit under agents/, the cost records the report is fed under
# records/; tests/fixtures/cost/README.md lists them. The rates cache lives under $WORK too, so a run
# never touches the user's own. The report's golden is priced by pricing.json from the fixture, seeded
# into that cache, so neither the network nor the plugin's bundled table can move it.
. "$(dirname "${BASH_SOURCE[0]}")/../lib.sh"

FX="$TESTS_DIR/fixtures/cost"
F="$(fixture cost/good)"
fake="$(fixture cost/fakebin)"; chmod +x "$fake/curl"
fake_ok="$(fixture cost/fakebin-ok)"; chmod +x "$fake_ok/curl"
export COST_FAKE_PAGES="$FX/pages" COST_FAKE_CALLS="$WORK/curl-calls"
: > "$COST_FAKE_CALLS"   # both fakes append the URL they were asked for; calls_n counts them
export XDG_CACHE_HOME="$WORK/cache"
repo "$F/repo"
MAP="$R/scripts/hooks/map-session-to-task.sh"
REC="$R/scripts/hooks/record-agent-cost.sh"
COST="$R/scripts/cost/cost.sh"
cd "$F/repo" || exit 1
CWD="$(pwd -W 2>/dev/null || pwd)"
SUB="$F/projects/sess-1/subagents"
JSONL=docs/7-add-widget/review/cost.jsonl
MD=docs/7-add-widget/review/cost.md
HTML=docs/7-add-widget/review/activity.html
SESS=.git/tdd-sdlc/sessions/sess-1

map() {
  rm -f "$SESS"
  printf '{"session_id":"sess-1","transcript_path":"%s","cwd":"%s","tool_input":{"command":%s}}' \
    "$F/projects/sess-1/session.jsonl" "$CWD" "$(printf '%s' "$1" | jq -Rs .)" | bash "$MAP"
}
mapped() { [ -f "$SESS" ] && echo mapped || echo none; }
# agent ID: puts agents/ID.jsonl, and ID.meta.json when there is one, into the session's subagents/
agent() { for f in "$FX/agents/$1".*; do cp "$f" "$SUB/agent-$(basename "$f")"; done; }
rec() {
  printf '{"session_id":"%s","agent_id":"%s","agent_type":"%s","agent_transcript_path":"%s","cwd":"%s"}' \
    "$1" "$2" "$3" "$SUB/agent-$2.jsonl" "$CWD" | bash "$REC"
}
records() { for r in "$@"; do cat "$FX/records/$r.jsonl"; done >> "$JSONL"; }
lines() { wc -l < "$JSONL" | tr -d ' '; }
mapping() { printf '%s\n%s\n%s\n%s\n%s\n' docs/7-add-widget "$F/projects/sess-1/session.jsonl" \
  2026-09-08T13:40:00Z 2026-09-08T14:40:00Z +0200 > "$SESS"; }
report_offline() { PATH="$fake:$PATH" bash "$COST" report docs/7-add-widget 2>&1 | tail -1; }
report_fetching() { PATH="$fake_ok:$PATH" bash "$COST" report docs/7-add-widget 2>&1 | tail -1; }
calls_n() { wc -l < "$COST_FAKE_CALLS" | tr -d ' '; }

# --- the mapper: which commands map a session to a task
map 'bash /x/scripts/plan/plan.sh status docs/7-add-widget/plan.md'
check "a framework call maps the session" mapped "$(mapped)"
check "the mapping has five lines" 5 "$(wc -l < "$SESS" | tr -d ' ')"
check "line 1 is the task directory" docs/7-add-widget "$(sed -n 1p "$SESS")"
for c in 'bash "C:/x y/scripts/plan/plan.sh" status docs/7-add-widget' \
         "bash 'C:/xy/plan.sh' status docs/7-add-widget" \
         $'cd x\nbash /p/plan.sh status docs/7-add-widget' \
         'FOO=1 bash /p/plan.sh status docs/7-add-widget' \
         'FOO=1 /p/plan.sh status docs/7-add-widget' \
         'echo x | plan.sh status docs/7-add-widget' \
         'cd /r && bash /p/plan.sh status docs/7-add-widget' \
         "git -c alias.run-script='!bash' run-script \"C:/x y/scripts/plan/plan.sh\" status docs/7-add-widget"; do
  map "$c"; check "maps: ${c//$'\n'/ }" mapped "$(mapped)"
done
map 'bash C:\plug\scripts\plan\plan.sh task docs\7-add-widget'
check "a backslash path maps" mapped "$(mapped)"
check "a backslash path is stored with slashes" docs/7-add-widget "$(sed -n 1p "$SESS")"
for c in 'vim docs/7-add-widget/plan.sh' 'cat docs/7-add-widget/cost.sh' \
         'git show HEAD:docs/7-add-widget/plan.sh' \
         'plan.sh status docs/implemented/3-old/plan.md'; do
  map "$c"; check "does not map: $c" none "$(mapped)"
done
map 'bash /x/scripts/plan/plan.sh status docs/7-add-widget/plan.md'
first="$(sed -n 4p "$SESS")"; sleep 1
map_payload='{"session_id":"sess-1","transcript_path":"%s","cwd":"%s",'
map_payload+='"tool_input":{"command":"cost.sh report docs/7-add-widget"}}'
printf "$map_payload" \
  "$F/projects/sess-1/session.jsonl" "$CWD" | bash "$MAP"
check_no_match "a later call refreshes line 4" "^$first\$" "$(sed -n 4p "$SESS")"
mapping

# --- the recorder: where an agent's cost is filed
n0=$(lines)
agent bk
rec sess-1 bk green-unit
check "a prompt citing another task before its own plan files under its own" $((n0 + 1)) "$(lines)"
check "no directory is created for the cited task" "7-add-widget" "$(ls docs | tr '\n' ' ' | sed 's/ $//')"
check_match "the record carries the parent from the meta file" '"id":"bk","parent":"a1"' "$(tail -1 "$JSONL")"
check_match "the record carries the plan" '"plan":"docs/7-add-widget/module-a/plan.md"' "$(tail -1 "$JSONL")"

agent ws
rec sess-1 ws green-unit
check_match "a backslash plan path records the plan" \
  '"id":"ws".*"plan":"docs/7-add-widget/module-a/plan.md"' "$(tail -1 "$JSONL")"

agent rs
rec sess-1 rs red-system
check_match "a resumed agent records its wall time and its active time" \
  '"seconds":1320,"active":240,' "$(tail -1 "$JSONL")"
check_match "and its idle window, from its last turn to the resume" \
  '"idle":\[\["2026-09-08T14:12:00.000Z","2026-09-08T14:30:00.000Z"\]\]' "$(tail -1 "$JSONL")"
check_match "a resume gap is paused rather than delegated waiting" \
  '"state":"paused".*"summary":"waiting for resume"' "$(tail -1 "$JSONL")"

agent lg
rec sess-1 lg red-unit
check_match "a long gap is paused" \
  '"state":"paused".*"summary":"Long gap between input and response' "$(tail -1 "$JSONL")"
sed '$d' "$JSONL" > "$JSONL.tmp" && mv "$JSONL.tmp" "$JSONL"

agent gr
rec sess-1 gr grill-design
check_match "a bare task directory files without a plan" '"id":"gr".*"agent":"grill-design"' "$(tail -1 "$JSONL")"
check_no_match "a bare task directory record has no plan" '"id":"gr".*"plan":' "$(tail -1 "$JSONL")"

agent ac
rec sess-1 ac green-unit
activity_line="$(tail -1 "$JSONL")"
activity_calls="$(printf '%s' "$activity_line" | jq -r '.activity[] | .call // empty' \
  | tr -d '\r' | sort | tr '\n' ' ')"
check "activity keeps parallel calls from one assistant message" "ac-bash ac-open ac-read " "$activity_calls"
check_match "activity keeps a bounded shell command summary" 'npm test -- --runInBand' "$activity_line"
check_match "an unmatched tool call is unknown" '"state":"unknown".*"call":"ac-open"' "$activity_line"
check_match "an unmatched tool call is a marker rather than the rest of the lane" \
  '"call":"ac-open".*"seconds":1' "$activity_line"
check_no_match "activity does not keep tool output" 'test output is not retained' "$activity_line"
check_match "the assignment records the workflow and item ids" \
  '"assignment":\{"workflow":"implement-plan".*"items":\["RU01","RU02"\]' "$activity_line"
check_match "the assignment keeps a bounded prompt preview" \
  '"prompt_preview":"Workflow: implement-plan' "$activity_line"
check_match "the record keeps a relaunch's reason" \
  '"reason":"the first run left RU02 red. See RL1."' "$activity_line"
check_match "the assignment measures the selected plan brief" '"brief_chars":[1-9][0-9]*' "$activity_line"
sed '$d' "$JSONL" > "$JSONL.tmp" && mv "$JSONL.tmp" "$JSONL"

n0=$(lines)
agent np
rec sess-1 np red-unit
check "a prompt naming a task the tree does not hold records nothing" "$n0" "$(lines)"
check "and creates no directory" "7-add-widget" "$(ls docs | tr '\n' ' ' | sed 's/ $//')"

# No agent_transcript_path, and a transcript_path that is not a Copilot CLI events log
n0=$(lines)
agent ex
printf '{"hook_event_name":"SubagentStop","session_id":"sess-1","agent_id":"ex","agent_type":"tdd-sdlc:red-unit",
  "transcript_path":"%s","cwd":"%s","stop_reason":"end_turn"}' "$SUB/agent-ex.jsonl" "$CWD" | bash "$REC"
check "a stop with no agent transcript and no Copilot log records nothing" "$n0" "$(lines)"

mkdir -p docs/3-old-task
n0=$(lines)
agent ex
rec sess-1 ex red-unit
check "the mapped task wins over another task's plan cited first" $((n0 + 1)) "$(lines)"
check "the other task gets no review directory" no "$([ -d docs/3-old-task/review ] && echo yes || echo no)"
agent ot
rec sess-1 ot red-unit
check "only another task's plan path files there" written \
  "$([ -f docs/3-old-task/review/cost.jsonl ] && echo written || echo none)"
rm -rf docs/3-old-task
n0=$(lines)
agent es
rec "" es red-unit
check "an empty session id records nothing" "$n0" "$(lines)"

# --- the report: a golden rendering of a known set of records, priced by the fixture's own rates
# table, seeded into the cache as fetched today so nothing is fetched and the bundled table is not read.
records orph p2 self tiny gap
mapping
mkdir -p "$XDG_CACHE_HOME/tdd-sdlc"
jq --arg now "$(date -u +%Y-%m-%dT%H:%M:%SZ)" '.fetched = $now | .fetch_failed = null' \
  "$FX/pricing.json" > "$XDG_CACHE_HOME/tdd-sdlc/pricing.json"
check_match "a fresh cache holding every model is not fetched again" \
  "^Rates: fetched $(date -u +%Y-%m-%d)\.$" "$(report_offline)"
# Three values carry the moment of the run and are replaced before the comparison: the task total
# span's length and end, which runs to now while the task is open, though its start stands; the rates
# line's date; the written-at line's timestamp. Only the timestamp goes: the offset named beside it is
# the one the records carry, not the machine's, so it stands and the golden pins it.
sed -E 's/^(\| \$[0-9.]+\*? \| )[^(]*\(15:40 → [0-9:]+\) \|$/\1<dur> (15:40 → <now>) |/
        s/^Rates: fetched .*/Rates: fetched <date>./
        s/^(Written by .* at )[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9:]+ \(/\1<clock> (/' "$MD" > "$WORK/cost.md"
check_golden "the report matches the golden rendering" "$FX/cost.golden.md" "$WORK/cost.md"
check "the report writes the interactive activity page" yes "$([ -f "$HTML" ] && echo yes || echo no)"
activity_b64="$(awk '/id="activity-data"/{getline; print; exit}' "$HTML")"
activity_json="$(printf '%s' "$activity_b64" | jq -Rr '@base64d')"
check "the activity page carries schema 3" 3 "$(printf '%s' "$activity_json" | jq -r '.schema')"
check_match "the activity page includes a recorded tool interval" \
  '"state":"tool".*"tool":"Bash"' "$(printf '%s' "$activity_json" | jq -c '.events')"
check_match "the activity page has an agent lane" \
  '"kind":"agent"' "$(printf '%s' "$activity_json" | jq -c '.lanes')"
check_match "the activity page links an assignment to its agent lane" \
  '"assignment":\{"workflow":"implement-plan".*"items":\["RU01","RU02"\]' \
  "$(printf '%s' "$activity_json" | jq -c '.lanes')"
check_match "the activity page names each assigned plan item" \
  '"RU01":"Add the first focused unit test"' "$(printf '%s' "$activity_json" | jq -c '.item_titles')"
check_match "the activity page carries each agent's model" \
  '"agent_type":"[^"]*","model":"claude-' "$(printf '%s' "$activity_json" | jq -c '.lanes')"
check_match "the activity page lists escalations to another model" 'id="escalations-gantt"' "$(cat "$HTML")"
check_match "the activity page names what is worth a look" 'id="worth-list"' "$(cat "$HTML")"
check_match "the activity page groups the run into phases" 'id="gantt"' "$(cat "$HTML")"
check_match "the activity page lists returns to an earlier phase" 'id="returns-gantt"' "$(cat "$HTML")"
check_match "the activity page cuts idle stretches over five minutes" \
  'const idleGap = 5 \* 60 \* 1000;' "$(cat "$HTML")"
check_match "the activity page lists repeated shell commands" 'id="repeated-body"' "$(cat "$HTML")"
check_match "the activity page lists the longest tool calls" 'id="longest-body"' "$(cat "$HTML")"
check_golden "the activity page matches the visual golden" "$FX/activity.golden.html" "$HTML"

# The page sorts agents into phases in the browser, so the golden cannot see it. Run its own phaseOf
# over every agent the plugin ships, bare and with the plugin prefix, so a renamed agent cannot fall
# into "Other agents" unnoticed.
phases="$(awk '/^      function phaseOf\(/,/^      }$/' "$R/scripts/cost/activity-template.html" \
  | node -e '
      const src = require("fs").readFileSync(0, "utf8");
      const phaseOf = new Function(src + "; return phaseOf;")();
      for (const name of process.argv.slice(1)) {
        for (const type of [name, "tdd-sdlc:" + name]) {
          console.log(`${type}=${phaseOf({ kind: "agent", agent_type: type })}`);
        }
      }' $(cd "$R/agents" && ls *.md | sed 's/\.md$//') 2>&1)"
check_no_match "every shipped agent falls into a named phase" '=other$|Error' "$phases"
check_match "a red step agent falls into red" '^tdd-sdlc:red-unit=red$' "$phases"
check_match "a green step agent falls into green" '^tdd-sdlc:green-system=green$' "$phases"
check_match "a rework step agent falls into rework steps" '^tdd-sdlc:rework-step=step$' "$phases"
check_match "a rework module agent is a pipeline" '^tdd-sdlc:rework-module=pipeline$' "$phases"
hash1="$(git hash-object "$HTML")"
report_offline > /dev/null
hash2="$(git hash-object "$HTML")"
check "identical inputs render byte-identical activity HTML" "$hash1" "$hash2"
out="$(PATH="$fake:$PATH" bash "$COST" report --no-activity docs/7-add-widget 2>&1)"
check_match "--no-activity says the page was not written" '^activity.html not written: --no-activity$' "$out"
check "--no-activity leaves the page as it was" "$hash1" "$(git hash-object "$HTML")"
out="$(PATH="$fake:$PATH" bash "$COST" report --activity-timeout 0 docs/7-add-widget 2>&1)"; rc=$?
check "a page past its time limit still exits 0" 0 "$rc"
check_match "a page past its time limit names the lane" \
  '^activity.html not written: session sess-1 ran past the 0-second limit$' "$out"
check_match "a page past its time limit still writes cost.md" 'review/cost.md$' "$out"
check_match "the report names each lane as it reads it" '^activity: session sess-1$' "$out"
check "a page past its time limit leaves the page as it was" "$hash1" "$(git hash-object "$HTML")"
check_rc "a time limit that is not a number is bad usage" 2 bash "$COST" report --activity-timeout soon
check_no_match "the Markdown report has no timeline section" '^## Timelines$' "$(cat "$MD")"
check_no_match "a token-free synthetic message is absent from the report" '<synthetic>' "$(cat "$MD")"
check_match "the type row's time is the running time, an idle window left out" \
  '^\| red-system \| 2 \| .* \| 5m \| ' "$(cat "$MD")"
check_match "a 40-second agent is shown in seconds" '`module-b/plan.md` \| 1 \| \$[0-9.]* \| 40s' "$(cat "$MD")"
check_match "the task total is not starred when every agent is priced" '^\| \$[0-9.]+ \| [0-9]+m \(' "$(cat "$MD")"

# --- long plan names remain readable in the Markdown tables
records long
report_offline > /dev/null
check_match "a long plan name remains intact" 'example-application-backend/plan.md' "$(cat "$MD")"

# --- a session with priced and unpriced token volume keeps its priced subtotal
jq -nc '{type:"assistant", timestamp:"2026-09-08T14:39:40.000Z",
  message:{model:"claude-x", usage:{input_tokens:10, output_tokens:20}}}' \
  >> "$F/projects/sess-1/session.jsonl"
report_offline > /dev/null
check_match "a mixed session keeps its priced subtotal" '^\| session .* \| 1 \| \$[0-9.]+\* \|' \
  "$(cat "$MD")"
check_match "a mixed session names only its unpriced model" '^\* excludes 1 unpriced agent \(claude-x\)$' \
  "$(cat "$MD")"
sed '$d' "$F/projects/sess-1/session.jsonl" > "$F/projects/sess-1/session.jsonl.tmp"
mv "$F/projects/sess-1/session.jsonl.tmp" "$F/projects/sess-1/session.jsonl"

# --- the report, offline with no cache: the plugin's own table, saying so
rm -rf "$XDG_CACHE_HOME"
check_match "offline, the rates line names the plugin's table and the curl error" \
  "^Rates: the plugin's table, dated .*\(fetching current rates failed: curl: \(6\)" "$(report_offline)"

# --- the report: a model in no table
records gr2 unk rp ad
report_offline > /dev/null
check_match "a row mixing a priced and an unpriced agent is starred" \
  '^\| grill-design \| 3 \| \$[0-9.]+\* \| [0-9]+% \| \$[0-9.]+\* ' "$(cat "$MD")"
check_match "the task total is starred" '^\| \$[0-9.]+\* \| ' "$(cat "$MD")"
check_match "the footnote names the unpriced model" '^\* excludes 1 unpriced agent \(claude-x\)$' "$(cat "$MD")"

# --- the rates cache: when a fetch is tried again
cache="$XDG_CACHE_HOME/tdd-sdlc/pricing.json"
check "a failed fetch is stamped in the cache" "1" "$(jq -r 'if .fetch_failed then 1 else 0 end' "$cache")"
jq --arg f 2026-08-01T00:00:00Z '.fetched = $f | .fetch_failed = null' "$cache" > "$cache.t" && mv "$cache.t" "$cache"
# The rates line reads the same whether a fetch was tried or held back, so the fake's call log is what
# tells the two apart.
n0="$(calls_n)"
check_match "a stale cache is retried, fails, and stands, saying so" \
  '^Rates: cached copy from 2026-08-01 \(fetching current rates failed: curl' "$(report_offline)"
check "the stale cache was in fact retried, once" $((n0 + 1)) "$(calls_n)"
check_match "a failure within a day leaves the same line" \
  '^Rates: cached copy from 2026-08-01 \(fetching current rates failed: curl' "$(report_offline)"
check "and that failure is not retried" $((n0 + 1)) "$(calls_n)"
jq --arg f "2026-08-01T00:00:00Z old failure" \
  '.fetched = null | .fetch_failed = $f' "$cache" > "$cache.t" && mv "$cache.t" "$cache"
before="$(jq -r '.fetch_failed' "$cache")"
report_offline > /dev/null
check_no_match "a cache that only ever failed, 40 days old, is retried" "^$before\$" "$(jq -r '.fetch_failed' "$cache")"

# --- a fetch that succeeds: the two pages come from the fixture, so the network is never asked.
# The fetch is made once and not again the same day.
rm -rf "$XDG_CACHE_HOME"; : > "$COST_FAKE_CALLS"
one="$(report_fetching)"
stamp1="$(jq -r '.fetched // .fetch_failed' "$cache")"
calls1="$(sed 's@.*/@@' "$COST_FAKE_CALLS" | tr '\n' ' ')"
two="$(report_fetching)"
stamp2="$(jq -r '.fetched // .fetch_failed' "$cache")"
check "the rates line says fetched today" "Rates: fetched $(date -u +%Y-%m-%d)." "$one"
check "the fetch read the fixture's pages, never the network" "pricing.md overview.md " "$calls1"
check "a second run the same day does not fetch again" "$stamp1" "$stamp2"
check "and asks for no page the second time" "$calls1" "$(sed 's@.*/@@' "$COST_FAKE_CALLS" | tr '\n' ' ')"
check "and prints the same rates line" "$one" "$two"
check_match "an unknown model is recorded as missing" '"missing"' "$(jq -c '.models["claude-x"]' "$cache")"

# --- Copilot CLI: the session's events.jsonl holds every agent's model calls, each priced by Copilot
CLOG="$FX/copilot/session-state/sess-c/events.jsonl"
CJ=docs/8-copilot/review/cost.jsonl
CSESS=.git/tdd-sdlc/sessions/sess-c
mkdir -p docs/8-copilot
printf '{"session_id":"sess-c","cwd":"%s","tool_input":{"command":"bash /p/plan.sh status docs/8-copilot"}}' "$CWD" \
  | COPILOT_CLI=1 COPILOT_HOME="$FX/copilot" bash "$MAP"
check "on Copilot the mapping names the session's events log" "$CLOG" "$(sed -n 2p "$CSESS")"
printf '%s\n%s\n%s\n%s\n%s\n' docs/8-copilot "$CLOG" 2026-09-08T15:00:00Z 2026-09-08T15:02:00Z +0200 > "$CSESS"

printf '{"hook_event_name":"SubagentStop","session_id":"sess-c","agent_id":"cp1","agent_type":"tdd-sdlc:red-unit",
  "parent_agent_id":"sess-c","transcript_path":"%s","cwd":"%s"}' "$CLOG" "$CWD" | bash "$REC"
check "Copilot's stop records one line" 1 "$(wc -l < "$CJ" | tr -d ' ')"
check "its tokens are the agent's usage records, cache taken out of input" \
  '{"input":200,"output":300,"cache_read":4900,"cache_create_5m":5900,"cache_create_1h":0}' "$(jq -c .tokens "$CJ")"
check "its turns, peak context and model" '2 6000 claude-haiku-4.5' \
  "$(jq -r '"\(.turns) \(.peak_ctx) \(.model)"' "$CJ")"
check "its dollars are Copilot's nano-AIU, in millionths: read, write, out" '690 7375 1500' \
  "$(jq -r '[.usd.read, .usd.write, .usd.out] | map(. * 1e6 | round) | join(" ")' "$CJ")"
check "its window is Copilot's prompt limit" 128000 "$(jq -r .window "$CJ")"
check "its span is the agent's own events" '2026-09-08T15:00:10.000Z 2026-09-08T15:01:12.000Z 62' \
  "$(jq -r '"\(.started) \(.ended) \(.seconds)"' "$CJ")"
check "a child of the session has no parent" null "$(jq -r .parent "$CJ")"
check "the plan and the assignment come from its prompt" 'docs/8-copilot/plan.md implement-plan RU01' \
  "$(jq -r '"\(.plan) \(.assignment.workflow) \(.assignment.items | join(","))"' "$CJ")"

rm -rf "$XDG_CACHE_HOME"; : > "$COST_FAKE_CALLS"
out="$(PATH="$fake:$PATH" bash "$COST" report docs/8-copilot 2>&1)"
check "a Copilot report fetches no rates" 0 "$(calls_n)"
check "and names Copilot's prices" 'Rates: as Copilot CLI priced each call.' "$(printf '%s' "$out" | tail -1)"
md="$(cat docs/8-copilot/review/cost.md)"
check_match "the session row is priced from its own calls" \
  '^\| session \(own turns\) \| 1 \| \$0\.06 \| 86% \| \$0\.00 \| \$0\.05 \| \$0\.00 \| 2m \| gpt-6-luna \|' "$md"
check_match "the agent row from the agent's" \
  '^\| red-unit \| 1 \| \$0\.01 \| 14% \| \$0\.00 \| \$0\.01 \| \$0\.00 \| 1m \| claude-haiku-4\.5 \|' "$md"
check_match "the session's volume is its own calls, against Copilot's window" \
  '^\| session \(own turns\) \| 2 \| 110 \| 100 \| 21k \| 20k \| 21k \| 8% \|' "$md"
check_match "and the agent's" '^\| red-unit \| 2 \| 200 \| 300 \| 6k \| 5k \| 6k \| 5% \|' "$md"
check_match "the task total sums both" '^\| \$0\.07 \|' "$md"
check_no_match "nothing is left unpriced" '^\* excludes' "$md"
check_match "the legend names Copilot's prices" '^- `\$`: what Copilot CLI priced the calls at' "$md"
check_no_match "not API rates" 'at API rates' "$md"

# A task priced both ways: one Copilot agent priced by Copilot, one Copilot agent whose calls carry no price,
# one Claude Code agent
mkdir -p docs/9-mixed
MJ=docs/9-mixed/review/cost.jsonl
crec() {
  printf '{"session_id":"sess-c","agent_id":"%s","agent_type":"tdd-sdlc:%s","parent_agent_id":"sess-c",
    "transcript_path":"%s","cwd":"%s"}' "$1" "$2" "$CLOG" "$CWD" | bash "$REC"
}
crec cp2 green-unit
check "a write cached for an hour counts at the 1-hour TTL" '0 2990' \
  "$(jq -r 'select(.id == "cp2") | "\(.tokens.cache_create_5m) \(.tokens.cache_create_1h)"' "$MJ")"
crec cp3 stabilize
check "a call Copilot did not price leaves the line without dollars" 'null 128000' \
  "$(jq -r 'select(.id == "cp3") | "\(.usd) \(.window)"' "$MJ")"
check "a call without a TTL counts at the 5-minute TTL" '1990 0' \
  "$(jq -r 'select(.id == "cp3") | "\(.tokens.cache_create_5m) \(.tokens.cache_create_1h)"' "$MJ")"
crec cp9 green-unit
check "an agent with no call in the log records nothing" 2 "$(wc -l < "$MJ" | tr -d ' ')"
jq -c '.id = "cl1" | .plan = "docs/9-mixed/plan.md" | del(.assignment)' "$FX/records/tiny.jsonl" >> "$MJ"
out="$(PATH="$fake:$PATH" bash "$COST" report docs/9-mixed 2>&1)"
md="$(cat docs/9-mixed/review/cost.md)"
check_match "the rates line names both sources" 'Copilot CLI rows: as Copilot priced each call\.$' \
  "$(printf '%s' "$out" | tail -1)"
check_match "the legend says which rows Copilot priced" '^- A row run on Copilot CLI carries the price Copilot' "$md"
check_match "the Copilot-priced agent keeps its price" '^\| green-unit \| 1 \| \$0\.01 \|' "$md"
check_match "the Claude Code agent is priced at the rates" '^\| implement-plan-module \| 1 \| \$[0-9]' "$md"
check_match "the unpriced Copilot call is left out, by name" '^\* excludes 1 unpriced agent \(claude-haiku-4\.5\)' "$md"
check_match "its context is against the window Copilot recorded" '^\| stabilize \| 1 \| [0-9].* \| 2% \|' "$md"

# A Copilot-priced task beside a line with neither a model nor dollars is not wholly Copilot-priced
mkdir -p docs/10-nomodel/review
jq -c '.plan = "docs/10-nomodel/plan.md"' "$CJ" > docs/10-nomodel/review/cost.jsonl
jq -c '.id = "nm1" | .plan = "docs/10-nomodel/plan.md" | del(.assignment, .model)' "$FX/records/tiny.jsonl" \
  >> docs/10-nomodel/review/cost.jsonl
out="$(PATH="$fake:$PATH" bash "$COST" report docs/10-nomodel 2>&1)"
check_no_match "a line Copilot did not price keeps the rates line" '^Rates: as Copilot CLI priced each call\.$' \
  "$(printf '%s' "$out" | tail -1)"

finish
