---
name: implement-plan
description: Build a spec from its PLAN.md step by step, verify every acceptance criterion, then write CHANGELOG.json and publish the implementation review page. Use on "implement the plan" / "build it" once a plan is agreed, or when the user names a PLAN.md to build.
argument-hint: "[PLAN.md path, or spec id or name]"
---

This is the Build and Done stages of the spec process in CLAUDE.md. Its rules apply
throughout: SPEC.md is approved and changes only with the user's agreement, git is the
user's (no staging or committing), and one spec at a time.

## 1. Find the plan

- `$ARGUMENTS` names it: a path to a PLAN.md, a spec folder, an ID (`001`) or a name
  (`db-model`). Any of these resolves to `specs/NNN-<name>/PLAN.md`.
- No argument: the plan this conversation has been discussing. If the conversation
  points at no plan or at several, ask which one.
- **The plan isn't in a PLAN.md yet** (it was agreed in chat): write
  `specs/NNN-<name>/PLAN.md` from the discussion in the CLAUDE.md shape, then stop and
  ask the user to look at it before building. CLAUDE.md requires that the user see
  PLAN.md before any implementation.
- **The spec has open questions** that the plan doesn't settle: raise them before
  building.

## 2. Read before building

Re-read SPEC.md and PLAN.md from disk (not from memory of the discussion), the rules in
`.claude/rules/` for the areas the plan touches, and the code each step changes. Run
`git status` so you know which files are already staged (reviewed).

If some steps are already ticked, a build was started earlier: carry on from the first
unticked step, and check that the ticked steps' work is actually there.

## 3. Build step by step

For each unticked step, in order:

1. Do the step, touching the files it names.
2. Run the checks that cover it, from the root: `npm run typecheck`, `npm run lint`,
   and `npm test` (or the package's test file while iterating). Fix failures before
   moving on.
3. Tick the step's checkbox in PLAN.md.
4. If an edit lands on a file that's already staged, note it for the final report:
   that file now has unreviewed changes again.

Keep the app's task list in step with PLAN.md's steps, so the user can follow along.

**When reality disagrees with the plan**, stop and raise it with the user: what you
found, what you suggest and why. Once they decide, record it in PLAN.md under
`## Changes` (numbered, with the reason) and carry on. If the change alters what's
wanted, update SPEC.md to match what the user agreed (re-read it first).

## 4. Verify

- Run everything from the root: `npm run typecheck`, `npm run lint`,
  `npm run format:check` and `npm test`. All must pass. Report any failure with its
  output rather than working around it.
- Check every acceptance criterion in SPEC.md, one by one, and write in PLAN.md how
  each one was verified (the test that covers it, the command and its output, or what
  was inspected).

## 5. Changelog and review page

1. Write `specs/NNN-<name>/CHANGELOG.json` by the rules in `.claude/rules/specs.md`.
   Take the file list from `git status` and what this build touched. Leave out files
   from other work, and tie each file to its plan step, decision or Change.
2. Run `/review-impl` for this spec (Skill tool, `review-impl`, with the spec ID). It
   validates the changelog against git and publishes the review page. Fix any
   changelog problems it reports that belong to this build, and run it again. Changed
   files from other work stay unlisted.

## 6. Report

End with:

- the review page link and how many files are still to review;
- a per-file list of what changed and why (the changelog's content, grouped the same
  way);
- each acceptance criterion and how it was checked;
- any Changes made to the plan, and any staged files that changed again.

Don't offer to stage or commit: the user approves files on the review page, which
builds the `git add` command for them to run.
