// node desktop/teste-varredura.mjs
// (a) Varredura: monta uma árvore temporária e confere agrupamento, sugestões e imagens.
// (b) Envio: sobe um servidor falso que imita POST /api/importar e confere os lotes.
// Não usa Electron, não lê a pasta pessoal de verdade e não fala com a internet.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { varrer, itensParaEnviar, previaDe, referenciasDeImagem, nomeDoGrupo, raizPadrao } = require("./varredura.js");
const { importarSelecao, enviarGrupo, caberNoServidor, LIMITE_DA_REQUISICAO, LIMITE_DO_LOTE, MENSAGEM_SEM_LOGIN } = require("./envio.js");

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ipd-notes-varredura-"));
const casa = path.join(temp, "casa");
let feitos = 0;
const fases = [];
const teste = (nome, fn) => fases.push({ nome, fn });

// Menor PNG válido (1×1), para a imagem citada numa nota.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

function escrever(rel, conteudo = "# Título\n\nTexto.\n", raiz = casa) {
  const abs = path.join(raiz, ...rel.split("/"));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, conteudo);
  return abs;
}

function montarArvore() {
  escrever("solta-na-raiz.md", "Uma nota solta na pasta pessoal.\n");

  // Cofre do Obsidian dentro de Documentos.
  escrever("Documents/Obsidian Pessoal/.obsidian/app.json", "{}");
  escrever("Documents/Obsidian Pessoal/.obsidian/escondida.md", "não entra");
  escrever(
    "Documents/Obsidian Pessoal/Projetos/Ideia.md",
    "---\ntags: [ideia]\n---\n\n# Ideia de **loja**\n\n![foto](../img/foto.png)\n![de fora](https://exemplo.com/x.png)\n![fuga](../../fora.png)\n![sumida](../img/nao-existe.png)\n![com espaço](<../img/foto dois.png> \"título\")\n",
  );
  escrever("Documents/Obsidian Pessoal/img/foto.png", PNG);
  escrever("Documents/Obsidian Pessoal/img/foto dois.png", PNG);
  escrever("Documents/Obsidian Pessoal/img/solta.png", PNG); // ninguém cita: não vai
  escrever("Documents/fora.png", PNG); // fora da raiz do cofre: não vai
  escrever("Documents/Obsidian Pessoal/Diário.markdown", "\n\n- [ ] comprar [pão](https://x.y) e [[Leite|leite]]\n");
  escrever("Documents/Obsidian Pessoal/README.md", "Sobre este cofre.\n");
  escrever("Documents/Obsidian Pessoal/plugin-dev/package.json", "{}");
  escrever("Documents/Obsidian Pessoal/plugin-dev/anotacoes.md", "Notas do plugin.\n");

  // Pasta comum de notas, com node_modules no meio.
  escrever("Documents/Receitas/Bolo.md", "Bolo de cenoura.\n");
  escrever("Documents/Receitas/sub/Pão.md", "```\ncódigo\n```\n> Pão **caseiro**\n");
  escrever("Documents/Receitas/node_modules/pacote/README.md", "não entra");

  // Repositório de código, com um cofre dentro.
  escrever("Documents/meu-projeto/.git/HEAD", "ref: refs/heads/main\n");
  escrever("Documents/meu-projeto/package.json", "{}");
  escrever("Documents/meu-projeto/README.md", "# meu-projeto\n");
  escrever("Documents/meu-projeto/docs/guia.md", "Guia de uso.\n");
  escrever("Documents/meu-projeto/node_modules/pacote/README.md", "não entra");
  escrever("Documents/meu-projeto/cofre-interno/.obsidian/app.json", "{}");
  escrever("Documents/meu-projeto/cofre-interno/nota.md", "Nota dentro do cofre interno.\n");

  // Arquivos soltos em Documentos (um vazio, um só com espaços, um com nome de documentação).
  escrever("Documents/Solta.md", "Lista de compras.\n");
  escrever("Documents/vazio.md", "");
  escrever("Documents/so-espacos.md", "  \n\n \t\n");
  escrever("Documents/CHANGELOG.md", "## 1.0\n");
  escrever("Desktop/Rascunho.md", "Rascunho da Mesa.\n");

  // iCloud: só Library/Mobile Documents é lida.
  escrever("Library/Preferences/nao-entra.md", "não entra");
  escrever("Library/Mobile Documents/com~apple~CloudDocs/Notas iCloud/Lista.md", "Lista no iCloud.\n");
  escrever("Library/Mobile Documents/com~apple~CloudDocs/solta-icloud.md", "Solta no iCloud Drive.\n");
  escrever("Library/Mobile Documents/iCloud~md~obsidian/Documents/Cofre iCloud/.obsidian/app.json", "{}");
  escrever("Library/Mobile Documents/iCloud~md~obsidian/Documents/Cofre iCloud/A.md", "Nota do cofre no iCloud.\n");

  // O que tem que ficar de fora.
  escrever("Music/letra.md", "não entra");
  escrever("Applications/leia.md", "não entra");
  escrever("Pictures/legenda.md", "não entra");
  escrever(".oculta/segredo.md", "não entra");
  escrever(".Trash/apagada.md", "não entra");
  escrever("Programa.app/Contents/leia.md", "não entra");
  escrever("Fotos.photoslibrary/dados/leia.md", "não entra");
  for (const fim of ["", " 2", " 290", ".novo-1765000000000", ".antigo-1765000000000"]) escrever(`ipd-notes (cópia online)${fim}/copia.md`, "não entra");
  escrever(`fundo/${Array.from({ length: 13 }, (_v, i) => `n${i + 1}`).join("/")}/funda-demais.md`, "não entra");
  escrever(`fundo/${Array.from({ length: 11 }, (_v, i) => `n${i + 1}`).join("/")}/no-limite.md`, "Entra: está no nível 12.\n");
  escrever("Projetos/solto/nota.md", "Nota fora de Documentos.\n");

  // Cofre que também é app (.obsidian + package.json) é repositório; cofre só com .git continua cofre.
  escrever("dev/app-com-obsidian/.obsidian/app.json", "{}");
  escrever("dev/app-com-obsidian/package.json", "{}");
  escrever("dev/app-com-obsidian/docs/uso.md", "Como usar o app.\n");
  escrever("Documents/Cofre Git/.obsidian/app.json", "{}");
  escrever("Documents/Cofre Git/.git/HEAD", "ref: refs/heads/main\n");
  escrever("Documents/Cofre Git/Nota versionada.md", "Cofre sincronizado por git.\n");

  // Pasta de trabalho: pasta comum com repositório dentro. As notas soltas dela saem desmarcadas.
  escrever("dev/rascunhos/ideia.md", "Uma ideia anotada no meio do código.\n");
  escrever("dev/README.md", "Minha pasta de projetos.\n");

  // Cópias: mesmo caminho relativo e mesmo tamanho em 90% ou mais dos arquivos.
  for (let i = 0; i < 10; i++) {
    const texto = `Nota número ${i} do cofre.\n`;
    escrever(`Documents/Vault-A/.obsidian/app.json`, "{}");
    escrever(`Documents/Vault-A/pasta/Nota ${i}.md`, texto);
    escrever(`Documents/HQ/_inbox/obsidian-vault/.obsidian/app.json`, "{}");
    escrever(`Documents/HQ/_inbox/obsidian-vault/pasta/Nota ${i}.md`, i === 0 ? `${texto}mudou depois da cópia\n` : texto); // 9 de 10 iguais
    escrever(`Documents/Quase/.obsidian/app.json`, "{}");
    escrever(`Documents/Quase/pasta/Nota ${i}.md`, i < 2 ? `${texto}diferente\n` : texto); // 8 de 10: não é cópia
  }
  escrever("Documents/HQ/plano.md", "Plano do trimestre.\n");
  fs.symlinkSync(path.join(casa, "Documents"), path.join(casa, "atalho-para-documentos"));
  fs.symlinkSync(path.join(casa, "Documents", "Solta.md"), path.join(casa, "Projetos", "atalho.md"));
  escrever("sem-acesso/trancada.md", "não entra");
  fs.chmodSync(path.join(casa, "sem-acesso"), 0o000);
}

