import { NextResponse } from "next/server";
import { cfg } from "@/reunioes/config";
import { lerEstado } from "@/reunioes/cofre";
import { guardarConta, uriDeVolta } from "@/reunioes/google";
import { donoDoPedido } from "@/reunioes/pedido";
import { mensagemDe } from "@/reunioes/util";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function destino(req: Request, codigo: string): NextResponse {
  const u = new URL(req.url);
  u.pathname = "/";
  u.search = `?ver=reunioes&google=${codigo}`;
  return NextResponse.redirect(u);
}

/** O Google devolve aqui o código. A sessão tem de ser da mesma pessoa que saiu. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  if (url.searchParams.get("error")) return destino(req, "recusada");
  try {
    const dono = await donoDoPedido(req);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (!code || !state || !cfg.google.cliente) return destino(req, "falhou");
    const assinado = lerEstado(state);
    if (assinado.dono !== dono) return destino(req, "estado");
    await guardarConta(dono, code, uriDeVolta(url.origin));
    return destino(req, "ok");
  } catch (e) {
    console.error("[ipd-notes] google voltar", mensagemDe(e));
    const mensagem = e instanceof Error ? e.message : "";
    if (/expirou/i.test(mensagem)) return destino(req, "estado");
    if (/duas contas/i.test(mensagem)) return destino(req, "limite");
    return destino(req, "falhou");
  }
}
