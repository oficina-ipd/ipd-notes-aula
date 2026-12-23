import { lerJson, responder } from "@/servidor/http";
import { pedirLinkDePrimeiroAcesso } from "@/online/primeiro-acesso";
import { z } from "zod";
import { depsDoPrimeiroAcesso } from "../deps";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Pede o link do primeiro acesso. A resposta não traz o link nem um código. */
export function POST(req: Request) {
  return responder(async () => {
    const { email } = await lerJson(req, z.object({ email: z.string().trim().toLowerCase().email("E-mail inválido.") }));
    return pedirLinkDePrimeiroAcesso(email, depsDoPrimeiroAcesso(req));
  });
}
