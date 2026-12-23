// Cifra o refresh token do Google e assina o estado do OAuth.
// A chave fica só no servidor. O texto cifrado pode ir para o banco.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ErroDeUso } from "@/core/erros";
import { cfg } from "./config";

function chave(): Buffer {
  const s = cfg.cofre;
  if (!s) throw new ErroDeUso("Falta a chave para guardar a conexão do Google no servidor.");
  return createHash("sha256").update(`ipd-notes-google-v1:${s}`).digest();
}

/** "texto" → "v1.<base64url>". Vazio não é cifrado. */
export function cifrar(texto: string): string {
  const iv = randomBytes(12);
  const cifra = createCipheriv("aes-256-gcm", chave(), iv);
  const corpo = Buffer.concat([cifra.update(texto, "utf8"), cifra.final()]);
  const tag = cifra.getAuthTag();
  return `v1.${Buffer.concat([iv, tag, corpo]).toString("base64url")}`;
}

export function decifrar(pacote: string): string {
  const [versao, dados] = String(pacote ?? "").split(".");
  if (versao !== "v1" || !dados) throw new Error("Token guardado num formato desconhecido.");
  const buf = Buffer.from(dados, "base64url");
  if (buf.length < 12 + 16 + 1) throw new Error("Token guardado incompleto.");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const corpo = buf.subarray(28);
  const cifra = createDecipheriv("aes-256-gcm", chave(), iv);
  cifra.setAuthTag(tag);
  return Buffer.concat([cifra.update(corpo), cifra.final()]).toString("utf8");
}

type Estado = { dono: string; exp: number };

/** Estado do OAuth: vale 10 minutos e só para esta pessoa. */
export function assinarEstado(dono: string, agora = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ dono, exp: agora + 10 * 60 * 1000 } satisfies Estado)).toString("base64url");
  const mac = createHmac("sha256", chave()).update(payload).digest("base64url");
  return `v1.${payload}.${mac}`;
}

export function lerEstado(estado: string, agora = Date.now()): Estado {
  const partes = String(estado ?? "").split(".");
  if (partes.length !== 3 || partes[0] !== "v1") throw new ErroDeUso("A conexão com o Google expirou. Tente de novo.");
  const [, payload, mac] = partes;
  const esperado = createHmac("sha256", chave()).update(payload).digest("base64url");
  const a = Buffer.from(mac);
  const b = Buffer.from(esperado);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new ErroDeUso("A conexão com o Google expirou. Tente de novo.");
  let json: Estado;
  try {
    json = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Estado;
  } catch {
    throw new ErroDeUso("A conexão com o Google expirou. Tente de novo.");
  }
  if (!json || typeof json.dono !== "string" || typeof json.exp !== "number" || json.exp < agora) {
    throw new ErroDeUso("A conexão com o Google expirou. Tente de novo.");
  }
  return json;
}
