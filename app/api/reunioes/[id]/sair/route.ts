import { responder } from "@/servidor/http";
import { encerrarCaptura } from "@/reunioes/anotador";
import { detalheParaTela, donoDoPedido, idDoPedido, type ComId } from "@/reunioes/pedido";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Pede para o anotador sair da chamada. A nota sai se a gravação já tinha começado. */
export function POST(req: Request, ctx: ComId) {
  return responder(async () => detalheParaTela(await encerrarCaptura(await donoDoPedido(req), await idDoPedido(ctx))));
}
