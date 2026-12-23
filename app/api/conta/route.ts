import { lerJson, responder } from "@/servidor/http";
import { concluirPrimeiroAcesso } from "@/online/primeiro-acesso";
import { comTempoMinimo } from "@/online/tentativas";
import { z } from "zod";
import { depsDoPrimeiroAcesso } from "./deps";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const pedido = z.object({
  email: z.string().trim().toLowerCase().email("E-mail inválido."),
  senha: z.string().min(10, "Use uma senha com pelo menos 10 caracteres.").max(200),
  codigo: z.string().trim().min(6, "Digite o código que chegou no e-mail.").max(64),
});

/** Tempo mínimo da resposta: e-mail fora da lista não pode responder mais rápido que um código errado. */
const TEMPO_MINIMO_MS = 1200;

/**
 * Primeiro acesso com o código que chegou no e-mail.
 * Não cria usuário confirmado só com o endereço da lista.
 */
export function POST(req: Request) {
  return responder(async () => {
    const entrada = await lerJson(req, pedido);
    await comTempoMinimo(TEMPO_MINIMO_MS, () => concluirPrimeiroAcesso(entrada, depsDoPrimeiroAcesso(req)));
    return { ok: true };
  });
}