const porCaminho = (r) => new Map(r.colecoes.map((c) => [c.caminho, c]));
const arquivo = (c, rel) => c.arquivos.find((a) => a.rel === rel);

// ───────── (a) varredura ─────────

let achado;

teste("varredura: agrupa em coleções e pula o que não é nota", async () => {
  const avisos = [];
  achado = await varrer({ raiz: casa, pular: [path.join(casa, "ipd-notes (cópia online)")], aoProgresso: (p) => avisos.push(p) });
  const c = porCaminho(achado);
  assert.deepEqual(
    [...c.keys()].sort(),
    [
      "~",
      "~/Desktop",
      "~/Documents",
      "~/Documents/Obsidian Pessoal",
      "~/Documents/Receitas",
      "~/Documents/meu-projeto",
      "~/Documents/meu-projeto/cofre-interno",
      "~/Library/Mobile Documents/com~apple~CloudDocs",
      "~/Library/Mobile Documents/com~apple~CloudDocs/Notas iCloud",
      "~/Library/Mobile Documents/iCloud~md~obsidian/Documents/Cofre iCloud",
      "~/Projetos",
      "~/fundo",
      "~/dev",
      "~/dev/app-com-obsidian",
      "~/Documents/Cofre Git",
      "~/Documents/Vault-A",
      "~/Documents/HQ",
      "~/Documents/HQ/_inbox/obsidian-vault",
      "~/Documents/Quase",
    ].sort(),
  );
  const tipos = Object.fromEntries([...c].map(([k, v]) => [k, v.tipo]));
  assert.equal(tipos["~"], "soltas");
  assert.equal(tipos["~/Documents"], "soltas");
  assert.equal(tipos["~/Desktop"], "soltas");
  assert.equal(tipos["~/Documents/Obsidian Pessoal"], "cofre");
  assert.equal(tipos["~/Documents/Receitas"], "pasta");
  assert.equal(tipos["~/Documents/meu-projeto"], "repo");
  assert.equal(tipos["~/Documents/meu-projeto/cofre-interno"], "cofre");
  assert.equal(tipos["~/Library/Mobile Documents/com~apple~CloudDocs"], "soltas");
  assert.equal(tipos["~/Library/Mobile Documents/com~apple~CloudDocs/Notas iCloud"], "pasta");
  assert.equal(tipos["~/Library/Mobile Documents/iCloud~md~obsidian/Documents/Cofre iCloud"], "cofre");
  assert.equal(tipos["~/Projetos"], "pasta");

  assert.equal(c.get("~").nome, "Pasta pessoal");
  assert.equal(c.get("~/Documents").nome, "Documentos");
  assert.equal(c.get("~/Library/Mobile Documents/com~apple~CloudDocs").nome, "iCloud Drive");
  assert.equal(c.get("~/Documents/Obsidian Pessoal").nome, "Obsidian Pessoal");

  // Nada de pastas ocultas, node_modules, Library (fora o iCloud), Music, pacotes, cópia do app, links, fundo demais.
  const todos = achado.colecoes.flatMap((x) => x.arquivos.map((a) => `${x.caminho}/${a.rel}`));
  for (const proibido of ["node_modules", ".obsidian", "Preferences", "Music", "Applications", "Pictures", ".oculta", ".Trash", ".app", "photoslibrary", "cópia online", "atalho", "funda-demais", "trancada"]) {
    assert.ok(!todos.some((t) => t.includes(proibido)), `não devia aparecer: ${proibido}`);
  }
  assert.deepEqual(c.get("~/fundo").arquivos.map((a) => a.rel), ["n1/n2/n3/n4/n5/n6/n7/n8/n9/n10/n11/no-limite.md"]);
  assert.deepEqual(c.get("~/Documents/Receitas").arquivos.map((a) => a.rel), ["Bolo.md", "sub/Pão.md"]);
  assert.deepEqual(c.get("~/Documents/meu-projeto").arquivos.map((a) => a.rel), ["docs/guia.md", "README.md"]);
  assert.deepEqual(c.get("~/Documents/meu-projeto/cofre-interno").arquivos.map((a) => a.rel), ["nota.md"]);
  assert.deepEqual(c.get("~/Documents").arquivos.map((a) => a.rel).sort(), ["CHANGELOG.md", "Solta.md", "so-espacos.md", "vazio.md"]);

  // O resumo separa notas (fora de repositório) de documentação de código.
  const repos = achado.colecoes.filter((x) => x.tipo === "repo");
  const deCodigo = repos.reduce((n, x) => n + x.arquivos.length, 0);
  assert.deepEqual(repos.map((x) => x.caminho).sort(), ["~/Documents/meu-projeto", "~/dev/app-com-obsidian"]);
  assert.deepEqual([achado.resumo.repositorios, achado.resumo.deCodigo], [2, deCodigo]);
  assert.deepEqual([achado.resumo.pastas, achado.resumo.notas], [17, todos.length - deCodigo]);
  assert.equal(achado.resumo.semAcesso, 1);
  assert.deepEqual([achado.resumo.bateuNoTeto, achado.resumo.bateuNoTetoDeCodigo, achado.resumo.parou], [false, false, false]);
  const fim = avisos.at(-1);
  // No progresso, o arquivo de repositório dentro de cofre (plugin-dev) conta como código.
  assert.deepEqual([fim.notas + fim.deCodigo, fim.deCodigo], [todos.length, deCodigo + 1], "progresso final com os totais");
});

