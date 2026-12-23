import { semAcento } from "@/perguntar/termos";

/**
 * "Ver na nota": acha, no texto da nota aberta, o bloco que mais parece com o trecho citado,
 * para rolar até ele e piscar. Compara palavras (sem acento), porque o trecho vem sem Markdown.
 */
const palavras = (t: string) => semAcento(t).split(/[^\p{L}\p{N}]+/u).filter((p) => p.length >= 2);

export function blocoParecido(raiz: ParentNode, texto: string): HTMLElement | null {
  const alvo = new Set(palavras(texto));
  if (!alvo.size) return null;
  let melhor: HTMLElement | null = null;
  let nota = 0;
  for (const el of raiz.querySelectorAll<HTMLElement>("p, li, td, th, h1, h2, h3, h4, h5, h6, pre")) {
    if (el.tagName === "LI" && el.querySelector(":scope > p")) continue; // o parágrafo de dentro conta
    const deles = new Set(palavras(el.textContent ?? ""));
    if (!deles.size) continue;
    let comuns = 0;
    for (const p of alvo) if (deles.has(p)) comuns++;
    const pontos = comuns / Math.sqrt(alvo.size * deles.size);
    if (pontos > nota) {
      nota = pontos;
      melhor = el;
    }
  }
  return nota >= 0.5 ? melhor : null;
}
