import { armazem, lerJson, responder } from "@/servidor/http";
import { classificar, modeloDoOrganizador, proporPlano } from "@/organizar/ia";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const esquema = z.discriminatedUnion("acao", [
  z.object({ acao: z.literal("plano"), escopo: z.enum(["soltas", "todas"]).default("soltas") }),
  z.object({
    acao: z.literal("classificar"),
    plano: z.array(z.object({ pasta: z.string().max(300), descricao: z.string().max(300) })).min(1).max(20),
    caminhos: z.array(z.string().max(1024)).min(1).max(60),
  }),
]);

/** Notas "soltas": na raiz ou dentro de importadas/. É o que mais precisa de arrumação. */
const solta = (pasta: string) => pasta === "" || pasta === "importadas" || pasta.startsWith("importadas/");

/**
 * Organizador com IA, em dois passos chamados pela tela:
 * 1. "plano": propõe as pastas e devolve a lista de notas a classificar;
 * 2. "classificar": recebe um lote de notas e devolve a pasta e as tags sugeridas.
 * Nada é movido aqui; quem aplica é /api/organizar/aplicar, depois de a pessoa revisar.
 */
export function POST(req: Request) {
  return responder(async () => {
    const entrada = await lerJson(req, esquema);
    const a = await armazem(req);
    const todas = (await a.listar()).filter((n) => !n.diario);
    const paraIa = (n: (typeof todas)[number]) => ({ caminho: n.caminho, titulo: n.titulo, pasta: n.pasta, tags: n.tags, resumo: n.resumo });
    if (entrada.acao === "plano") {
      const alvo = entrada.escopo === "todas" ? todas : todas.filter((n) => solta(n.pasta));
      if (!alvo.length) return { plano: [], caminhos: [], total: 0, modelo: modeloDoOrganizador() };
      // O plano olha a biblioteca toda (para respeitar o que já está organizado), priorizando as notas a arrumar.
      const contexto = [...alvo, ...todas.filter((n) => !alvo.includes(n))];
      const plano = await proporPlano(contexto.map(paraIa), await a.pastas());
      return { plano, caminhos: alvo.map((n) => n.caminho), total: alvo.length, modelo: modeloDoOrganizador() };
    }
    const porCaminho = new Map(todas.map((n) => [n.caminho, n]));
    const lote = entrada.caminhos.flatMap((c) => {
      const n = porCaminho.get(c);
      return n ? [paraIa(n)] : [];
    });
    const sugestoes = await classificar(lote, entrada.plano);
    return { sugestoes: sugestoes.filter((s) => s.pasta !== porCaminho.get(s.caminho)?.pasta || s.tags.length > 0) };
  });
}
