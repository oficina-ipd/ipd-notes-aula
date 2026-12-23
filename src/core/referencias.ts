/**
 * Links e tags dentro do Markdown. Funções puras, sem acesso a disco.
 *
 * Links aceitos:
 *   [[Nome da nota]]            [[Nome da nota|texto mostrado]]       [[Nome da nota#Seção]]
 *   [texto](Nome%20da%20nota.md)  (links Markdown comuns para arquivos .md, comuns em importações)
 * Tags: #projeto, #loja/estoque (no texto) ou tags: [...] no cabeçalho.
 */
import { limparTag } from "./frontmatter";

export type Link = { alvo: string; secao?: string; apelido?: string };

const WIKI = /\[\[([^[\]|#\n]+)(#[^[\]|\n]*)?(?:\|([^[\]\n]+))?\]\]/g;
const LINK_MD = /(!?)\[([^\]\n]*)\]\(((?:[^()\s]|\([^()\s]*\))+)(\s+"[^"]*")?\)/g;
const TAG = /(^|[\s(])#([\p{L}\p{N}_\-/]*\p{L}[\p{L}\p{N}_\-/]*)/gu;

/** Troca blocos e trechos de código por espaços, mantendo as posições do texto. */
export function semCodigo(md: string): string {
  const apagar = (trecho: string) => trecho.replace(/[^\n]/g, " ");
  return md
    .replace(/^( {0,3})(`{3,}|~{3,})[^\n]*\n[\s\S]*?(^\1\2[^\n]*$|(?![\s\S]))/gm, apagar)
    .replace(/(`+)[^`\n][\s\S]*?\1/g, (t) => (t.includes("\n\n") ? t : apagar(t)));
}

export function extrairLinks(md: string): Link[] {
  const texto = semCodigo(md);
  const links: Link[] = [];
  for (const m of texto.matchAll(WIKI)) {
    const alvo = m[1].trim();
    if (!alvo) continue;
    links.push({
      alvo,
      ...(m[2] && m[2].length > 1 ? { secao: m[2].slice(1).trim() } : {}),
      ...(m[3] ? { apelido: m[3].trim() } : {}),
    });
  }
  for (const m of texto.matchAll(LINK_MD)) {
    if (m[1] === "!") continue;
    const alvo = alvoDeLinkMarkdown(m[3]);
    if (alvo) links.push({ alvo });
  }
  return links;
}

/** "../Projetos/Minha%20nota.md#topo" → "Minha nota"; links externos → null. */
export function alvoDeLinkMarkdown(destino: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(destino) || destino.startsWith("#")) return null;
  const semAncora = destino.split("#")[0];
  if (!/\.md$/i.test(semAncora)) return null;
  let decodificado = semAncora;
  try {
    decodificado = decodeURIComponent(semAncora);
  } catch {
    /* mantém como está */
  }
  const nome = (decodificado.split("/").pop() ?? "").replace(/\.md$/i, "");
  // "Expenses eb34434f…" (código do Notion no nome): é um link que o Notion exportou quebrado
  // (página de banco de dados que não veio). Não vira ligação nem "nota ainda não criada".
  if (/ [0-9a-f]{32}$/i.test(nome)) return null;
  return nome.normalize("NFC").trim() || null;
}

/**
 * "#0b3d4a", "#fff", "#2e8b57cc": código de cor, não tag. Vale quando são 3, 6 ou 8 caracteres
 * hexadecimais com algum número, ou só letras quase todas iguais ("#ffffff", "#eee", "#fafafa").
 * Palavras de verdade que por acaso só usam letras de a a f ("#facada") continuam sendo tag.
 */
export function pareceCorHex(tag: string): boolean {
  if (!/^(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(tag)) return false;
  return /\d/.test(tag) || new Set(tag.toLowerCase()).size <= 2;
}

export function extrairTags(md: string): string[] {
  const texto = semCodigo(md)
    // títulos ("# Título") não são tags; links e URLs com # também não
    .replace(/\[\[[^\]\n]*\]\]/g, (t) => " ".repeat(t.length))
    .replace(/\]\([^)\n]*\)/g, (t) => " ".repeat(t.length))
    .replace(/https?:\/\/\S+/g, (t) => " ".repeat(t.length));
  const tags = new Set<string>();
  for (const m of texto.matchAll(TAG)) {
    const tag = limparTag(m[2].replace(/\/+$/, ""));
    if (tag && !pareceCorHex(tag)) tags.add(tag);
  }
  return [...tags];
}

function mesmaChave(a: string, b: string): boolean {
  return a.normalize("NFC").trim().toLocaleLowerCase("pt-BR") === b.normalize("NFC").trim().toLocaleLowerCase("pt-BR");
}

/**
 * Troca os links que apontam para `antigo` por `novo`, mantendo seção e apelido.
 * Trechos de código não são alterados. Devolve o texto e quantos links mudaram.
 */
export function reescreverLinks(md: string, antigo: string, novo: string): { texto: string; trocas: number } {
  const mascara = semCodigo(md);
  let trocas = 0;
  const substituicoes: Array<{ inicio: number; fim: number; texto: string }> = [];

  for (const m of mascara.matchAll(WIKI)) {
    if (!mesmaChave(m[1], antigo)) continue;
    const secao = m[2] ?? "";
    const apelido = m[3] ? `|${m[3]}` : "";
    substituicoes.push({ inicio: m.index!, fim: m.index! + m[0].length, texto: `[[${novo}${secao}${apelido}]]` });
  }
  for (const m of mascara.matchAll(LINK_MD)) {
    if (m[1] === "!") continue;
    const destino = m[3];
    const alvo = alvoDeLinkMarkdown(destino);
    if (!alvo || !mesmaChave(alvo, antigo)) continue;
    const [semAncora, ...ancora] = destino.split("#");
    const partes = semAncora.split("/");
    partes[partes.length - 1] = `${encodeURIComponent(novo).replace(/%2F/g, "/")}.md`;
    const novoDestino = partes.join("/") + (ancora.length ? `#${ancora.join("#")}` : "");
    const original = md.slice(m.index!, m.index! + m[0].length);
    substituicoes.push({
      inicio: m.index!,
      fim: m.index! + m[0].length,
      texto: original.replace(`(${destino}`, `(${novoDestino}`),
    });
  }

  substituicoes.sort((a, b) => b.inicio - a.inicio);
  let texto = md;
  for (const s of substituicoes) {
    texto = texto.slice(0, s.inicio) + s.texto + texto.slice(s.fim);
    trocas++;
  }
  return { texto, trocas };
}

/**
 * Ao mover uma nota de pasta, os caminhos relativos de imagens e anexos precisam
 * ser recalculados para continuar apontando para o mesmo arquivo.
 */
export function reescreverCaminhosRelativos(md: string, pastaAntiga: string, pastaNova: string): string {
  if (pastaAntiga === pastaNova) return md;
  const mascara = semCodigo(md);
  const substituicoes: Array<{ inicio: number; fim: number; texto: string }> = [];
  for (const m of mascara.matchAll(LINK_MD)) {
    const destino = m[3];
    if (/^[a-z][a-z0-9+.-]*:/i.test(destino) || destino.startsWith("#") || destino.startsWith("/")) continue;
    if (/\.md(#.*)?$/i.test(destino)) continue; // links de nota resolvem pelo nome
    const absoluto = juntarPosix(pastaAntiga, destino);
    if (absoluto === null) continue;
    const novo = relativoPosix(pastaNova, absoluto);
    const original = md.slice(m.index!, m.index! + m[0].length);
    substituicoes.push({ inicio: m.index!, fim: m.index! + m[0].length, texto: original.replace(`(${destino}`, `(${novo}`) });
  }
  substituicoes.sort((a, b) => b.inicio - a.inicio);
  let texto = md;
  for (const s of substituicoes) texto = texto.slice(0, s.inicio) + s.texto + texto.slice(s.fim);
  return texto;
}

/** Junta uma pasta com um caminho relativo; null se sair da pasta de notas. */
export function juntarPosix(pasta: string, relativo: string): string | null {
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

export function relativoPosix(de: string, para: string): string {
  const a = de ? de.split("/") : [];
  const b = para.split("/");
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  const subir = a.length - i;
  const resto = b.slice(i);
  return [...Array(subir).fill(".."), ...resto].join("/");
}

/** Trecho curto de texto em volta da primeira menção à nota, para a lista de backlinks. */
export function trechoDaMencao(md: string, alvo: string): string {
  const mascara = semCodigo(md);
  for (const m of mascara.matchAll(WIKI)) {
    if (!mesmaChave(m[1], alvo)) continue;
    return linhaEmVolta(md, m.index!);
  }
  for (const m of mascara.matchAll(LINK_MD)) {
    const a = alvoDeLinkMarkdown(m[3]);
    if (a && mesmaChave(a, alvo)) return linhaEmVolta(md, m.index!);
  }
  return "";
}

function linhaEmVolta(md: string, posicao: number): string {
  const inicio = md.lastIndexOf("\n", posicao) + 1;
  const fimLinha = md.indexOf("\n", posicao);
  const linha = md.slice(inicio, fimLinha === -1 ? undefined : fimLinha);
  const limpa = linha
    .replace(/^\s*(?:[-*+]|\d+\.)\s+(\[[ xX]\]\s+)?/, "")
    .replace(/^#+\s+/, "")
    .replace(/^>\s?/, "")
    .trim();
  return limpa.length > 180 ? `${limpa.slice(0, 177)}…` : limpa;
}

/** Primeira linha de texto útil, para mostrar como resumo na lista. */
export function resumo(md: string): string {
  for (const linha of md.split("\n")) {
    const limpa = linha
      .replace(/^\s*(?:[-*+]|\d+\.)\s+(\[[ xX]\]\s+)?/, "")
      .replace(/^#+\s+/, "")
      .replace(/^>\s?/, "")
      .replace(/!\[[^\]]*\]\((?:[^()\s]|\([^()\s]*\))*\)/g, "")
      .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
      .replace(/\[\[([^\]]+)\]\]/g, "$1")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[*_~`]/g, "")
      .trim();
    if (limpa && !/^(```|~~~|---|\|)/.test(limpa)) return limpa.length > 140 ? `${limpa.slice(0, 137)}…` : limpa;
  }
  return "";
}
