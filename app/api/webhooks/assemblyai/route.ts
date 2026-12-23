import { after, NextResponse } from "next/server";
import { concluirTranscricao } from "@/reunioes/processamento";
import { autorizaAssemblyAI } from "@/servidor/segredos";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * A AssemblyAI avisa aqui quando a transcrição termina. Não há sessão: o
 * pedido só vale com IPD_NOTES_SEGREDO_ASSEMBLYAI (ou, em instalação antiga,
 * IPD_NOTES_WEBHOOK_SEGREDO) no cabeçalho que o app pediu para ela mandar.
 * Nunca na URL.
 */
export async function POST(req: Request) {
  if (!autorizaAssemblyAI(req)) {
    return NextResponse.json({ erro: "Não autorizado.", codigo: "NaoAutorizado" }, { status: 401 });
  }
  const corpo = (await req.json().catch(() => null)) as { transcript_id?: unknown } | null;
  const ref = typeof corpo?.transcript_id === "string" ? corpo.transcript_id.slice(0, 200) : "";
  if (!ref) return NextResponse.json({ erro: "Faltou o transcript_id.", codigo: "invalido" }, { status: 400 });
  // responde logo; resume depois, sem segurar a AssemblyAI esperando
  after(async () => {
    try {
      await concluirTranscricao(ref);
    } catch (e) {
      console.error("[ipd-notes] webhook assemblyai", ref, e);
    }
  });
  return NextResponse.json({ ok: true });
}
