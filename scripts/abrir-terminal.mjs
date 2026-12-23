// Abre o Terminal com o instalar. Encaminha os argumentos sem montar o osascript aqui.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tsx = path.join(raiz, "node_modules", ".bin", "tsx");
const rodou = spawnSync(tsx, ["scripts/abrir-terminal.ts", ...process.argv.slice(2)], { cwd: raiz, stdio: "inherit" });
process.exit(rodou.status ?? 1);
