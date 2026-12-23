import { armazem, responder } from "@/servidor/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(req: Request) {
  return responder(async () => {
    const params = new URL(req.url).searchParams;
    const q = (params.get("q") ?? "").slice(0, 200);
    const limite = Math.min(50, Math.max(1, Number(params.get("limite")) || 30));
    return { resultados: await (await armazem(req)).buscar(q, limite) };
  });
}
