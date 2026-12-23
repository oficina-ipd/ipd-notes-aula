import { parseDocument, isSeq, isScalar } from "yaml";

/**
 * Cabeçalho YAML opcional no topo do Markdown:
 *
 * ---
 * tags: [loja, ideias]
 * fixada: true
 * ---
 *
 * Só estas duas chaves são usadas pelo app. Qualquer outra chave é preservada como está.
 */
export type NotaSeparada = {
  /** Texto do YAML entre as linhas ---, sem as linhas ---; null se a nota não tem cabeçalho. */
  bruto: string | null;
  corpo: string;
  tags: string[];
  fixada: boolean;
  /** Id da reunião ligada a esta nota (chave `reuniao:` no cabeçalho), se houver. */
  reuniao: string | null;
  /** true quando o YAML existe mas não é válido; nesse caso o app não mexe nele. */
  invalido: boolean;
};

const ABERTURA = /^﻿?---[ \t]*\r?\n/;

export function separar(texto: string): NotaSeparada {
  const abertura = ABERTURA.exec(texto);
  if (!abertura) return { bruto: null, corpo: texto, tags: [], fixada: false, reuniao: null, invalido: false };
  const resto = texto.slice(abertura[0].length);
  const fim = /^(---|\.\.\.)[ \t]*(\r?\n|$)/m.exec(resto);
  if (!fim) return { bruto: null, corpo: texto, tags: [], fixada: false, reuniao: null, invalido: false };
  const bruto = resto.slice(0, fim.index).replace(/\r?\n$/, "");
  const corpo = resto.slice(fim.index + fim[0].length).replace(/^\r?\n/, "");
  const doc = parseDocument(bruto);
  if (doc.errors.length > 0) return { bruto, corpo, tags: [], fixada: false, reuniao: null, invalido: true };
  const dados = doc.toJS() as unknown;
  if (dados !== null && (typeof dados !== "object" || Array.isArray(dados))) {
    return { bruto, corpo, tags: [], fixada: false, reuniao: null, invalido: true };
  }
  const obj = (dados ?? {}) as Record<string, unknown>;
  const reuniao = typeof obj.reuniao === "string" && /^[0-9a-f-]{36}$/i.test(obj.reuniao) ? obj.reuniao.toLowerCase() : null;
  return { bruto, corpo, tags: lerTags(obj.tags), fixada: obj.fixada === true, reuniao, invalido: false };
}

function lerTags(valor: unknown): string[] {
  const lista = Array.isArray(valor)
    ? valor
    : typeof valor === "string"
      ? valor.split(/[,\s]+/)
      : [];
  return lista
    .filter((t): t is string | number => typeof t === "string" || typeof t === "number")
    .map((t) => limparTag(String(t)))
    .filter(Boolean);
}

export function limparTag(tag: string): string {
  return tag
    .normalize("NFC")
    .trim()
    .replace(/^#+/, "")
    .replace(/[^\p{L}\p{N}_\-/]/gu, "")
    .toLocaleLowerCase("pt-BR");
}

/**
 * Monta o arquivo final. Mantém as outras chaves e comentários do YAML original.
 * Se o YAML original for inválido, ele volta intacto e as mudanças são ignoradas.
 */
export function juntar(
  original: Pick<NotaSeparada, "bruto" | "invalido">,
  corpo: string,
  mudancas: { tags?: string[]; fixada?: boolean } = {},
): string {
  if (original.invalido) return `---\n${original.bruto}\n---\n${corpo}`;
  const doc = parseDocument(original.bruto ?? "");
  if (!doc.contents || (isScalar(doc.contents) && doc.contents.value === null)) {
    (doc as { contents: unknown }).contents = doc.createNode({});
  }

  if (mudancas.tags !== undefined) {
    const tags = [...new Set(mudancas.tags.map(limparTag).filter(Boolean))];
    if (tags.length) {
      const no = doc.createNode(tags);
      if (isSeq(no)) no.flow = true;
      doc.set("tags", no);
    } else doc.delete("tags");
  }
  if (mudancas.fixada !== undefined) {
    if (mudancas.fixada) doc.set("fixada", true);
    else doc.delete("fixada");
  }

  const yaml = String(doc).replace(/\n+$/, "");
  const vazio = yaml === "" || yaml === "{}" || yaml === "null";
  if (vazio) return corpo;
  return `---\n${yaml}\n---\n${corpo}`;
}
