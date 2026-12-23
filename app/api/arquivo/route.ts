import { armazem, respostaDeErro } from "@/servidor/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Mostra as imagens das notas. Só imagens; nada fora da biblioteca. */
export async function GET(req: Request) {
  try {
    const caminho = new URL(req.url).searchParams.get("caminho") ?? "";
    const { dados, tipo } = await (await armazem(req)).lerImagem(caminho);
    return new Response(dados as unknown as BodyInit, {
      headers: {
        "Content-Type": tipo,
        "Cache-Control": "private, max-age=300",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (e) {
    return respostaDeErro(e);
  }
}
