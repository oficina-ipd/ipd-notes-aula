// Procura arquivos Markdown no computador e sugere quais viram notas.
// Só lê: nada é apagado, movido nem alterado no computador.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const fsp = fs.promises;

/** Teto de notas, isto é, de arquivos FORA de repositório de código. */
const TETO_DE_ARQUIVOS = 20_000;
/** Arquivos de repositório não gastam o teto de notas; este é só uma proteção. */
const TETO_DE_CODIGO = 200_000;
/** Abaixo disto não dá para dizer que uma coleção é cópia de outra. */
const MINIMO_PARA_COPIA = 3;
const PARTE_IGUAL_PARA_COPIA = 0.9;
const PROFUNDIDADE_MAXIMA = 12;
/** Um arquivo sozinho acima disto não cabe numa requisição de importação (3,5 MB com folga). */
const LIMITE_DE_UM_ARQUIVO = 3_300_000;
const BYTES_DA_PREVIA = 4096;
const TAMANHO_DA_PREVIA = 140;
const INTERVALO_DO_PROGRESSO = 120; // ms

const EXT_NOTA = /\.(md|markdown)$/i;
const EXT_IMAGEM = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif"]);

/** Pastas de dependências: nunca têm notas da pessoa. */
const PULAR_SEMPRE = new Set(["node_modules", "bower_components", "site-packages", "__pycache__"]);
/** Só quando estão direto na pasta pessoal. `Library` tem uma exceção: `Library/Mobile Documents` (iCloud). */
const PULAR_NA_RAIZ = new Set(["library", "applications", "movies", "music", "pictures", "public", "appdata", "videos"]);
/** Pastas que o sistema mostra como um arquivo só (pacotes). */
const EXT_DE_PACOTE = new Set([
  ".app", ".appex", ".bundle", ".framework", ".plugin", ".kext", ".pkg", ".mpkg", ".xpc", ".dsym",
  ".photoslibrary", ".photolibrary", ".aplibrary", ".musiclibrary", ".tvlibrary", ".imovielibrary", ".theater", ".fcpbundle",
  ".xcodeproj", ".xcworkspace", ".xcassets", ".xcarchive", ".playground", ".lproj",
  ".logicx", ".band", ".key", ".pages", ".numbers", ".rtfd", ".sparsebundle", ".backupdb", ".scriv", ".download",
]);
/** Sinais de que a pasta é um repositório de código: controle de versão ou arquivo de projeto. */
const MARCAS_DE_VERSAO = new Set([".git", ".hg", ".svn"]);
const MARCAS_DE_PROJETO = new Set(["package.json", "pyproject.toml", "Cargo.toml", "go.mod", "pom.xml", "build.gradle", "Gemfile", "composer.json"]);
const MARCA_DE_COFRE = ".obsidian";
/** Pastas-base: quem está direto nelas é "arquivo solto"; cada pasta abaixo delas vira uma coleção. */
const BASES_NA_RAIZ = new Map([
  ["documents", "Documentos"],
  ["documentos", "Documentos"],
  ["desktop", process.platform === "darwin" ? "Mesa" : "Área de Trabalho"],
  ["downloads", "Downloads"],
  ["onedrive", "OneDrive"],
  ["dropbox", "Dropbox"],
]);
/** Ordem da varredura na pasta pessoal: Documentos, Mesa, Downloads, iCloud; depois o resto. */
const VEZ_NA_RAIZ = { documents: 0, documentos: 0, desktop: 1, downloads: 2, library: 3, onedrive: 4, dropbox: 4 };
const POR_ULTIMO = 9;
/** Nomes típicos de documentação de projeto (README.md, CHANGELOG.pt-BR.md, LICENSE…). */
const NOME_DE_DOCUMENTACAO = /^(readme|changelog|license|licence|contributing|agents|claude|security|code[_-]of[_-]conduct)([._-].*)?$/i;

const raizPadrao = () => process.env.IPD_NOTES_VARRER_RAIZ || os.homedir();
const BOM = String.fromCharCode(0xfeff);
const CORTADO = String.fromCharCode(0xfffd);
const semBom = (t) => (t.startsWith(BOM) ? t.slice(1) : t);
const paraPosix = (rel) => rel.split(path.sep).join("/");

