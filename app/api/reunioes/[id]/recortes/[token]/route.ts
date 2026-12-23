import { responder } from "@/servidor/http";
import { donoDoPedido, tokenDoPedido, type ComToken } from "@/reunioes/pedido";
import { cancelarRecorte, confirmarTrecho } from "@/reunioes/recortes";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Confere o áudio do trecho que o navegador enviou e libera o link público. */
export function POST(req: Request, ctx: ComToken) {
  return responder(async () => {
    const dono = await donoDoPedido(req);
    const { id, token } = await tokenDoPedido(ctx);
    return confirmarTrecho(dono, id, token, { base: new URL(req.url).origin });
  });
}

/** Cancela o link: quem abrir depois vê "não encontrado", e o áudio do trecho é apagado. */
export function DELETE(req: Request, ctx: ComToken) {
  return responder(async () => {
    const dono = await donoDoPedido(req);
    const { id, token } = await tokenDoPedido(ctx);
    return cancelarRecorte(dono, id, token);
  });
}