teste("varredura: sugestões (notas marcadas; código, README e vazios desmarcados)", () => {
  const c = porCaminho(achado);
  const cofre = c.get("~/Documents/Obsidian Pessoal");
  assert.equal(cofre.sugestao, "notas");
  assert.deepEqual(
    cofre.arquivos.map((a) => [a.rel, a.sugerida, a.motivo]),
    [
      ["Diário.markdown", true, ""],
      ["plugin-dev/anotacoes.md", false, "codigo"],
      ["Projetos/Ideia.md", true, ""],
      ["README.md", false, "codigo"],
    ],
  );
  assert.equal(cofre.sugeridos, 2);

  const repo = c.get("~/Documents/meu-projeto");
  assert.equal(repo.sugestao, "codigo");
  assert.ok(repo.arquivos.every((a) => !a.sugerida && a.motivo === "codigo"));
  assert.equal(c.get("~/Documents/meu-projeto/cofre-interno").arquivos[0].sugerida, true);

  const docs = c.get("~/Documents");
  assert.deepEqual([arquivo(docs, "Solta.md").sugerida, arquivo(docs, "Solta.md").motivo], [true, ""]);
  assert.deepEqual([arquivo(docs, "vazio.md").sugerida, arquivo(docs, "vazio.md").motivo], [false, "vazio"]);
  assert.deepEqual([arquivo(docs, "so-espacos.md").sugerida, arquivo(docs, "so-espacos.md").motivo], [false, "vazio"]);
  assert.deepEqual([arquivo(docs, "CHANGELOG.md").sugerida, arquivo(docs, "CHANGELOG.md").motivo], [false, "codigo"]);
  assert.ok(c.get("~/Documents/Receitas").arquivos.every((a) => a.sugerida));

  const sugeridos = achado.colecoes.reduce((s, x) => s + x.arquivos.filter((a) => a.sugerida).length, 0);
  assert.equal(achado.resumo.sugeridos, sugeridos);
  // Ordem: notas sugeridas, depois cópias, depois pastas de trabalho, e os repositórios por último.
  assert.deepEqual([...new Set(achado.colecoes.map((x) => x.sugestao))], ["notas", "copia", "trabalho", "codigo"]);
  assert.equal(achado.colecoes[0].tipo, "cofre");
});

teste("varredura: cofre que também é app vira repositório; cofre só com .git continua cofre", () => {
  const c = porCaminho(achado);
  const app = c.get("~/dev/app-com-obsidian");
  assert.deepEqual([app.tipo, app.sugestao, app.sugeridos], ["repo", "codigo", 0]);
  assert.deepEqual(app.arquivos.map((a) => [a.rel, a.sugerida, a.motivo]), [["docs/uso.md", false, "codigo"]]);
  const cofre = c.get("~/Documents/Cofre Git");
  assert.deepEqual([cofre.tipo, cofre.sugestao, cofre.sugeridos], ["cofre", "notas", 1]);
});

teste("varredura: pasta de trabalho com código sai desmarcada", () => {
  const c = porCaminho(achado);
  const dev = c.get("~/dev");
  assert.deepEqual([dev.tipo, dev.sugestao, dev.sugeridos], ["pasta", "trabalho", 0]);
  assert.deepEqual(dev.arquivos.map((a) => [a.rel, a.sugerida, a.motivo]), [["rascunhos/ideia.md", false, "trabalho"], ["README.md", false, "codigo"]]);
  assert.equal(arquivo(dev, "rascunhos/ideia.md").previa, "Uma ideia anotada no meio do código.");
  // Pasta comum sem repositório dentro continua sugerida; cofre com repositório dentro também.
  assert.deepEqual([c.get("~/Projetos").sugestao, c.get("~/Projetos").sugeridos], ["notas", 1]);
  assert.equal(c.get("~/Documents/Obsidian Pessoal").sugestao, "notas");
  assert.equal(c.get("~/Documents/HQ").sugestao, "notas");
});

