import { armazem, responder } from "@/servidor/http";
import { clienteDeServico } from "@/online/clientes";
import { modo } from "@/online/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A tela lê isto para mostrar o aviso. Não devolve a chave da compra. */
export function GET(req: Request) {
  return responder(async () => {
    if (modo() !== "online") return { novidade: false };
    // O middleware deixa passar qualquer "Bearer"; quem confere a sessão ou a chave é a rota.
    await armazem(req);
    const { data, error } = await clienteDeServico().from("ipd_notes_aviso_versao").select("versao_nova").eq("id", 1).maybeSingle();
    if (error || !data?.versao_nova) return { novidade: false };
    return { novidade: true, versao: data.versao_nova };
  });
}
