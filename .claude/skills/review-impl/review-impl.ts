// Usage: node review-impl.ts <spec> <out-dir> [--base <ref>]
// Builds a spec's implementation review page: every file changed since <ref> (default
// HEAD; working tree and untracked files included), each with its CHANGELOG.json entry
// above its diff. Files under .claude/skills/ are left out unless the changelog lists
// them. Writes <out-dir>/index.html and prints a summary.
// <spec> is an ID ("001"), a name ("db-model"), the folder name, or omitted for the
// latest spec. Git is only read here: rev-parse, status, diff, ls-files.
// Runs on Node's built-in type stripping; `tsc -p` this folder to type-check it.
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));
const repoRoot = here("../../../");

// A declaration (not an arrow) so TypeScript narrows after a call to it.
function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

// ---- arguments

const positional: string[] = [];
let base = "HEAD";
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--base") base = argv[++i] ?? fail("--base needs a git ref");
  else positional.push(argv[i]);
}
const [specArg, outDir] =
  positional.length === 1 ? [undefined, positional[0]] : positional;
if (!outDir) fail("Usage: node review-impl.ts [spec] <out-dir> [--base <ref>]");

const specDirs = readdirSync(`${repoRoot}specs`, { withFileTypes: true })
  .filter((d) => d.isDirectory() && /^\d{3}-/.test(d.name))
  .map((d) => d.name)
  .sort();