teste("varredura: coleção que é cópia de outra sai desmarcada", () => {
  const c = porCaminho(achado);
  const original = c.get("~/Documents/Vault-A");
  const copia = c.get("~/Documents/HQ/_inbox/obsidian-vault");
  const quase = c.get("~/Documents/Quase");
  assert.deepEqual([original.sugestao, original.sugeridos, original.copiaDe], ["notas", 10, undefined]);
  assert.deepEqual([copia.sugestao, copia.sugeridos, copia.copiaDe], ["copia", 0, "Vault-A"]); // 9 de 10 iguais; caminho mais longo
  assert.ok(copia.arquivos.every((a) => !a.sugerida && a.motivo === "copia"));
  assert.deepEqual([quase.sugestao, quase.sugeridos], ["notas", 10]); // 8 de 10 não chega a 90%
});

teste("varredura: repositório não gasta o teto, não tem conteúdo lido, e a ordem começa por Documentos", async () => {
  const outra = path.join(temp, "outra-casa");
  for (let i = 0; i < 30; i++) escrever(`Documents/aaa-repo/docs/d${i}.md`, `Documento ${i}.\n`, outra);
  escrever("Documents/aaa-repo/.git/HEAD", "ref\n", outra);
  escrever("Documents/zzz-notas/Um.md", "Primeira nota.\n", outra);
  escrever("Documents/zzz-notas/Dois.md", "Segunda nota.\n", outra);
  escrever("Desktop/Mesa.md", "Na mesa.\n", outra);
  escrever("Downloads/Baixada.md", "Baixada.\n", outra);
  escrever("Library/Mobile Documents/com~apple~CloudDocs/Nuvem.md", "No iCloud.\n", outra);
  escrever("aaa-antes-no-alfabeto/Resto.md", "Fora das pastas principais.\n", outra);

  // Espia o que a varredura abre e em que ordem lê as pastas (sem mudar o comportamento).
  const abertos = [];
  const lidas = [];
  const { open, readdir } = fs.promises;
  fs.promises.open = (arq, ...resto) => (abertos.push(String(arq)), open(arq, ...resto));
  fs.promises.readdir = (pasta, ...resto) => (lidas.push(path.relative(outra, String(pasta)).split(path.sep).join("/")), readdir(pasta, ...resto));
  let tudo, apertado, semCodigo;
  try {
    tudo = await varrer({ raiz: outra, teto: 6 });
    apertado = await varrer({ raiz: outra, teto: 2 });
    semCodigo = await varrer({ raiz: outra, tetoDeCodigo: 10 });
  } finally {
    Object.assign(fs.promises, { open, readdir });
  }
  // 30 arquivos de repositório vêm antes das notas e mesmo assim as 6 notas cabem num teto de 6.
  assert.deepEqual([tudo.resumo.notas, tudo.resumo.deCodigo, tudo.resumo.repositorios, tudo.resumo.bateuNoTeto], [6, 30, 1, false]);
  assert.deepEqual([tudo.resumo.sugeridos, tudo.resumo.pastas], [6, 5]);
  const repo = tudo.colecoes.find((x) => x.tipo === "repo");
  assert.ok(repo.arquivos.every((a) => a.previa === "" && a.tamanho > 0 && a.data > 0 && !a.sugerida));
  assert.ok(abertos.length > 0 && !abertos.some((a) => a.includes("aaa-repo")), "nenhum arquivo de repositório é aberto");
  // Com teto 2 a varredura para nas notas, mas o repositório inteiro já foi contado sem gastar o teto.
  assert.deepEqual([apertado.resumo.bateuNoTeto, apertado.resumo.notas, apertado.resumo.deCodigo], [true, 2, 30]);
  // O teto de código é só proteção: corta os arquivos de repositório e deixa as notas em paz.
  assert.deepEqual([semCodigo.resumo.bateuNoTetoDeCodigo, semCodigo.resumo.deCodigo, semCodigo.resumo.notas, semCodigo.resumo.bateuNoTeto], [true, 10, 6, false]);
  // Ordem: Documentos, Mesa, Downloads, iCloud e só depois o resto da pasta pessoal.
  const primeiraVez = (trecho) => lidas.findIndex((l) => l === trecho || l.startsWith(`${trecho}/`));
  const ordem = ["Documents", "Desktop", "Downloads", "Library/Mobile Documents", "aaa-antes-no-alfabeto"].map(primeiraVez);
  assert.ok(ordem.every((v, i) => v >= 0 && (i === 0 || v > ordem[i - 1])), `ordem de leitura: ${ordem}`);
});

teste("varredura: prévia, tamanho e data de cada arquivo", () => {
  const c = porCaminho(achado);
  const cofre = c.get("~/Documents/Obsidian Pessoal");
  assert.equal(arquivo(cofre, "Projetos/Ideia.md").previa, "Ideia de loja");
  assert.equal(arquivo(cofre, "Diário.markdown").previa, "comprar pão e leite");
  assert.equal(arquivo(c.get("~/Documents/Receitas"), "sub/Pão.md").previa, "Pão caseiro");
  assert.equal(arquivo(c.get("~/Documents"), "vazio.md").previa, "");
  // Em repositório (inclusive dentro de cofre) não se lê o arquivo: fica sem prévia, com tamanho e data.
  assert.equal(arquivo(c.get("~/Documents/meu-projeto"), "docs/guia.md").previa, "");
  assert.equal(arquivo(c.get("~/Documents/meu-projeto"), "docs/guia.md").tamanho, Buffer.byteLength("Guia de uso.\n"));
  assert.equal(arquivo(cofre, "plugin-dev/anotacoes.md").previa, "");
  const solta = arquivo(c.get("~/Documents"), "Solta.md");
  assert.equal(solta.tamanho, Buffer.byteLength("Lista de compras.\n"));
  assert.ok(Math.abs(solta.data - Date.now()) < 60_000);
  assert.equal(previaDe("---\ntitulo: x\n---\n\n---\n<!-- nota -->\n## Olá, `mundo`\n"), "Olá, mundo");
  assert.equal(previaDe("---\nsó: metadados"), "");
  assert.equal(previaDe("x".repeat(500)).length, 140);
});

