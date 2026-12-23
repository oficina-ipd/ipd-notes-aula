import { ErroDeUso } from "./erros";

/**
 * Campos seguros: senhas, códigos e tokens guardados cifrados dentro da própria nota.
 *
 * No arquivo .md, um campo seguro é um bloco de código com a linguagem "ipd-seguro":
 *
 *   ```ipd-seguro
 *   rotulo: Senha do banco
 *   v1:<sal>:<iv>:<cifra>
 *   ```
 *
 * O rótulo é opcional e fica visível (não é segredo). O valor só existe cifrado; quem cifra e
 * decifra é o navegador (src/core/campo-seguro-cripto.ts), com a frase do cofre, que nunca vai
 * ao servidor. Como é só texto, funciona igual no modo local e no online, na exportação e no backup.
 *
 * Tudo o que manda texto de nota para fora (busca, resumo da lista, IA, MCP) passa por
 * `redigirCamposSeguros`, que troca o bloco inteiro por "[campo seguro: rótulo]".
 */

export const LINGUAGEM_DO_CAMPO = "ipd-seguro";
export const MAX_ROTULO = 120;

/** v1 = PBKDF2-SHA256 (600 mil voltas) + AES-256-GCM. Sal de 16 bytes, IV de 12 bytes, base64url sem "=". */
const CIFRA_V1 = /^v1:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]{22,}$/;

export type CampoSeguro = { rotulo: string | null; cifra: string };

export function cifraValida(cifra: string): boolean {
  return CIFRA_V1.test(cifra);
}

