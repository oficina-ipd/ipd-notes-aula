/**
 * Prepara uma exportação (Notion, Craft, Obsidian, pasta comum ou .zip) para virar notas.
 * Roda no navegador e no Node: não usa disco nem rede, só transforma a lista de arquivos.
 *
 * O que faz:
 * - abre .zip (inclusive .zip dentro de .zip, como as exportações grandes do Notion) e .textpack;
 * - Notion: tira o código de 32 letras do fim dos nomes ("Plano 1a2b…f.md" → "Plano.md");
 * - Craft/TextBundle: "Nota.textbundle/text.md" vira "Nota.md" e os anexos vão para "Nota.assets/";
 * - links entre notas viram [[Nome]]; caminhos de imagem são recalculados;
 * - separa em lotes pequenos para o envio.
 */
import { unzipSync } from "fflate";

export type ArquivoBruto = { caminho: string; dados: Uint8Array };

export type Preparado = {
  arquivos: ArquivoBruto[];
  origem: "notion" | "craft" | "markdown";
  notas: number;
  imagens: number;
  /** Arquivos que não entram (planilhas .csv, .html, .pdf…), por extensão. */
  ignorados: Record<string, number>;
};

const IMAGEM = /\.(png|jpe?g|gif|webp|avif)$/i;
const NOTA = /\.(md|markdown)$/i;
const ID_NOTION = / [0-9a-f]{32}(?=$|\.[a-z0-9]+$)/i;
// Notion mais novo: pastas de visão de banco com código curto ("OKRs a90c-ea1c") e espaços de equipe
// numa pasta que é só o código ("Meu espaço/391c3fd9…/Página").
const ID_NOTION_CURTO = / [0-9a-f]{4}-[0-9a-f]{4}$/i;
const SO_ID_NOTION = /^[0-9a-f]{32}$/i;
// O alvo aceita um nível de parênteses: o Craft exporta "Image (2).png".
const LINK = /(!?)\[([^\]\n]*)\]\(((?:[^()\s]|\([^()\s]*\))+)(\s+"[^"]*")?\)/g;
const PROIBIDOS = /[\\/:*?"<>|#^[\]\u0000-\u001f\u007f]/g;
const LIMITE_TOTAL = 800 * 1024 * 1024;

const decodificar = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};
const normalizarCaminho = (c: string) => c.normalize("NFC").replace(/\\/g, "/").replace(/^\/+/, "");

/**
 * Zips feitos pelo Finder do macOS gravam os nomes em UTF-8 sem avisar, e eles chegam
 * embaralhados ("NÃ£o" em vez de "Não"). Se o nome só tem caracteres de 1 byte e esses
 * bytes formam UTF-8 válido com acento, é esse o caso: relê como UTF-8.
 */
export function consertarNome(nome: string): string {
  if (!/[\u0080-\u00ff]/.test(nome) || /[^\u0000-\u00ff]/.test(nome)) return nome;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(nome, (c) => c.charCodeAt(0)));
  } catch {
    return nome; // era latin1 de verdade
  }
}

const ehLixo = (caminho: string) =>
  caminho.split("/").some((p) => p.startsWith(".") || p === "__MACOSX" || p === "node_modules") || caminho.endsWith("Thumbs.db");

/** Mesmo tratamento de nome que o servidor aplica ao título (ver tituloSeguro em nomes.ts). */
export function limparTitulo(bruto: string): string {
  return bruto
    .normalize("NFC")
    .replace(PROIBIDOS, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s]+/, "")
    .replace(/[.\s]+$/, "")
    .slice(0, 120);
}

function juntar(pasta: string, relativo: string): string | null {
  const partes = pasta ? pasta.split("/") : [];
  for (const p of relativo.split("/")) {
    if (p === "" || p === ".") continue;
    if (p === "..") {
      if (!partes.length) return null;
      partes.pop();
    } else partes.push(p);
  }
  return partes.join("/");
}

