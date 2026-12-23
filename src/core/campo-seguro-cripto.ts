import { cifraValida } from "./campo-seguro";

/**
 * Cifra dos campos seguros. Roda só no navegador (WebCrypto); os testes usam o WebCrypto do Node.
 * O servidor nunca recebe a frase do cofre nem a chave: só o texto "v1:…" que já sai cifrado daqui.
 *
 * v1: chave = PBKDF2-SHA256(frase, sal de 16 bytes, 600 000 voltas) → AES-256-GCM,
 * IV aleatório de 12 bytes a cada gravação, etiqueta de 16 bytes no fim da cifra.
 * Os dados extras autenticados ("ipd-seguro/v1") amarram a cifra à versão do formato.
 * Para mudar os parâmetros no futuro, cria-se "v2" sem quebrar os campos antigos.
 */

export const VOLTAS_V1 = 600_000;
const AAD_V1 = new TextEncoder().encode("ipd-seguro/v1");
export const MAX_VALOR = 20_000;

/** Frase errada, ou cifra alterada: o AES-GCM não distingue os dois casos. */
export class ErroDeFrase extends Error {
  constructor(mensagem = "A frase do cofre não abre este campo. Confira a frase. Nada foi mudado.") {
    super(mensagem);
    this.name = "ErroDeFrase";
  }
}

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error("Este navegador não tem a cifra necessária (WebCrypto). Abra o app pelo endereço seguro (https ou 127.0.0.1).");
  return s;
}

export function paraBase64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function deBase64url(texto: string): Uint8Array<ArrayBuffer> {
  const b64 = texto.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((texto.length + 3) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function novoSal(): Uint8Array<ArrayBuffer> {
  return globalThis.crypto.getRandomValues(new Uint8Array(16));
}

/**
 * Chave-base guardada só em memória: não exportável, serve apenas para derivar as chaves AES.
 * Assim a frase em si pode ser esquecida logo depois de digitada.
 */
export async function chaveBaseDaFrase(frase: string): Promise<CryptoKey> {
  const bytes = new TextEncoder().encode(frase.normalize("NFC"));
  return subtle().importKey("raw", bytes, "PBKDF2", false, ["deriveKey"]);
}

export async function chaveDoSal(base: CryptoKey, sal: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return subtle().deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: sal, iterations: VOLTAS_V1 },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** O sal (base64url) de uma cifra, para reaproveitar a chave já derivada. */
export function salDaCifra(cifra: string): string {
  if (!cifraValida(cifra)) throw new ErroDeFrase("Este campo seguro está com o texto cifrado estragado. Nada foi mudado.");
  return cifra.split(":")[1];
}

export async function cifrar(chave: CryptoKey, sal: Uint8Array, valor: string): Promise<string> {
  if (valor.length > MAX_VALOR) throw new Error(`Valor grande demais para um campo seguro (máximo ${MAX_VALOR} caracteres).`);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const cifra = new Uint8Array(
    await subtle().encrypt({ name: "AES-GCM", iv, additionalData: AAD_V1, tagLength: 128 }, chave, new TextEncoder().encode(valor)),
  );
  return `v1:${paraBase64url(sal)}:${paraBase64url(iv)}:${paraBase64url(cifra)}`;
}

/** Decifra ou lança ErroDeFrase. Nunca devolve texto parcial. */
export async function decifrar(chave: CryptoKey, cifra: string): Promise<string> {
  if (!cifraValida(cifra)) throw new ErroDeFrase("Este campo seguro está com o texto cifrado estragado. Nada foi mudado.");
  const [, , iv, dados] = cifra.split(":");
  try {
    const claro = await subtle().decrypt({ name: "AES-GCM", iv: deBase64url(iv), additionalData: AAD_V1, tagLength: 128 }, chave, deBase64url(dados));
    return new TextDecoder("utf-8", { fatal: true }).decode(claro);
  } catch {
    throw new ErroDeFrase();
  }
}

/** Atalhos para quando só se tem a frase (testes e verificação). */
export async function cifrarComFrase(frase: string, valor: string, sal: Uint8Array<ArrayBuffer> = novoSal()): Promise<string> {
  return cifrar(await chaveDoSal(await chaveBaseDaFrase(frase), sal), sal, valor);
}

export async function decifrarComFrase(frase: string, cifra: string): Promise<string> {
  const sal = deBase64url(salDaCifra(cifra));
  return decifrar(await chaveDoSal(await chaveBaseDaFrase(frase), sal), cifra);
}
