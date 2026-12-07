---
name: new-spec
description: Start a spec-driven task: create the next spec folder, specs/NNN-<name>/SPEC.md, draft the spec from the user's description, then refine it with them until they approve it. Use when starting a new SDD task or on "new spec".
argument-hint: "[name] [what the task is]"
---

This is the Draft and Refine stages of the spec process in CLAUDE.md: Claude writes the
first draft from what the user described, then the two of you work on it until the user
approves it. Git is the user's throughout (no staging or committing).

## 1. Gather

- Take the name and description from `$ARGUMENTS` and the conversation. With no
  description of the task anywhere, ask what it is and stop until they answer.
- With no name given, pick a short kebab-case one from the description (e.g.
  `auth-api`) and say which you picked.
- Read what the task touches before writing: the code and `.claude/rules/` for those
  areas, earlier specs it builds on (their SPEC.md and PLAN.md), and the planned pieces
  in CLAUDE.md, so the draft fits what exists and doesn't build ahead of the phase.

## 2. Create the folder

Run from the repo root:

```bash
npx tsc -p .claude/skills/new-spec && node .claude/skills/new-spec/new-spec.ts "<name>" ["<title>"]
```

`tsc` type-checks the script first (no output when it passes); Node then runs the `.ts`
file directly with its built-in type stripping. If `tsc` reports errors, nothing was
created: show the user the errors and stop.

The script turns the name into a kebab-case slug, picks the next three-digit ID, creates
`specs/<ID>-<slug>/SPEC.md` from `template.md`, and writes `id` and `name` (the slug)
into its frontmatter. It prints the path, or refuses if a spec with that slug already
exists.

Pass a title when the default (slug with spaces, first letter capitalized) would read
wrong: keep acronyms and casing the user typed, e.g. `db-model` → `"DB model"`. If the
user typed a readable name like "User roles", pass it as both name and title.

If the user wants to write the spec themselves, stop here: reply with the path as a
link and say it's ready to fill in.

## 3. Draft

Fill in SPEC.md, replacing each section's guidance comment with content; keep the
comment at the top.

- **Goal**: what should exist or work when this is done, and why, in the user's terms.
- **Requirements**: concrete and checkable. Write what the user asked for; add what it
  plainly implies (e.g. "users can only edit their own data" from CLAUDE.md), and no
  more. Requirements say _what_, not _how_: library choices, file layout and the like
  belong in PLAN.md unless the user asked for them.
- **Out of scope**: what this task leaves out, especially neighbouring pieces a reader
  might expect (later phases, the next spec).
- **Acceptance criteria**: one checkbox per observable result, each one a test, command
  or inspection could settle.
- **Open questions**: every gap you'd otherwise have filled by guessing, each with your
  recommendation and why.

## 4. Present

Reply with:

- the path as a link;
- a few lines on the draft's shape (the goal, and the requirements in brief);
- what you assumed beyond the user's words, so they can strike it;
- the open questions, each with its recommendation.

## 5. Refine until approved

Each round, the user answers or corrects, in chat or by editing SPEC.md. Then:

1. Re-read SPEC.md from disk: the user may have changed it.
2. Fold each decision into the section it belongs in and drop its open question. The
   spec states what's wanted now, not how the discussion went; reasons stay only where
   a later reader would need them.
3. Reply with what changed and anything still open, plus any new gaps or risks the
   change exposed, with a recommendation each.

Done when the user approves the spec and open questions is empty. Don't write PLAN.md
until then; once approved, the next stage is the plan (CLAUDE.md), and SPEC.md changes
only with the user's agreement.
