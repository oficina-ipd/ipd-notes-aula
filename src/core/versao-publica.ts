/** Conversa com o site do IPD para saber se há versão nova. Não manda nota nenhuma. */

export const ENDERECO_PADRAO_DA_VERSAO = "https://www.iaparadonos.com/api/ferramentas/ipd-notes/versao";

export function enderecoDaVersao(env: Record<string, string | undefined>): string {
  return env.IPD_NOTES_VERSAO_URL?.trim() || ENDERECO_PADRAO_DA_VERSAO;
}

/** O endereço leva só a versão instalada. A chave da compra nunca vai na URL (ela ficaria nos registros de acesso). */
export function consultaDeVersao(base: string, versao: string): string {
  const url = new URL(base);
  url.searchParams.set("versao", versao);
  return url.toString();
}

/** A chave da compra, se existir, viaja no cabeçalho. */
export function cabecalhosDaVersao(chave?: string): Record<string, string> {
  const cabecalhos: Record<string, string> = { accept: "application/json" };
  const compra = chave?.trim();
  if (compra) cabecalhos["x-ipd-notes-chave"] = compra;
  return cabecalhos;
}

export function partesDaVersao(v: string): [number, number, number] {
  const [a, b, c] = v.trim().replace(/^v/i, "").split(".");
  return [Number(a) || 0, Number(b) || 0, Number(c) || 0];
}

export function versaoMaisNova(remota: string, instalada: string): boolean {
  const a = partesDaVersao(remota);
  const b = partesDaVersao(instalada);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

export type AvisoDeVersao = { novidade: false } | { novidade: true; versao: string; url?: string; sha256?: string };

const SHA256 = /^[a-f0-9]{64}$/;

/** Sem resposta, resposta ruim ou versão igual: sem novidade. */
export function lerRespostaDeVersao(status: number, corpo: string, instalada: string): AvisoDeVersao {
  if (status !== 200 || !corpo.trim()) return { novidade: false };
  try {
    const json = JSON.parse(corpo) as { versao?: unknown; url?: unknown; sha256?: unknown };
    const versao = typeof json.versao === "string" ? json.versao.trim() : "";
    if (!versao || !versaoMaisNova(versao, instalada)) return { novidade: false };
    const url = typeof json.url === "string" && /^https:\/\//.test(json.url) ? json.url : undefined;
    const hash = typeof json.sha256 === "string" ? json.sha256.trim().toLowerCase() : "";
    return { novidade: true, versao, url, sha256: SHA256.test(hash) ? hash : undefined };
  } catch {
    return { novidade: false };
  }
}

/** Arquivos que uma atualização nunca substitui. */
export function podeSubstituirNaAtualizacao(relativo: string): boolean {
  const p = relativo.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!p || p.split("/").some((parte) => parte === "." || parte === "..")) return false;
  const nome = p.slice(p.lastIndexOf("/") + 1);
  if (nome === ".env" || nome.startsWith(".env.")) return false;
  if (nome === "casas.local.json") return false;
  if (p === ".vercel" || p.startsWith(".vercel/") || p === ".git" || p.startsWith(".git/")) return false;
  if (p === "node_modules" || p.startsWith("node_modules/")) return false;
  return true;
}

/** Impressão SHA-256 (em hexadecimal) dos bytes do pacote. */
export async function sha256Do(bytes: Uint8Array): Promise<string> {
  const { createHash } = await import("node:crypto");
  return createHash("sha256").update(bytes).digest("hex");
}

/** O pacote só é aplicado se a impressão que o site informou bate com a do arquivo baixado. */
export async function pacoteConfere(bytes: Uint8Array, esperado: string | undefined): Promise<boolean> {
  if (!esperado || !SHA256.test(esperado)) return false;
  return (await sha256Do(bytes)) === esperado;
}
