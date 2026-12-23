import { lerJson, responder } from "@/servidor/http";
import { donoDoPedido, esquemaResumir, idDoPedido, type ComId } from "@/reunioes/pedido";
import { gerarResumo } from "@/reunioes/processamento";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Resume de novo (com o mesmo modelo ou outro). Nota editada não é sobrescrita: sai outra nota. */
export function POST(req: Request, ctx: ComId) {
  return responder(async () => {
    const dono = await donoDoPedido(req);
    const corpo = await lerJson(req, esquemaResumir);
    const r = await gerarResumo(dono, await idDoPedido(ctx), { modelo: corpo?.modelo });
    return { id: r.id, titulo: r.titulo, modelo: r.modelo, resumo_por: r.resumo_por, resumo_erro: r.resumo_erro, nota_caminho: r.nota_caminho, erro: r.erro };
  });
}
