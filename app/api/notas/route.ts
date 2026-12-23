import { armazem, avisarLista, lerJson, responder } from "@/servidor/http";
import { esquemaCriar } from "@/servidor/esquemas";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Lista de notas, pastas, tags e links sem nota (para a barra lateral e a paleta). */
export function GET(req: Request) {
  return responder(async () => {
    const a = await armazem(req);
    const [notas, pastas, naoResolvidos] = await Promise.all([a.listar(), a.pastas(), a.naoResolvidos()]);
    const contagem = new Map<string, number>();
    for (const n of notas) for (const t of n.tags) contagem.set(t, (contagem.get(t) ?? 0) + 1);
    const tags = [...contagem.entries()].map(([tag, total]) => ({ tag, total })).sort((x, y) => x.tag.localeCompare(y.tag));
    return { notas, pastas, tags, naoResolvidos };
  });
}

export function POST(req: Request) {
  return responder(async () => {
    const entrada = await lerJson(req, esquemaCriar);
    const nota = await (await armazem(req)).criar(entrada);
    avisarLista();
    return { nota };
  });
}
