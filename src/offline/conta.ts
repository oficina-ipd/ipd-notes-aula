/**
 * De quem é a cópia guardada neste aparelho.
 * Cada conta tem o próprio banco no navegador. Trocar de conta nunca mistura notas nem pendências.
 */

/** Banco de antes da separação por conta. Ninguém sabe de quem é: só se apaga. */
export const BANCO_SEM_DONO = "ipd-notes-aparelho";

/** Conta que usou o app por último neste navegador. Só serve quando não há rede para conferir a sessão. */
export const MARCADOR_DA_CONTA = "ipd-notes-dono";

/** Modo local: um computador, uma pessoa, sem conta. */
export const DONO_LOCAL = "local";

/** Id do Supabase (uuid) ou "local". Nada que possa virar outro nome de banco ou de cache. */
export function donoValido(dono: unknown): dono is string {
  return typeof dono === "string" && /^[A-Za-z0-9-]{1,64}$/.test(dono);
}

export function nomeDoBanco(dono: string): string {
  if (!donoValido(dono)) throw new Error("Conta inválida para a cópia do aparelho.");
  return `${BANCO_SEM_DONO}:${dono}`;
}

/**
 * Escolhe a conta da cópia local.
 * - Com sessão aberta, vale a sessão.
 * - Sem rede para conferir a sessão, vale a última conta que usou o app aqui (o logout apaga esse marcador).
 * - Fora isso, nenhuma: sem dono, o app não lê nem grava cópia.
 */
export function escolherDono(args: {
  modo: "local" | "online" | null;
  sessao: string | null;
  semRede: boolean;
  marcador: string | null;
}): string | null {
  if (args.modo === "local") return DONO_LOCAL;
  if (args.modo === null && args.marcador === DONO_LOCAL) return DONO_LOCAL;
  if (donoValido(args.sessao) && args.sessao !== DONO_LOCAL) return args.sessao;
  if (args.semRede && donoValido(args.marcador) && args.marcador !== DONO_LOCAL) return args.marcador;
  return null;
}

/** Caches do service worker que guardam notas (de qualquer versão e de qualquer conta). O do app fica. */
export function cachesDeNotas(nomes: string[]): string[] {
  return nomes.filter((n) => n.startsWith("ipd-notes-") && (/-dados(-|$)/.test(n) || n.endsWith("-conta")));
}
