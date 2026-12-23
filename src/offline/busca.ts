import type { ResultadoDeBusca } from "@/core/indice";
import { redigirCamposSeguros } from "@/core/campo-seguro";

export type NotaBuscavel = {
  caminho: string;
  titulo: string;
  pasta: string;
  corpo: string;
  diario: boolean;
};

const dobrar = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function trecho(corpo: string, em: number, tamanhoDoTermo: number): string {
  if (em < 0) {
    const linha = corpo.split("\n").find((l) => l.trim()) ?? "";
    return linha.slice(0, 140);
  }
  const ini = Math.max(0, em - 50);
  const fim = Math.min(corpo.length, em + tamanhoDoTermo + 90);
  const pedaco = corpo.slice(ini, fim).replace(/\s+/g, " ").trim();
  return `${ini > 0 ? "…" : ""}${pedaco}${fim < corpo.length ? "…" : ""}`;
}

/** Busca nas notas já guardadas no aparelho. Sem acento, no título e no texto. */
export function buscarNaCopia(notas: NotaBuscavel[], texto: string): ResultadoDeBusca[] {
  const q = dobrar(texto).trim();
  if (!q) return [];
  const saida: ResultadoDeBusca[] = [];
  for (const nota of notas) {
    // O trecho mostrado nunca traz a cifra de um campo seguro.
    const n = { ...nota, corpo: redigirCamposSeguros(nota.corpo) };
    const noTitulo = dobrar(n.titulo).includes(q);
    const em = dobrar(n.corpo).indexOf(q);
    if (!noTitulo && em < 0) continue;
    saida.push({
      caminho: n.caminho,
      titulo: n.titulo,
      pasta: n.pasta,
      diario: n.diario,
      trecho: trecho(n.corpo, em, q.length),
    });
    if (saida.length >= 40) break;
  }
  return saida;
}
