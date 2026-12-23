import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { configOnline } from "./config";

/** Cliente com a sessão de quem está no navegador (respeita o RLS). */
export async function clienteDaSessao(): Promise<SupabaseClient> {
  const { url, chavePublica } = configOnline();
  const loja = await cookies();
  return createServerClient(url, chavePublica, {
    cookies: {
      getAll: () => loja.getAll(),
      setAll: (lista) => {
        try {
          for (const c of lista) loja.set(c.name, c.value, c.options);
        } catch {
          /* chamado de um lugar que não pode gravar cookie; o middleware renova a sessão */
        }
      },
    },
  });
}

let servico: SupabaseClient | null = null;

/** Cliente de serviço: só no servidor, para chaves pessoais e criação do primeiro acesso. */
export function clienteDeServico(): SupabaseClient {
  const { url, chaveSecreta } = configOnline();
  servico ??= createClient(url, chaveSecreta, { auth: { persistSession: false, autoRefreshToken: false } });
  return servico;
}
