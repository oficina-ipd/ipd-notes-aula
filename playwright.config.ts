import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// Cada execução usa uma pasta de notas nova e vazia, longe das suas notas de verdade.
process.env.IPD_E2E_DIR ??= path.join(os.tmpdir(), `ipd-notes-e2e-${Date.now()}`);
const PORTA = 3299;

export default defineConfig({
  testDir: "tests/e2e",
  globalTeardown: "./tests/e2e/limpar.ts",
  timeout: 60_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: `http://127.0.0.1:${PORTA}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next dev -H 127.0.0.1 -p ${PORTA}`,
    url: `http://127.0.0.1:${PORTA}/api/saude`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      IPD_NOTES_DIR: path.join(process.env.IPD_E2E_DIR, "notas"),
      IPD_NOTES_INDEX_DIR: path.join(process.env.IPD_E2E_DIR, "cache"),
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
