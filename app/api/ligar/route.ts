import { armazem, lerJson, responder } from "@/servidor/http";
import { modeloDoOrganizador } from "@/organizar/ia";
import { sugerirLigacoes } from "@/organizar/ligar";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const esquema = z.discriminatedUnion("acao", [
  z.object({ acao: z.literal("lista"), escopo: z.enum(["soltas", "todas"]).default("soltas") }),
  z.object({ acao: z.literal("sugerir"), caminhos: z.array(z.string().max(1024)).min(1).max(40) }),
]);

const LIMITE_DO_CATALOGO = 900;

/**
 * Ligar com IA, em dois passos chamados pela tela:
 * 1. "lista": quais notas analisar ("soltas" = sem nenhuma ligação, nem de ida nem de volta);
 * 2. "sugerir": para um lote, as ligações que a IA propõe. Nada é gravado aqui.
 */
export function POST(req: Request) {
  return responder(async () => {
    const entrada = await lerJson(req, esquema);
    const a = await armazem(req);
    const [notas, ligacoes] = await Promise.all([a.listar(), a.ligacoes()]);
    const daBiblioteca = notas.filter((n) => !n.diario).slice(0, LIMITE_DO_CATALOGO);
    const porChave = new Map(daBiblioteca.map((n) => [n.chave, n.caminho]));
    const jaLigadas = new Set<string>();
    const comLigacao = new Set<string>();
    for (const l of ligacoes) {
      const alvo = porChave.get(l.alvoChave);
      if (!alvo) continue;
      jaLigadas.add([l.origem, alvo].sort().join("\u0000"));
      comLigacao.add(l.origem);
      comLigacao.add(alvo);
    }
    if (entrada.acao === "lista") {
      const alvo = entrada.escopo === "todas" ? daBiblioteca : daBiblioteca.filter((n) => !comLigacao.has(n.caminho));
      return { caminhos: alvo.map((n) => n.caminho), total: alvo.length, biblioteca: daBiblioteca.length, cortada: notas.length > LIMITE_DO_CATALOGO, modelo: modeloDoOrganizador() };
    }
    const catalogo = daBiblioteca.map((n) => ({ caminho: n.caminho, titulo: n.titulo, pasta: n.pasta, tags: n.tags, resumo: n.resumo }));
    return { sugestoes: await sugerirLigacoes(catalogo, entrada.caminhos, jaLigadas) };
  });
}
