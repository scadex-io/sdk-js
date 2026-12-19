import js from "@eslint/js"
import eslintConfigPrettier from "eslint-config-prettier"
import onlyWarn from "eslint-plugin-only-warn"
import tseslint from "typescript-eslint"

// The rules the platform repository lints its packages with (packages/eslint-config), kept here so this repository lints on its own.
export default [
  js.configs.recommended,
  eslintConfigPrettier,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      indent: ["error", 2],
    },
  },
  { plugins: { onlyWarn } },
  { ignores: ["dist/**"] },
]
