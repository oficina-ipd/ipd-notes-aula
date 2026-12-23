import { lerJson, responder } from "@/servidor/http";
import { donoDoPedido, esquemaCriarReuniao, listaParaTela } from "@/reunioes/pedido";
import { criarReuniao } from "@/reunioes/reunioes";
import type { ReuniaoCriada } from "@/reunioes/tipos";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** As reuniões de quem está logado, os modelos de resumo e o que está configurado. */
export function GET(req: Request) {
  return responder(async () => listaParaTela(await donoDoPedido(req)));
}

/**
 * Cria a reunião e devolve o link assinado para o navegador mandar o arquivo
 * direto ao Storage (o áudio nunca passa por esta função: a Vercel corta em 4,5 MB).
 */
export function POST(req: Request) {
  return responder(async (): Promise<ReuniaoCriada> => {
    const dono = await donoDoPedido(req);
    const { reuniao, envio } = await criarReuniao(dono, await lerJson(req, esquemaCriarReuniao));
    return { reuniao: { id: reuniao.id, titulo: reuniao.titulo, modelo: reuniao.modelo }, envio };
  });
}
