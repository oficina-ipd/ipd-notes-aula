import { NextResponse } from "next/server";
import { responder } from "@/servidor/http";
import { cfg } from "@/reunioes/config";
import { assinarEstado } from "@/reunioes/cofre";
import { contarContas, urlDeAutorizacao } from "@/reunioes/google";
import { donoDoPedido } from "@/reunioes/pedido";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function voltar(req: Request, codigo: string): NextResponse {
  const u = new URL(req.url);
  u.pathname = "/";
  u.search = `?ver=reunioes&google=${codigo}`;
  return NextResponse.redirect(u);
}

/** Leva a pessoa ao Google para autorizar a leitura da agenda. */
export function GET(req: Request) {
  return responder(async () => {
    const dono = await donoDoPedido(req);
    if (!cfg.google.cliente || !cfg.google.segredo) return voltar(req, "sem-configuracao");
    if ((await contarContas(dono)) >= 2) return voltar(req, "limite");
    const origem = new URL(req.url).origin;
    return NextResponse.redirect(urlDeAutorizacao(origem, assinarEstado(dono)));
  });
}
