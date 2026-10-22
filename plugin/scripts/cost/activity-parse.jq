def epoch:
  tostring | sub("\\.[0-9]+Z$"; "Z") | fromdateiso8601;

def clean_summary:
  tostring | gsub("[\\r\\n\\t ]+"; " ") | .[0:500];

def content_blocks:
  if (.message.content | type) == "array" then .message.content else [] end;

def tool_summary($tool):
  ($tool.input // {}) as $input
  | if ($input.command? | type) == "string" then $input.command
    elif ($input.file_path? | type) == "string" then $input.file_path
    elif ($input.path? | type) == "string" then $input.path
    elif ($input.description? | type) == "string" then $input.description
    elif ($input.prompt? | type) == "string" then $input.prompt
    elif ($input | length) > 0 then ($input | tojson)
    else ""
    end
  | clean_summary;

def clipped($from; $to):
  .started = ([.started, $from] | max)
  | .ended = ([.ended, $to] | min)
  | select((.started | epoch) < (.ended | epoch))
  | .seconds = ((.ended | epoch) - (.started | epoch));

# Input is the transcript's raw lines: jq -R -n, one line per input, never one slurped string.
([inputs | fromjson? | select((.timestamp? | type) == "string")]
 | to_entries) as $rows
| ($rows | map(select(.value.type == "user")) | first | .key // null) as $first_user
# Every row that answers a tool call, per tool_use_id, in transcript order.
| (reduce $rows[] as $row ({};
    reduce ([$row.value | content_blocks[]
             | select(.type == "tool_result" and (.tool_use_id | type) == "string")
             | .tool_use_id] | unique[]) as $id
      (.; .[$id] += [{timestamp: $row.value.timestamp, key: $row.key}]))) as $results
# A model turn is the first assistant row after a user row: the last user row is its input.
| ([foreach $rows[] as $row ({input: null, answered: true, message: null};
      if $row.value.type == "user" then {input: $row, answered: false, message: null}
      elif $row.value.type == "assistant" then
        .message = (if .input != null and (.answered | not) then $row else null end)
        | .answered = true
      else .message = null end;
      select(.message != null)
      | . as $turn
      | {
          lane: $lane,
          state: "model",
          tool: "",
          summary: ($turn.message.value.message.model // "model turn" | clean_summary),
          started: $turn.input.value.timestamp,
          ended: $turn.message.value.timestamp,
          incomplete: false
        }
      | clipped($from; $to)
      | if .seconds > 600 then
          .state = "paused"
          | .summary = "Long gap between input and response; model activity was not observed"
        else . end)]) as $models
| ([$rows[] as $row
    | ($row.value | content_blocks[])
    | select(.type == "tool_use" and (.id? | type) == "string")
    | . as $tool
    | (($results[$tool.id] // []) | map(select(.key > $row.key)) | first) as $result
    | (($result != null)
       and (($result.timestamp | epoch) > ($row.value.timestamp | epoch))) as $complete
    | {
        lane: $lane,
        state: (if $complete | not then "unknown"
                elif ($tool.name // "") | test("^(Agent|Task|TaskOutput)$") then "waiting"
                else "tool" end),
        tool: ($tool.name // "Unknown tool" | clean_summary),
        summary: tool_summary($tool),
        call: $tool.id,
        started: $row.value.timestamp,
        ended: (if $complete then $result.timestamp
                else (($row.value.timestamp | epoch) + 1 | todateiso8601) end),
        incomplete: ($complete | not)
      }
    | clipped($from; $to)]
   | unique_by(.call)) as $tools
| ([$rows[]
    | select($first_user != null and .key > $first_user)
    | select(.value.type == "user" and (.value.message.content | type) == "string")
    | . as $resume
    | ($rows[.key - 1].value.timestamp // "") as $previous
    | select($previous != "")
    | {
        lane: $lane,
        state: "paused",
        tool: "",
        summary: "waiting for resume",
        started: $previous,
        ended: $resume.value.timestamp,
        incomplete: false
      }
    | clipped($from; $to)]) as $idle
| ($models + $tools + $idle
   | unique_by([.lane, .state, .tool, .started, .ended, .summary])
   | sort_by(.started, .ended, .state, .tool))
