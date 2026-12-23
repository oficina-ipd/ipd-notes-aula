import { createClient } from "@supabase/supabase-js";
import { after } from "next/server";
import { clienteDeServico } from "@/online/clientes";
import { configOnline, emailPermitido, modo } from "@/online/config";
import type { DepsDoPrimeiroAcesso } from "@/online/primeiro-acesso";
import { conferirTentativas, contadorComReserva, contadorEmMemoria, ipDoPedido, type Contador } from "@/online/tentativas";
import { cfg } from "@/reunioes/config";

function destinoDoEmail(): string | undefined {
  const base = (process.env.APP_URL?.trim() || "").replace(/\/$/, "");
  return base ? `${base}/entrar` : undefined;
}

function clientePublico() {
  const { url, chavePublica } = configOnline();
  return createClient(url, chavePublica, {
    auth: { persistSession: false, autoRefreshToken: false, flowType: "implicit" },
  });
}

/**
 * O convite e o link saem pelo envio do Supabase. O valor do link não volta
 * para quem pediu. A senha só entra em definirSenhaConfirmada, e o fluxo
 * de concluirPrimeiroAcesso só chama isso depois que o código confere.
 */
async function enviarLink(email: string): Promise<void> {
  const redirectTo = destinoDoEmail();
  const convite = await clienteDeServico().auth.admin.inviteUserByEmail(email, { redirectTo });
  if (!convite.error) return;
  if (!/already been registered|already registered|already exists/i.test(convite.error.message)) {
    throw new Error("Não deu para enviar o e-mail agora.");
  }
  const { error } = await clientePublico().auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: redirectTo },
  });
  if (error) throw new Error("Não deu para enviar o e-mail agora.");
}

async function enviarRecuperacao(email: string): Promise<void> {
  const redirectTo = destinoDoEmail();
  const { url, chavePublica } = configOnline();
  const publico = createClient(url, chavePublica, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await publico.auth.resetPasswordForEmail(email, redirectTo ? { redirectTo } : undefined);
  if (error) throw new Error("Não deu para enviar o e-mail de troca de senha.");
}

async function conferirCodigo(email: string, codigo: string) {
  const { data, error } = await clientePublico().auth.verifyOtp({ email, token: codigo, type: "email" });
  if (error || !data.user?.id) return { ok: false as const };
  return { ok: true as const, userId: data.user.id };
}

async function definirSenhaConfirmada(userId: string, senha: string) {
  const { error } = await clienteDeServico().auth.admin.updateUserById(userId, { password: senha, email_confirm: true });
  if (error) throw new Error("Não deu para guardar a senha.");
}

const tentarNoBanco: Contador = async (chave, janelaSeg) => {
  const { data, error } = await clienteDeServico().rpc("ipd_notes_conta_tentar", { p_chave: chave, p_janela_seg: janelaSeg });
  if (error || typeof data !== "number") throw new Error(error?.message ?? "Resposta inesperada do limite de tentativas.");
  return data;
};
const reserva = contadorEmMemoria();
const contar = contadorComReserva(tentarNoBanco, reserva);

export function depsDoPrimeiroAcesso(req: Request): DepsDoPrimeiroAcesso {
  return {
    online: () => modo() === "online",
    permitido: emailPermitido,
    limitar: (acao, email) => conferirTentativas(acao, { email, ip: ipDoPedido(req) }, contar, cfg.cofre),
    depois: (tarefa) =>
      after(() =>
        tarefa().catch((e) => {
          console.error("[ipd-notes] envio do e-mail da conta", e instanceof Error ? e.message : e);
        }),
      ),
    enviarLink,
    enviarRecuperacao,
    conferirCodigo,
    definirSenhaConfirmada,
  };
}
