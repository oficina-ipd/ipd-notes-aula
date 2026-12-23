import { after, NextResponse } from "next/server";
import { aplicarEventoRecall } from "@/reunioes/anotador";
import { lerEventoRecall } from "@/reunioes/meet";
import { autorizaRecall } from "@/servidor/segredos";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * A Recall avisa aqui o andamento da chamada e cada fala. Sem sessão.
 * Com RECALL_SEGREDO_ASSINATURA, o pedido só vale com a assinatura da Recall
 * (webhook-* ou svix-*), e o endereço no painel é `{APP_URL}/api/webhooks/recall`.
 * Sem ela, vale o `?token=` com IPD_NOTES_SEGREDO_RECALL (ou, em instalação antiga,
 * IPD_NOTES_WEBHOOK_SEGREDO).
 */
export async function POST(req: Request) {
  const bruto = await req.text().catch(() => "");
  if (!autorizaRecall(req, bruto)) {
    return NextResponse.json({ erro: "Não autorizado.", codigo: "NaoAutorizado" }, { status: 401 });
  }
  let corpo: unknown = null;
  try {
    corpo = JSON.parse(bruto);
  } catch {
    corpo = null;
  }
  const evento = lerEventoRecall(corpo);
  if (!evento) return NextResponse.json({ erro: "Aviso incompleto.", codigo: "invalido" }, { status: 400 });
  after(async () => {
    try {
      await aplicarEventoRecall(corpo);
    } catch (e) {
      console.error("[ipd-notes] webhook recall", evento.botId, e);
    }
  });
  return NextResponse.json({ ok: true });
}
