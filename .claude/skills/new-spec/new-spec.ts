// Usage: node new-spec.ts <name> [title]
// Creates specs/<NNN>-<name>/SPEC.md from template.md, where NNN is one more
// than the highest existing spec ID. Prints the created path.
// Runs on Node's built-in type stripping; `tsc -p` this folder to type-check it.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { fileURLToPath } from "node:url";

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));
const specsDir = here("../../../specs/");

const [rawName, rawTitle] = process.argv.slice(2);
const name = (rawName ?? "")
  .trim()
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, "-")
  .replace(/^-+|-+$/g, "");
if (!name) {
  console.error("Usage: node new-spec.ts <name> [title]");
  process.exit(1);
}

const existing: string[] = existsSync(specsDir)
  ? readdirSync(specsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^\d{3}(-|$)/.test(d.name))
      .map((d) => d.name)
  : [];

const clash = existing.find((d) => d.replace(/^\d{3}-?/, "") === name);
if (clash) {
  console.error(`A spec named "${name}" already exists: specs/${clash}`);
  process.exit(1);
}

const next = Math.max(0, ...existing.map((d) => Number(d.slice(0, 3)))) + 1;
const id = String(next).padStart(3, "0");
const title =
  rawTitle?.trim() ||
  name.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());

const dir = `${specsDir}${id}-${name}`;
mkdirSync(dir, { recursive: true });
const spec = readFileSync(here("./template.md"), "utf8")
  .replaceAll("{{ID}}", id)
  .replaceAll("{{NAME}}", name)
  .replaceAll("{{TITLE}}", title);
writeFileSync(`${dir}/SPEC.md`, spec);
console.log(`specs/${id}-${name}/SPEC.md`);
