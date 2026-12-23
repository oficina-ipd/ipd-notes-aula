export type ItemDoSumario = { texto: string; recuo: 0 | 1 | 2 };

/**
 * Títulos da nota na ordem em que aparecem. O nível mais alto usado vira o recuo zero,
 * para uma nota só com ## não começar recuada. Título vazio vira "Sem título" e continua
 * na lista, para o índice bater com o título na tela.
 */
export function itensDoSumario(titulos: { nivel: number; texto: string }[]): ItemDoSumario[] {
  const usados = titulos.filter((t) => t.texto.trim());
  const menor = usados.length ? Math.min(...usados.map((t) => t.nivel)) : 1;
  return titulos.map((t) => {
    const texto = t.texto.replace(/\s+/g, " ").trim() || "Sem título";
    const recuo = Math.max(0, Math.min(2, t.nivel - menor)) as 0 | 1 | 2;
    return { texto: texto.length > 90 ? `${texto.slice(0, 89)}…` : texto, recuo };
  });
}
