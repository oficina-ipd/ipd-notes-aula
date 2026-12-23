/**
 * Perguntar às notas · passo 1: tirar da pergunta os termos que valem uma busca.
 *
 * "Para que dia ficou a abertura do Farol?" vira ["farol", "abertura"]. A busca do app exige
 * todas as palavras (começo de palavra), então palavras de pergunta ("quem", "ficou", "dia")
 * derrubariam o resultado. Os números ficam fora da busca, mas a pergunta original segue
 * inteira para a conferência e para a IA.
 */

export const semAcento = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");

// Palavras que quase nunca ajudam a achar a nota certa numa pergunta.
const VAZIAS = new Set(
  (
    "a o as os um uma uns umas de do da dos das no na nos nas em ao aos pra pro pras pros para por pelo pela pelos pelas com sem sob sobre entre ate apos " +
    "e ou mas nem que se ja nao sim mais menos muito muita muitos muitas pouco tambem so ainda quando onde como qual quais quem quanto quanta quantos quantas " +
    "porque porque por que oque cade isso isto esse essa esses essas este esta estes estas aquele aquela aquilo ele ela eles elas eu voce voces nos me te lhe " +
    "meu minha meus minhas seu sua seus suas nosso nossa nossos nossas dele dela deles delas foi era sao ser estar esta estao estava ficou ficaram fica ficam " +
    "tem tinha teve ter ha houve vai vao vou iria pode podem deve devem fez fazer feito disse dito falou falamos dia dias data vez vezes hoje ontem amanha " +
    "agora depois antes ultimo ultima ultimos ultimas proximo proxima mesmo mesma coisa coisas algo alguem nada nota notas reuniao afinal entao la aqui ai " +
    "assim tal tudo todo toda todos todas cada outro outra outros outras qualquer certo certa sei saber lembra lembro lembrar mudou mudar paramos parou " +
    "valor quanto custou custa preco"
  ).split(/\s+/),
);

// Para a busca por começo de palavra: "confirmar" acha "confirmou" e "confirmação".
const SUFIXOS = ["acoes", "icoes", "mente", "acao", "icao", "aram", "eram", "iram", "amos", "emos", "imos", "ando", "endo", "indo", "ados", "idos", "adas", "idas", "ado", "ido", "ada", "ida", "ar", "er", "ir", "ou", "es", "s"];

export function raiz(palavra: string): string {
  const p = semAcento(palavra);
  if (p.length <= 5 || /\d/.test(p)) return p;
  for (const s of SUFIXOS) {
    if (p.endsWith(s) && p.length - s.length >= 4) return p.slice(0, -s.length);
  }
  return p;
}

export type Termos = {
  /** Termos da pergunta atual, já reduzidos para busca por começo de palavra. Os nomes próprios vêm primeiro. */
  principais: string[];
  /** Termos que vêm da pergunta anterior (continuação curta, como "E o frete?"). */
  assunto: string[];
};

function termosDe(texto: string): string[] {
  const palavras = texto.normalize("NFC").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const proprios: string[] = [];
  const comuns: string[] = [];
  palavras.forEach((p, i) => {
    const limpa = semAcento(p);
    if (/^\d+$/.test(limpa)) return; // número: confere depois, não busca
    if (limpa.length < 3 || VAZIAS.has(limpa)) return;
    // Letra maiúscula fora do começo da frase costuma ser nome de projeto ou pessoa.
    (i > 0 && /^\p{Lu}/u.test(p) ? proprios : comuns).push(raiz(p));
  });
  return [...new Set([...proprios, ...comuns])];
}

export function termosDaPergunta(pergunta: string, anterior?: string): Termos {
  const principais = termosDe(pergunta).slice(0, 8);
  const assunto = anterior ? termosDe(anterior).filter((t) => !principais.includes(t)).slice(0, 4) : [];
  return { principais, assunto };
}

/** A palavra do texto começa com algum dos termos? (sem acento, sem pontuação na frente) */
export function contaTermos(texto: string, termos: string[]): Set<string> {
  const achados = new Set<string>();
  if (!termos.length) return achados;
  for (const bruta of semAcento(texto).split(/[^\p{L}\p{N}]+/u)) {
    if (!bruta) continue;
    for (const t of termos) if (bruta.startsWith(t)) achados.add(t);
  }
  return achados;
}
