// WAV simples (PCM 16 bits, mono) do áudio de um recorte.
// O navegador do dono monta o arquivo; o servidor confere o cabeçalho antes de liberar o link.
// Sem DOM e sem Node: roda nos dois lados.

const CABECALHO = 44;

/** Junta os canais num só (média). Devolve uma cópia, nunca o buffer original. */
export function misturarEmMono(canais: ArrayLike<number>[]): Float32Array {
  const tamanho = canais.reduce((m, c) => Math.max(m, c.length), 0);
  const saida = new Float32Array(tamanho);
  if (!canais.length) return saida;
  for (const canal of canais) {
    for (let i = 0; i < canal.length; i++) saida[i] += canal[i];
  }
  if (canais.length > 1) for (let i = 0; i < tamanho; i++) saida[i] /= canais.length;
  return saida;
}

/** Amostras de -1 a 1 viram um arquivo WAV mono de 16 bits. */
export function montarWav(amostras: ArrayLike<number>, taxa: number): Uint8Array {
  const taxaInteira = Math.round(taxa);
  const dados = amostras.length * 2;
  const bytes = new Uint8Array(CABECALHO + dados);
  const v = new DataView(bytes.buffer);
  const texto = (pos: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(pos + i, s.charCodeAt(i));
  };
  texto(0, "RIFF");
  v.setUint32(4, 36 + dados, true);
  texto(8, "WAVE");
  texto(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, taxaInteira, true);
  v.setUint32(28, taxaInteira * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  texto(36, "data");
  v.setUint32(40, dados, true);
  for (let i = 0; i < amostras.length; i++) {
    const s = Math.max(-1, Math.min(1, Number(amostras[i]) || 0));
    v.setInt16(CABECALHO + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return bytes;
}

export type InfoDoWav = { formato: number; canais: number; taxa: number; bits: number; bytesDeAudio: number; segundos: number };

/** Lê o cabeçalho de um WAV. Devolve null se não for um WAV que dá para tocar. */
export function lerWav(bytes: Uint8Array): InfoDoWav | null {
  if (bytes.length < CABECALHO) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const texto = (pos: number) => String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
  if (texto(0) !== "RIFF" || texto(8) !== "WAVE") return null;
  let pos = 12;
  let fmt: Omit<InfoDoWav, "bytesDeAudio" | "segundos"> | null = null;
  while (pos + 8 <= bytes.length) {
    const nome = texto(pos);
    const tamanho = v.getUint32(pos + 4, true);
    const corpo = pos + 8;
    if (nome === "fmt ") {
      if (tamanho < 16 || corpo + 16 > bytes.length) return null;
      fmt = { formato: v.getUint16(corpo, true), canais: v.getUint16(corpo + 2, true), taxa: v.getUint32(corpo + 4, true), bits: v.getUint16(corpo + 14, true) };
    } else if (nome === "data") {
      if (!fmt || !fmt.canais || !fmt.taxa || !fmt.bits) return null;
      const bytesDeAudio = Math.min(tamanho, bytes.length - corpo);
      const porSegundo = fmt.taxa * fmt.canais * (fmt.bits / 8);
      return { ...fmt, bytesDeAudio, segundos: bytesDeAudio / porSegundo };
    }
    pos = corpo + tamanho + (tamanho % 2);
  }
  return null;
}
