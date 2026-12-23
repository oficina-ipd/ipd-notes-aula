// Recibo da transcrição da fala: liga o id da AssemblyAI a quem gravou.
// Sem ele, quem tivesse acesso ao app e soubesse um id de outra pessoa leria o texto dela.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ErroDeUso } from "@/core/erros";

/** A tela pergunta por uns minutos; meia hora sobra. */
export const RECIBO_VALE_MS = 30 * 60 * 1000;

const INVALIDO = "Transcrição inválida.";
const ID = /^[a-zA-Z0-9-]{8,80}$/;

const guardado = globalThis as typeof globalThis & { __ipdNotesSegredoDaVoz?: Buffer };

/**
 * Online, a chave vem do segredo do servidor (o mesmo de cfg.cofre), igual em todas as instâncias.
 * No modo local sem segredo, um valor aleatório por processo basta: o recibo só vive minutos.
 */
function chave(segredo: string): Buffer {
  if (segredo) return createHash("sha256").update(`ipd-notes-voz-v1:${segredo}`).digest();
  return (guardado.__ipdNotesSegredoDaVoz ??= randomBytes(32));
}

function mac(dono: string, id: string, exp: string, segredo: string): string {
  return createHmac("sha256", chave(segredo)).update(`${dono}\n${id}\n${exp}`).digest("base64url");
}

export function assinarRecibo(id: string, dono: string, segredo: string, agora = Date.now()): string {
  if (!ID.test(id)) throw new Error("Id de transcrição inesperado.");
  const exp = (agora + RECIBO_VALE_MS).toString(36);
  return `v1.${id}.${exp}.${mac(dono, id, exp, segredo)}`;
}

/** Devolve o id da AssemblyAI só se o recibo for desta pessoa e ainda valer. */
export function lerRecibo(recibo: string, dono: string, segredo: string, agora = Date.now()): string {
  const partes = String(recibo ?? "").trim().split(".");
  if (partes.length !== 4 || partes[0] !== "v1") throw new ErroDeUso(INVALIDO);
  const [, id, exp, assinatura] = partes;
  if (!ID.test(id) || !/^[0-9a-z]{1,12}$/.test(exp)) throw new ErroDeUso(INVALIDO);
  const a = Buffer.from(assinatura);
  const b = Buffer.from(mac(dono, id, exp, segredo));
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new ErroDeUso(INVALIDO);
  if (parseInt(exp, 36) < agora) throw new ErroDeUso("Essa transcrição venceu. Grave de novo.");
  return id;
}
