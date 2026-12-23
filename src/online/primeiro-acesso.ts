import { ErroDeUso } from "@/core/erros";
import type { AcaoDaConta } from "./tentativas";

export type ProvaDeEmail = { ok: true; userId: string } | { ok: false };

export type DepsDoPrimeiroAcesso = {
  online: () => boolean;
  permitido: (email: string) => boolean;
  /** Soma a tentativa e recusa (MuitasTentativas) quando passa do limite. Vale para qualquer e-mail. */
  limitar: (acao: AcaoDaConta, email: string) => Promise<void>;
  /** Roda depois da resposta sair, para o tempo da resposta não dizer se o e-mail está na lista. */
  depois: (tarefa: () => Promise<void>) => void;
  enviarLink: (email: string) => Promise<void>;
  enviarRecuperacao: (email: string) => Promise<void>;
  conferirCodigo: (email: string, codigo: string) => Promise<ProvaDeEmail>;
  definirSenhaConfirmada: (userId: string, senha: string) => Promise<void>;
};

export const RECUSA_DO_CODIGO = "O código não confere ou já venceu. Peça outro no e-mail.";

/**
 * Manda o link para a caixa. A resposta não leva link, código nem senha:
 * quem só sabe o e-mail não recebe o que abriria a conta.
 */
export async function pedirLinkDePrimeiroAcesso(
  email: string,
  deps: Pick<DepsDoPrimeiroAcesso, "online" | "permitido" | "limitar" | "depois" | "enviarLink">,
): Promise<{ ok: true }> {
  if (!deps.online()) throw new ErroDeUso("Contas só existem no modo online.");
  await deps.limitar("codigo", email);
  // A resposta é a mesma, e sai no mesmo tempo, para e-mail da lista ou fora dela: ninguém descobre quem tem acesso.
  if (deps.permitido(email)) deps.depois(() => deps.enviarLink(email));
  return { ok: true };
}

/** Esqueci a senha. Mesma resposta e mesmo tempo, exista ou não a conta. */
export async function pedirTrocaDeSenha(
  email: string,
  deps: Pick<DepsDoPrimeiroAcesso, "online" | "permitido" | "limitar" | "depois" | "enviarRecuperacao">,
): Promise<{ ok: true }> {
  if (!deps.online()) throw new ErroDeUso("Contas só existem no modo online.");
  await deps.limitar("senha", email);
  if (deps.permitido(email)) deps.depois(() => deps.enviarRecuperacao(email));
  return { ok: true };
}

/**
 * Grava a senha só depois que o código daquele e-mail confere.
 * Sem essa prova, a conta confirmada não é criada.
 */
export async function concluirPrimeiroAcesso(
  entrada: { email: string; senha: string; codigo: string },
  deps: Omit<DepsDoPrimeiroAcesso, "enviarLink" | "enviarRecuperacao" | "depois">,
): Promise<{ ok: true }> {
  if (!deps.online()) throw new ErroDeUso("Contas só existem no modo online.");
  // O formato vem antes da lista, para a mensagem não mudar conforme o e-mail.
  if (entrada.senha.length < 10 || entrada.senha.length > 200) {
    throw new ErroDeUso("Use uma senha com pelo menos 10 caracteres.");
  }
  const codigo = entrada.codigo.trim();
  if (codigo.length < 6) throw new ErroDeUso("Digite o código que chegou no e-mail.");
  await deps.limitar("conta", entrada.email);
  if (!deps.permitido(entrada.email)) throw new ErroDeUso(RECUSA_DO_CODIGO);
  const prova = await deps.conferirCodigo(entrada.email, codigo);
  if (!prova.ok) throw new ErroDeUso(RECUSA_DO_CODIGO);
  await deps.definirSenhaConfirmada(prova.userId, entrada.senha);
  return { ok: true };
}
