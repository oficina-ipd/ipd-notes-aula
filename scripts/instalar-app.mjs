// npm run instalar-app — copia o app montado (desktop/dist) para a pasta Aplicativos do Mac.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform !== "darwin") {
  console.log("No Windows, rode o instalador .exe que está em desktop/dist.");
  process.exit(0);
}
const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(raiz, "desktop", "dist");
const origem = fs.existsSync(dist) && fs.readdirSync(dist).map((d) => path.join(dist, d, "ipd-notes.app")).find((p) => fs.existsSync(p));
if (!origem) {
  console.error("App ainda não montado. Rode antes: npm run app");
  process.exit(1);
}
const destinos = ["/Applications", path.join(os.homedir(), "Applications")];
for (const pasta of destinos) {
  try {
    fs.mkdirSync(pasta, { recursive: true });
    const alvo = path.join(pasta, "ipd-notes.app");
    fs.rmSync(alvo, { recursive: true, force: true });
    fs.cpSync(origem, alvo, { recursive: true, verbatimSymlinks: true });
    console.log(`Instalado em ${alvo}. Abra pelo Launchpad ou pelo Spotlight (ipd-notes).`);
    process.exit(0);
  } catch {
    /* sem permissão em /Applications: tenta ~/Applications */
  }
}
console.error("Não consegui copiar para Aplicativos. Arraste desktop/dist/mac-arm64/ipd-notes.app para lá.");
process.exit(1);
