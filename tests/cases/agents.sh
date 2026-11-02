#!/usr/bin/env bash
# Every agent file's frontmatter has to load on both hosts. A single-quoted YAML value ends at its first lone
# quote, so an apostrophe written once in a description breaks the agent's frontmatter.
. "$(dirname "${BASH_SOURCE[0]}")/../lib.sh"

for f in "$R"/agents/*.md; do
  name="$(basename "$f" .md)"
  bad="$(tr -d '\r' < "$f" | awk '
    NR == 1 && $0 != "---" { print "no frontmatter"; exit }
    NR > 1 && $0 == "---" { exit }
    /^[a-z-]+: '\''/ {
      v = $0; sub(/^[a-z-]+: '\''/, "", v)
      if (v !~ /'\''$/) { print "an unclosed quote"; exit }
      v = substr(v, 1, length(v) - 1); gsub(/'\'''\''/, "", v)
      if (index(v, "'\''")) { print "a lone quote inside a single-quoted value"; exit }
    }')"
  check "the $name agent's frontmatter is well formed" "" "$bad"
done

finish
