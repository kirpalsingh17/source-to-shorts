import path from "node:path";
import { defineConfig } from "vitest/config";

// Integration tests run against a throwaway SQLite database created by
// tests/setup/global-setup.ts. The URL is fixed here so both the setup step
// and the test workers see the same file.
const TEST_DB = path.resolve(__dirname, "tests/tmp/test.db");
const TEST_DB_URL = `file:${TEST_DB.split(path.sep).join("/")}`;
process.env.DATABASE_URL = TEST_DB_URL;
process.env.AI_MODE = "demo";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
      // `server-only` throws outside a React Server Component runtime; tests
      // import pure modules, so the guard is replaced with a no-op.
      "server-only": path.resolve(__dirname, "tests/stubs/server-only.ts"),
    },
  },
  test: {
    environment: "node",
    pool: "forks",
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/setup/global-setup.ts"],
    env: {
      DATABASE_URL: TEST_DB_URL,
      AI_MODE: "demo",
    },
    testTimeout: 30_000,
  },
});
