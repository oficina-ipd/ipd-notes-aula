import { defineConfig } from "vitest/config";
import path from "node:path";
import fs from "node:fs";

// Lê .env.teste-online (fora do Git) para o teste contra o Supabase de verdade.
const env: Record<string, string> = { IPD_NOTES_TESTE_ONLINE: "1" };
const arquivo = path.resolve(__dirname, ".env.teste-online");
if (fs.existsSync(arquivo)) {
  for (const linha of fs.readFileSync(arquivo, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(linha);
    if (m && !linha.trim().startsWith("#")) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: { environment: "node", include: ["tests/online/**/*.test.ts"], env, testTimeout: 60_000, pool: "forks", fileParallelism: false },
});