function relativo(de: string, para: string): string {
  const a = de ? de.split("/") : [];
  const b = para.split("/");
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return [...Array(a.length - i).fill(".."), ...b.slice(i)].join("/");
}

const pastaDe = (c: string) => (c.includes("/") ? c.slice(0, c.lastIndexOf("/")) : "");
const nomeDe = (c: string) => c.slice(c.lastIndexOf("/") + 1);

/** Lê um CSV do Notion (aspas, vírgula e quebra de linha dentro da célula). */
export function lerCsv(texto: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let aspas = false;
  const s = texto.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (aspas) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i++;
        } else aspas = false;
      } else cell += c;
    } else if (c === '"') aspas = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell.length || row.length) {
    row.push(cell);
    if (row.some((x) => x.trim())) rows.push(row);
  }
  return rows;
}

const tituloDeCaminhoMd = (caminho: string) => limparTitulo(nomeDe(caminho).replace(NOTA, "").replace(ID_NOTION, ""));
const celulaTabela = (v: string) => v.replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();

/**
 * Cada linha de um .csv do Notion vira nota, com as colunas no topo.
 * Se a página daquela linha já veio no .md, as colunas entram nela.
 * Uma nota-índice guarda a tabela. CSV só com cabeçalho continua de fora.
 */
function expandirBases(arquivos: ArquivoBruto[]): { arquivos: ArquivoBruto[]; atalhos: Map<string, string> } {
  const atalhos = new Map<string, string>();
  const saida = [...arquivos];
  const extras: ArquivoBruto[] = [];
  const remover = new Set<string>();
  for (const a of arquivos) {
    if (!/\.csv$/i.test(a.caminho)) continue;
    const linhas = lerCsv(new TextDecoder().decode(a.dados));
    if (linhas.length < 2) continue;
    const cab = linhas[0];
    const dados = linhas.slice(1).filter((l) => l.some((c) => c.trim()));
    if (!dados.length) continue;
    const pasta = pastaDe(a.caminho);
    const tituloBase = limparTitulo(nomeDe(a.caminho).replace(/\.csv$/i, "").replace(ID_NOTION, "")) || "Base";
    const achado = cab.findIndex((c) => /^(name|nome|título|titulo|title)$/i.test(c.trim()));
    const iTitulo = achado >= 0 ? achado : 0;
    const usados = new Set<string>();
    const corpoIndice = [
      `| ${cab.map((c) => celulaTabela(c) || " ").join(" | ")} |`,
      `| ${cab.map(() => "---").join(" | ")} |`,
    ];
    for (const linha of dados) {
      let titulo = limparTitulo(linha[iTitulo] || "") || "Sem título";
      const raiz = titulo;
      for (let n = 2; usados.has(titulo.toLowerCase()); n++) titulo = `${raiz} (${n})`;
      usados.add(titulo.toLowerCase());
      const props = cab
        .map((col, i) => {
          if (i === iTitulo) return "";
          const v = (linha[i] ?? "").trim();
          const nome = col.trim();
          if (!v || !nome) return "";
          return `**${nome}:** ${v}`;
        })
        .filter(Boolean)
        .join("\n");
      const mesmaBase = (arq: ArquivoBruto) =>
        limparTitulo(nomeDe(pastaDe(arq.caminho)).replace(ID_NOTION, "")).toLowerCase() === tituloBase.toLowerCase();
      const pagina =
        saida.find((arq) => NOTA.test(arq.caminho) && !remover.has(arq.caminho) && tituloDeCaminhoMd(arq.caminho).toLowerCase() === titulo.toLowerCase() && mesmaBase(arq)) ??
        saida.find((arq) => NOTA.test(arq.caminho) && !remover.has(arq.caminho) && tituloDeCaminhoMd(arq.caminho).toLowerCase() === titulo.toLowerCase());
      if (pagina && props) {
        const atual = new TextDecoder().decode(pagina.dados).replace(/^\uFEFF/, "");
        const bloco = `${props}\n\n`;
        if (!atual.startsWith(bloco)) pagina.dados = new TextEncoder().encode(bloco + atual);
      } else if (!pagina) {
        extras.push({ caminho: `${pasta ? `${pasta}/` : ""}${titulo}.md`, dados: new TextEncoder().encode(props ? `${props}\n` : "") });
      }
      const celulas = cab.map((_, i) => (i === iTitulo ? `[[${titulo}]]` : celulaTabela(linha[i] ?? "")));
      corpoIndice.push(`| ${celulas.join(" | ")} |`);
    }
    const ocupa = (c: string) => [...saida, ...extras].some((arq) => arq.caminho.toLowerCase() === c.toLowerCase());
    let caminhoIndice = `${pasta ? `${pasta}/` : ""}${tituloBase}.md`;
    if (ocupa(caminhoIndice)) caminhoIndice = `${pasta ? `${pasta}/` : ""}${tituloBase} (índice).md`;
    extras.push({ caminho: caminhoIndice, dados: new TextEncoder().encode(`${corpoIndice.join("\n")}\n`) });
    remover.add(a.caminho);
    atalhos.set(a.caminho, caminhoIndice);
  }
  return { arquivos: [...saida.filter((a) => !remover.has(a.caminho)), ...extras], atalhos };
}

