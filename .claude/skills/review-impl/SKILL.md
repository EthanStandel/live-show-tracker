---
name: review-impl
description: Build and publish the review page for a spec's implementation, with every changed file's diff under its CHANGELOG.json entry, file-name search, syntax highlighting, and approve checkboxes that build the `git add` / `git restore --staged` commands to match. Use after a spec's build, or on "review page" / "review the implementation".
argument-hint: "[spec id or name] [--base <ref>]"
---

Reviewing the implementation comes after a spec's build (the process is in CLAUDE.md;
the review of the spec itself is the discussion before PLAN.md). The page is a private
artifact the user reads file by file. Its checkboxes build the git commands that bring
staging in line with what they approved, for the user to run. Claude never stages
anything.

1. **Changelog.** `specs/NNN-<name>/CHANGELOG.json` must exist and be current. It's
   written as the last step of a build: format in `changelog.schema.json` (beside this
   file), conventions in `.claude/rules/specs.md`. If it's missing or out of date, write
   or fix it first.

2. **Build the page.** From the repo root, with an output folder in Claude's scratchpad
   (outside the repo, so the page never appears in `git status`):

   ```bash
   npx tsc -p .claude/skills/review-impl && node .claude/skills/review-impl/review-impl.ts [spec] <out-dir> [--base <ref>]
   ```

   - `spec` is `$ARGUMENTS`: an ID (`001`), a name (`db-model`) or the folder name.
     Leave it out for the latest spec.
   - `--base` is the commit to diff against. It defaults to `HEAD`, which covers
     uncommitted work. To review a spec that's already committed, pass the commit
     before it.
   - The script validates CHANGELOG.json and stops on errors: fix the file (it's
     Claude's document, not the user's) and run again.
   - It then prints **changelog problems** without stopping: a listed file with no
     changes, a change kind that disagrees with git, or changed files the changelog
     doesn't list. Fix the changelog when it's wrong. Changed files that belong to other
     work (not this spec) stay unlisted; mention them in the reply.
   - Changes under `.claude/skills/` are left off the page unless the changelog lists
     them: skills are process, which the user doesn't review here. The script prints how
     many it left out.
   - It prints the page title, `Spec NNN implementation review`.

3. **Publish.** Read the artifacts guide's `pages` topic first if this session hasn't.
   Look for an existing page with `list_artifacts` and `query` set to the printed title.
   - **One of the user's own matches exactly:** call `get_artifact` for its version and
     `read` mode, then republish with `publish_files`: `slug`, `base_version`,
     `files: [{ as: "index.html", path: "<out-dir>/index.html" }]`, and `shared_live`
     when `read` isn't `owner`.
   - **None:** create one with `publish_files`, the printed title, and `icon: "code"`.

4. **Reply** with the link, how many files are still to review, and any changelog
   problems. Don't offer to run the git commands: the user copies them from the page.

How the page behaves, for answering questions about it:

- Every staged or unstaged file has an Approve box. Staged files start checked;
  others start unchecked. Committed files (with `--base`) have none.
- The command bar at the bottom shows what to run:
  - `git add` for every checked file that isn't fully staged (a partly staged file
    gets the rest staged).
  - `git restore --staged` for every staged file that's been unchecked.
  - A partly staged file left unchecked keeps its staged part.
- Choices live in that browser's `localStorage`, saved under the CHANGELOG.json they
  belong to (repo name from the root `package.json`, plus the file's path), so another
  spec's or repo's page never shares them. Only choices that differ from the default
  are saved, each tied to the diff and changelog entry it was made on. After a
  rebuild, a file whose diff or entry changed goes back to its default.
  "Reset checks" puts every file back to its default.
- "Hide reviewed files" hides checked and committed files.
- Diffs over 300 changed lines start folded.
- Highlighting uses highlight.js from cdnjs. If it doesn't load, diffs show as plain
  text.
