import { armazem, avisarLista, lerJson, responder } from "@/servidor/http";
import { ErroDeUso } from "@/core/erros";
import { ArmazemSupabase } from "@/online/armazem-supabase";
import { z } from "zod";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Lixeira do modo online (no modo local ela é a pasta .ipd-notes/lixeira). */
export function GET(req: Request) {
  return responder(async () => {
    const a = await armazem(req);
    if (!(a instanceof ArmazemSupabase)) return { itens: [], local: true };
    return { itens: await a.lixeira() };
  });
}

export function POST(req: Request) {
  return responder(async () => {
    const { id } = await lerJson(req, z.object({ id: z.string().uuid() }));
    const a = await armazem(req);
    if (!(a instanceof ArmazemSupabase)) throw new ErroDeUso("No modo local, restaure movendo o arquivo da pasta .ipd-notes/lixeira.");
    const nota = await a.restaurar(id);
    avisarLista();
    return { nota };
  });
}