/** Abre os .zip e .textpack (até 3 níveis). O conteúdo entra na pasta com o nome do zip. */
function abrirZips(arquivos: ArquivoBruto[], nivel = 0, total = { bytes: 0 }): ArquivoBruto[] {
  const saida: ArquivoBruto[] = [];
  for (const a of arquivos) {
    const caminho = normalizarCaminho(a.caminho);
    if (/\.(zip|textpack)$/i.test(caminho) && nivel < 3) {
      let conteudo: Record<string, Uint8Array>;
      try {
        conteudo = unzipSync(a.dados);
      } catch (e) {
        // Não some em silêncio: a pessoa precisa saber que o arquivo não abriu.
        throw new Error(`Não consegui abrir “${nomeDe(caminho)}”: ${e instanceof Error ? e.message : "arquivo .zip inválido"}.`);
      }
      const base = caminho.replace(/\.(zip|textpack)$/i, "");
      const internos: ArquivoBruto[] = [];
      for (const [nomeBruto, dados] of Object.entries(conteudo)) {
        const nome = normalizarCaminho(consertarNome(nomeBruto));
        if (nome.endsWith("/") || ehLixo(nome)) continue; // pastas e arquivos de sistema (__MACOSX, .DS_Store)
        total.bytes += dados.byteLength;
        if (total.bytes > LIMITE_TOTAL) throw new Error("Exportação grande demais para abrir de uma vez (mais de 800 MB). Importe por partes.");
        internos.push({ caminho: nome, dados });
      }
      const nomes = internos.map((i) => normalizarCaminho(i.caminho));
      const primeira = nomes[0]?.split("/")[0];
      const umaRaiz = nomes.length > 0 && nomes.every((n) => n.includes("/") && n.split("/")[0] === primeira);
      // Exportações do Notion em partes ("…-Part-1.zip") se juntam na pasta de quem as contém.
      const prefixo = umaRaiz || /(^|\/)[^/]*part-\d+$/i.test(base) ? pastaDe(base) : base;
      saida.push(...abrirZips(internos.map((i) => ({ caminho: prefixo ? `${prefixo}/${normalizarCaminho(i.caminho)}` : i.caminho, dados: i.dados })), nivel + 1, total));
    } else saida.push({ caminho, dados: a.dados });
  }
  return saida;
}

