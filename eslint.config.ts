import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  { ignores: ["**/node_modules/", "**/dist/", "**/pgdata/"] },
  {
    files: ["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts"],
    languageOptions: { parser: tseslint.parser },
    rules: {
      // Relative imports name the real source file: `./schema.ts`, never `./schema.js`
      // or `./schema`. tsc rewrites them to .js on emit (rewriteRelativeImportExtensions);
      // Node's type stripping and Vite both need the real name. See CLAUDE.md.
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: String.raw`^\.\.?(?:/.*)?(?<!\.(?:[cm]?tsx?|json))$`,
              message:
                "Relative imports must name the real file with its extension, e.g. './schema.ts' (not './schema.js' or './schema').",
            },
          ],
        },
      ],
    },
  },
);
