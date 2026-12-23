import { ErroDeUso } from "@/core/erros";
import { cfg } from "@/reunioes/config";
import { iniciarTranscricao, obterTranscricao } from "@/reunioes/transcricao";
import { estadoDaTranscricao } from "./falar";

const API = "https://api.assemblyai.com/v2";

function chave(): string {
  const k = cfg.transcricao.chave;
  if (!k) throw new ErroDeUso("A transcrição ainda não está configurada no servidor (falta ASSEMBLYAI_API_KEY).");
  return k;
}

/** Manda o áudio para transcrever e esquece os bytes. Não grava arquivo. */
export async function comecarTranscricao(dados: Uint8Array): Promise<string> {
  const autorizacao = chave();
  const envio = await fetch(`${API}/upload`, {
    method: "POST",
    headers: { authorization: autorizacao },
    body: Buffer.from(dados),
    signal: AbortSignal.timeout(30_000),
  });
  const subiu = (await envio.json().catch(() => ({}))) as { upload_url?: string; error?: string };
  if (!envio.ok || !subiu.upload_url) {
    throw new ErroDeUso(`Não consegui enviar o áudio (${envio.status}). ${subiu.error || ""}`.trim());
  }
  try {
    return await iniciarTranscricao({
      chave: autorizacao,
      audioUrl: subiu.upload_url,
      idioma: "pt",
      modelo: cfg.transcricao.modelo,
    });
  } catch (e) {
    throw new ErroDeUso(e instanceof Error ? e.message : "A transcrição não começou.");
  }
}

export async function olharTranscricao(id: string) {
  try {
    const t = await obterTranscricao(chave(), id);
    return estadoDaTranscricao(t.status, t.text, t.error);
  } catch (e) {
    throw new ErroDeUso(e instanceof Error ? e.message : "A transcrição falhou.");
  }
}