teste("varredura: teto de arquivos, parar no meio e raiz pela variável de ambiente", async () => {
  const comTeto = await varrer({ raiz: casa, teto: 3 });
  assert.equal(comTeto.resumo.bateuNoTeto, true);
  assert.equal(comTeto.resumo.notas, 3);

  let chamadas = 0;
  const parado = await varrer({ raiz: casa, deveParar: () => ++chamadas > 2 });
  assert.equal(parado.resumo.parou, true);
  assert.ok(parado.resumo.notas + parado.resumo.deCodigo < achado.resumo.notas + achado.resumo.deCodigo);

  const antes = process.env.IPD_NOTES_VARRER_RAIZ;
  process.env.IPD_NOTES_VARRER_RAIZ = path.join(casa, "Documents", "Receitas");
  try {
    assert.equal(raizPadrao(), path.join(casa, "Documents", "Receitas"));
    const r = await varrer();
    assert.equal(r.raiz, path.join(casa, "Documents", "Receitas"));
    assert.deepEqual(r.colecoes.map((x) => [x.caminho, x.tipo, x.arquivos.length]), [["~/sub", "pasta", 1], ["~", "soltas", 1]]);
  } finally {
    if (antes === undefined) delete process.env.IPD_NOTES_VARRER_RAIZ;
    else process.env.IPD_NOTES_VARRER_RAIZ = antes;
  }
});

teste("imagens: só as citadas por caminho relativo, que existem e ficam dentro da coleção", async () => {
  assert.deepEqual(referenciasDeImagem('![a](img/a%20b.png) ![b](http://x/y.png) ![c](/abs.png) ![d](<com espaço.jpg> "t") ![e](e.png "título")'), ["img/a b.png", "com espaço.jpg", "e.png"]);
  const cofre = porCaminho(achado).get("~/Documents/Obsidian Pessoal");
  const escolhidos = cofre.arquivos.filter((a) => a.sugerida);
  const itens = [];
  for await (const i of itensParaEnviar(cofre, escolhidos)) itens.push(i);
  assert.deepEqual(
    itens.map((i) => [i.tipo, i.caminho]),
    [
      ["nota", "Obsidian Pessoal/Diário.md"], // .markdown vira .md
      ["nota", "Obsidian Pessoal/Projetos/Ideia.md"],
      ["imagem", "Obsidian Pessoal/img/foto.png"],
      ["imagem", "Obsidian Pessoal/img/foto dois.png"],
    ],
  );
  assert.ok(itens.every((i) => Buffer.isBuffer(i.dados)));
  assert.ok(itens[2].dados.equals(PNG));
  assert.equal(nomeDoGrupo(" ..Notas: 2024/25? "), "Notas 2024 25");
  assert.equal(nomeDoGrupo("###"), "Notas");

  // Arquivo que sumiu depois da varredura vira erro; grande demais não é nem lido.
  const sumiu = [];
  for await (const i of itensParaEnviar(cofre, [{ rel: "nao-existe.md" }, escolhidos[0]], { limite: 10 })) sumiu.push(i);
  assert.ok(sumiu[0].erro && !sumiu[0].dados);
  assert.equal(sumiu[1].grande, true);
  assert.equal(sumiu[1].dados, undefined);
});

// ───────── (b) envio em lotes contra um servidor falso ─────────

