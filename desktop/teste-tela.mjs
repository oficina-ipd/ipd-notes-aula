// node desktop/teste-tela.mjs
// Abre o app de verdade, com a janela ESCONDIDA, contra um site falso local e uma árvore temporária:
// confere window.ipdNotesApp, o item do menu, a tela de procurar, a importação (com o cookie da janela) e a volta ao site.
// Nunca mostra janela, nunca lê a pasta pessoal de verdade e nunca fala com a internet.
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ipd-notes-tela-"));
const casa = path.join(temp, "casa");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

function escrever(rel, conteudo) {
  const abs = path.join(casa, ...rel.split("/"));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, conteudo);
}
escrever("Documents/Cofre/.obsidian/app.json", "{}");
escrever("Documents/Cofre/Ideia.md", "# Ideia\n\n![foto](img/foto.png)\n");
escrever("Documents/Cofre/img/foto.png", PNG);
escrever("Documents/Cofre/Perigosa.md", 'Olá <b>mundo</b> <img src=x onerror="document.title=\'invadido\'"> fim\n');
escrever("Documents/Cofre/Diário.markdown", "Hoje choveu.\n");
escrever("Documents/Receitas/Bolo.md", "Bolo de cenoura.\n");
escrever("Documents/projeto/package.json", "{}");
escrever("Documents/projeto/README.md", "# projeto\n");
escrever("Documents/vazio.md", "");
escrever("Documents/trabalho/solta.md", "Anotação no meio do código.\n");
escrever("Documents/trabalho/app/package.json", "{}");
escrever("Documents/trabalho/app/README.md", "# app\n");
escrever("Documents/node_modules/x/README.md", "não entra");

// Site falso: a página inicial entrega o cookie de login; /api/importar só aceita com ele.
const visto = { pedidos: [], modo: "normal" };
const servidor = http.createServer((req, res) => {
  const pedacos = [];
  req.on("data", (p) => pedacos.push(p));
  req.on("end", async () => {
    const json = (status, corpo) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(corpo));
    };
    const caminho = new URL(req.url, "http://local").pathname;
    if (caminho === "/api/exportar") return json(401, { erro: "Entre na sua conta para ver as notas." }); // sem cópia nos testes
    if (caminho === "/api/importar" && req.method === "POST") {
      const corpo = Buffer.concat(pedacos);
      const pedido = { bytes: corpo.length, cabecalho: req.headers["x-ipd-notes"], cookie: req.headers.cookie || "", caminhos: [], continuar: null };
      visto.pedidos.push(pedido);
      if (visto.modo === "sem-login" || !pedido.cookie.includes("sessao=valida")) return json(401, { erro: "Entre na sua conta para ver as notas.", codigo: "NaoAutenticado" });
      if (pedido.cabecalho !== "1") return json(403, { erro: "Pedido sem a identificação do app." });
      const form = await new Request("http://local/", { method: "POST", headers: { "content-type": req.headers["content-type"] }, body: corpo }).formData();
      pedido.caminhos = form.getAll("caminho");
      pedido.continuar = form.get("continuar");
      const grupo = pedido.caminhos[0].split("/")[0];
      return json(200, { pasta: pedido.continuar || `importadas/${grupo}`, notas: pedido.caminhos.filter((c) => c.endsWith(".md")).length, imagens: pedido.caminhos.filter((c) => c.endsWith(".png")).length, ignorados: 0, renomeadas: 0 });
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Set-Cookie": "sessao=valida; Path=/; HttpOnly" });
    res.end("<!doctype html><title>site falso</title><h1>site falso</h1>");
  });
});
await new Promise((r) => servidor.listen(0, "127.0.0.1", r));
const porta = servidor.address().port;
const site = `http://127.0.0.1:${porta}`;

const dados = path.join(temp, "dados");
fs.mkdirSync(dados, { recursive: true });
fs.writeFileSync(path.join(dados, "config.json"), JSON.stringify({ url: site, pastaDaCopia: path.join(temp, "copia") }));

