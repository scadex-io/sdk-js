import { defineConfig } from "vitest/config"

// The package's own test setup, so `pnpm test` behaves the same here, in CI and inside the platform workspace (where
// Vitest would otherwise pick up the workspace root's config). Tests run in Node; a test that needs a DOM opts in with
// a `// @vitest-environment jsdom` comment on its first line.
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
    coverage: {
      provider: "v8",
      include: ["src/**"],
      exclude: ["src/**/*.test.{ts,tsx}", "src/**/*.d.ts"],
      reporter: ["text", "lcov"],
      reportsDirectory: "./coverage",
      // Well under what the suite reaches (it is above 98%), so only a real loss of tests fails the build, not a few new lines.
      thresholds: { statements: 90, branches: 85, functions: 85, lines: 90 },
    },
  },
})
