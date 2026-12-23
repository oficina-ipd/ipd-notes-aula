import { armazem, avisarLista, lerJson, responder } from "@/servidor/http";
import { acrescentarLigacoes } from "@/organizar/ligar";
import { tituloDoCaminho } from "@/core/nomes";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const esquema = z.object({
  itens: z.array(z.object({ de: z.string().max(1024), para: z.array(z.string().max(1024)).min(1).max(10) })).min(1).max(40),
});

/**
 * Grava as ligações aprovadas: cada nota de origem ganha (ou completa) a seção "## Ligadas"
 * com [[links]] para as outras. A volta aparece sozinha em "Mencionada em".
 * Se a nota mudou enquanto isso (outro aparelho), tenta uma vez de novo com a versão nova.
 */
export function POST(req: Request) {
  return responder(async () => {
    const { itens } = await lerJson(req, esquema);
    const a = await armazem(req);
    let ligacoes = 0;
    const falhas: Array<{ caminho: string; erro: string }> = [];
    for (const item of itens) {
      const titulos = item.para.map(tituloDoCaminho);
      for (let tentativa = 1; tentativa <= 2; tentativa++) {
        try {
          const nota = await a.ler(item.de);
          const corpo = acrescentarLigacoes(nota.corpo, titulos, nota.links.map((l) => l.titulo));
          if (corpo !== nota.corpo) {
            await a.salvar({ caminho: nota.caminho, corpo, baseHash: nota.hash });
            ligacoes += titulos.length;
          }
          break;
        } catch (e) {
          if (tentativa === 2 || !(e instanceof Error && e.name === "Conflito")) {
            falhas.push({ caminho: item.de, erro: e instanceof Error ? e.message : "erro" });
            break;
          }
        }
      }
    }
    avisarLista();
    return { ligacoes, falhas };
  });
}