/** Imita POST /api/importar: confere cabeçalho e tamanho, lê o multipart e devolve o mesmo formato do servidor. */
function servidorFalso() {
  const estado = { pedidos: [], pastas: new Set(), titulos: new Set(), vistos: new Set(), modo: "normal", violacoes: [] };
  const servidor = http.createServer((req, res) => {
    const pedacos = [];
    req.on("data", (p) => pedacos.push(p));
    req.on("end", async () => {
      const corpo = Buffer.concat(pedacos);
      const responder = (status, json) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(json));
      };
      if (req.method !== "POST" || req.url !== "/api/importar") return responder(404, { erro: "Não achei." });
      const pedido = { bytes: corpo.length, declarado: Number(req.headers["content-length"]), cabecalho: req.headers["x-ipd-notes"], continuar: null, caminhos: [], hashes: [] };
      estado.pedidos.push(pedido);
      if (pedido.cabecalho !== "1") {
        estado.violacoes.push("sem o cabeçalho X-IPD-Notes: 1");
        return responder(403, { erro: "Pedido sem a identificação do app.", codigo: "origem" });
      }
      if (corpo.length >= LIMITE_DA_REQUISICAO || pedido.declarado >= LIMITE_DA_REQUISICAO) {
        estado.violacoes.push(`requisição de ${corpo.length} bytes (limite ${LIMITE_DA_REQUISICAO})`);
        return responder(413, { erro: "Grande demais." });
      }
      if (estado.modo === "sem-login") return responder(401, { erro: "Entre na sua conta para ver as notas.", codigo: "NaoAutenticado" });
      if (estado.modo === "quebrado") return responder(500, { erro: "Algo deu errado do nosso lado. Tente de novo.", codigo: "interno" });
      let form;
      try {
        form = await new Request("http://local/api/importar", { method: "POST", headers: { "content-type": req.headers["content-type"] }, body: corpo }).formData();
      } catch (e) {
        estado.violacoes.push(`multipart inválido: ${e.message}`);
        return responder(400, { erro: "Nada foi enviado." });
      }
      const arquivos = form.getAll("arquivo");
      const caminhos = form.getAll("caminho");
      if (!arquivos.length || arquivos.length !== caminhos.length) {
        estado.violacoes.push("pares arquivo/caminho desencontrados");
        return responder(400, { erro: "Envie os arquivos da pasta." });
      }
      const grupo = String(caminhos[0]).split("/")[0];
      if (!caminhos.every((c) => typeof c === "string" && c.split("/").length > 1 && c.split("/")[0] === grupo)) estado.violacoes.push("caminhos sem o nome do grupo na frente");
      const continuar = form.get("continuar");
      pedido.continuar = typeof continuar === "string" ? continuar : null;
      let pasta;
      if (pedido.continuar) {
        if (!estado.pastas.has(pedido.continuar)) {
          estado.violacoes.push(`continuar com pasta desconhecida: ${pedido.continuar}`);
          return responder(400, { erro: "Pasta de continuação inválida." });
        }
        pasta = pedido.continuar;
      } else {
        pasta = `importadas/${grupo}`;
        for (let n = 2; estado.pastas.has(pasta); n++) pasta = `importadas/${grupo} (${n})`;
        estado.pastas.add(pasta);
      }
      const r = { pasta, notas: 0, imagens: 0, ignorados: 0, renomeadas: 0 };
      // Como no servidor de verdade: mais de 8 níveis de subpasta ou nome com mais de 120 caracteres é ignorado.
      // E dois arquivos do mesmo grupo nunca podem chegar com o mesmo caminho.
      for (const c of caminhos) {
        const partes = c.split("/");
        if (partes.length - 2 > 8) estado.violacoes.push(`mais de 8 níveis de subpasta: ${c}`);
        if (partes.some((x) => x.normalize("NFC").length > 120)) estado.violacoes.push(`nome com mais de 120 caracteres: ${c}`);
        const chave = `${pasta}\n${c.normalize("NFC").toLowerCase()}`;
        if (estado.vistos.has(chave)) estado.violacoes.push(`caminho repetido no grupo: ${c}`);
        estado.vistos.add(chave);
      }
      for (let i = 0; i < arquivos.length; i++) {
        const dados = Buffer.from(await arquivos[i].arrayBuffer());
        pedido.caminhos.push(caminhos[i]);
        pedido.hashes.push(crypto.createHash("sha1").update(dados).digest("hex"));
        const nome = caminhos[i].split("/").pop();
        if (/\.md$/i.test(nome)) {
          const titulo = nome.replace(/\.md$/i, "").toLowerCase();
          if (estado.titulos.has(titulo)) r.renomeadas++;
          estado.titulos.add(titulo);
          r.notas++;
        } else if (/\.(png|jpe?g|gif|webp|avif)$/i.test(nome)) r.imagens++;
        else r.ignorados++;
      }
      responder(200, r);
    });
  });
  return new Promise((resolver) => {
    servidor.listen(0, "127.0.0.1", () => {
      estado.base = `http://127.0.0.1:${servidor.address().port}`;
      estado.fechar = () => new Promise((f) => servidor.close(f));
      estado.zerar = () => Object.assign(estado, { pedidos: [], pastas: new Set(), titulos: new Set(), vistos: new Set(), modo: "normal", violacoes: [] });
      resolver(estado);
    });
  });
}

let falso;
let buscas = 0;
// O `fetch` é injetado: aqui é o do Node, com um contador para provar que é este que a função usa.
const buscar = (endereco, opcoes) => {
  buscas++;
  assert.ok(String(endereco).startsWith(falso.base), "os testes só falam com o servidor falso");
  return fetch(endereco, opcoes);
};
const nota = (caminho, bytes) => ({ tipo: "nota", caminho, dados: crypto.randomBytes(bytes) });

teste("envio: lotes abaixo de 3,5 MB, `continuar` a partir do segundo e somas certas", async () => {
  falso = await servidorFalso();
  // 30 notas de 300 KB = 9 MB: têm que virar pelo menos 3 requisições.
  const itens = Array.from({ length: 30 }, (_v, i) => nota(`Cofre Grande/pasta ${i % 3}/Nota ${i}.md`, 300 * 1024));
  const hashes = itens.map((i) => crypto.createHash("sha1").update(i.dados).digest("hex"));
  const progresso = [];
  const r = await importarSelecao({ base: falso.base, grupos: [{ nome: "Cofre Grande", total: 30, itens }], fetch: buscar, aoProgresso: (p) => progresso.push(p) });
  assert.deepEqual(falso.violacoes, []);
  assert.ok(falso.pedidos.length >= 3, `esperava 3 ou mais lotes, vieram ${falso.pedidos.length}`);
  assert.equal(buscas, falso.pedidos.length);
  for (const p of falso.pedidos) {
    assert.equal(p.cabecalho, "1");
    assert.ok(p.bytes < LIMITE_DA_REQUISICAO && p.bytes <= LIMITE_DO_LOTE, `lote de ${p.bytes} bytes`);
    assert.equal(p.bytes, p.declarado);
  }
  assert.equal(falso.pedidos[0].continuar, null);
  for (const p of falso.pedidos.slice(1)) assert.equal(p.continuar, "importadas/Cofre Grande");
  assert.deepEqual(falso.pedidos.flatMap((p) => p.caminhos), itens.map((i) => i.caminho));
  assert.deepEqual(falso.pedidos.flatMap((p) => p.hashes), hashes); // o conteúdo chega inteiro e na ordem
  assert.deepEqual([r.notas, r.imagens, r.ignorados, r.renomeadas, r.grandes, r.erros], [30, 0, 0, 0, 0, 0]);
  assert.equal(r.lotes, falso.pedidos.length);
  assert.deepEqual(r.porGrupo.map((g) => [g.nome, g.pasta, g.notas]), [["Cofre Grande", "importadas/Cofre Grande", 30]]);
  assert.deepEqual([progresso.at(-1).feitas, progresso.at(-1).total, progresso.at(-1).indice, progresso.at(-1).grupos], [30, 30, 1, 1]);
});

