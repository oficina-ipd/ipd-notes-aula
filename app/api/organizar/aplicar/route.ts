import { armazem, avisarLista, lerJson, responder } from "@/servidor/http";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const esquema = z.object({
  itens: z
    .array(z.object({ caminho: z.string().max(1024), pasta: z.string().max(1024), tags: z.array(z.string().max(80)).max(5).default([]) }))
    .min(1)
    .max(40),
});

/** Aplica as sugestões que a pessoa aprovou: move de pasta e acrescenta as tags. Um erro numa nota não para as outras. */
export function POST(req: Request) {
  return responder(async () => {
    const { itens } = await lerJson(req, esquema);
    const a = await armazem(req);
    const feitos: Array<{ de: string; para: string }> = [];
    const falhas: Array<{ caminho: string; erro: string }> = [];
    for (const item of itens) {
      try {
        let nota = await a.ler(item.caminho);
        if (item.tags.length) {
          nota = await a.salvar({ caminho: nota.caminho, baseHash: nota.hash, tags: [...new Set([...nota.tags, ...item.tags])] });
        }
        if (item.pasta !== nota.pasta) nota = await a.mover(nota.caminho, item.pasta);
        feitos.push({ de: item.caminho, para: nota.caminho });
      } catch (e) {
        falhas.push({ caminho: item.caminho, erro: e instanceof Error ? e.message : "erro" });
      }
    }
    avisarLista();
    return { feitos, falhas };
  });
}