const wanted = specArg?.replace(/^specs\//, "").replace(/\/+$/, "");
const matches = wanted
  ? specDirs.filter(
      (d) =>
        d === wanted || d.startsWith(`${wanted}-`) || d.slice(4) === wanted,
    )
  : specDirs.slice(-1);
if (matches.length !== 1) {
  fail(
    matches.length
      ? `"${wanted}" matches several specs: ${matches.join(", ")}`
      : `No spec matches "${wanted ?? ""}". Specs: ${specDirs.join(", ") || "none"}`,
  );
}
const specDir = `specs/${matches[0]}`;

// ---- CHANGELOG.json: read and validate (the same rules as changelog.schema.json)

type Change = "added" | "changed" | "removed" | "renamed";
interface PlanRefs {
  steps?: number[];
  decisions?: number[];
  changes?: number[];
}
interface ChangelogFile {
  path: string;
  change: Change;
  from?: string;
  plan?: PlanRefs;
  summary: string;
  details?: string[];
}
interface Changelog {
  id: string;
  name: string;
  title: string;
  built?: string;
  summary?: string;
  groups: { title: string; files: ChangelogFile[] }[];
}

const CHANGES: readonly string[] = ["added", "changed", "removed", "renamed"];

const validate = (v: unknown, folder: string): string[] => {
  const errors: string[] = [];
  const isObj = (x: unknown): x is Record<string, unknown> =>
    typeof x === "object" && x !== null && !Array.isArray(x);
  const str = (x: unknown): x is string =>
    typeof x === "string" && x.length > 0;
  const keys = (o: Record<string, unknown>, at: string, allowed: string[]) => {
    for (const k of Object.keys(o))
      if (!allowed.includes(k)) errors.push(`${at}: unknown property "${k}"`);
  };
  if (!isObj(v)) return ["the file must hold a JSON object"];
  keys(v, "(root)", [
    "$schema",
    "id",
    "name",
    "title",
    "built",
    "summary",
    "groups",
  ]);
  if (!str(v.id) || !/^\d{3}$/.test(v.id))
    errors.push('id: a three-digit string, e.g. "001"');
  if (!str(v.name) || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(v.name))
    errors.push("name: a kebab-case string");
  if (str(v.id) && str(v.name) && `${v.id}-${v.name}` !== folder)
    errors.push(`id and name must match the folder: ${folder}`);
  if (!str(v.title)) errors.push("title: a non-empty string");
  if (
    v.built !== undefined &&
    (!str(v.built) || !/^\d{4}-\d{2}-\d{2}$/.test(v.built))
  )
    errors.push("built: a date, YYYY-MM-DD");
  if (v.summary !== undefined && !str(v.summary))
    errors.push("summary: a non-empty string");
  if (!Array.isArray(v.groups) || !v.groups.length) {
    errors.push("groups: a non-empty array");
    return errors;
  }
  const seen = new Set<string>();
  v.groups.forEach((g: unknown, gi) => {
    const at = `groups[${gi}]`;
    if (!isObj(g)) return void errors.push(`${at}: an object`);
    keys(g, at, ["title", "files"]);
    if (!str(g.title)) errors.push(`${at}.title: a non-empty string`);
    if (!Array.isArray(g.files) || !g.files.length)
      return void errors.push(`${at}.files: a non-empty array`);
    g.files.forEach((f: unknown, fi) => {
      const fat = `${at}.files[${fi}]`;
      if (!isObj(f)) return void errors.push(`${fat}: an object`);
      keys(f, fat, ["path", "change", "from", "plan", "summary", "details"]);
      if (!str(f.path)) errors.push(`${fat}.path: a non-empty string`);
      else if (seen.has(f.path))
        errors.push(`${fat}.path: ${f.path} is listed twice`);
      else seen.add(f.path);
      if (!CHANGES.includes(f.change as string))
        errors.push(`${fat}.change: one of ${CHANGES.join(", ")}`);
      if (f.change === "renamed" ? !str(f.from) : f.from !== undefined)
        errors.push(`${fat}.from: required for a rename, and only then`);
      if (!str(f.summary)) errors.push(`${fat}.summary: a non-empty string`);
      if (
        f.details !== undefined &&
        (!Array.isArray(f.details) ||
          !f.details.length ||
          !f.details.every(str))
      )
        errors.push(`${fat}.details: a non-empty array of non-empty strings`);
      if (f.plan !== undefined) {
        const p = f.plan;
        if (!isObj(p) || !Object.keys(p).length)
          return void errors.push(
            `${fat}.plan: an object with steps, decisions or changes`,
          );
        keys(p, `${fat}.plan`, ["steps", "decisions", "changes"]);
        for (const [k, list] of Object.entries(p)) {
          const ok =
            Array.isArray(list) &&
            list.length > 0 &&
            list.every((n) => Number.isInteger(n) && n >= 1) &&
            new Set(list).size === list.length;
          if (!ok)
            errors.push(`${fat}.plan.${k}: distinct whole numbers from 1`);
        }
      }
    });
  });
  return errors;
};

let raw: string;
try {
  raw = readFileSync(`${repoRoot}${specDir}/CHANGELOG.json`, "utf8");
} catch {
  fail(
    `${specDir}/CHANGELOG.json not found: write it before reviewing the build.`,
  );
}
let parsed: unknown;
try {
  parsed = JSON.parse(raw);
} catch (err) {
  fail(
    `${specDir}/CHANGELOG.json is not valid JSON: ${(err as Error).message}`,
  );
}
const errors = validate(parsed, matches[0]);
if (errors.length) fail(`${specDir}/CHANGELOG.json:\n  ${errors.join("\n  ")}`);
const changelog = parsed as Changelog;

// ---- git (read-only)

const git = (args: string[], okCodes = [0]): string => {
  const r = spawnSync("git", args, {
    cwd: repoRoot,
    encoding: "utf8",
    maxBuffer: 256 << 20,
  });
  if (r.error) throw r.error;
  if (!okCodes.includes(r.status ?? -1))
    fail(`git ${args.join(" ")} failed:\n${r.stderr}`);
  return r.stdout;
};

const baseShort = git(
  ["rev-parse", "--verify", "--quiet", "--short", `${base}^{commit}`],
  [0, 1],
).trim();
if (!baseShort) fail(`--base ${base} is not a commit`);

type Kind = "added" | "modified" | "deleted";
type Stage = "staged" | "unstaged" | "partly staged" | "committed";
interface Line {
  t: "+" | "-" | " " | "\\";
  o: number | null;
  n: number | null;
  s: string;
}
interface Hunk {
  header: string;
  lines: Line[];
}

const nul = (s: string) => s.split("\0").filter(Boolean);
const kinds = new Map<string, Kind>();
const nameStatus = nul(
  git(["diff", "--name-status", "--no-renames", "-z", base, "--"]),
);
for (let i = 0; i + 1 < nameStatus.length; i += 2) {
  const letter = nameStatus[i][0];
  kinds.set(
    nameStatus[i + 1],
    letter === "A" ? "added" : letter === "D" ? "deleted" : "modified",
  );
}
const untracked = new Set(
  nul(git(["ls-files", "--others", "--exclude-standard", "-z"])),
);
for (const p of untracked) kinds.set(p, "added");

const states = new Map<string, string>();
for (const e of nul(
  git(["status", "--porcelain=v1", "-z", "-uall", "--no-renames"]),
))
  states.set(e.slice(3), e.slice(0, 2));
const stageOf = (p: string): Stage => {
  const xy = states.get(p);
  if (!xy) return "committed";
  if (xy === "??" || xy[0] === " ") return "unstaged";
  return xy[1] === " " ? "staged" : "partly staged";
};

const parseDiff = (text: string): { hunks: Hunk[]; binary: boolean } => {
  const hunks: Hunk[] = [];
  let hunk: Hunk | null = null;
  let o = 0;
  let n = 0;
  let binary = false;
  for (const l of text.split("\n")) {
    const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(l);
    if (m) {
      o = Number(m[1]);
      n = Number(m[2]);
      hunk = { header: l, lines: [] };
      hunks.push(hunk);
    } else if (!hunk && /^Binary files .* differ$/.test(l)) binary = true;
    else if (hunk) {
      const t = l[0];
      if (t === "+") hunk.lines.push({ t, o: null, n: n++, s: l.slice(1) });
      else if (t === "-")
        hunk.lines.push({ t, o: o++, n: null, s: l.slice(1) });
      else if (t === " ") hunk.lines.push({ t, o: o++, n: n++, s: l.slice(1) });
      else if (t === "\\")
        hunk.lines.push({ t, o: null, n: null, s: l.slice(1).trim() });
    }
  }
  return { hunks, binary };
};

// ---- join the changelog to the diffs

interface Entry {
  group: string;
  change: Change;
  from?: string;
  plan?: PlanRefs;
  summary: string;
  details?: string[];
  renamedTo?: string;
}
const entries = new Map<string, Entry>();
// SPEC.md is what the user approved, not build output, so the changelog never lists
// it; show it first.
const specFile = `${specDir}/SPEC.md`;
const specKind = kinds.get(specFile);
if (specKind)
  entries.set(specFile, {
    group: "The spec",
    change:
      specKind === "added"
        ? "added"
        : specKind === "deleted"
          ? "removed"
          : "changed",
    summary:
      "The spec this build implements. You approved it before the plan, so the changelog doesn't describe it.",
  });
for (const g of changelog.groups)
  for (const f of g.files) {
    entries.set(f.path, { ...f, group: g.title });
    if (f.from)
      entries.set(f.from, {
        group: g.title,
        change: "renamed",
        renamedTo: f.path,
        summary: `Renamed to \`${f.path}\`.`,
      });
  }
const order = [...entries.keys()];

// Skills are process, not application code, and the user doesn't review them here:
// leave their changes off the page unless a changelog lists them.
const SKIPPED = [".claude/skills/"];
const skipped = [...kinds.keys()].filter(
  (p) => !entries.has(p) && SKIPPED.some((dir) => p.startsWith(dir)),
);
for (const p of skipped) kinds.delete(p);

const expected: Record<Change, Kind> = {
  added: "added",
  changed: "modified",
  removed: "deleted",
  renamed: "added",
};
const problems: string[] = [];
for (const [path, e] of entries) {
  const kind = kinds.get(path);
  const want = e.renamedTo ? "deleted" : expected[e.change];
  if (!kind)
    problems.push(
      `\`${path}\` is in the changelog but has no changes since ${baseShort}.`,
    );
  else if (kind !== want)
    problems.push(
      `\`${path}\` is "${e.renamedTo ? "renamed" : e.change}" in the changelog, but git shows it ${kind}.`,
    );
}
const unlisted = [...kinds.keys()].filter((p) => !entries.has(p)).sort();
if (unlisted.length)
  problems.push(
    `${unlisted.length === 1 ? "1 changed file is" : `${unlisted.length} changed files are`} not in the changelog: ${unlisted.map((p) => `\`${p}\``).join(", ")}.`,
  );

const rank = (p: string) => (entries.has(p) ? order.indexOf(p) : order.length);
const files = [...kinds.entries()]
  .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
  .map(([path, kind]) => {
    const diff = untracked.has(path)
      ? git(["diff", "--no-index", "--", "/dev/null", path], [0, 1])
      : git(["diff", "--no-renames", base, "--", path]);
    const { hunks, binary } = parseDiff(diff);
    const lines = hunks.flatMap((h) => h.lines);
    const e = entries.get(path);
    return {
      path,
      kind,
      stage: stageOf(path),
      group: e?.group ?? "Not in the changelog",
      entry: e
        ? {
            change: e.change,
            from: e.from,
            renamedTo: e.renamedTo,
            plan: e.plan,
            summary: e.summary,
            details: e.details,
          }
        : null,
      add: lines.filter((l) => l.t === "+").length,
      del: lines.filter((l) => l.t === "-").length,
      binary,
      hunks,
    };
  });

// ---- write the page

// Names this changelog file across repos, so the page's saved approvals (localStorage,
// which other review pages may share) belong to this CHANGELOG.json and no other.
const repoName = (() => {
  try {
    const pkg: unknown = JSON.parse(
      readFileSync(`${repoRoot}package.json`, "utf8"),
    );
    const name = (pkg as { name?: unknown }).name;
    if (typeof name === "string" && name) return name;
  } catch {
    // No root package.json: fall back to the folder name.
  }
  return basename(repoRoot);
})();

const data = {
  changelog: `${repoName}:${specDir}/CHANGELOG.json`,
  spec: {
    id: changelog.id,
    name: changelog.name,
    title: changelog.title,
    built: changelog.built,
    summary: changelog.summary,
  },
  base: baseShort,
  problems,
  files,
};
// Inline as a JSON script: escape "<" so no "</script>" can close it early, and the
// two line separators JavaScript once treated as newlines.
const json = JSON.stringify(data)
  .replace(/</g, "\\u003c")
  .split(String.fromCharCode(0x2028))
  .join("\\u2028")
  .split(String.fromCharCode(0x2029))
  .join("\\u2029");
const page = readFileSync(here("./template.html"), "utf8").replace(
  "__DATA__",
  () => json,
);
mkdirSync(outDir, { recursive: true });
const outFile = `${outDir.replace(/\/+$/, "")}/index.html`;
writeFileSync(outFile, page);

const toReview = files.filter(
  (f) => f.stage === "unstaged" || f.stage === "partly staged",
).length;
console.log(`Wrote ${outFile}`);
console.log(`Title: Spec ${changelog.id} implementation review`);
console.log(
  `${files.length} files changed since ${baseShort}; ${toReview} not yet staged.`,
);
if (skipped.length)
  console.log(
    `Left out ${skipped.length} changed ${skipped.length === 1 ? "file" : "files"} under ${SKIPPED.join(", ")}.`,
  );
if (problems.length)
  console.log(`Changelog problems:\n  ${problems.join("\n  ")}`);
