import { armazem, avisarLista, lerJson, responder } from "@/servidor/http";
import { esquemaCaminho, esquemaSalvar } from "@/servidor/esquemas";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(req: Request) {
  return responder(async () => {
    const { caminho } = esquemaCaminho.parse({ caminho: new URL(req.url).searchParams.get("caminho") });
    return { nota: await (await armazem(req)).ler(caminho) };
  });
}

export function PUT(req: Request) {
  return responder(async () => {
    const entrada = await lerJson(req, esquemaSalvar);
    const nota = await (await armazem(req)).salvar(entrada);
    avisarLista();
    return { nota };
  });
}

/** Não apaga de vez: move para a lixeira. */
export function DELETE(req: Request) {
  return responder(async () => {
    const { caminho } = await lerJson(req, esquemaCaminho);
    const r = await (await armazem(req)).jogarNaLixeira(caminho);
    avisarLista();
    return r;
  });
}
