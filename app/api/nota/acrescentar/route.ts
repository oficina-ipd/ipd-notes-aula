import { armazem, avisarLista, lerJson, responder } from "@/servidor/http";
import { esquemaAcrescentar } from "@/servidor/esquemas";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Acrescenta um trecho no fim da nota (usado pelo agente via MCP). */
export function POST(req: Request) {
  return responder(async () => {
    const { caminho, texto } = await lerJson(req, esquemaAcrescentar);
    const nota = await (await armazem(req)).acrescentar(caminho, texto);
    avisarLista();
    return { nota };
  });
}
