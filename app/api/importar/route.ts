import { armazem, avisarLista, responder } from "@/servidor/http";
import { ErroDeUso } from "@/core/erros";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const maxDuration = 300;

/** Recebe os arquivos de uma pasta escolhida na tela (com o caminho relativo de cada um). */
export function POST(req: Request) {
  return responder(async () => {
    const form = await req.formData().catch(() => null);
    if (!form) throw new ErroDeUso("Nada foi enviado.");
    const arquivos = form.getAll("arquivo");
    const caminhos = form.getAll("caminho");
    if (!arquivos.length || arquivos.length !== caminhos.length) throw new ErroDeUso("Envie os arquivos da pasta.");
    if (arquivos.length > 5000) throw new ErroDeUso("Arquivos demais de uma vez (máximo 5.000).");
    const lista = [];
    for (let i = 0; i < arquivos.length; i++) {
      const a = arquivos[i];
      const c = caminhos[i];
      if (!(a instanceof File) || typeof c !== "string") continue;
      lista.push({ caminho: c, dados: new Uint8Array(await a.arrayBuffer()) });
    }
    // Importação em lotes: os lotes seguintes mandam em "continuar" a pasta devolvida pelo primeiro.
    const continuar = form.get("continuar");
    const r = await (await armazem(req)).importar(lista, typeof continuar === "string" && continuar ? { continuar } : {});
    avisarLista();
    return r;
  });
}
