// node desktop/teste-copia.mjs
// Abre o app de verdade, com a janela ESCONDIDA, contra um site falso e uma pasta pessoal temporária, e confere:
// a cópia vai para a pasta nova, a antiga (em Documentos) fica intacta, as versões vêm junto, nada é regravado à toa,
// a nota salva no fim entra ao fechar, e fechar com o site lento não deixa nada pela metade.
// Nunca mostra janela, nunca usa a pasta pessoal de verdade e nunca fala com a internet.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "@playwright/test";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { zipSync } = require("fflate");
const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ipd-notes-copia-app-")));
const casa = path.join(temp, "casa");
const NOME = "ipd-notes (cópia online)";
const nova = path.join(casa, NOME);
const antiga = path.join(casa, "Documents", NOME);
const zipar = (notas) => zipSync(Object.fromEntries(Object.entries(notas).map(([c, t]) => [`ipd-notes/${c}`, new TextEncoder().encode(t)])));

fs.mkdirSync(path.join(antiga, ".versoes"), { recursive: true });
fs.writeFileSync(path.join(antiga, "Ideia.md"), "# velha\n");
fs.writeFileSync(path.join(antiga, ".versoes", "2026-01-02.zip"), zipar({ "Ideia.md": "# velha\n" }));
const foto = (raiz) => fs.readdirSync(raiz, { recursive: true }).sort().map((r) => [r, fs.statSync(path.join(raiz, r)).mtimeMs]);
const antigaAntes = foto(path.join(casa, "Documents"));

const site = { notas: { "Ideia.md": "# nova\n", "P/Outra.md": "outra\n" }, lento: false, pedidos: 0 };
const servidor = http.createServer((req, res) => {
  if (new URL(req.url, "http://local").pathname !== "/api/exportar") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end("<!doctype html><title>site falso</title>");
  }
  site.pedidos++;
  const zip = zipar(site.notas);
  res.writeHead(200, { "Content-Type": "application/zip" });
  if (!site.lento) return res.end(Buffer.from(zip));
  res.write(Buffer.from(zip.slice(0, 40))); // começa a responder e nunca termina
});
await new Promise((r) => servidor.listen(0, "127.0.0.1", r));
const dados = path.join(temp, "dados");
fs.mkdirSync(dados);
fs.writeFileSync(path.join(dados, "config.json"), JSON.stringify({ url: `http://127.0.0.1:${servidor.address().port}` }));

let app;
let passo = "abrir";
const matar = () => {
  try {
    app?.process().kill("SIGKILL");
  } catch {
    /* já saiu */
  }
};
const vigia = setTimeout(() => {
  console.error(`\nFALHOU: tempo esgotado em: ${passo}`);
  matar();
  process.exit(1);
}, 90_000);
const ok = (t) => console.log(`ok  ${t}`);
async function ate(condicao, oque) {
  for (let i = 0; i < 150; i++) {
    if (condicao()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`não aconteceu: ${oque}`);
}
const abrir = async () => {
  app = await _electron.launch({ executablePath: require("electron"), args: [aqui], env: { ...process.env, IPD_NOTES_TESTE_OCULTO: "1", IPD_NOTES_DADOS_APP: dados, IPD_NOTES_TESTE_CASA: casa } });
  await app.firstWindow();
};
/** Fecha como o Cmd+Q e devolve quanto demorou. */
const fechar = async () => {
  const saiu = new Promise((r) => app.process().once("exit", r));
  const inicio = Date.now();
  await app.evaluate(({ app: a }) => void setTimeout(() => a.quit(), 0)).catch(() => {});
  await saiu;
  return Date.now() - inicio;
};
const ler = (rel) => fs.readFileSync(path.join(nova, rel), "utf8");
const zips = () => fs.readdirSync(path.join(nova, ".versoes")).filter((n) => n.endsWith(".zip")).sort();
try {
  await abrir();
  assert.equal(await app.evaluate(({ app: a }) => a.getPath("home")), casa, "o teste não pode usar a pasta pessoal de verdade");
  passo = "primeira cópia";
  await ate(() => fs.existsSync(path.join(nova, ".versoes")) && zips().length === 2, "a cópia e a versão antiga na pasta nova");
  assert.deepEqual([ler("Ideia.md"), ler("P/Outra.md"), zips()[0]], ["# nova\n", "outra\n", "2026-01-02.zip"]);
  assert.deepEqual(foto(path.join(casa, "Documents")), antigaAntes);
  ok("a cópia vai para a pasta nova, as versões vêm junto e a pasta antiga fica intacta");

  passo = "fechar com nota recém-salva";
  const inoDaPasta = fs.statSync(nova).ino;
  const inoDaOutra = fs.statSync(path.join(nova, "P/Outra.md")).ino;
  site.notas = { ...site.notas, "Ideia.md": "# salva no fim\n" };
  await fechar();
  assert.equal(ler("Ideia.md"), "# salva no fim\n");
  assert.deepEqual([fs.statSync(nova).ino, fs.statSync(path.join(nova, "P/Outra.md")).ino], [inoDaPasta, inoDaOutra]);
  ok("ao fechar, só a nota que mudou é gravada, e ela entra na cópia");

  passo = "abrir sem novidade";
  const antes = foto(nova);
  const pedidos = site.pedidos;
  await abrir();
  await ate(() => site.pedidos > pedidos, "o pedido da cópia ao abrir");
  await fechar();
  assert.deepEqual(foto(nova), antes);
  ok("abrir e fechar sem novidade não toca em nenhum arquivo");

  passo = "fechar com o site lento";
  site.lento = true;
  site.notas = { "Ideia.md": "# não chegou\n" };
  await abrir();
  const demorou = await fechar();
  assert.ok(demorou < 8000, `fechou em ${demorou} ms`);
  assert.deepEqual(foto(nova), antes);
  assert.deepEqual(fs.readdirSync(casa).sort(), ["Documents", NOME].sort());
  assert.deepEqual(foto(path.join(casa, "Documents")), antigaAntes);
  ok(`com o site lento, fecha em ${(demorou / 1000).toFixed(1)} s e a cópia fica inteira, sem sobras`);
  console.log("\nTudo certo na cópia.");
} catch (e) {
  console.error(`\nFALHOU em: ${passo}\n`);
  console.error(e);
  process.exitCode = 1;
} finally {
  matar();
  clearTimeout(vigia);
  servidor.closeAllConnections?.();
  await new Promise((r) => servidor.close(r));
  fs.rmSync(temp, { recursive: true, force: true });
}