teste("envio: arquivo grande demais é pulado; muitos arquivos pequenos respeitam o máximo por lote", async () => {
  falso.zerar();
  const itens = [nota("Grupo/Gigante.md", 4 * 1024 * 1024), { tipo: "nota", caminho: "Grupo/Avisado.md", grande: true }, ...Array.from({ length: 450 }, (_v, i) => nota(`Grupo/n${i}.md`, 64))];
  const r = await enviarGrupo({ endereco: `${falso.base}/api/importar`, itens, fetch: buscar });
  assert.deepEqual(falso.violacoes, []);
  assert.equal(r.grandes, 2);
  assert.equal(r.notas, 450);
  assert.deepEqual(falso.pedidos.map((p) => p.caminhos.length), [200, 200, 50]);
  assert.deepEqual(falso.pedidos.map((p) => p.continuar), [null, "importadas/Grupo", "importadas/Grupo"]);
  assert.equal(r.processadas, 452);
  assert.ok(!falso.pedidos.some((p) => p.caminhos.includes("Grupo/Gigante.md")));
});

teste("envio: vários grupos, nome repetido, renomeadas, imagens e arquivos ignorados", async () => {
  falso.zerar();
  const grupos = [
    { nome: "Notas", total: 2, itens: [nota("Notas/A.md", 100), nota("Notas/sub/B.md", 100)] },
    { nome: "Notas", total: 2, itens: [nota("Notas/A.md", 100), { tipo: "imagem", caminho: "Notas/img/f.png", dados: PNG }, nota("Notas/solta.txt", 10)] },
  ];
  const r = await importarSelecao({ base: `${falso.base}/`, grupos, fetch: buscar, maximo: 1 });
  assert.deepEqual(falso.violacoes, []);
  assert.deepEqual(r.porGrupo.map((g) => g.pasta), ["importadas/Notas", "importadas/Notas (2)"]);
  // Cada grupo recomeça sem `continuar` e segue com a pasta que o servidor devolveu para ele.
  assert.deepEqual(falso.pedidos.map((p) => p.continuar), [null, "importadas/Notas", null, "importadas/Notas (2)", "importadas/Notas (2)"]);
  assert.deepEqual([r.notas, r.imagens, r.ignorados, r.renomeadas], [3, 1, 1, 1]);
});

teste("envio: 401 mostra “Entre na sua conta primeiro” e para", async () => {
  falso.zerar();
  falso.modo = "sem-login";
  const grupos = [
    { nome: "Um", total: 3, itens: [nota("Um/a.md", 10), nota("Um/b.md", 10), nota("Um/c.md", 10)] },
    { nome: "Dois", total: 1, itens: [nota("Dois/a.md", 10)] },
  ];
  const r = await importarSelecao({ base: falso.base, grupos, fetch: buscar, maximo: 1 });
  assert.equal(r.precisaEntrar, true);
  assert.equal(MENSAGEM_SEM_LOGIN, "Entre na sua conta primeiro");
  assert.ok(r.mensagens.includes(MENSAGEM_SEM_LOGIN));
  assert.equal(falso.pedidos.length, 1, "depois do 401 não manda mais nada");
  assert.equal(r.notas, 0);
  assert.equal(r.porGrupo.length, 1);
});

teste("envio: erro do servidor é contado; três falhas seguidas e desiste; arquivo ilegível é contado", async () => {
  falso.zerar();
  falso.modo = "quebrado";
  const itens = Array.from({ length: 10 }, (_v, i) => nota(`G/n${i}.md`, 10));
  // Servidor sempre quebrado: cada lote é tentado 3 vezes; depois de 3 lotes perdidos, desiste.
  const r = await enviarGrupo({ endereco: `${falso.base}/api/importar`, itens, fetch: buscar, maximo: 2, espera: 1 });
  assert.equal(r.desistiu, true);
  assert.equal(falso.pedidos.length, 9);
  assert.equal(r.erros, 6);
  assert.ok(r.mensagens.some((m) => m.includes("Algo deu errado")));

  falso.zerar();
  let n = 0;
  const instavel = (e, o) => (++n === 1 ? Promise.reject(Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } })) : buscar(e, o));
  const r2 = await enviarGrupo({
    endereco: `${falso.base}/api/importar`,
    itens: [nota("G/a.md", 10), nota("G/b.md", 10), { tipo: "nota", caminho: "G/c.md", erro: "Não deu para ler c.md: EACCES" }, nota("G/d.md", 10)],
    fetch: instavel,
    maximo: 1,
    espera: 1,
  });
  // A rede falhou uma vez: o lote é reenviado sozinho e nada se perde. Só o arquivo ilegível conta como erro.
  assert.deepEqual([r2.notas, r2.erros, r2.desistiu], [3, 1, false]);
  assert.deepEqual(falso.pedidos.map((p) => p.continuar), [null, "importadas/G", "importadas/G"]);
  assert.ok(r2.mensagens.some((m) => m.includes("EACCES")));

  // Sem novas tentativas (tentativas: 1), a falha de rede conta como erro e o lote seguinte segue.
  falso.zerar();
  n = 0;
  const r2b = await enviarGrupo({ endereco: `${falso.base}/api/importar`, itens: [nota("G/a.md", 10), nota("G/b.md", 10)], fetch: instavel, maximo: 1, tentativas: 1 });
  assert.deepEqual([r2b.notas, r2b.erros], [1, 1]);
  assert.ok(r2b.mensagens.some((m) => m.includes("ECONNRESET")));

  falso.zerar();
  let vistos = 0;
  const r3 = await enviarGrupo({ endereco: `${falso.base}/api/importar`, itens, fetch: buscar, maximo: 2, deveParar: () => ++vistos > 5 });
  assert.equal(r3.parou, true);
  assert.equal(r3.notas, 4); // dois lotes cheios foram; o que estava sendo montado não vai
});

