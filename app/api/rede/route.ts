import { armazem, responder } from "@/servidor/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Ligações entre notas, para a visão em rede. As notas em si vêm de /api/notas. */
export function GET(req: Request) {
  return responder(async () => ({ ligacoes: await (await armazem(req)).ligacoes() }));
}
