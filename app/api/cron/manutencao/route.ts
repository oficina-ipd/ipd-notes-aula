import { NextResponse } from "next/server";
import { cfg } from "@/reunioes/config";
import { manutencao } from "@/reunioes/processamento";
import { iguais } from "@/reunioes/util";
import { modo } from "@/online/config";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Tarefa diária da Vercel (vercel.json): destrava reuniões paradas, cria notas
 * que faltaram e apaga áudio antigo. Não há sessão: a Vercel manda
 * Authorization: Bearer <CRON_SECRET>.
 */
export async function GET(req: Request) {
  if (!iguais(req.headers.get("authorization"), `Bearer ${cfg.segredoCron}`) || !cfg.segredoCron) {
    return NextResponse.json({ erro: "Não autorizado.", codigo: "NaoAutorizado" }, { status: 401 });
  }
  if (modo() !== "online") return NextResponse.json({ ok: true, pulado: "Reuniões funcionam no modo online." });
  try {
    return NextResponse.json(await manutencao(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[ipd-notes] manutenção das reuniões", e);
    return NextResponse.json({ erro: "A manutenção falhou.", codigo: "interno" }, { status: 500 });
  }
}
