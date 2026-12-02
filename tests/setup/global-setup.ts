/**
 * Creates a fresh SQLite database for integration tests by applying the
 * committed migrations. Runs once before the test workers start.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export default async function globalSetup() {
  const root = path.resolve(__dirname, "../..");
  const dbPath = path.join(root, "tests/tmp/test.db");
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  for (const suffix of ["", "-journal", "-wal", "-shm"]) fs.rmSync(dbPath + suffix, { force: true });

  // Let SQLite initialize the empty file when applying migrations.
  fs.writeFileSync(dbPath, "", { flag: "wx" });
  const url = `file:${dbPath.split(path.sep).join("/")}`;
  const prismaCli = path.join(root, "node_modules/prisma/build/index.js");
  execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: url },
    stdio: "pipe",
  });
}
