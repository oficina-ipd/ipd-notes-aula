import { lerJson, responder } from "@/servidor/http";
import { pedirTrocaDeSenha } from "@/online/primeiro-acesso";
import { z } from "zod";
import { depsDoPrimeiroAcesso } from "../deps";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Esqueci a senha. A resposta é a mesma, e sai no mesmo tempo, exista ou não a conta. */
export function POST(req: Request) {
  return responder(async () => {
    const { email } = await lerJson(req, z.object({ email: z.string().trim().toLowerCase().email("E-mail inválido.") }));
    return pedirTrocaDeSenha(email, depsDoPrimeiroAcesso(req));
  });
}
