import { responder } from "@/servidor/http";
import { armazemDoPedido } from "@/servidor/armazem";
import { configOnline, faltasDaConfig, modo } from "@/online/config";
import { NaoAutenticado } from "@/core/armazem";
import { iaConfigurada, perguntarLigado, servicoDaIa } from "@/perguntar/redigir";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Estado do app. Sem login, no modo online só diz o modo e a configuração pública. */
export function GET(req: Request) {
  return responder(async () => {
    const m = modo();
    const publico = m === "online" ? { supabaseUrl: configOnline().url, chavePublica: configOnline().chavePublica, faltas: faltasDaConfig() } : {};
    try {
      const a = await armazemDoPedido(req);
      const d = await a.descricao();
      return { ok: true, modo: m, ...publico, pasta: d.onde, arquivoDoIndice: d.indice ?? "", notas: d.total, perguntar: perguntarLigado(), ia: iaConfigurada(), iaServico: iaConfigurada() ? servicoDaIa() : undefined };
    } catch (e) {
      if (e instanceof NaoAutenticado) return { ok: true, modo: m, ...publico, entrou: false };
      throw e;
    }
  });
}
