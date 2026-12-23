import { armazem, avisarLista, lerJson, responder } from "@/servidor/http";
import { esquemaMover } from "@/servidor/esquemas";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(req: Request) {
  return responder(async () => {
    const { caminho, pasta } = await lerJson(req, esquemaMover);
    const nota = await (await armazem(req)).mover(caminho, pasta);
    avisarLista();
    return { nota };
  });
}
