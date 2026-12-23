#!/usr/bin/env node
/**
 * npm run local — o único comando para usar o ipd-notes.
 * 1. Confere o Node.  2. Instala as dependências se faltarem.  3. Verifica a máquina.
 * 4. Monta o app se o código mudou.  5. Liga em http://127.0.0.1:3210 e abre o navegador.
 * Com --dev, liga o modo de desenvolvimento (recarrega ao mudar o código).
 * Escrito em JavaScript puro para rodar antes de qualquer dependência existir.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dev = process.argv.includes("--dev");
const windows = process.platform === "win32";
const bin = (nome) => path.join(raiz, "node_modules", ".bin", windows ? `${nome}.cmd` : nome);

lerEnv();
const porta = Number(process.env.PORT || 3210);
const endereco = `http://127.0.0.1:${porta}`;

const [maior, menor] = process.versions.node.split(".").map(Number);
if (maior < 22 || (maior === 22 && menor < 13)) {
  falhar(`Seu Node.js é ${process.versions.node}. O ipd-notes precisa do 22.13 ou mais novo: https://nodejs.org (versão LTS).`);
}

if (!fs.existsSync(bin("next"))) {
  console.log("Instalando o que o ipd-notes precisa (só na primeira vez, leva 1 ou 2 minutos)…");
  rodar(windows ? "npm.cmd" : "npm", ["install", "--no-audit", "--no-fund"]);
}

rodar(bin("tsx"), ["scripts/doctor.ts", "--silencioso"], { NODE_NO_WARNINGS: "1" });

if (await jaEstaRodando()) {
  console.log(`O ipd-notes já está aberto em ${endereco}`);
  abrirNavegador();
  process.exit(0);
}

if (!dev && precisaMontar()) {
  console.log("Preparando o app (só quando o código muda)…");
  rodar(bin("next"), ["build"], { NEXT_TELEMETRY_DISABLED: "1", NODE_NO_WARNINGS: "1" });
}

const servidor = spawn(bin("next"), [dev ? "dev" : "start", "-H", "127.0.0.1", "-p", String(porta)], {
  cwd: raiz,
  stdio: ["inherit", "pipe", "inherit"],
  env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", NODE_NO_WARNINGS: "1" },
  shell: windows,
});
servidor.stdout.on("data", (d) => {
  const texto = String(d);
  if (/EADDRINUSE/.test(texto)) falhar(`A porta ${porta} está ocupada. Use outra: PORT=3211 npm run local`);
  if (dev) process.stdout.write(texto);
});
servidor.on("exit", (codigo) => process.exit(codigo ?? 0));
for (const sinal of ["SIGINT", "SIGTERM"]) process.on(sinal, () => servidor.kill(sinal));

for (let i = 0; i < 120; i++) {
  if (await jaEstaRodando()) {
    console.log(`\n  ipd-notes pronto: ${endereco}\n  Suas notas: ${await pastaDasNotas()}\n  Para fechar: Ctrl+C neste terminal.\n`);
    abrirNavegador();
    break;
  }
  await new Promise((r) => setTimeout(r, 500));
}

// ───────── apoio ─────────

function rodar(comando, args, env = {}) {
  const r = spawnSync(comando, args, { cwd: raiz, stdio: "inherit", env: { ...process.env, ...env }, shell: windows });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

function falhar(msg) {
  console.error(`\n✗ ${msg}\n`);
  process.exit(1);
}

async function jaEstaRodando() {
  try {
    const r = await fetch(`${endereco}/api/saude`, { signal: AbortSignal.timeout(1500) });
    return r.ok && (await r.json()).ok === true;
  } catch {
    return false;
  }
}

async function pastaDasNotas() {
  try {
    return (await (await fetch(`${endereco}/api/saude`)).json()).pasta;
  } catch {
    return "?";
  }
}

function precisaMontar() {
  const marca = path.join(raiz, ".next", "BUILD_ID");
  if (!fs.existsSync(marca)) return true;
  const montadoEm = fs.statSync(marca).mtimeMs;
  const fontes = ["app", "src", "middleware.ts", "next.config.ts", "package.json", "package-lock.json"];
  const maisNovo = (p) => {
    const abs = path.join(raiz, p);
    if (!fs.existsSync(abs)) return 0;
    const st = fs.statSync(abs);
    if (!st.isDirectory()) return st.mtimeMs;
    return Math.max(st.mtimeMs, ...fs.readdirSync(abs).map((f) => maisNovo(path.join(p, f))));
  };
  return Math.max(...fontes.map(maisNovo)) > montadoEm;
}

function abrirNavegador() {
  if (process.env.IPD_NOTES_ABRIR === "0") return;
  const cmd = process.platform === "darwin" ? "open" : windows ? "cmd" : "xdg-open";
  const args = windows ? ["/c", "start", "", endereco] : [endereco];
  const avisar = () => console.log(`Abra no navegador: ${endereco}`);
  try {
    const filho = spawn(cmd, args, { stdio: "ignore", detached: true });
    // Comando ausente chega como evento, não como exceção: sem isto o app inteiro cai.
    filho.on("error", avisar);
    filho.unref();
  } catch {
    avisar();
  }
}

function lerEnv() {
  const arquivo = path.join(raiz, ".env");
  if (!fs.existsSync(arquivo)) return;
  for (const linha of fs.readFileSync(arquivo, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(linha);
    if (!m || linha.trim().startsWith("#")) continue;
    if (process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}
