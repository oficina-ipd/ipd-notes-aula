import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import pacote from "../../../../package.json";
import { cabecalhosDaVersao, consultaDeVersao, enderecoDaVersao, lerRespostaDeVersao } from "@/core/versao-publica";
import { configOnline, modo } from "@/online/config";
import { iguais } from "@/reunioes/util";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Uma vez por semana (vercel.json). Pergunta ao site do IPD se há versão nova.
 * Manda só a versão instalada na URL e, se existir, IPD_NOTES_CHAVE_COMPRA no cabeçalho.
 * Sem resposta: sem novidade. Nenhuma nota sai daqui.
 */
export async function GET(req: Request) {
  const segredo = process.env.CRON_SECRET?.trim() ?? "";
  if (!iguais(req.headers.get("authorization"), `Bearer ${segredo}`) || !segredo) {
    return NextResponse.json({ erro: "Não autorizado." }, { status: 401 });
  }
  const instalada = pacote.version;
  let aviso = lerRespostaDeVersao(0, "", instalada);
  try {
    const url = consultaDeVersao(enderecoDaVersao(process.env), instalada);
    const r = await fetch(url, { headers: cabecalhosDaVersao(process.env.IPD_NOTES_CHAVE_COMPRA), signal: AbortSignal.timeout(15000) });
    aviso = lerRespostaDeVersao(r.status, await r.text(), instalada);
  } catch {
    aviso = { novidade: false };
  }
  if (modo() === "online") {
    const { url, chaveSecreta } = configOnline();
    if (url && chaveSecreta) {
      const db = createClient(url, chaveSecreta, { auth: { persistSession: false, autoRefreshToken: false } });
      const { error } = await db.from("ipd_notes_aviso_versao").upsert(
        {
          id: 1,
          versao_instalada: instalada,
          versao_nova: aviso.novidade ? aviso.versao : null,
          conferida_em: new Date().toISOString(),
        },
        { onConflict: "id" },
      );
      if (error) {
        console.error("[ipd-notes] cron versao: não gravei o aviso.", error.message);
        return NextResponse.json({ erro: "Não deu para gravar o aviso de versão. Aplique as tabelas com npm run preparar.", codigo: "aviso_nao_gravado" }, { status: 500 });
      }
    }
  }
  return NextResponse.json({ ok: true, novidade: aviso.novidade });
}
