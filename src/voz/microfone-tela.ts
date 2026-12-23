/** O iPhone corta o microfone quando a tela apaga, mas a página continua dizendo que grava. */

export const AUDIO_MINIMO = 700;

/** Espera depois que a tela volta. Um pedaço que chega antes disso é o resto do áudio velho, não prova que o microfone segue. */
export const ESPERA_VOLTA_MS = 2200;
export const PEDACO_NOVO_MS = 900;

export function pedacoEhNovo(ultimoVisivel: number | undefined, marco: number): boolean {
  return (ultimoVisivel ?? 0) >= marco + PEDACO_NOVO_MS;
}

export const TEXTO_CORTADA = "A tela bloqueou no meio. Isto é só o que deu até ali.";

export function textoComCorte(texto: string): string {
  return `${texto.trim()}\n\n> ${TEXTO_CORTADA}`;
}

export type EstadoFaixa = "nenhuma" | "viva" | "muda" | "encerrada";
export type EstadoGravador = "nenhum" | "gravando" | "parado";

export function faixaDoTrack(track: { readyState: string; muted: boolean } | undefined): EstadoFaixa {
  if (!track) return "nenhuma";
  if (track.readyState === "ended") return "encerrada";
  if (track.muted) return "muda";
  if (track.readyState === "live") return "viva";
  return "encerrada";
}

export function gravadorDoEstado(state: string | undefined): EstadoGravador {
  if (state === "recording") return "gravando";
  if (!state) return "nenhum";
  return "parado";
}

/** A tela voltou. Se o gravador já morreu, corta na hora. Se ainda parece vivo, espera um pedaço novo: o iPhone mente. */
export function aoVoltarATela(entrada: { faixa: EstadoFaixa; gravador: EstadoGravador }): "cortar" | "esperar" {
  if (entrada.faixa === "encerrada" || entrada.faixa === "nenhuma") return "cortar";
  if (entrada.gravador !== "gravando") return "cortar";
  return "esperar";
}

/**
 * Depois da espera. Sem pedaço novo, a faixa "viva" não está escutando.
 * Se o gravador não fatia o áudio, um pedaço só sai no fim: aí não dá para exigir um agora.
 */
export function depoisDaEspera(entrada: {
  faixa: EstadoFaixa;
  gravador: EstadoGravador;
  chegouAudioNovo: boolean;
  exigePedaco: boolean;
}): "cortar" | "seguir" {
  if (entrada.faixa === "encerrada" || entrada.faixa === "nenhuma") return "cortar";
  if (entrada.gravador !== "gravando") return "cortar";
  if (entrada.exigePedaco && !entrada.chegouAudioNovo) return "cortar";
  if (entrada.faixa === "muda" && !entrada.chegouAudioNovo) return "cortar";
  return "seguir";
}

export function audioUtil(bytes: number): boolean {
  return bytes >= AUDIO_MINIMO;
}

/** Não conta o tempo com a tela apagada. O relógio do celular pula, o áudio não. */
export function segundosVisiveis(inicio: number, agora: number, escondidoMs: number): number {
  return Math.max(0, Math.floor((agora - inicio - Math.max(0, escondidoMs)) / 1000));
}
