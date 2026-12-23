import { lerJson, responder } from "@/servidor/http";
import { usuarioDaSessao } from "@/servidor/armazem";
import { VALIDADES_EM_DIAS, expiraEm, novaChave } from "@/online/chaves";
import { clienteDeServico } from "@/online/clientes";
import { ErroDeUso } from "@/core/erros";
import { z } from "zod";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Chaves pessoais para o agente (MCP) e o backup. Só pela sessão do navegador, nunca por outra chave. */
async function sessao(req: Request) {
  if (req.headers.get("authorization")) throw new ErroDeUso("Chaves só podem ser gerenciadas pela tela, logado.");
  const s = await usuarioDaSessao();
  if (!s) throw new ErroDeUso("Chaves de acesso só existem no modo online.");
  return s;
}

export function GET(req: Request) {
  return responder(async () => {
    const { db, usuario } = await sessao(req);
    const { data, error } = await db
      .from("ipd_notes_chaves")
      .select("id,nome,prefixo,criada_em,usada_em,revogada_em,expira_em")
      .eq("dono", usuario.id)
      .order("criada_em", { ascending: false });
    if (error) throw new Error(error.message);
    return { chaves: data ?? [] };
  });
}

export function POST(req: Request) {
  return responder(async () => {
    const { usuario } = await sessao(req);
    const { nome, validade_dias } = await lerJson(
      req,
      z.object({
        nome: z.string().trim().min(1, "Dê um nome para a chave.").max(80),
        // Sem validade, a chave vale até ser revogada.
        validade_dias: z
          .number()
          .int()
          .refine((d) => (VALIDADES_EM_DIAS as readonly number[]).includes(d), "Escolha uma validade da lista.")
          .nullable()
          .optional(),
      }),
    );
    const { chave, hash, prefixo } = novaChave();
    const expira_em = expiraEm(validade_dias);
    const { error } = await clienteDeServico().from("ipd_notes_chaves").insert({ dono: usuario.id, nome, hash, prefixo, ...(expira_em ? { expira_em } : {}) });
    if (error) throw new Error(error.message);
    return { chave, expira_em, aviso: "Copie agora: esta chave não aparece de novo." };
  });
}

export function DELETE(req: Request) {
  return responder(async () => {
    const { db, usuario } = await sessao(req);
    const { id } = await lerJson(req, z.object({ id: z.string().uuid() }));
    const { error } = await db.from("ipd_notes_chaves").update({ revogada_em: new Date().toISOString() }).eq("dono", usuario.id).eq("id", id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
}
