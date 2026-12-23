import { responder } from "@/servidor/http";
import { donoDoPedido, idDoPedido, type ComId } from "@/reunioes/pedido";
import { processarReuniao } from "@/reunioes/processamento";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Chamado pelo navegador depois que o arquivo chegou ao Storage (e no "tentar de novo" da transcrição). */
export function POST(req: Request, ctx: ComId) {
  return responder(async () => {
    const r = await processarReuniao(await donoDoPedido(req), await idDoPedido(ctx));
    return { id: r.id, status: r.status, erro: r.erro };
  });
}
