import { armazem, avisarLista, responder } from "@/servidor/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const maxDuration = 300;

/** Refaz o índice de busca a partir do texto das notas. Nenhuma nota muda. */
export function POST(req: Request) {
  return responder(async () => {
    const inicio = Date.now();
    const r = await (await armazem(req)).reconstruirIndice();
    avisarLista();
    return { total: r.total, ms: Date.now() - inicio };
  });
}
