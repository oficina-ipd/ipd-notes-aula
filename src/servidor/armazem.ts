import type { Armazem } from "@/core/armazem";
import { NaoAutenticado } from "@/core/armazem";
import { ArmazemLocal } from "@/core/armazem-local";
import { servico } from "@/core/servico";
import { ArmazemSupabase } from "@/online/armazem-supabase";
import { donoDaChave } from "@/online/chaves";
import { clienteDaSessao, clienteDeServico } from "@/online/clientes";
import { configOnline, emailPermitido, modo } from "@/online/config";

let local: ArmazemLocal | null = null;

/**
 * Onde as notas deste pedido moram.
 * Local: a pasta do computador. Online: o Supabase, com a sessão do navegador
 * ou com uma chave pessoal (Authorization: Bearer ipdn_…) usada pelo agente e pelo backup.
 */
export async function armazemDoPedido(req?: Request): Promise<Armazem> {
  if (modo() === "local") {
    const s = servico();
    if (!local || local.cofre !== s.cofre) local = new ArmazemLocal(s.cofre);
    return local;
  }
  const rotulo = `Supabase (${new URL(configOnline().url || "https://supabase.co").host})`;
  const auth = req?.headers.get("authorization");
  if (auth?.startsWith("Bearer ")) {
    const dono = await donoDaChave(auth.slice(7).trim());
    if (!dono) throw new NaoAutenticado("Chave de acesso inválida, vencida ou revogada.");
    return new ArmazemSupabase(clienteDeServico(), dono, rotulo);
  }
  const db = await clienteDaSessao();
  const { data } = await db.auth.getUser();
  if (!data.user || !emailPermitido(data.user.email)) throw new NaoAutenticado();
  return new ArmazemSupabase(db, data.user.id, rotulo);
}

/** Usuário logado pela sessão (para telas de conta e chaves). */
export async function usuarioDaSessao() {
  if (modo() === "local") return null;
  const db = await clienteDaSessao();
  const { data } = await db.auth.getUser();
  if (!data.user || !emailPermitido(data.user.email)) throw new NaoAutenticado();
  return { db, usuario: data.user };
}
