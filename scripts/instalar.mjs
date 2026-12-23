// npm run instalar — instala dependências, se faltarem, e sobe o site do comprador.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [maior, menor] = process.versions.node.split(".").map(Number);
if (!(maior > 22 || (maior === 22 && menor >= 13))) {
  console.error("Precisa do Node.js 22.13 ou mais novo. Nada foi criado.");
  process.exit(1);
}
if (!existsSync(path.join(raiz, "node_modules", "tsx"))) {
  const inst = spawnSync("npm", ["ci"], { cwd: raiz, stdio: "inherit" });
  if (inst.status !== 0) process.exit(inst.status ?? 1);
}
const tsx = path.join(raiz, "node_modules", ".bin", "tsx");
const rodou = spawnSync(tsx, ["scripts/instalar.ts", ...process.argv.slice(2)], { cwd: raiz, stdio: "inherit" });
process.exit(rodou.status ?? 1);
