import fs from "node:fs";
import path from "node:path";

/** Raiz do projeto ipd-notes (funciona de qualquer pasta, inclusive quando o MCP é aberto por outro app). */
export const RAIZ_DO_PROJETO = path.resolve(import.meta.dirname, "..");

/** Lê o .env do projeto, se existir, sem sobrescrever variáveis já definidas. */
export function carregarAmbiente() {
  const arquivo = path.join(RAIZ_DO_PROJETO, ".env");
  if (!fs.existsSync(arquivo)) return;
  for (const linha of fs.readFileSync(arquivo, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(linha);
    if (!m || linha.trim().startsWith("#")) continue;
    const valor = m[2].replace(/^(['"])(.*)\1$/, "$2");
    if (process.env[m[1]] === undefined) process.env[m[1]] = valor;
  }
}

/** Silencia o aviso "SQLite is an experimental feature" do Node 22. */
export function silenciarAvisoDoSqlite() {
  const original = process.emitWarning.bind(process);
  process.emitWarning = ((aviso: string | Error, ...resto: unknown[]) => {
    const texto = typeof aviso === "string" ? aviso : aviso.message;
    if (/SQLite is an experimental feature/.test(texto)) return;
    return (original as (...a: unknown[]) => void)(aviso, ...resto);
  }) as typeof process.emitWarning;
}