export function prepararImportacao(entrada: ArquivoBruto[], nomePadrao = "Importação"): Preparado {
  let arquivos = abrirZips(entrada).filter((a) => !ehLixo(a.caminho));

  // Craft / TextBundle
  let origem: Preparado["origem"] = "markdown";
  if (arquivos.some((a) => /\.textbundle\//i.test(a.caminho))) {
    origem = "craft";
    arquivos = arquivos.flatMap((a) => {
      const m = /^(.*?)([^/]+)\.textbundle\/(.+)$/i.exec(a.caminho);
      if (!m) return [a];
      const [, antes, nome, dentro] = m;
      if (/^text\.(md|markdown|txt)$/i.test(dentro)) {
        const texto = new TextDecoder().decode(a.dados).replace(/(\]\()assets\//g, `$1${encodeURI(nome)}.assets/`);
        return [{ caminho: `${antes}${nome}.md`, dados: new TextEncoder().encode(texto) }];
      }
      if (/^assets\//i.test(dentro)) return [{ caminho: `${antes}${nome}.assets/${dentro.slice(7)}`, dados: a.dados }];
      return []; // info.json e afins
    });
  }

  // Notion: tira o código do fim de cada pasta e arquivo.
  // Exportação em Markdown do Craft: cada nota com imagens ganha uma pasta "Nome.assets" ao lado.
  if (origem === "markdown" && arquivos.some((a) => /(^|\/)[^/]+\.assets\//.test(a.caminho))) origem = "craft";
  const ehNotion = arquivos.some((a) => a.caminho.split("/").some((p) => ID_NOTION.test(p)));
  if (ehNotion) origem = "notion";
  let atalhosCsv = new Map<string, string>();
  if (ehNotion) {
    const exp = expandirBases(arquivos);
    arquivos = exp.arquivos;
    atalhosCsv = exp.atalhos;
  }
  const novoCaminho = new Map<string, string>();
  const usados = new Set<string>();
  const pastasNovas = new Map<string, string>();
  const limparSegmento = (seg: string) => seg.replace(ID_NOTION, "").replace(/\.markdown$/i, ".md");
  const limparPasta = (seg: string) => (ehNotion ? limparSegmento(seg).replace(ID_NOTION_CURTO, "") : limparSegmento(seg));
  const pastaNova = (pasta: string): string => {
    if (!pasta) return "";
    const ja = pastasNovas.get(pasta);
    if (ja !== undefined) return ja;
    const pai = pastaNova(pastaDe(pasta));
    // Pasta que é só o código do Notion não vira pasta: o conteúdo sobe um nível.
    if (ehNotion && SO_ID_NOTION.test(nomeDe(pasta))) {
      pastasNovas.set(pasta, pai);
      return pai;
    }
    const nova = (pai ? `${pai}/` : "") + (limparPasta(nomeDe(pasta)).trim() || nomeDe(pasta));
    pastasNovas.set(pasta, nova);
    return nova;
  };
  for (const a of [...arquivos].sort((x, y) => x.caminho.localeCompare(y.caminho))) {
    const pasta = pastaNova(pastaDe(a.caminho));
    let nome = limparSegmento(nomeDe(a.caminho));
    if (NOTA.test(nome)) nome = `${limparTitulo(nome.replace(NOTA, "")) || "Sem título"}.md`;
    let destino = pasta ? `${pasta}/${nome}` : nome;
    for (let n = 2; usados.has(destino.toLowerCase()); n++) {
      const ponto = nome.lastIndexOf(".");
      const novo = ponto > 0 ? `${nome.slice(0, ponto)} (${n})${nome.slice(ponto)}` : `${nome} (${n})`;
      destino = pasta ? `${pasta}/${novo}` : novo;
    }
    usados.add(destino.toLowerCase());
    novoCaminho.set(a.caminho, destino);
  }
  for (const [de, para] of atalhosCsv) {
    const dest = novoCaminho.get(para);
    if (dest) novoCaminho.set(de, dest);
  }

  const ignorados: Record<string, number> = {};
  const saida: ArquivoBruto[] = [];
  let notas = 0;
  let imagens = 0;
  for (const a of arquivos) {
    const destino = novoCaminho.get(a.caminho)!;
    if (NOTA.test(a.caminho)) {
      const pastaAntiga = pastaDe(a.caminho);
      const pastaDestino = pastaDe(destino);
      const texto = new TextDecoder().decode(a.dados).replace(/^﻿/, "");
      const novo = texto.replace(LINK, (tudo, bang: string, rotulo: string, alvo: string, tituloLink: string | undefined) => {
        if (/^[a-z][a-z0-9+.-]*:/i.test(alvo) || alvo.startsWith("#") || alvo.startsWith("/")) return tudo;
        const [semAncora] = alvo.split("#");
        const absoluto = juntar(pastaAntiga, decodificar(semAncora));
        const achado = absoluto === null ? undefined : novoCaminho.get(absoluto);
        // Link do Notion para algo que não veio na exportação: fica só o texto (senão vira ligação quebrada).
        if (!achado) return ehNotion && /\.(md|csv)$/i.test(semAncora) ? (bang ? "" : rotulo) : tudo;
        if (!bang && NOTA.test(achado)) {
          const titulo = nomeDe(achado).replace(/\.md$/i, "");
          const r = rotulo.trim();
          return !r || r.toLowerCase() === titulo.toLowerCase() ? `[[${titulo}]]` : `[[${titulo}|${r.replace(/[[\]|]/g, " ")}]]`;
        }
        if (!IMAGEM.test(achado) && !NOTA.test(achado)) return bang ? "" : rotulo; // planilha, pdf…: fica só o texto
        const rel = relativo(pastaDestino, achado).split("/").map((p) => (p === ".." ? p : encodeURIComponent(p))).join("/");
        return `${bang}[${rotulo}](${rel}${tituloLink ?? ""})`;
      });
      saida.push({ caminho: destino, dados: new TextEncoder().encode(novo) });
      notas++;
    } else if (IMAGEM.test(a.caminho)) {
      saida.push({ caminho: destino, dados: a.dados });
      imagens++;
    } else {
      const ext = (/\.([a-z0-9]+)$/i.exec(a.caminho)?.[1] ?? "sem extensão").toLowerCase();
      ignorados[ext] = (ignorados[ext] ?? 0) + 1;
    }
  }

  // Todos os caminhos precisam começar pela mesma pasta (é ela que dá nome à importação).
  const raizes = new Set(saida.map((a) => a.caminho.split("/")[0]));
  const temRaiz = saida.length > 0 && raizes.size === 1 && saida.every((a) => a.caminho.includes("/"));
  const raiz = origem === "notion" ? "Notion" : origem === "craft" ? "Craft" : nomePadrao;
  const final = temRaiz
    ? /^export-[0-9a-f-]{8,}/i.test([...raizes][0])
      ? saida.map((a) => ({ ...a, caminho: `${raiz}/${a.caminho.slice(a.caminho.indexOf("/") + 1)}` }))
      : saida
    : saida.map((a) => ({ ...a, caminho: `${raiz}/${a.caminho}` }));

  return { arquivos: final, origem, notas, imagens, ignorados };
}

/** Divide em lotes para o envio (cada pedido tem limite de tamanho no servidor). */
export function emLotes(arquivos: ArquivoBruto[], limite = 3.5 * 1024 * 1024, maxPorLote = 150): { lotes: ArquivoBruto[][]; grandes: string[] } {
  const lotes: ArquivoBruto[][] = [];
  const grandes: string[] = [];
  let atual: ArquivoBruto[] = [];
  let tamanho = 0;
  // Notas primeiro: o primeiro lote define a pasta e já deixa o principal salvo.
  const ordenados = [...arquivos].sort((a, b) => Number(IMAGEM.test(a.caminho)) - Number(IMAGEM.test(b.caminho)));
  for (const a of ordenados) {
    const peso = a.dados.byteLength + a.caminho.length * 2 + 400;
    if (peso > limite) {
      grandes.push(a.caminho);
      continue;
    }
    if (atual.length && (tamanho + peso > limite || atual.length >= maxPorLote)) {
      lotes.push(atual);
      atual = [];
      tamanho = 0;
    }
    atual.push(a);
    tamanho += peso;
  }
  if (atual.length) lotes.push(atual);
  return { lotes, grandes };
}
