import type { JSONContent } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import { extensoesDoEditor } from "./extensoes";

/**
 * A transformação central do app: Markdown do arquivo ⇄ documento do editor visual.
 * O arquivo é a fonte da verdade; o editor só é usado quando a ida e volta é segura.
 */
let conversor: MarkdownManager | null = null;

function obter(): MarkdownManager {
  conversor ??= new MarkdownManager({ extensions: extensoesDoEditor(), indentation: { style: "space", size: 2 } });
  return conversor;
}

export function markdownParaDocumento(md: string): JSONContent {
  return obter().parse(md);
}

export function documentoParaMarkdown(doc: JSONContent): string {
  return arrumar(obter().serialize(doc));
}

/** Deixa a saída estável e parecida com o que uma pessoa escreveria à mão. */
export function arrumar(md: string): string {
  const linhas = md.replace(/\r\n/g, "\n").split("\n");
  const saida: string[] = [];
  let emCodigo = false;
  for (const linha of linhas) {
    if (/^\s*(```|~~~)/.test(linha)) emCodigo = !emCodigo;
    if (!emCodigo && /^\|.*\|\s*$/.test(linha)) {
      saida.push(arrumarLinhaDeTabela(linha));
      continue;
    }
    saida.push(emCodigo ? linha : linha.replace(/[ \t]+$/, ""));
  }
  let texto = saida.join("\n");
  texto = texto.replace(/\n{3,}/g, "\n\n").replace(/^\n+/, "");
  // O editor representa nota vazia como parágrafo vazio.
  if (texto.trim() === "" || texto.trim() === "&nbsp;") return "";
  return texto.replace(/\n*$/, "\n");
}

function arrumarLinhaDeTabela(linha: string): string {
  const celulas = linha.trim().slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim());
  if (celulas.every((c) => /^:?-+:?$/.test(c))) {
    return `| ${celulas.map((c) => (c.startsWith(":") && c.endsWith(":") ? ":---:" : c.endsWith(":") ? "---:" : c.startsWith(":") ? ":---" : "---")).join(" | ")} |`;
  }
  return `| ${celulas.join(" | ")} |`;
}

/** Remove diferenças que não mudam o conteúdo (espaços, alinhamento de tabela, escapes). */
function normalizarParaComparar(md: string): string {
  return md
    .replace(/\\([\\`*_{}[\]()#+\-.!|~>])/g, "$1")
    .replace(/^(\s*)[*+](\s)/gm, "$1-$2")
    .replace(/^(\s*)(\d+)[.)]\s/gm, "$1$2. ")
    .replace(/^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-*:?\s*\|?\s*$/gm, "|---|")
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1_$2_")
    .replace(/__([^_\n]+)__/g, "**$1**")
    .replace(/^(\*\s*){3,}$|^(_\s*){3,}$/gm, "---")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, "");
}

/**
 * true quando abrir no editor visual e salvar de novo não perde nada do arquivo.
 * Se der false, a nota abre no modo texto (Markdown puro) para não estragar o conteúdo.
 */
export function idaEVoltaSegura(md: string): boolean {
  if (/<[a-zA-Z][^>]*>/.test(md.replace(/```[\s\S]*?```/g, ""))) return false; // HTML embutido
  if (/^\s*\[\^[^\]]+\]:/m.test(md)) return false; // notas de rodapé
  try {
    const volta = documentoParaMarkdown(markdownParaDocumento(md));
    return normalizarParaComparar(volta) === normalizarParaComparar(md);
  } catch {
    return false;
  }
}
