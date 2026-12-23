import { responder } from "@/servidor/http";
import { obterRecorte } from "@/reunioes/recortes";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Público (sem login): quem tem o token vê só o trecho, o título e um link temporário do áudio do trecho (nunca da gravação inteira). */
export function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  return responder(async () => obterRecorte((await ctx.params).token));
}
