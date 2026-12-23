import { NaoEncontrada } from "@/core/erros";
import { responder } from "@/servidor/http";
import { desconectarConta } from "@/reunioes/google";
import { donoDoPedido } from "@/reunioes/pedido";
import { ehUuid } from "@/reunioes/util";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Desconecta uma conta Google. As reuniões já feitas continuam nas notas. */
export function DELETE(req: Request) {
  return responder(async () => {
    const dono = await donoDoPedido(req);
    const id = new URL(req.url).searchParams.get("id") ?? "";
    if (!ehUuid(id)) throw new NaoEncontrada("Conta não encontrada.");
    await desconectarConta(dono, id);
    return { desconectada: id };
  });
}
