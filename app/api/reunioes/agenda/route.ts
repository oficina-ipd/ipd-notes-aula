import { responder } from "@/servidor/http";
import { cfg } from "@/reunioes/config";
import { agendaDoDono } from "@/reunioes/google";
import { donoDoPedido } from "@/reunioes/pedido";
import type { AgendaDaTela } from "@/reunioes/tipos";
import { mensagemDe } from "@/reunioes/util";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** As próximas reuniões das contas Google conectadas, sem repetir as que estão nas duas. */
export function GET(req: Request) {
  return responder(async (): Promise<AgendaDaTela> => {
    const dono = await donoDoPedido(req);
    if (!cfg.google.cliente || !cfg.google.segredo) return { compromissos: [], erros: [], google: false };
    try {
      const { compromissos, erros } = await agendaDoDono(dono);
      return { compromissos, erros, google: true };
    } catch (e) {
      console.error("[ipd-notes] agenda", mensagemDe(e));
      return { compromissos: [], erros: [{ email: "Agenda", erro: "Não consegui ler as agendas agora." }], google: true };
    }
  });
}
