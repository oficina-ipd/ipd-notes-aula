import { lerJson, responder } from "@/servidor/http";
import { donoDoPedido, esquemaRecorte, idDoPedido, type ComId } from "@/reunioes/pedido";
import { criarRecorte, listarRecortes } from "@/reunioes/recortes";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Os links de recorte desta reunião que ainda valem. */
export function GET(req: Request, ctx: ComId) {
  return responder(async () => {
    const dono = await donoDoPedido(req);
    return listarRecortes(dono, await idDoPedido(ctx), { base: new URL(req.url).origin });
  });
}

/**
 * Cria um recorte em volta do momento pedido (15 s antes e 15 s depois; no máximo 60 s).
 * Devolve o link de envio do áudio do trecho: o navegador corta, envia e confirma em
 * /recortes/<token>. O link público só toca depois disso e vence em 30 dias.
 */
export function POST(req: Request, ctx: ComId) {
  return responder(async () => {
    const dono = await donoDoPedido(req);
    const { momento, antes, depois, dias } = await lerJson(req, esquemaRecorte);
    return criarRecorte(dono, await idDoPedido(ctx), momento, { antes, depois, dias, base: new URL(req.url).origin });
  });
}
