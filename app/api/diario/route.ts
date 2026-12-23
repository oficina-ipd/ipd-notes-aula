import { armazem, avisarLista, lerJson, responder } from "@/servidor/http";
import { esquemaDiario } from "@/servidor/esquemas";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(req: Request) {
  return responder(async () => {
    const entrada = await lerJson(req, esquemaDiario);
    const nota = await (await armazem(req)).diario(entrada?.data);
    avisarLista();
    return { nota };
  });
}
