---
paths:
  - "specs/**"
---

# XML blocks in SPEC.md and PLAN.md

Specs and plans are plain Markdown that may contain **XML blocks**: lowercase kebab-case
tags on their own lines that wrap and label material, e.g. `<db-model-types>` around a
code block. The tag name says what the enclosed content is and how to use it (types to
implement, an example to follow, a constraint); read it that way, and use the same
device in PLAN.md where a label helps.

# CHANGELOG.json: what a build changed

The last step of a spec's build writes `specs/NNN-<name>/CHANGELOG.json` beside SPEC.md
and PLAN.md. It lists every file the build added, changed, removed or renamed, says
what changed and why, and ties each one to its PLAN.md step, decision or "Changes"
entry (`plan`).
`/review-impl` renders it above each file's diff for the user's review. Its format is
`.claude/skills/review-impl/changelog.schema.json` (point `$schema` at it), and the
script checks the same rules.

- Group files by area, in reading order: package source, configuration and migrations,
  tests, docs and specs. List PLAN.md and the changelog itself.
- `summary` is a sentence or two; `details` only for a file with several distinct
  changes. Inline Markdown only (`code`, **bold**, links).
- Keep it current: a later fix in the same spec updates the entries it touches.
