// Transcrição pela AssemblyAI: recebe o link (assinado, temporário) do áudio
// no Supabase e avisa o app pelo webhook quando termina. Separa quem falou.
import type { Fala } from "./tipos";
import { juntarFalas, type Segmento } from "./util";

const API = "https://api.assemblyai.com/v2";

/** Cabeçalho em que a AssemblyAI devolve o segredo do webhook. */
export const CABECALHO_DO_WEBHOOK = "x-ipd-notes-webhook";

export type TranscricaoAssemblyAI = {
  id?: string;
  status?: "queued" | "processing" | "completed" | "error" | string;
  error?: string;
  text?: string;
  audio_duration?: number;
  utterances?: Array<{ start: number; end: number; speaker?: string | null; text: string }> | null;
  words?: Array<{ start: number; end: number; speaker?: string | null; text: string }> | null;
};

export async function iniciarTranscricao(entrada: {
  chave: string;
  audioUrl: string;
  idioma?: string;
  modelo?: string;
  webhookUrl?: string;
  segredoWebhook?: string;
}): Promise<string> {
  const { chave, audioUrl, idioma = "pt", modelo, webhookUrl, segredoWebhook } = entrada;
  if (!chave) throw new Error("Falta configurar ASSEMBLYAI_API_KEY no servidor.");
  const corpo: Record<string, unknown> = {
    audio_url: audioUrl,
    speaker_labels: true,
    language_code: idioma,
    punctuate: true,
    format_text: true,
  };
  if (modelo) corpo.speech_models = [modelo];
  if (webhookUrl && segredoWebhook) {
    corpo.webhook_url = webhookUrl;
    corpo.webhook_auth_header_name = CABECALHO_DO_WEBHOOK;
    corpo.webhook_auth_header_value = segredoWebhook;
  }
  const r = await fetch(`${API}/transcript`, {
    method: "POST",
    headers: { authorization: chave, "content-type": "application/json" },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(30_000),
  });
  const j = (await r.json().catch(() => ({}))) as { id?: string; error?: string };
  if (!r.ok || !j.id) throw new Error(`A AssemblyAI respondeu ${r.status}: ${j.error || JSON.stringify(j).slice(0, 200)}`);
  return j.id;
}

export async function obterTranscricao(chave: string, id: string): Promise<TranscricaoAssemblyAI> {
  if (!chave) throw new Error("Falta configurar ASSEMBLYAI_API_KEY no servidor.");
  const r = await fetch(`${API}/transcript/${encodeURIComponent(id)}`, { headers: { authorization: chave }, signal: AbortSignal.timeout(60_000) });
  const j = (await r.json().catch(() => ({}))) as TranscricaoAssemblyAI;
  if (!r.ok) throw new Error(`A AssemblyAI respondeu ${r.status}: ${j.error || ""}`);
  return j;
}

/** Converte a resposta da AssemblyAI nas falas do app (segundos, "Pessoa N"). */
export function falasDaAssemblyAI(t: TranscricaoAssemblyAI): Fala[] {
  let segmentos: Segmento[];
  if (Array.isArray(t.utterances) && t.utterances.length) {
    segmentos = t.utterances.map((u) => ({ inicio: u.start / 1000, fim: u.end / 1000, falante: u.speaker || null, texto: u.text }));
  } else if (Array.isArray(t.words) && t.words.length) {
    // sem separação de falantes: agrupa palavras em frases
    segmentos = [];
    let atual: Segmento | null = null;
    for (const w of t.words) {
      if (atual && atual.falante !== (w.speaker || null)) {
        segmentos.push(atual);
        atual = null;
      }
      if (!atual) atual = { inicio: w.start / 1000, fim: w.end / 1000, falante: w.speaker || null, texto: "" };
      atual.texto += `${atual.texto ? " " : ""}${w.text}`;
      atual.fim = w.end / 1000;
      if (/[.!?…]$/.test(w.text) || atual.texto.length > 300) {
        segmentos.push(atual);
        atual = null;
      }
    }
    if (atual) segmentos.push(atual);
  } else {
    segmentos = t.text ? [{ inicio: 0, fim: t.audio_duration || 0, falante: null, texto: t.text }] : [];
  }
  return juntarFalas(segmentos);
}