teste("envio: caminho fundo é achatado, nome longo é cortado e nada colide", async () => {
  // Até 8 níveis de subpasta passam como estão; com mais, ficam os 7 primeiros e o resto entra no nome.
  assert.equal(caberNoServidor("G/1/2/3/4/5/6/7/8/Nota.md"), "G/1/2/3/4/5/6/7/8/Nota.md");
  assert.equal(caberNoServidor("G/1/2/3/4/5/6/7/8/9/Nota.md"), "G/1/2/3/4/5/6/7/8 - 9 - Nota.md");
  assert.equal(caberNoServidor("G/1/2/3/4/5/6/7/8/9/10/11/foto.png"), "G/1/2/3/4/5/6/7/8 - 9 - 10 - 11 - foto.png");
  const longo = caberNoServidor(`G/${"p".repeat(130)}/${"n".repeat(200)}.md`).split("/");
  assert.deepEqual([longo[1].length, longo[2].length, longo[2].endsWith(".md")], [110, 110, true]);
  assert.equal(caberNoServidor(`G/${"ã".normalize("NFD").repeat(120)}.md`).length, 2 + 110); // conta como o servidor: em NFC

  falso.zerar();
  const comum = "x".repeat(150);
  const itens = [
    nota("G/1/2/3/4/5/6/7/8/9/Nota.md", 20),
    nota("G/1/2/3/4/5/6/7/8 - 9 - Nota.md", 20), // já existe um arquivo com o nome que o achatado ganharia
    nota(`G/${comum} um.md`, 20), // três nomes que ficam iguais depois do corte
    nota(`G/${comum} dois.md`, 20),
    nota(`G/${comum} tres.md`, 20),
    nota(`G/${"pasta ".repeat(30)}/dentro.md`, 20),
    nota("G/Repetida.md", 20),
    nota("G/repetida.md", 20), // .markdown e .md com o mesmo nome caem aqui
    { tipo: "imagem", caminho: "G/a/b/c/d/e/f/g/h/i/foto.png", dados: PNG },
    { tipo: "imagem", caminho: "G/a/b/c/d/e/f/g/h - i - foto.png", dados: PNG },
    nota("G/normal/Curta.md", 20),
  ];
  const r = await enviarGrupo({ endereco: `${falso.base}/api/importar`, itens, fetch: buscar, maximo: 4 });
  assert.deepEqual(falso.violacoes, []);
  const recebidos = falso.pedidos.flatMap((p) => p.caminhos);
  assert.equal(recebidos.length, itens.length);
  assert.equal(new Set(recebidos.map((c) => c.toLowerCase())).size, itens.length, "nenhum caminho repetido, nem entre lotes");
  assert.deepEqual(recebidos.slice(0, 2), ["G/1/2/3/4/5/6/7/8 - 9 - Nota.md", "G/1/2/3/4/5/6/7/8 - 9 - Nota (2).md"]);
  assert.deepEqual(recebidos.slice(2, 5).map((c) => [c.length - 2, c.slice(-8)]), [[110, "xxxxx.md"], [110, "x (2).md"], [110, "x (3).md"]]);
  assert.deepEqual(recebidos.slice(6, 10), ["G/Repetida.md", "G/repetida (2).md", "G/a/b/c/d/e/f/g/h - i - foto.png", "G/a/b/c/d/e/f/g/h - i - foto (2).png"]);
  assert.equal(recebidos.at(-1), "G/normal/Curta.md");
  assert.deepEqual([r.notas, r.imagens, r.ignorados, r.erros, r.encurtados], [9, 2, 0, 0, 6]);
});

teste("ponta a ponta: da árvore temporária até o servidor falso", async () => {
  falso.zerar();
  const grupos = achado.colecoes
    .map((c) => ({ c, escolhidos: c.arquivos.filter((a) => a.sugerida) }))
    .filter((x) => x.escolhidos.length)
    .map((x) => ({ nome: x.c.nome, total: x.escolhidos.length, itens: itensParaEnviar(x.c, x.escolhidos) }));
  const r = await importarSelecao({ base: falso.base, grupos, fetch: buscar });
  assert.deepEqual(falso.violacoes, []);
  const recebidos = falso.pedidos.flatMap((p) => p.caminhos);
  for (const esperado of ["fundo/n1/n2/n3/n4/n5/n6/n7/n8 - n9 - n10 - n11 - no-limite.md", "Vault-A/pasta/Nota 0.md", "Cofre Git/Nota versionada.md", "Obsidian Pessoal/Projetos/Ideia.md", "Obsidian Pessoal/Diário.md", "Obsidian Pessoal/img/foto.png", "Obsidian Pessoal/img/foto dois.png", "Receitas/sub/Pão.md", "Documentos/Solta.md", "iCloud Drive/solta-icloud.md", "Cofre iCloud/A.md", "Pasta pessoal/solta-na-raiz.md"]) {
    assert.ok(recebidos.includes(esperado), `faltou ${esperado}`);
  }
  assert.ok(!recebidos.some((c) => c.startsWith("obsidian-vault/") || c.startsWith("dev/")), "cópia e pasta de trabalho não vão sozinhas");
  for (const proibido of ["README.md", "vazio.md", "solta.png", "fora.png", ".markdown", "guia.md", "uso.md", "ideia.md"]) assert.ok(!recebidos.some((c) => c.endsWith(proibido)), `não devia ir: ${proibido}`);
  assert.equal(r.notas, achado.resumo.sugeridos);
  assert.equal(r.imagens, 2);
  assert.equal(r.erros + r.grandes + r.ignorados, 0);
  assert.equal(new Set(r.porGrupo.map((g) => g.pasta)).size, grupos.length);
});

// ───────── execução ─────────

try {
  montarArvore();
  for (const { nome, fn } of fases) {
    await fn();
    feitos++;
    console.log(`ok  ${nome}`);
  }
  console.log(`\n${feitos} de ${fases.length} testes passaram.`);
} catch (e) {
  console.error(`\nFALHOU  ${fases[feitos]?.nome}\n`);
  console.error(e);
  process.exitCode = 1;
} finally {
  if (falso) await falso.fechar();
  try {
    fs.chmodSync(path.join(casa, "sem-acesso"), 0o755);
  } catch {
    /* a árvore pode não ter sido montada */
  }
  fs.rmSync(temp, { recursive: true, force: true });
}
