# One transcript line in, the same line with only the fields cost.sh reads out: type, timestamp, the
# message's id, model and usage, and its content blocks that call or answer a tool. A string content is
# kept as an empty string. Run with jq -c -R, one line at a time; a line without a string timestamp is
# dropped.
fromjson?
| select((.timestamp? | type) == "string")
| {type, timestamp, message}
| if (.message | type) == "object" then
    .message |= ({id, model, usage, content}
      | .content |= (if type == "string" then ""
                     elif type == "array" then
                       map(if type != "object" then .
                           elif .type == "tool_use" then {type, id, name, input}
                           elif .type == "tool_result" then {type, tool_use_id}
                           else empty end)
                     else . end))
  else . end