/** Diz se a pasta (pelas partes do caminho a partir da raiz) é uma pasta-base e com que nome aparece. */
function nomeDaBase(partes) {
  if (partes.length === 0) return "Pasta pessoal";
  const p = partes.map((x) => x.toLowerCase());
  if (partes.length === 1) return BASES_NA_RAIZ.get(p[0]) || null;
  if (p[0] !== "library" || p[1] !== "mobile documents") return null;
  if (partes.length === 2) return "iCloud";
  // com~apple~CloudDocs é o iCloud Drive; as outras pastas são de apps (ex.: iCloud~md~obsidian).
  const app = p[2] === "com~apple~clouddocs" ? "iCloud Drive" : `iCloud ${partes[2].split("~").pop()}`;
  if (partes.length === 3) return app;
  if (partes.length === 4 && p[3] === "documents") return app;
  return null;
}

/** Primeira linha de texto útil de uma nota (pula metadados, linhas vazias, divisórias e blocos de código). */
function previaDe(texto) {
  let t = semBom(String(texto));
  while (t.endsWith(CORTADO)) t = t.slice(0, -1); // caractere partido no fim do trecho lido
  if (/^---[ \t]*\r?\n/.test(t)) {
    const fim = /\r?\n(---|\.\.\.)[ \t]*(\r?\n|$)/.exec(t);
    if (!fim) return ""; // só metadados no trecho lido
    t = t.slice(fim.index + fim[0].length);
  }
  let emCodigo = false;
  for (const bruta of t.split(/\r?\n/)) {
    let l = bruta.trim();
    if (/^(```|~~~)/.test(l)) {
      emCodigo = !emCodigo;
      continue;
    }
    if (emCodigo || !l) continue;
    if (/^([-*_=]\s*){3,}$/.test(l) || /^<!--.*-->$/.test(l) || /^<[^>]+>$/.test(l)) continue;
    l = l
      .replace(/^(>\s*)+/, "")
      .replace(/^#{1,6}\s+/, "")
      .replace(/^([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/, "")
      .replace(/!\[\[[^\]]*\]\]/g, "")
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/\[\[[^\]|]+\|([^\]]+)\]\]/g, "$1")
      .replace(/\[\[([^\]]+)\]\]/g, "$1")
      .replace(/\*\*|__|~~|`/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!l) continue;
    return l.length > TAMANHO_DA_PREVIA ? `${l.slice(0, TAMANHO_DA_PREVIA - 1).trimEnd()}…` : l;
  }
  return "";
}

/** Lê só o começo do arquivo (para a prévia), sem carregar o arquivo todo. */
async function lerComeco(abs, bytes = BYTES_DA_PREVIA) {
  const f = await fsp.open(abs, "r");
  try {
    const buf = Buffer.alloc(bytes);
    const { bytesRead } = await f.read(buf, 0, bytes, 0);
    return buf.subarray(0, bytesRead).toString("utf8");
  } finally {
    await f.close();
  }
}

/** Sugestão para um arquivo: marcado (nota) ou desmarcado, com o motivo. */
function classificar({ nome, tamanho, vazio, tipoDaColecao, emRepo }) {
  if (vazio) return { sugerida: false, motivo: "vazio" };
  if (tamanho > LIMITE_DE_UM_ARQUIVO) return { sugerida: false, motivo: "grande" };
  const base = nome.replace(EXT_NOTA, "");
  if (tipoDaColecao === "repo" || emRepo || NOME_DE_DOCUMENTACAO.test(base)) return { sugerida: false, motivo: "codigo" };
  return { sugerida: true, motivo: "" };
}

/** Tira a sugestão de todos os arquivos da coleção (os que já tinham motivo próprio ficam com ele). */
function desmarcar(colecao, motivo) {
  for (const a of colecao.arquivos) {
    if (!a.sugerida) continue;
    a.sugerida = false;
    a.motivo = motivo;
  }
}

/**
 * Cópias: duas coleções de notas com 90% ou mais dos arquivos iguais (mesmo caminho relativo e mesmo tamanho).
 * Fica marcada a de caminho mais curto (empate: ordem alfabética); a outra sai desmarcada, dizendo de quem parece cópia.
 */
function marcarCopias(colecoes) {
  const candidatas = colecoes
    .filter((c) => c.sugestao === "notas" && c.arquivos.length >= MINIMO_PARA_COPIA)
    .sort((a, b) => a.caminho.length - b.caminho.length || a.caminho.localeCompare(b.caminho, "pt-BR"));
  const chaves = new Map();
  const chavesDe = (c) => {
    if (!chaves.has(c)) chaves.set(c, new Set(c.arquivos.map((a) => `${a.rel.normalize("NFC")}\n${a.tamanho}`)));
    return chaves.get(c);
  };
  for (let i = 0; i < candidatas.length; i++) {
    const original = candidatas[i];
    if (original.copiaDe) continue;
    for (let j = i + 1; j < candidatas.length; j++) {
      const outra = candidatas[j];
      if (outra.copiaDe) continue;
      const maior = Math.max(original.arquivos.length, outra.arquivos.length);
      const preciso = Math.ceil(maior * PARTE_IGUAL_PARA_COPIA);
      if (Math.min(original.arquivos.length, outra.arquivos.length) < preciso) continue;
      const dela = chavesDe(original);
      let iguais = 0;
      for (const k of chavesDe(outra)) if (dela.has(k)) iguais++;
      if (iguais < preciso) continue;
      outra.copiaDe = original.nome;
      outra.sugestao = "copia";
      desmarcar(outra, "copia");
    }
  }
}

/**
 * Varre a pasta pessoal atrás de arquivos .md e .markdown e devolve as coleções achadas.
 * Opções: raiz, pular (pastas a ignorar), deveParar(), aoProgresso({ pastas, notas, deCodigo, onde }),
 * teto (de notas), tetoDeCodigo, profundidade.
 */
async function varrer(opcoes = {}) {
  const raiz = path.resolve(opcoes.raiz || raizPadrao());
  const pular = new Set((opcoes.pular || []).filter(Boolean).map((p) => path.resolve(p)));
  // "pasta 2", "pasta 3"… (repetidas pelo iCloud) e sobras ".novo-"/".antigo-" de uma pasta pulada também ficam de fora.
  const pulada = (abs) => pular.has(abs) || pular.has(abs.replace(/(?: \d+|\.(?:novo|antigo)-\d{13})$/, ""));
  const teto = opcoes.teto ?? TETO_DE_ARQUIVOS;
  const tetoDeCodigo = opcoes.tetoDeCodigo ?? TETO_DE_CODIGO;
  const profundidadeMaxima = opcoes.profundidade ?? PROFUNDIDADE_MAXIMA;
  const deveParar = opcoes.deveParar || (() => false);
  const aoProgresso = opcoes.aoProgresso || (() => {});

  const curto = (abs) => (abs === raiz ? "~" : `~/${paraPosix(path.relative(raiz, abs))}`);
  const colecoes = new Map();
  const pastasComCodigo = new Set(); // primeira pasta abaixo de uma base que tem repositório dentro
  // notas/pastas: fora de repositório. deCodigo/repositorios: coleções que são repositório de código.
  const resumo = { notas: 0, pastas: 0, deCodigo: 0, repositorios: 0, sugeridos: 0, pastasLidas: 0, semAcesso: 0, bateuNoTeto: false, bateuNoTetoDeCodigo: false, parou: false, teto, tetoDeCodigo };
  let achadas = 0; // arquivos fora de repositório (gastam o teto de notas)
  let deCodigo = 0; // arquivos em repositório, inclusive repositório dentro de cofre (teto próprio)
  let ultimoAviso = 0;
  const avisar = (onde, forcar = false) => {
    const agora = Date.now();
    if (!forcar && agora - ultimoAviso < INTERVALO_DO_PROGRESSO) return;
    ultimoAviso = agora;
    aoProgresso({ pastas: resumo.pastasLidas, notas: achadas, deCodigo, onde });
  };

  const colecaoDe = (ctx) => {
    let raizDaColecao, tipo, nome;
    if (ctx.cofre) [raizDaColecao, tipo] = [ctx.cofre, "cofre"];
    else if (ctx.repo) [raizDaColecao, tipo] = [ctx.repo, "repo"];
    else if (ctx.primeira) [raizDaColecao, tipo] = [ctx.primeira, "pasta"];
    else [raizDaColecao, tipo, nome] = [ctx.base.abs, "soltas", ctx.base.nome];
    let c = colecoes.get(raizDaColecao);
    if (!c) {
      // Um cofre que é a própria pasta-base (ex.: Documentos) usa o nome amigável dela.
      const amigavel = nomeDaBase(path.relative(raiz, raizDaColecao).split(path.sep).filter(Boolean));
      c = { id: raizDaColecao, nome: nome || amigavel || path.basename(raizDaColecao), tipo, raiz: raizDaColecao, caminho: curto(raizDaColecao), sugestao: tipo === "repo" ? "codigo" : "notas", arquivos: [] };
      colecoes.set(raizDaColecao, c);
    }
    return c;
  };

  // Pilha em vez de recursão: Documentos, Mesa, Downloads e iCloud primeiro; depois o resto, em ordem alfabética.
  const pilha = [{ abs: raiz, nivel: 0, ctx: { cofre: null, repo: null, repoNoCofre: false, base: { abs: raiz, nome: "Pasta pessoal" }, primeira: null } }];

  varredura: while (pilha.length) {
    if (deveParar()) {
      resumo.parou = true;
      break;
    }
    const { abs, nivel, ctx: herdado } = pilha.pop();
    let itens;
    try {
      itens = await fsp.readdir(abs, { withFileTypes: true });
    } catch (e) {
      if (e && (e.code === "EACCES" || e.code === "EPERM")) resumo.semAcesso++;
      continue;
    }
    resumo.pastasLidas++;
    avisar(curto(abs));

    // Onde esta pasta fica: pasta-base, primeira pasta abaixo de uma base, cofre, repositório.
    const ehRaiz = abs === raiz;
    const partes = ehRaiz ? [] : path.relative(raiz, abs).split(path.sep);
    const ctx = { ...herdado };
    const base = nomeDaBase(partes);
    if (base) {
      ctx.base = { abs, nome: base };
      ctx.primeira = null;
    } else if (!ctx.primeira) ctx.primeira = abs;
    if (!ehRaiz) {
      // Sinal de código na pasta pessoal ou numa pasta-base não conta (um package.json perdido em Downloads, por exemplo).
      const temProjeto = !base && itens.some((i) => MARCAS_DE_PROJETO.has(i.name));
      const temRepo = temProjeto || (!base && itens.some((i) => MARCAS_DE_VERSAO.has(i.name)));
      // .obsidian + arquivo de projeto (package.json etc.) é um app, não um cofre de notas.
      // .obsidian + só .git continua cofre: muita gente sincroniza o cofre por git.
      const temCofre = !temProjeto && itens.some((i) => i.name === MARCA_DE_COFRE && i.isDirectory());
      if (temCofre && !ctx.cofre) ctx.cofre = abs;
      if (temRepo) {
        if (ctx.cofre && ctx.cofre !== abs) ctx.repoNoCofre = true;
        else if (!ctx.cofre && !ctx.repo) {
          ctx.repo = abs;
          if (ctx.primeira && ctx.primeira !== abs) pastasComCodigo.add(ctx.primeira);
        }
      }
    }

    // Arquivos Markdown desta pasta. Em repositório de código não se lê o conteúdo: só nome, tamanho e data.
    const ehCodigo = ctx.cofre ? ctx.repoNoCofre : Boolean(ctx.repo);
    let notas = itens.filter((i) => i.isFile() && !i.name.startsWith(".") && EXT_NOTA.test(i.name)).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    if (ehCodigo && deCodigo + notas.length > tetoDeCodigo) {
      resumo.bateuNoTetoDeCodigo = true;
      notas = notas.slice(0, Math.max(0, tetoDeCodigo - deCodigo));
    }
    const porVez = ehCodigo ? 64 : 16;
    for (let de = 0; de < notas.length; de += porVez) {
      const lote = notas.slice(de, de + porVez);
      const lidos = await Promise.all(
        lote.map(async (i) => {
          const arq = path.join(abs, i.name);
          try {
            const st = await fsp.stat(arq);
            if (ehCodigo) return { arq, nome: i.name, tamanho: st.size, data: st.mtimeMs, previa: "", vazio: st.size === 0, naNuvem: false };
            // Arquivo do iCloud que ainda não foi baixado: ler agora faria o sistema baixar. Fica sem prévia.
            const naNuvem = process.platform === "darwin" && st.size > 0 && st.blocks === 0;
            const comeco = st.size > 0 && !naNuvem ? await lerComeco(arq).catch(() => "") : "";
            const vazio = st.size === 0 || (!naNuvem && st.size <= BYTES_DA_PREVIA && !/\S/.test(semBom(comeco)));
            return { arq, nome: i.name, tamanho: st.size, data: st.mtimeMs, previa: previaDe(comeco), vazio, naNuvem };
          } catch {
            return null; // sumiu ou não deu para ler: fica de fora
          }
        }),
      );
      for (const a of lidos) {
        if (!a) continue;
        if (!ehCodigo && achadas >= teto) {
          resumo.bateuNoTeto = true;
          break varredura;
        }
        const c = colecaoDe(ctx);
        const emRepo = c.tipo === "cofre" && ctx.repoNoCofre;
        const { sugerida, motivo } = classificar({ nome: a.nome, tamanho: a.tamanho, vazio: a.vazio, tipoDaColecao: c.tipo, emRepo });
        c.arquivos.push({ rel: paraPosix(path.relative(c.raiz, a.arq)), tamanho: a.tamanho, data: a.data, previa: a.previa, sugerida, motivo, naNuvem: a.naNuvem });
        if (ehCodigo) deCodigo++;
        else achadas++;
      }
    }

    // Pastas para descer (links simbólicos nunca são seguidos: o Dirent de um link não é "pasta").
    const filhos = [];
    for (const i of itens) {
      if (!i.isDirectory() || i.name.startsWith(".")) continue;
      const nome = i.name.toLowerCase();
      if (PULAR_SEMPRE.has(nome) || EXT_DE_PACOTE.has(path.extname(nome))) continue;
      const filho = path.join(abs, i.name);
      if (pulada(filho)) continue;
      const vez = ehRaiz ? (VEZ_NA_RAIZ[nome] ?? POR_ULTIMO) : POR_ULTIMO;
      if (ehRaiz && PULAR_NA_RAIZ.has(nome)) {
        // Da Biblioteca só interessa o iCloud (iCloud Drive e cofres do Obsidian no iCloud).
        if (nome === "library" && nivel + 2 <= profundidadeMaxima) filhos.push({ abs: path.join(filho, "Mobile Documents"), nivel: nivel + 2, ctx, vez });
        continue;
      }
      if (nivel + 1 > profundidadeMaxima) continue;
      filhos.push({ abs: filho, nivel: nivel + 1, ctx, vez });
    }
    filhos.sort((a, b) => a.vez - b.vez || a.abs.localeCompare(b.abs, "pt-BR"));
    for (let i = filhos.length - 1; i >= 0; i--) pilha.push({ abs: filhos[i].abs, nivel: filhos[i].nivel, ctx: filhos[i].ctx });
  }

  const lista = [...colecoes.values()];
  // Pasta de trabalho com código: uma pasta comum com repositórios dentro (~/dev, ~/Documents/GitHub…) sai desmarcada.
  for (const c of lista) {
    if (c.tipo !== "pasta" || !pastasComCodigo.has(c.raiz)) continue;
    c.sugestao = "trabalho";
    desmarcar(c, "trabalho");
  }
  marcarCopias(lista.filter((c) => c.tipo !== "repo"));

  // Notas sugeridas primeiro (cofres, pastas, arquivos soltos); depois cópias e pastas de trabalho; repositórios no fim.
  const porSugestao = { notas: 0, copia: 1, trabalho: 2, codigo: 3 };
  const porTipo = { cofre: 0, pasta: 1, soltas: 2, repo: 3 };
  lista.sort((a, b) => porSugestao[a.sugestao] - porSugestao[b.sugestao] || porTipo[a.tipo] - porTipo[b.tipo] || a.nome.localeCompare(b.nome, "pt-BR") || a.raiz.localeCompare(b.raiz));
  for (const c of lista) {
    c.arquivos.sort((a, b) => a.rel.localeCompare(b.rel, "pt-BR"));
    c.sugeridos = c.arquivos.filter((a) => a.sugerida).length;
    resumo.sugeridos += c.sugeridos;
    if (c.tipo === "repo") {
      resumo.repositorios++;
      resumo.deCodigo += c.arquivos.length;
    } else {
      resumo.pastas++;
      resumo.notas += c.arquivos.length;
    }
  }
  avisar("", true);
  return { raiz, colecoes: lista, resumo };
}

// ───────── o que vai junto na importação ─────────

/** Caminhos de imagem citados na nota como ![texto](caminho). Endereços da internet ficam de fora. */
function referenciasDeImagem(texto) {
  const achados = new Set();
  for (const m of String(texto).matchAll(/!\[[^\]]*\]\(([^)\n]+)\)/g)) {
    let alvo = m[1].trim();
    if (alvo.startsWith("<")) alvo = alvo.slice(1, alvo.indexOf(">") > 0 ? alvo.indexOf(">") : undefined);
    else alvo = alvo.replace(/\s+("[^"]*"|'[^']*')$/, ""); // título opcional: ![x](a.png "título")
    alvo = alvo.trim();
    if (!alvo || /^[a-z][a-z0-9+.-]*:/i.test(alvo) || /^[/\\#]/.test(alvo)) continue;
    try {
      alvo = decodeURIComponent(alvo);
    } catch {
      /* fica como está */
    }
    achados.add(alvo);
  }
  return [...achados];
}

/** Imagens locais que a nota cita, que existem e ficam dentro da raiz da coleção. */
async function imagensDaNota(texto, absDaNota, raizDaColecao) {
  const saida = [];
  const vistos = new Set();
  for (const ref of referenciasDeImagem(texto)) {
    for (const tentativa of [ref, ref.replace(/[?#].*$/, "")]) {
      if (!EXT_IMAGEM.has(path.extname(tentativa).toLowerCase())) continue;
      const abs = path.resolve(path.dirname(absDaNota), ...tentativa.split(/[\\/]/));
      const rel = path.relative(raizDaColecao, abs);
      if (!rel || rel.startsWith("..") || path.isAbsolute(rel) || vistos.has(abs)) continue;
      try {
        const st = await fsp.lstat(abs); // lstat: link simbólico não entra
        if (!st.isFile()) continue;
        vistos.add(abs);
        saida.push({ abs, rel: paraPosix(rel), tamanho: st.size });
        break;
      } catch {
        /* não existe: segue */
      }
    }
  }
  return saida;
}

/** Nome do grupo no servidor (vira a pasta importadas/<grupo>): sem os caracteres que nome de pasta não aceita. */
function nomeDoGrupo(nome) {
  const limpo = String(nome)
    .normalize("NFC")
    .replace(/[\\/:*?"<>|#^[\]\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s]+/, "")
    .replace(/[.\s]+$/, "")
    .slice(0, 100)
    .trim();
  return limpo || "Notas";
}

/**
 * Gera o que será enviado de uma coleção: cada nota escolhida e, logo depois, as imagens que ela cita.
 * Cada item: { tipo: "nota" | "imagem", caminho, dados } — ou, no lugar de `dados`, `grande: true` / `erro: "…"`.
 */
async function* itensParaEnviar(colecao, arquivos, { limite = LIMITE_DE_UM_ARQUIVO } = {}) {
  const grupo = nomeDoGrupo(colecao.nome);
  const imagensEnviadas = new Set();
  const ler = async (abs) => {
    const st = await fsp.stat(abs);
    if (st.size > limite) return { grande: true };
    return { dados: await fsp.readFile(abs) };
  };
  for (const a of arquivos) {
    const abs = path.join(colecao.raiz, ...a.rel.split("/"));
    const caminho = `${grupo}/${a.rel.replace(/\.markdown$/i, ".md")}`;
    let nota;
    try {
      nota = await ler(abs);
    } catch (e) {
      yield { tipo: "nota", caminho, erro: `Não deu para ler ${a.rel}: ${e.code || e.message}` };
      continue;
    }
    yield { tipo: "nota", caminho, ...nota };
    if (!nota.dados) continue;
    for (const img of await imagensDaNota(nota.dados.toString("utf8"), abs, colecao.raiz)) {
      if (imagensEnviadas.has(img.abs)) continue;
      imagensEnviadas.add(img.abs);
      const destino = `${grupo}/${img.rel}`;
      try {
        yield { tipo: "imagem", caminho: destino, ...(await ler(img.abs)) };
      } catch (e) {
        yield { tipo: "imagem", caminho: destino, erro: `Não deu para ler ${img.rel}: ${e.code || e.message}` };
      }
    }
  }
}

module.exports = {
  varrer,
  itensParaEnviar,
  imagensDaNota,
  referenciasDeImagem,
  previaDe,
  nomeDoGrupo,
  raizPadrao,
  TETO_DE_ARQUIVOS,
  TETO_DE_CODIGO,
  PROFUNDIDADE_MAXIMA,
  LIMITE_DE_UM_ARQUIVO,
};