/** Rótulo numa linha só, sem crases (não pode fechar o bloco), com tamanho limitado. */
export function limparRotulo(rotulo: unknown): string | null {
  if (typeof rotulo !== "string") return null;
  const limpo = rotulo.replace(/[`\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_ROTULO).trim();
  return limpo || null;
}

/** Lê o miolo do bloco (entre as cercas). Devolve null se não estiver no formato. */
export function lerConteudoDoCampo(conteudo: string): CampoSeguro | null {
  const linhas = conteudo.replace(/\r\n/g, "\n").replace(/\n+$/, "").split("\n");
  let rotulo: string | null = null;
  if (linhas.length === 2) {
    const m = /^rotulo: (.*)$/.exec(linhas[0]);
    if (!m) return null;
    rotulo = limparRotulo(m[1]);
    if (rotulo === null || rotulo !== m[1]) return null; // só aceita o que sai igual de volta
    linhas.shift();
  }
  if (linhas.length !== 1 || !cifraValida(linhas[0])) return null;
  return { rotulo, cifra: linhas[0] };
}

/** O bloco completo, sem quebra de linha no fim. */
export function blocoDoCampo(campo: CampoSeguro): string {
  if (!cifraValida(campo.cifra)) throw new ErroDeUso("Campo seguro com valor cifrado inválido.");
  const rotulo = limparRotulo(campo.rotulo);
  return ["```" + LINGUAGEM_DO_CAMPO, ...(rotulo ? [`rotulo: ${rotulo}`] : []), campo.cifra, "```"].join("\n");
}

export type BlocoAchado = {
  /** Índice da primeira e da última linha do bloco (inclusive). */
  linhaInicial: number;
  linhaFinal: number;
  /** Recuo ou "> " antes da cerca (bloco dentro de lista ou citação). */
  prefixo: string;
  /** O bloco como está no texto, linhas originais. */
  bruto: string;
  /** null quando o bloco tem a linguagem mas não está no formato (mesmo assim é redigido). */
  campo: CampoSeguro | null;
};

const ABERTURA = /^([ \t]*(?:>[ \t]?)*[ \t]*)(`{3,}|~{3,})[ \t]*ipd-seguro[ \t]*$/;

/** Acha os blocos "ipd-seguro" do texto, inclusive os mal formados ou sem cerca de fechamento. */
export function acharCamposSeguros(md: string): BlocoAchado[] {
  const linhas = md.split("\n");
  const achados: BlocoAchado[] = [];
  let emOutroCodigo: string | null = null;
  for (let i = 0; i < linhas.length; i++) {
    const linha = linhas[i].replace(/\r$/, "");
    if (emOutroCodigo) {
      if (new RegExp(`^[ \\t>]*${emOutroCodigo[0] === "`" ? "`" : "~"}{${emOutroCodigo.length},}[ \\t]*$`).test(linha)) emOutroCodigo = null;
      continue;
    }
    const m = ABERTURA.exec(linha);
    if (!m) {
      const outro = /^[ \t>]*(`{3,}|~{3,})/.exec(linha);
      if (outro) emOutroCodigo = outro[1];
      continue;
    }
    const [, prefixo, cerca] = m;
    const fechamento = new RegExp(`^[ \\t>]*${cerca[0] === "`" ? "`" : "~"}{${cerca.length},}[ \\t]*$`);
    let fim = i + 1;
    while (fim < linhas.length && !fechamento.test(linhas[fim].replace(/\r$/, ""))) fim++;
    const ultima = Math.min(fim, linhas.length - 1);
    const miolo = linhas
      .slice(i + 1, fim)
      .map((l) => l.replace(/\r$/, "").slice(prefixo.length))
      .join("\n");
    achados.push({
      linhaInicial: i,
      linhaFinal: ultima,
      prefixo,
      bruto: linhas.slice(i, ultima + 1).join("\n"),
      campo: fim < linhas.length ? lerConteudoDoCampo(miolo) : null,
    });
    i = ultima;
  }
  return achados;
}

export function temCampoSeguro(md: string): boolean {
  return md.includes(LINGUAGEM_DO_CAMPO) && acharCamposSeguros(md).length > 0;
}

/** "[campo seguro: Senha do banco]", ou com número para o agente devolver no lugar certo. */
export function marcadorDoCampo(rotulo: string | null, numero?: number): string {
  const r = rotulo?.replace(/[[\]]/g, "").trim();
  return `[campo seguro${numero ? ` ${numero}` : ""}${r ? `: ${r}` : ""}]`;
}

/**
 * Troca cada bloco "ipd-seguro" por uma linha "[campo seguro: rótulo]". Nem a cifra sai.
 * Use em tudo o que leva texto de nota para fora: busca, resumo, IA, MCP.
 * `numerar` põe o número do campo no marcador (o MCP usa para devolver o bloco no lugar).
 */
export function redigirCamposSeguros(md: string, opcoes: { numerar?: boolean } = {}): string {
  if (!md || !md.includes(LINGUAGEM_DO_CAMPO)) return md;
  const achados = acharCamposSeguros(md);
  if (!achados.length) return md;
  const linhas = md.split("\n");
  for (let k = achados.length - 1; k >= 0; k--) {
    const a = achados[k];
    const marcador = a.prefixo + marcadorDoCampo(a.campo?.rotulo ?? null, opcoes.numerar ? k + 1 : undefined);
    linhas.splice(a.linhaInicial, a.linhaFinal - a.linhaInicial + 1, marcador);
  }
  return linhas.join("\n");
}

const MARCADOR_NUMERADO = /^([ \t]*(?:>[ \t]?)*[ \t]*)\[campo seguro (\d+)(?::[^\]\n]*)?\][ \t]*$/;

/**
 * Para quem recebeu o texto redigido com números (o agente pelo MCP) e devolve o texto inteiro:
 * põe de volta cada bloco original no lugar do seu marcador. Recusa se algum campo sumiu,
 * porque o agente nunca vê o valor e apagaria o segredo sem saber.
 */
export function restaurarCamposSeguros(novo: string, original: string): string {
  const blocos = acharCamposSeguros(original);
  if (!blocos.length) return novo;
  const usados = new Set<number>();
  const saida = novo.split("\n").map((linha) => {
    const m = MARCADOR_NUMERADO.exec(linha.replace(/\r$/, ""));
    if (!m) return linha;
    const n = Number(m[2]);
    const bloco = blocos[n - 1];
    if (!bloco) throw new ErroDeUso(`Não existe o campo seguro ${n} nesta nota. Use os marcadores como vieram em ler_nota.`);
    usados.add(n);
    const semPrefixo = bloco.bruto.split("\n").map((l) => l.slice(bloco.prefixo.length));
    return semPrefixo.map((l) => m[1] + l).join("\n");
  });
  if (usados.size < blocos.length) {
    const faltam = blocos.map((_, i) => i + 1).filter((n) => !usados.has(n));
    throw new ErroDeUso(
      `Esta nota tem ${blocos.length === 1 ? "um campo seguro" : `${blocos.length} campos seguros`} (senhas cifradas). ` +
        `Mantenha ${faltam.length === 1 ? "a linha" : "as linhas"} ${faltam.map((n) => `[campo seguro ${n}…]`).join(", ")} ` +
        "como vieram em ler_nota, cada uma sozinha na linha. Nada foi gravado.",
    );
  }
  return saida.join("\n");
}
