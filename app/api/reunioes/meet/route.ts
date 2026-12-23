import { lerJson, responder } from "@/servidor/http";
import { enviarAnotador } from "@/reunioes/anotador";
import { donoDoPedido, esquemaEnviarAnotador } from "@/reunioes/pedido";
import type { AnotadorEnviado } from "@/reunioes/tipos";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Manda o Anotador IPD para o link. Se ele já está na sala, devolve o mesmo. */
export function POST(req: Request) {
  return responder(async (): Promise<AnotadorEnviado> => {
    const dono = await donoDoPedido(req);
    const { reuniao, jaEstava } = await enviarAnotador(dono, await lerJson(req, esquemaEnviarAnotador));
    return { reuniao: { id: reuniao.id, titulo: reuniao.titulo, status: reuniao.status }, jaEstava };
  });
}
