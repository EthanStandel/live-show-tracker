---
name: optimize-context
description: Audit and slim Claude's always-loaded project files (CLAUDE.md, .claude/rules/, skill descriptions) by scoping, disclosing or deleting material.
disable-model-invocation: true
---

Make the project's agent context smaller and sharper without losing any rule. Every line
of an always-loaded file costs tokens and attention in every session, so each line must
earn that place.

## 1. Confirm the mechanics

Before moving anything, confirm how Claude Code currently loads `.claude/rules/*.md`
(the frontmatter key and glob format for path-scoped rules, and that unscoped rule files
load every session), from Claude Code's docs or the `claude-code-guide` agent. Done when
you can write a scoped rule file's frontmatter from a source, not memory.

## 2. Inventory

List every always-loaded source with its line count: `CLAUDE.md` (root and any nested),
unscoped `.claude/rules/*.md`, and each project skill's `description`. Read each one in
full.

## 3. Classify every section

Put each section (or line, where a section mixes kinds) in exactly one bucket:

- **Keep inline**: needed in nearly every session, whatever files are touched. Typically
  the project summary, hard guardrails (e.g. the git rule), the dev process, repo-wide
  conventions, root commands. Tighten wording, never meaning.
- **Scope**: needed only when working in certain paths. Move to
  `.claude/rules/<topic>.md` with path-scoped frontmatter covering exactly those paths.
- **Disclose**: needed only in a later phase or a rare branch. Move to a plain doc
  (e.g. `docs/<topic>.md`) and leave a one-line pointer in CLAUDE.md that names the
  doc and the condition for reading it.
- **Delete**: a cache of something the environment already says (code, `package.json`
  scripts, directory listings, config), stale, or a no-op the model follows by default.
  Keep the non-obvious _why_ and gotchas; drop the restated _what_.

Done when every section is in a bucket, with a one-line reason each.

**Stale facts elsewhere.** While reading, you will find statements outside the context
files that contradict what those files say is current, e.g. a `package.json`
`description` that still names an old database or stack. These are in scope, not
extras: add each to the plan table as a **Fix stale** row (file → current text →
corrected text → which source says so), so the user approves them with the rest
instead of in a separate question. Only correct a fact that is plainly wrong; anything
that needs a judgment call stays a flag.

## 4. Propose, then wait

Show the user the plan: a table of section → bucket → destination → reason, and the
before/after line count of always-loaded material. Flag anything whose bucket you're
unsure of. Apply nothing until the user approves; apply their changes to the plan.

## 5. Apply

- Move text without rewording rules; merge only true duplicates (one source of truth).
- Every scoped or disclosed piece must stay reachable: a scoped file's paths match where
  that work happens; a disclosed doc has a pointer.
- Update anything that referenced a moved section (README, other docs, skills).
- Apply the approved **Fix stale** rows.
- Follow the repo's own CLAUDE.md conventions while doing it, including any git rules.

## 6. Verify and report

Done when:

- every rule from the original files exists in exactly one place (check by walking the
  original section list, not by memory);
- each scoped file's globs match real paths (`ls`/glob them);
- no pointer is dangling.

Report the before/after always-loaded line counts, each moved section and where it went,
what was deleted and why, each stale fact corrected, and anything the user should
double-check.
