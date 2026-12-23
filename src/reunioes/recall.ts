// Cliente da Recall.ai: manda o anotador, lê o estado e baixa a mídia.
// A chave vai no cabeçalho e não é registrada.
import { ErroDeUso } from "@/core/erros";
import { cfg } from "./config";

const curto = (texto: string) => texto.replace(/\s+/g, " ").trim().slice(0, 300);

function base(): string {
  return `https://${cfg.anotador.regiao}.recall.ai/api/v1`;
}

async function pedir(caminho: string, init?: RequestInit, fetchImpl: typeof fetch = fetch): Promise<unknown> {
  if (!cfg.anotador.chave) throw new ErroDeUso("O anotador ainda não está configurado neste servidor.");
  let res: Response;
  try {
    res = await fetchImpl(`${base()}${caminho}`, {
      ...init,
      headers: {
        Authorization: `Token ${cfg.anotador.chave}`,
        Accept: "application/json",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...init?.headers,
      },
    });
  } catch {
    throw new ErroDeUso("Não consegui falar com o serviço do anotador. Tente de novo.");
  }
  const texto = await res.text();
  let json: unknown = null;
  try {
    json = texto ? JSON.parse(texto) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const detalhe = detalheDoErro(json);
    throw new ErroDeUso(detalhe ? `O anotador não entrou: ${detalhe}` : `O serviço do anotador respondeu com erro ${res.status}.`);
  }
  return json;
}

function detalheDoErro(json: unknown): string {
  if (!json || typeof json !== "object") return "";
  const o = json as { detail?: unknown; message?: unknown; error?: unknown };
  const bruto = [o.detail, o.message, o.error].find((v) => typeof v === "string") as string | undefined;
  return bruto ? curto(bruto) : "";
}

export async function criarBot(corpo: Record<string, unknown>, fetchImpl: typeof fetch = fetch): Promise<{ id: string }> {
  const json = await pedir("/bot/", { method: "POST", body: JSON.stringify(corpo) }, fetchImpl);
  const id = json && typeof json === "object" && typeof (json as { id?: unknown }).id === "string" ? (json as { id: string }).id : "";
  if (!id) throw new ErroDeUso("O serviço do anotador não devolveu o identificador da entrada.");
  return { id };
}

export async function lerBot(id: string, fetchImpl: typeof fetch = fetch): Promise<unknown> {
  return pedir(`/bot/${encodeURIComponent(id)}/`, undefined, fetchImpl);
}

export async function sairDaChamada(id: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  await pedir(`/bot/${encodeURIComponent(id)}/leave_call/`, { method: "POST" }, fetchImpl);
}

/** Baixa um JSON https (a transcrição pronta). Não segue link que não seja https. */
export async function baixarJson(url: string, fetchImpl: typeof fetch = fetch): Promise<unknown> {
  if (!url.startsWith("https://")) throw new ErroDeUso("O endereço da transcrição não é válido.");
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`Não consegui baixar a transcrição (${res.status}).`);
  return res.json();
}

const AUDIO_MAX = 45_000_000;

/** Baixa o áudio se couber na função. Áudio grande demais fica de fora; a transcrição segue. */
export async function baixarAudio(url: string, fetchImpl: typeof fetch = fetch): Promise<{ bytes: Buffer; mime: string } | null> {
  if (!url.startsWith("https://")) return null;
  const res = await fetchImpl(url);
  if (!res.ok) return null;
  const mime = (res.headers.get("content-type") || "audio/mp4").split(";")[0].trim().slice(0, 100);
  const anunciado = Number(res.headers.get("content-length") || 0);
  if (anunciado > AUDIO_MAX) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > AUDIO_MAX) return null;
  return { bytes: buf, mime: mime || "application/octet-stream" };
}
