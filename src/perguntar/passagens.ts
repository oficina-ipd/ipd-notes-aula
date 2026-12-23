import { acharCamposSeguros } from "../core/campo-seguro";

/**
 * Perguntar às notas · passo 2: quebrar o texto de uma nota em trechos curtos que dá para citar.
 *
 * Cada item de lista, tarefa, linha de tabela e fala da transcrição vira um trecho; parágrafos
 * longos são cortados em pedaços de até ~600 letras. O título da seção (## Decisões) acompanha
 * o trecho como contexto. A numeração é sempre a mesma para o mesmo texto: é assim que o servidor
 * confere, na hora de responder, que o trecho escolhido ainda é o mesmo.
 *
 * Campo seguro vira só "[campo seguro]", sem a cifra e sem o rótulo.
 */

export type Passagem = {
  indice: number;
  texto: string;
  secao: string | null;
  /** "00:06:32" quando o trecho tem a marca de tempo da gravação. */
  horario: string | null;
};

export const MAX_PASSAGEM = 600;

function semCamposSeguros(md: string): string {
  const achados = acharCamposSeguros(md);
  if (!achados.length) return md;
  const linhas = md.split("\n");
  for (let k = achados.length - 1; k >= 0; k--) {
    const a = achados[k];
    linhas.splice(a.linhaInicial, a.linhaFinal - a.linhaInicial + 1, `${a.prefixo}[campo seguro]`);
  }
  return linhas.join("\n");
}

/** Markdown → texto corrido, sem perder o que importa (números, nomes, marca de tempo). */
export function limparLinha(linha: string): string {
  return linha
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "") // imagem
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[([^\]]+)\]\((?:[^)]*)\)/g, "$1")
    .replace(/^\s*(?:>\s?)+/, "")
    .replace(/^\s*[-*+]\s+\[[xX]\]\s+/, "☑ ")
    .replace(/^\s*[-*+]\s+\[ \]\s+/, "☐ ")
    .replace(/^\s*[-*+]\s+/, "")
    .replace(/^\s*\d{1,3}[.)]\s+/, "")
    .replace(/\*\*|__/g, "")
    .replace(/(^|[\s(])\*(\S[^*]*?)\*(?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/`([^`\n]*)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function linhaDeTabela(linha: string): string | null {
  const t = linha.trim();
  if (!t.startsWith("|")) return null;
  if (/^\|?[\s:|-]+\|?$/.test(t)) return ""; // separador
  return t
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => limparLinha(c))
    .filter(Boolean)
    .join(" · ");
}

function cortar(texto: string): string[] {
  if (texto.length <= MAX_PASSAGEM) return [texto];
  const pedacos: string[] = [];
  let resto = texto;
  while (resto.length > MAX_PASSAGEM) {
    const janela = resto.slice(0, MAX_PASSAGEM);
    const fim = Math.max(janela.lastIndexOf(". "), janela.lastIndexOf("; "), janela.lastIndexOf("? "), janela.lastIndexOf("! "));
    const corte = fim > MAX_PASSAGEM / 3 ? fim + 1 : janela.lastIndexOf(" ") > MAX_PASSAGEM / 3 ? janela.lastIndexOf(" ") : MAX_PASSAGEM;
    pedacos.push(resto.slice(0, corte).trim());
    resto = resto.slice(corte).trim();
  }
  if (resto) pedacos.push(resto);
  return pedacos;
}

const HORARIO = /`(\d{1,2}:\d{2}(?::\d{2})?)`/;
/** "… · `00:06:32`" no fim do item: o momento já vai em `horario`, não precisa repetir no texto. */
const HORARIO_NO_FIM = /\s*·\s*`\d{1,2}:\d{2}(?::\d{2})?`\s*$/;
const ITEM = /^\s*(?:>\s?)*\s*(?:[-*+]|\d{1,3}[.)])\s+/;

export function passagensDaNota(corpo: string): Passagem[] {
  const linhas = semCamposSeguros(corpo.replace(/\r\n/g, "\n")).split("\n");
  const saida: Passagem[] = [];
  let secao: string | null = null;
  let paragrafo: string[] = [];
  let horarioDoParagrafo: string | null = null;
  let item: { texto: string; horario: string | null } | null = null;
  let emCodigo = false;

  const emitir = (texto: string, horario: string | null) => {
    for (const p of cortar(texto)) {
      if (p && p !== "*Nada registrado.*" && p !== "Nada registrado.") saida.push({ indice: saida.length, texto: p, secao, horario });
    }
  };
  const fecharParagrafo = () => {
    if (paragrafo.length) emitir(limparLinha(paragrafo.join(" ")), horarioDoParagrafo);
    paragrafo = [];
    horarioDoParagrafo = null;
  };
  const fecharItem = () => {
    if (item) emitir(limparLinha(item.texto.replace(HORARIO_NO_FIM, "")), item.horario);
    item = null;
  };

  for (const bruta of linhas) {
    const linha = bruta.replace(/\s+$/, "");
    if (/^\s*(```|~~~)/.test(linha)) {
      fecharItem();
      fecharParagrafo();
      emCodigo = !emCodigo;
      continue;
    }
    if (emCodigo) {
      if (linha.trim()) paragrafo.push(linha.trim());
      continue;
    }
    if (!linha.trim()) {
      fecharItem();
      fecharParagrafo();
      continue;
    }
    const titulo = /^\s{0,3}#{1,6}\s+(.*)$/.exec(linha);
    if (titulo) {
      fecharItem();
      fecharParagrafo();
      secao = limparLinha(titulo[1].replace(/\s+#+\s*$/, "")) || null;
      continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(linha)) {
      fecharItem();
      fecharParagrafo();
      continue;
    }
    const tabela = linhaDeTabela(linha);
    if (tabela !== null) {
      fecharItem();
      fecharParagrafo();
      if (tabela) emitir(tabela, HORARIO.exec(linha)?.[1] ?? null);
      continue;
    }
    if (ITEM.test(linha)) {
      fecharItem();
      fecharParagrafo();
      item = { texto: linha, horario: HORARIO.exec(linha)?.[1] ?? null };
      continue;
    }
    if (item && /^\s{2,}\S/.test(linha)) {
      // continuação do item de lista
      item.texto += ` ${linha.trim()}`;
      item.horario ??= HORARIO.exec(linha)?.[1] ?? null;
      continue;
    }
    fecharItem();
    paragrafo.push(linha);
    horarioDoParagrafo ??= HORARIO.exec(linha)?.[1] ?? null;
  }
  fecharItem();
  fecharParagrafo();
  return saida;
}

/** Data do fato: a nota do diário pelo título (AAAA-MM-DD) ou a linha "**Data:** dd/mm/aaaa" das reuniões. */
export function dataDaNota(titulo: string, corpo: string): string | null {
  const t = /^(\d{4})-(\d{2})-(\d{2})\b/.exec(titulo);
  if (t) return `${t[3]}/${t[2]}/${t[1]}`;
  const d = /^\s*\*\*Data:\*\*\s*(\d{2}\/\d{2}\/\d{4})/m.exec(corpo.slice(0, 2000));
  return d ? d[1] : null;
}
