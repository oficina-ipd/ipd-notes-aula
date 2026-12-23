import { armazem, avisarLista, lerJson, responder } from "@/servidor/http";
import { esquemaRenomear } from "@/servidor/esquemas";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(req: Request) {
  return responder(async () => {
    const { caminho, titulo } = await lerJson(req, esquemaRenomear);
    const r = await (await armazem(req)).renomear(caminho, titulo);
    avisarLista();
    return r;
  });
}
