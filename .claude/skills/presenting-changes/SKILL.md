---
description: Show a batch of changes to this repository as one interactive page — themes "было → стало", each file's diff word by word, and a walkthrough on one example. Use when the user asks to see, explain or present what changed, or after a series of edits she has to review.
---

# Presenting changes

The user reviews changes on a page, not in a file list. Build the page from the diff and a data file you write.

## 1. Read the range

- **Default:** everything uncommitted, untracked files included.
- **Since a commit:** when the user names one, pass it as `--base`.

Read `git diff <base> --stat`, then every file's diff. Read the files whose change you cannot explain from the diff.

## 2. Write the data file

Write it to the scratchpad as JSON. [`example.json`](example.json) is a full one: copy its shape.

- **`title`** — a short name for the batch, two to four words.
- **`subtitle`** — one sentence: what the batch is and how the page is laid out.
- **`themes`** — 4 to 9. A theme is one change in behaviour, not one file. Each has:
  - `title` and `short` — the name and a one-line gist;
  - `why` — the problem it solves, one sentence;
  - `was` and `now` — the behaviour before and after, one or two sentences each;
  - `effects` — what the user sees in practice, 2 to 5 bullets;
  - `files` — every path whose diff belongs to it, exactly as `git diff --stat` prints it.
- **`walkthrough`** — when the changes form a flow, one concrete example run through it. Leave it out otherwise.
  - `intro` and `code` — the example in one sentence, and the input it starts from;
  - `lanes` — the actors, each with `name` and `role`;
  - `steps` — each with `title`, `active` (lane names), `who`, `gets`, `does`, `check` and `was`.
- **`latest`** — on a page refreshed after more edits: `title` and `items`, what this round changed, one line
  each. Replace it every round; fold its items into the themes too.
- **`skip`** — a path mapped to a note, for a generated or binary file whose diff nobody reads.

Every file in the diff belongs to at least one theme. Text values are HTML: wrap identifiers in `<code>`.

**Write in the user's language, from her side.** Name what she will notice, not how the files are built. Short
sentences. No rationale beyond `why`.

## 3. Build and publish

```
python .claude/skills/presenting-changes/build.py <data.json> <scratchpad>/changes.html [--base <rev>]
```

It prints a line for every theme path missing from the diff. Fix the data until it prints none. Publish the page
with the Artifact tool. To refresh a page already published in this conversation, rebuild to the same output path
and publish it again. The link stays the same.

Then reply with the link and one line on what the batch is. Do not retell the page.
