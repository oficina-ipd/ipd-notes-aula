/**
 * Transforma o que a pessoa digitou numa consulta segura para a busca do SQLite (FTS5).
 * "reuniao forn" → "reuniao"* "forn"*  (todas as palavras, começo de palavra, sem acento)
 * Aspas, operadores e símbolos digitados nunca viram sintaxe da consulta.
 */
export function consultaDeBusca(texto: string): string | null {
  const palavras = texto
    .normalize("NFC")
    .split(/[^\p{L}\p{N}]+/u)
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(0, 12);
  if (!palavras.length) return null;
  return palavras.map((p) => `"${p.replace(/"/g, "")}"*`).join(" ");
}

/** Divide um trecho com marcadores \u0001…\u0002 em partes para destacar na tela. */
export function partesDoTrecho(trecho: string): Array<{ texto: string; destaque: boolean }> {
  const partes: Array<{ texto: string; destaque: boolean }> = [];
  let resto = trecho;
  while (resto) {
    const ini = resto.indexOf("\u0001");
    if (ini === -1) {
      partes.push({ texto: resto, destaque: false });
      break;
    }
    if (ini > 0) partes.push({ texto: resto.slice(0, ini), destaque: false });
    const fim = resto.indexOf("\u0002", ini);
    const final = fim === -1 ? resto.length : fim;
    partes.push({ texto: resto.slice(ini + 1, final), destaque: true });
    resto = fim === -1 ? "" : resto.slice(fim + 1);
  }
  return partes.filter((p) => p.texto);
}

const semAcento = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");

/** Mesma ideia de consultaDeBusca, no formato do Postgres: "reuniao:* & forn:*". */
export function consultaTsquery(texto: string): string | null {
  const palavras = semAcento(texto)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 12);
  if (!palavras.length) return null;
  return palavras.map((p) => `${p}:*`).join(" & ");
}

/**
 * Trecho curto em volta da primeira palavra encontrada, com as palavras marcadas
 * por \u0001…\u0002 (o mesmo formato do índice local).
 */
export function trechoComDestaque(corpo: string, texto: string, palavrasEmVolta = 14): string {
  const buscadas = semAcento(texto).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!buscadas.length) return corpo.slice(0, 160);
  const palavras = corpo.split(/(\s+)/);
  const bate = (p: string) => {
    const limpa = semAcento(p).replace(/^[^\p{L}\p{N}]+/u, "");
    return buscadas.some((b) => limpa.startsWith(b));
  };
  const indice = palavras.findIndex((p) => p.trim() && bate(p));
  if (indice === -1) return palavras.slice(0, palavrasEmVolta * 2).join("") + (palavras.length > palavrasEmVolta * 2 ? "…" : "");
  const inicio = Math.max(0, indice - palavrasEmVolta);
  const fim = Math.min(palavras.length, indice + palavrasEmVolta);
  const trecho = palavras
    .slice(inicio, fim)
    .map((p) => (p.trim() && bate(p) ? `\u0001${p}\u0002` : p))
    .join("");
  return `${inicio > 0 ? "…" : ""}${trecho}${fim < palavras.length ? "…" : ""}`;
}
