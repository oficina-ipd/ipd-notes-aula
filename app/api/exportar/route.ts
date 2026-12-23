import { armazem, respostaDeErro } from "@/servidor/http";
import { dataLocal } from "@/core/nomes";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const maxDuration = 300;

/** Baixa a biblioteca inteira como .zip de arquivos Markdown comuns. */
export async function GET(req: Request) {
  try {
    const zip = await (await armazem(req)).exportarZip();
    return new Response(zip as unknown as BodyInit, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="ipd-notes-${dataLocal()}.zip"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return respostaDeErro(e);
  }
}
