import { NextResponse } from "next/server";
import { diaPadrao, lerAcontecimentos, registrarDia } from "@/diario/registrar";
import { autorizaDiario } from "@/servidor/segredos";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Fecha o diário de um dia. Sem sessão: `Authorization: Bearer` com
 * IPD_NOTES_SEGREDO_DIARIO. Instalação antiga, sem ele, continua valendo como
 * antes (segredo compartilhado no cabeçalho ou em `?token=`, CRON_SECRET só no
 * cabeçalho) até a variável nova existir.
 * Corpo opcional: `{ "data": "AAAA-MM-DD", "acontecimentos": [{ "tipo", "texto", "projeto" }] }`.
 * Tipos: compromisso, pedido, convite, nota, reuniao, outro.
 * O OpenBot ou o Grok chamam isto por volta da meia-noite. Sem `data`, vale o dia
 * que acabou de fechar em São Paulo.
 */
export async function POST(req: Request) {
  if (!autorizaDiario(req)) {
    return NextResponse.json({ erro: "Não autorizado.", codigo: "NaoAutorizado" }, { status: 401 });
  }
  const corpo = await req.json().catch(() => ({}));
  const dataBruta = corpo && typeof corpo === "object" && typeof (corpo as { data?: unknown }).data === "string" ? (corpo as { data: string }).data : diaPadrao();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataBruta)) {
    return NextResponse.json({ erro: "Data inválida. Use AAAA-MM-DD.", codigo: "invalido" }, { status: 400 });
  }
  try {
    const resultado = await registrarDia(dataBruta, lerAcontecimentos(corpo));
    return NextResponse.json({ ok: true, ...resultado });
  } catch (e) {
    console.error("[ipd-notes] diário", e);
    return NextResponse.json({ erro: "Não consegui escrever o diário.", codigo: "interno" }, { status: 500 });
  }
}
