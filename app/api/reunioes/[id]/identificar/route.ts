import { after } from "next/server";
import { ErroDeUso } from "@/core/erros";
import { ArmazemSupabase } from "@/online/armazem-supabase";
import { clienteDeServico } from "@/online/clientes";
import { lerJson, responder } from "@/servidor/http";
import { donoDoPedido, esquemaIdentificar, idDoPedido, type ComId } from "@/reunioes/pedido";
import { prepararIdentidades } from "@/reunioes/pessoas";
import { gerarResumo } from "@/reunioes/processamento";
import { obterReuniao, trocarEtapa } from "@/reunioes/reunioes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export function POST(req: Request, ctx: ComId) {
  return responder(async () => {
    const [dono, id] = await Promise.all([donoDoPedido(req), idDoPedido(ctx)]);
    const r = await obterReuniao(dono, id);
    if (!r.revisar_falantes || r.status !== "aguardando_identificacao") {
      throw new ErroDeUso("Esta reunião não está aguardando identificação.");
    }
    const { falantes } = await lerJson(req, esquemaIdentificar);
    const identidades = await prepararIdentidades(new ArmazemSupabase(clienteDeServico(), dono), r.participantes, falantes);
    const salva = await trocarEtapa(r, { status: "resumindo", identidades, erro: null });
    if (!salva) throw new ErroDeUso("A reunião mudou enquanto você revisava. Atualize a lista e tente de novo.");
    after(async () => {
      try {
        await gerarResumo(dono, id, { statusFinal: "pronta" });
      } catch (e) {
        console.error("[ipd-notes] consolidar reunião", id, e);
      }
    });
    return { id, status: salva.status };
  });
}
