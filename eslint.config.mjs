import { defineConfig, globalIgnores } from "eslint/config";
import prettier from "eslint-config-prettier/flat";

export default defineConfig([
  {
    files: ["**/*.{js,mjs,cjs}"],
  },
  prettier,
  globalIgnores([
    ".next/**",
    ".local/**",
    "coverage/**",
    "dist/**",
    "node_modules/**",
    "out/**",
    "src/generated/**",
    "next-env.d.ts",
    "**/*.{ts,tsx,mts,cts}",
  ]),
]);
