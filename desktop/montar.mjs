// npm run montar (dentro de desktop/) — monta o app.
// 1. Grava o endereço do site (IPD_NOTES_URL do .env da raiz) como padrão.
// 2. Gera o ícone .icns (macOS).  3. Monta com electron-builder.
// 4. No Mac: assinatura local (ad-hoc), para o app abrir no próprio computador sem aviso.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, "..");
const rodar = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: "inherit", cwd: aqui, ...opts });

function lerEnv() {
  const env = {};
  const arquivo = path.join(raiz, ".env");
  if (!fs.existsSync(arquivo)) return env;
  for (const linha of fs.readFileSync(arquivo, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(linha);
    if (m && !linha.trim().startsWith("#")) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return env;
}

const url = process.env.IPD_NOTES_URL || lerEnv().IPD_NOTES_URL || "";
fs.writeFileSync(path.join(aqui, "padrao.json"), JSON.stringify(url ? { url } : {}, null, 2));
console.log(url ? `Endereço padrão: ${url}` : "Sem IPD_NOTES_URL: o app vai pedir o endereço na primeira vez.");

const icone = path.join(raiz, "public/icones/icone-mac-1024.png");
fs.mkdirSync(path.join(aqui, "build"), { recursive: true });
fs.copyFileSync(path.join(raiz, "public/icones/icone-512.png"), path.join(aqui, "build/icon.png"));
if (process.platform === "darwin") {
  const conjunto = path.join(os.tmpdir(), `ipd-notes-${Date.now()}.iconset`);
  fs.mkdirSync(conjunto);
  for (const t of [16, 32, 64, 128, 256, 512]) {
    rodar("sips", ["-z", String(t), String(t), icone, "--out", path.join(conjunto, `icon_${t}x${t}.png`)], { stdio: "ignore" });
    rodar("sips", ["-z", String(t * 2), String(t * 2), icone, "--out", path.join(conjunto, `icon_${t}x${t}@2x.png`)], { stdio: "ignore" });
  }
  rodar("iconutil", ["-c", "icns", conjunto, "-o", path.join(aqui, "build/icon.icns")]);
  fs.rmSync(conjunto, { recursive: true, force: true });
}

const alvo = process.platform === "darwin" ? ["--mac", "dir", "dmg"] : process.platform === "win32" ? ["--win"] : ["--linux", "AppImage"];
rodar(path.join(aqui, "node_modules/.bin/electron-builder"), [...alvo, "--publish", "never"], { env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: "false" } });

if (process.platform === "darwin") {
  const app = fs.readdirSync(path.join(aqui, "dist")).map((d) => path.join(aqui, "dist", d, "ipd-notes.app")).find((p) => fs.existsSync(p));
  if (app) {
    rodar("codesign", ["--force", "--deep", "--sign", "-", app]);
    console.log(`\nPronto: ${app}\nPara instalar, arraste para Aplicativos (ou rode: npm run instalar-app na raiz).`);
  }
}