let app;
let passo = "abrir o app";
// Trava de segurança: se algo emperrar, o app escondido é encerrado à força e o teste falha (nada fica rodando).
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
  fs.rmSync(temp, { recursive: true, force: true });
  process.exit(1);
}, 120_000);
const ok = (texto) => console.log(`ok  ${texto}`);
try {
  app = await _electron.launch({
    executablePath: require("electron"),
    args: [aqui],
    env: { ...process.env, IPD_NOTES_TESTE_OCULTO: "1", IPD_NOTES_DADOS_APP: dados, IPD_NOTES_VARRER_RAIZ: casa },
  });
  const pagina = await app.firstWindow();
  // A janela fica escondida: os cliques vão por script, sem depender de a página estar sendo desenhada.
  const clicar = (id) => pagina.evaluate((i) => document.getElementById(i).click(), id);
  const texto = (id) => pagina.evaluate((i) => document.getElementById(i).textContent, id);
  const aparece = (id) => pagina.waitForFunction((i) => document.getElementById(i) && !document.getElementById(i).hidden, id, { timeout: 15_000 });
  const carregar = (url) => app.evaluate(({ BrowserWindow }, u) => BrowserWindow.getAllWindows()[0].loadURL(u), url);
  const peloMenu = () =>
    app.evaluate(({ Menu }) => {
      const notas = Menu.getApplicationMenu().items.find((i) => i.label === "Notas");
      const item = notas.submenu.items.find((i) => i.label === "Procurar notas no computador…");
      item.click();
      return item.label;
    });

  passo = "janela escondida";
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((j) => j.isVisible())), false);
  ok("a janela não aparece na tela");

  passo = "window.ipdNotesApp no site configurado";
  await pagina.waitForURL(`${site}/`);
  assert.deepEqual(await pagina.evaluate(() => [typeof window.ipdNotesApp, Object.keys(window.ipdNotesApp), typeof window.ipdNotesApp.procurarNotas, typeof window.ipdNotes]), ["object", ["procurarNotas"], "function", "undefined"]);
  ok("o site configurado recebe só window.ipdNotesApp.procurarNotas");

  passo = "outra origem fica sem a ponte";
  await carregar(`http://localhost:${porta}/`);
  await pagina.waitForURL(`http://localhost:${porta}/`);
  assert.deepEqual(await pagina.evaluate(() => [typeof window.ipdNotesApp, typeof window.ipdNotes]), ["undefined", "undefined"]);
  ok("outra origem não recebe nada");

  passo = "procurarNotas() abre a tela";
  await carregar(`${site}/`);
  await pagina.waitForURL(`${site}/`);
  assert.equal(await pagina.evaluate(() => window.ipdNotesApp.procurarNotas()), undefined);
  await pagina.waitForURL(/procurar\.html$/);
  assert.deepEqual(await pagina.evaluate(() => [typeof window.ipdNotes.varrer, typeof window.ipdNotesApp]), ["function", "undefined"]);
  assert.match(await pagina.evaluate(() => document.querySelector("header small").textContent), /Nada é apagado nem alterado.*importadas\//);
  ok("window.ipdNotesApp.procurarNotas() abre a tela de procurar");

  passo = "procurar";
  await clicar("procurar");
  await aparece("tela-resultado");
  assert.equal(await texto("resumo"), "Achei 6 notas em 4 pastas (e 2 arquivos de documentação de código, que deixei de fora). Sugiro importar 4.");
  assert.equal(await texto("importar"), "Importar 4 notas");
  const colecoes = () => pagina.evaluate(() => [...document.querySelectorAll(".colecao")].map((c) => [c.querySelector(".nome span").textContent, c.querySelector(".conta").textContent, c.querySelector(".cabeca input").checked]));
  assert.deepEqual(await colecoes(), [["Cofre", "3 de 3", true], ["Receitas", "1 de 1", true], ["Documentos", "0 de 1", false], ["trabalho", "0 de 1", false]]);
  assert.equal(await pagina.evaluate(() => [...document.querySelectorAll(".colecao")].at(-1).querySelector(".etiqueta.atencao").textContent), "Pasta de trabalho com código");
  ok("resultado: resumo, coleções e sugestões (pasta de trabalho desmarcada)");

  passo = "documentação de código recolhida";
  assert.equal(await texto("texto-codigo"), "Documentação de código: 2 arquivos em 2 repositórios (não sugeridos)");
  assert.deepEqual(await pagina.evaluate(() => [document.getElementById("linha-codigo").hidden, document.getElementById("lista-codigo").hidden, document.getElementById("lista-codigo").childElementCount, document.querySelectorAll(".arquivo").length]), [false, true, 0, 0]);
  await clicar("mostrar-codigo");
  assert.deepEqual((await colecoes()).slice(4), [["app", "0 de 1", false], ["projeto", "0 de 1", false]]);
  // Mesmo com os repositórios na tela, nenhum arquivo vira linha antes de a coleção ser expandida.
  assert.deepEqual(await pagina.evaluate(() => [document.getElementById("lista-codigo").childElementCount, document.querySelectorAll(".arquivo").length, document.getElementById("mostrar-codigo").textContent]), [2, 0, "Esconder"]);
  await clicar("tudo");
  assert.equal(await texto("importar"), "Importar 8 notas");
  await clicar("mostrar-codigo");
  assert.equal((await colecoes()).length, 4);
  // Com os repositórios escondidos: "Marcar só as sugeridas" tira o que ficou marcado neles; "Marcar tudo" não os alcança.
  await clicar("so-sugeridas");
  assert.equal(await texto("importar"), "Importar 4 notas");
  ok("repositórios ficam numa linha recolhida; só são desenhados depois de “Mostrar”");

  passo = "texto de arquivo nunca vira HTML";
  await pagina.evaluate(() => document.querySelector(".colecao .abrir").click());
  const linhas = await pagina.evaluate(() => [...document.querySelectorAll(".colecao.aberta .arquivo")].map((a) => [a.querySelector(".rel span").textContent, a.querySelector(".previa").textContent, a.querySelector("input").checked]));
  assert.deepEqual(linhas.map((l) => l[0]), ["Diário.markdown", "Ideia.md", "Perigosa.md"]);
  assert.match(linhas[2][1], /<b>mundo<\/b> <img src=x/);
  assert.deepEqual(await pagina.evaluate(() => [document.querySelectorAll("main img, main b").length, document.title.includes("invadido")]), [0, false]);
  ok("prévia com HTML aparece como texto");

  passo = "filtro e botões de marcar";
  await pagina.evaluate(() => {
    const f = document.getElementById("filtro");
    f.value = "BOLO";
    f.dispatchEvent(new Event("input"));
  });
  await pagina.waitForFunction(() => document.querySelectorAll(".colecao").length === 1);
  assert.equal(await pagina.evaluate(() => document.querySelector(".colecao .nome span").textContent), "Receitas");
  await pagina.evaluate(() => {
    const f = document.getElementById("filtro");
    f.value = "";
    f.dispatchEvent(new Event("input"));
  });
  await pagina.waitForFunction(() => document.querySelectorAll(".colecao").length === 4);
  await clicar("limpar");
  assert.deepEqual([await texto("importar"), await pagina.evaluate(() => document.getElementById("importar").disabled)], ["Importar 0 notas", true]);
  await clicar("tudo");
  assert.equal(await texto("importar"), "Importar 6 notas");
  await clicar("so-sugeridas");
  assert.equal(await texto("importar"), "Importar 4 notas");
  ok("filtro, Limpar, Marcar tudo e Marcar só as sugeridas");

  passo = "importar sem login";
  visto.modo = "sem-login";
  await clicar("importar");
  await aparece("tela-resumo");
  assert.equal(await texto("titulo-resumo"), "Entre na sua conta primeiro");
  assert.equal(visto.pedidos.length, 1);
  ok("401: “Entre na sua conta primeiro” e para");

  passo = "importar";
  visto.modo = "normal";
  visto.pedidos.length = 0;
  await clicar("voltar-lista");
  await aparece("tela-resultado");
  assert.equal(await texto("importar"), "Importar 4 notas");
  await clicar("importar");
  await aparece("tela-resumo");
  assert.equal(await texto("titulo-resumo"), "Importação concluída");
  assert.match(await texto("contagens"), /^4 notas importadas1 imagem que as notas usam0 com o nome trocado.*0 ignoradas.*0 grandes demais.*0 com erro/);
  assert.match(await texto("destinos"), /Cofre → importadas\/Cofre\/ \(3 notas\)Receitas → importadas\/Receitas\/ \(1 nota\)/);
  assert.deepEqual(visto.pedidos.map((p) => [p.cabecalho, p.cookie.includes("sessao=valida"), p.continuar, p.bytes < 3.5 * 1024 * 1024]), [["1", true, null, true], ["1", true, null, true]]);
  assert.deepEqual(visto.pedidos.map((p) => p.caminhos), [["Cofre/Diário.md", "Cofre/Ideia.md", "Cofre/img/foto.png", "Cofre/Perigosa.md"], ["Receitas/Bolo.md"]]);
  ok("importação pelo fetch da sessão: cabeçalho, cookie de login, caminhos e imagem citada");

  passo = "ver no site";
  await clicar("ver");
  await pagina.waitForURL(`${site}/?pasta=importadas`);
  ok("“Ver no ipd-notes” volta para <site>/?pasta=importadas");

  passo = "menu";
  assert.equal(await peloMenu(), "Procurar notas no computador…");
  await pagina.waitForURL(/procurar\.html$/);
  await pagina.waitForFunction(() => window.ipdNotes !== undefined);
  // Depois de importar, a lista antiga não volta sozinha: a tela começa do início.
  await pagina.waitForTimeout(300);
  assert.equal(await pagina.evaluate(() => document.getElementById("tela-inicio").hidden), false);
  await clicar("voltar");
  await pagina.waitForURL(`${site}/`);
  ok("menu Notas → Procurar notas no computador… abre a tela; “Voltar para as notas” volta ao site");

  passo = "nota com texto pendente";
  // O site segura a saída da página enquanto grava uma nota (beforeunload). A tela de procurar abre mesmo assim.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.executeJavaScript('window.addEventListener("beforeunload", (e) => { e.preventDefault(); e.returnValue = "x"; }); document.title = "segurando"', true));
  // Sem esperar o loadURL: quando a página segura a saída, ele não termina nunca.
  await app.evaluate(({ BrowserWindow }, u) => void BrowserWindow.getAllWindows()[0].loadURL(u).catch(() => {}), `${site}/outra`);
  await pagina.waitForTimeout(800);
  assert.deepEqual([await pagina.title(), pagina.url()], ["segurando", `${site}/`], "o site falso segura a saída de verdade");
  await peloMenu();
  await pagina.waitForURL(/procurar\.html$/);
  ok("com nota pendente no site (beforeunload), a tela de procurar abre mesmo assim");

  assert.equal(fs.existsSync(path.join(temp, "copia")), false, "o teste não grava cópia nenhuma");
  console.log("\nTudo certo na tela.");
} catch (e) {
  console.error(`\nFALHOU em: ${passo}\n`);
  console.error(e);
  process.exitCode = 1;
} finally {
  if (app) await Promise.race([app.close().catch(() => {}), new Promise((r) => setTimeout(r, 10_000))]);
  matar();
  clearTimeout(vigia);
  servidor.closeAllConnections?.();
  await new Promise((r) => servidor.close(r));
  fs.rmSync(temp, { recursive: true, force: true });
}
