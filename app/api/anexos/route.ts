import { armazem, responder } from "@/servidor/http";
import { ErroDeUso } from "@/core/erros";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Recebe uma imagem (colada, arrastada ou escolhida) e salva em anexos/. */
export function POST(req: Request) {
  return responder(async () => {
    const tamanho = Number(req.headers.get("content-length") ?? 0);
    if (tamanho > 21 * 1024 * 1024) throw new ErroDeUso("Imagem grande demais (máximo 20 MB).");
    const form = await req.formData().catch(() => null);
    const arquivo = form?.get("arquivo");
    const nota = form?.get("nota");
    if (!(arquivo instanceof File) || typeof nota !== "string") throw new ErroDeUso("Envie uma imagem e a nota de destino.");
    const dados = new Uint8Array(await arquivo.arrayBuffer());
    return (await armazem(req)).salvarAnexo(arquivo.name || "imagem.png", dados, nota);
  });
}
