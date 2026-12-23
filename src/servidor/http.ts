import { NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";
import { Conflito } from "@/core/erros";
import { servico } from "@/core/servico";
import { modo } from "@/online/config";
export { armazemDoPedido as armazem } from "./armazem";

type ComStatus = Error & { status?: number };

/** Executa a ação e transforma qualquer erro numa resposta clara para a tela. */
export async function responder(acao: () => unknown | Promise<unknown>): Promise<Response> {
  try {
    const resultado = await acao();
    if (resultado instanceof Response) return resultado;
    return NextResponse.json(resultado ?? { ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return respostaDeErro(e);
  }
}

export function respostaDeErro(e: unknown): Response {
  if (e instanceof Conflito) {
    return NextResponse.json({ erro: e.message, codigo: "conflito", disco: e.disco }, { status: 409 });
  }
  if (e instanceof ZodError) {
    const primeira = e.issues[0];
    return NextResponse.json(
      { erro: primeira?.message && !primeira.message.startsWith("Invalid") ? primeira.message : "Dados inválidos.", codigo: "invalido" },
      { status: 400 },
    );
  }
  const erro = e as ComStatus;
  if (erro?.status && erro.status >= 400 && erro.status < 500) {
    return NextResponse.json({ erro: erro.message, codigo: erro.name }, { status: erro.status });
  }
  const codigo = (e as NodeJS.ErrnoException)?.code;
  if (codigo === "EACCES" || codigo === "EPERM") {
    return NextResponse.json(
      { erro: "Sem permissão para mexer na pasta de notas. Confira as permissões da pasta no sistema.", codigo: "permissao" },
      { status: 500 },
    );
  }
  if (codigo === "ENOSPC") {
    return NextResponse.json({ erro: "O disco está cheio. Libere espaço e tente de novo.", codigo: "disco" }, { status: 507 });
  }
  console.error("[ipd-notes]", e);
  return NextResponse.json({ erro: "Algo deu errado do nosso lado. Tente de novo.", codigo: "interno" }, { status: 500 });
}

export async function lerJson<T>(req: Request, esquema: ZodType<T>): Promise<T> {
  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    corpo = undefined;
  }
  return esquema.parse(corpo);
}

/** Avisa a tela (via eventos) que a lista de notas mudou. No modo online quem avisa é o tempo real do Supabase. */
export function avisarLista() {
  if (modo() === "local") servico().observador.agendarLista();
}
