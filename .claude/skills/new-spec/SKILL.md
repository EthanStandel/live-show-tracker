---
name: new-spec
description: Create the next spec folder, specs/NNN-<name>/SPEC.md, as an empty template for the user to fill in. Use when starting a new SDD task or on "new spec".
argument-hint: <name>
---

Start a new spec-driven task (the process is in CLAUDE.md): the user writes the spec,
so this only lays down the empty template.

1. Take the name from the arguments: `$ARGUMENTS`. With no name given, ask for one.
2. Run from the repo root:

   ```bash
   npx tsc -p .claude/skills/new-spec && node .claude/skills/new-spec/new-spec.ts "<name>" ["<title>"]
   ```

   `tsc` type-checks the script first (no output when it passes); Node then runs the
   `.ts` file directly with its built-in type stripping. If `tsc` reports errors, nothing
   was created: show the user the errors and stop.

   The script turns the name into a kebab-case slug, picks the next three-digit ID,
   creates `specs/<ID>-<slug>/SPEC.md` from `template.md`, and writes `id` and `name`
   (the slug) into its frontmatter. It prints the path, or refuses if a spec with that
   slug already exists.

   Pass a title when the default (slug with spaces, first letter capitalized) would read
   wrong: keep acronyms and casing the user typed, e.g. `db-model` → `"DB model"`. If the
   user typed a readable name like "User roles", pass it as both name and title.

3. Done when the script printed a path. Reply with that path as a link and tell the user
   it's ready to fill in. Leave the template unfilled: the spec's content is the user's.
