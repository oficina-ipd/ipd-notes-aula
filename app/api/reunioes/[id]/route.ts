import { ErroDeUso } from "@/core/erros";
import { lerJson, responder } from "@/servidor/http";
import { modeloPorId } from "@/reunioes/modelos";
import { detalheParaTela, donoDoPedido, esquemaEditarReuniao, idDoPedido, type ComId } from "@/reunioes/pedido";
import { encerrarCaptura } from "@/reunioes/anotador";
import { sincronizar } from "@/reunioes/processamento";
import { levarFalantesParaNota, levarTituloParaNota, recriarNota } from "@/reunioes/publicacao";
import { apagarReuniao, atualizarReuniao, limparMapaDeFalantes, obterReuniao, renomearFalantes } from "@/reunioes/reunioes";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Detalhe da reunião com o link assinado do áudio. Se ela está em andamento,
 * confere com a transcrição (cobre o caso de o webhook não chegar).
 * ?falas=1 inclui as falas com tempo.
 */
export function GET(req: Request, ctx: ComId) {
  return responder(async () => {
    const dono = await donoDoPedido(req);
    let r = await obterReuniao(dono, await idDoPedido(ctx));
    if (r.status === "transcrevendo" || r.status === "resumindo" || r.status === "entrando" || r.status === "gravando") {
      r = await sincronizar(r).catch((e) => {
        console.error("[ipd-notes] sincronizar reunião", r.id, e);
        return r;
      });
    }
    const q = new URL(req.url).searchParams;
    return detalheParaTela(r, { comFalas: q.get("falas") === "1", comRevisao: q.get("revisao") === "1" });
  });
}

/** Muda o título, o modelo, o nome de quem falou, ou cria de novo a nota que sumiu. */
export function PATCH(req: Request, ctx: ComId) {
  return responder(async () => {
    const dono = await donoDoPedido(req);
    const b = await lerJson(req, esquemaEditarReuniao);
    let r = await obterReuniao(dono, await idDoPedido(ctx));

    const pares = limparMapaDeFalantes(b.falantes);
    if (pares.length && r.revisar_falantes) throw new ErroDeUso("As identificações desta reunião são feitas na revisão dos falantes.");
    if (pares.length) r = await levarFalantesParaNota(await renomearFalantes(r, pares), pares);

    if (b.modelo !== undefined && b.modelo !== r.modelo) r = await atualizarReuniao(r, { modelo: modeloPorId(b.modelo).id });

    if (b.titulo !== undefined) {
      const titulo = b.titulo.replace(/\s+/g, " ").trim();
      if (!titulo) throw new ErroDeUso("O título não pode ficar vazio.");
      r = await levarTituloParaNota(await atualizarReuniao(r, { titulo, titulo_fixo: true }));
    }

    if (b.recriar_nota) r = await recriarNota(r);
    return detalheParaTela(r);
  });
}

/** Apaga a gravação, a transcrição e os recortes. A nota continua nas notas. */
export function DELETE(req: Request, ctx: ComId) {
  return responder(async () => {
    const dono = await donoDoPedido(req);
    const id = await idDoPedido(ctx);
    await encerrarCaptura(dono, id).catch(() => {});
    return apagarReuniao(dono, id);
  });
}
