// Manda o Anotador IPD para uma chamada e, quando ela termina, devolve as
// falas com nome para o mesmo caminho de resumo e nota das gravações.
import { randomUUID } from "node:crypto";
import { ErroDeUso } from "@/core/erros";
import { enderecoDoWebhookDaRecall, segredoDaPorta } from "@/servidor/segredos";
import { cfg } from "./config";
import {
  corpoDoAnotador,
  downloadDe,
  efeitoDoStatus,
  encaixarFalas,
  falasDoRecall,
  lerEventoRecall,
  linkDaReuniao,
  ultimoCodigo,
} from "./meet";
import { modeloPorId } from "./modelos";
import { gerarResumo } from "./processamento";
import { baixarAudio, baixarJson, criarBot, lerBot, sairDaChamada } from "./recall";
import { TABELA, atualizarReuniao, banco, falhou, gravacoes, obterReuniao } from "./reunioes";
import { iniciarTranscricao } from "./transcricao";
import type { Fala, Reuniao } from "./tipos";
import { ehUuid, hojeSP, mensagemDe, slug } from "./util";

const curto = (texto: string) => texto.replace(/\s+/g, " ").trim().slice(0, 500);

export type PedidoDeAnotador = {
  url: string;
  titulo?: string;
  inicio?: string;
  evento?: string;
  modelo?: string;
  contas?: string[];
};

const ABERTOS = ["entrando", "gravando"] as const;
const JA_ENVIADOS = ["entrando", "gravando", "transcrevendo", "resumindo", "pronta"] as const;

function webhookDaCaptura(): string | null {
  return enderecoDoWebhookDaRecall(cfg.urlPublica);
}

async function porCodigo(dono: string, codigo: string, status: readonly string[]): Promise<Reuniao | null> {
  const { data, error } = await banco().from(TABELA).select("*").eq("dono", dono).eq("meet_codigo", codigo).in("status", [...status]).limit(1).maybeSingle();
  falhou(error, "Não consegui conferir se o anotador já está nessa sala");
  return (data as Reuniao | null) ?? null;
}

async function porOcorrencia(dono: string, evento: string, inicio: string): Promise<Reuniao | null> {
  const { data, error } = await banco()
    .from(TABELA)
    .select("*")
    .eq("dono", dono)
    .eq("agenda_evento", evento)
    .eq("agenda_inicio", inicio)
    .in("status", [...JA_ENVIADOS])
    .limit(1)
    .maybeSingle();
  falhou(error, "Não consegui conferir essa ocorrência da agenda");
  return (data as Reuniao | null) ?? null;
}

/** Cola o link ou escolhe da agenda. Clique duplo devolve o anotador que já foi. */
export async function enviarAnotador(dono: string, entrada: PedidoDeAnotador): Promise<{ reuniao: Reuniao; jaEstava: boolean }> {
  if (!cfg.anotador.chave) throw new ErroDeUso("O anotador ainda não está configurado neste servidor.");
  const link = linkDaReuniao(entrada.url);
  if (!link) throw new ErroDeUso("Esse link não é de uma reunião. Cole o link do Meet, do Zoom ou do Teams.");

  const inicioOk = entrada.inicio && !Number.isNaN(Date.parse(entrada.inicio)) ? new Date(entrada.inicio).toISOString() : null;
  if (entrada.evento && inicioOk) {
    const mesma = await porOcorrencia(dono, entrada.evento.slice(0, 1024), inicioOk);
    if (mesma) return { reuniao: mesma, jaEstava: true };
  }
  const aberta = await porCodigo(dono, link.codigo, ABERTOS);
  if (aberta) return { reuniao: aberta, jaEstava: true };

  const titulo = (entrada.titulo || "Reunião").replace(/\s+/g, " ").trim().slice(0, 180) || "Reunião";
  const data = inicioOk ? hojeSP(new Date(inicioOk)) : hojeSP();
  const modelo = entrada.modelo ? modeloPorId(entrada.modelo).id : "padrao";
  const contas = (entrada.contas ?? []).map((e) => e.trim().toLowerCase()).filter((e) => e.includes("@")).slice(0, 2);
  const base = `${data}-${slug(titulo)}`;
  let slugLivre = base;
  for (let n = 2; ; n++) {
    const { data: existe, error } = await banco().from(TABELA).select("id").eq("dono", dono).eq("slug", slugLivre).maybeSingle();
    falhou(error, "Não consegui conferir o nome da reunião");
    if (!existe) break;
    slugLivre = `${base}-${n}`;
  }

  const id = randomUUID();
  const { data: criada, error } = await banco()
    .from(TABELA)
    .insert({
      id,
      dono,
      slug: slugLivre,
      titulo,
      data,
      modelo,
      status: "entrando",
      origem: "meet",
      idioma: "pt",
      meet_url: link.url,
      meet_codigo: link.codigo,
      arquivo_original: link.url,
      agenda_evento: entrada.evento ? entrada.evento.slice(0, 1024) : null,
      agenda_inicio: inicioOk,
      agenda_contas: contas,
      transcricao_provedor: "recall",
    })
    .select("*")
    .single();
  if (error?.code === "23505") {
    const ja = (entrada.evento && inicioOk ? await porOcorrencia(dono, entrada.evento.slice(0, 1024), inicioOk) : null) ?? (await porCodigo(dono, link.codigo, ABERTOS));
    if (ja) return { reuniao: ja, jaEstava: true };
  }
  falhou(error, "Não consegui criar a reunião");
  const reuniao = criada as Reuniao;

  try {
    const bot = await criarBot(corpoDoAnotador({ url: link.url, reuniaoId: id, dono, webhookUrl: webhookDaCaptura(), idioma: cfg.anotador.idioma }));
    const { data: comRef, error: e2 } = await banco().from(TABELA).update({ captura_ref: bot.id }).eq("dono", dono).eq("id", id).select("*").single();
    falhou(e2, "Não consegui guardar a entrada do anotador");
    return { reuniao: comRef as Reuniao, jaEstava: false };
  } catch (e) {
    await banco()
      .from(TABELA)
      .update({ status: "erro", erro: curto(mensagemDe(e)) })
      .eq("dono", dono)
      .eq("id", id);
    throw e;
  }
}

export async function encerrarCaptura(dono: string, id: string): Promise<Reuniao> {
  const r = await obterReuniao(dono, id);
  if (r.status !== "entrando" && r.status !== "gravando") return r;
  if (r.captura_ref) {
    try {
      await sairDaChamada(r.captura_ref);
    } catch (e) {
      console.error("[ipd-notes] sair da chamada", r.id, mensagemDe(e));
    }
  }
  if (r.status === "entrando") {
    return atualizarReuniao(r, { status: "erro", erro: "Você encerrou o anotador antes de ele entrar na reunião." });
  }
  return atualizarReuniao(r, { captura_erro: "Você encerrou a captura. A nota sai quando a gravação fechar." });
}

async function reuniaoDoBot(botId: string, reuniaoId: string | null): Promise<Reuniao | null> {
  if (reuniaoId && ehUuid(reuniaoId)) {
    const { data, error } = await banco().from(TABELA).select("*").eq("id", reuniaoId).not("dono", "is", null).maybeSingle();
    falhou(error, "Erro ao procurar a reunião do anotador");
    if (data) {
      const r = data as Reuniao;
      if (!r.captura_ref || r.captura_ref === botId) return r;
    }
  }
  const { data, error } = await banco().from(TABELA).select("*").eq("captura_ref", botId).not("dono", "is", null).maybeSingle();
  falhou(error, "Erro ao procurar a reunião do anotador");
  return (data as Reuniao | null) ?? null;
}

function jaGravou(r: Reuniao): boolean {
  return r.status === "gravando" || r.status === "transcrevendo" || (r.falas || []).length > 0;
}

/** Webhook da Recall. A rota só chama isto depois de conferir o segredo. */
export async function aplicarEventoRecall(corpo: unknown): Promise<void> {
  const evento = lerEventoRecall(corpo);
  if (!evento) return;
  const r = await reuniaoDoBot(evento.botId, evento.reuniaoId);
  if (!r || r.status === "pronta" || r.status === "resumindo") return;

  if (evento.nome === "transcript.data") {
    if (r.status !== "entrando" && r.status !== "gravando") return;
    const novas = falasDoRecall(evento.utterance);
    if (!novas.length) return;
    const falas = encaixarFalas(r.falas || [], novas);
    await atualizarReuniao(r, {
      falas,
      participantes: nomesDe(falas),
      status: "gravando",
      captura_inicio: r.captura_inicio ?? new Date().toISOString(),
      erro: null,
    });
    return;
  }

  if (!evento.nome.startsWith("bot.")) return;
  const efeito = efeitoDoStatus(evento.nome.slice(4), evento.sub, jaGravou(r));
  if (efeito.tipo === "seguir") {
    if (r.status === "gravando" && efeito.status === "entrando") return;
    if (r.status === "erro") return;
    await atualizarReuniao(r, {
      status: efeito.status,
      erro: null,
      ...(efeito.status === "gravando" && !r.captura_inicio ? { captura_inicio: new Date().toISOString() } : {}),
    });
    return;
  }
  if (efeito.tipo === "falhou") {
    if (r.status === "erro") return;
    await atualizarReuniao(r, { status: "erro", erro: efeito.motivo, captura_erro: evento.sub });
    return;
  }
  if (efeito.tipo === "esperar" && evento.nome === "bot.call_ended" && jaGravou(r)) {
    await atualizarReuniao(r, { status: "transcrevendo", transcricao_provedor: "recall", erro: null });
    return;
  }
  if (efeito.tipo === "baixar") await finalizarCaptura(r);
}

/** A tela aberta e a tarefa diária chamam isto quando o aviso da Recall não chega. */
export async function sincronizarCaptura(r: Reuniao): Promise<Reuniao> {
  if (!r.captura_ref) return r;
  if (r.status !== "entrando" && r.status !== "gravando" && !(r.status === "transcrevendo" && r.transcricao_provedor === "recall")) return r;
  let bot: unknown;
  try {
    bot = await lerBot(r.captura_ref);
  } catch (e) {
    console.error("[ipd-notes] ler anotador", r.id, mensagemDe(e));
    return r;
  }
  const ultimo = ultimoCodigo(bot);
  if (!ultimo) return r;
  const efeito = efeitoDoStatus(ultimo.code, ultimo.sub, jaGravou(r));
  if (efeito.tipo === "seguir") {
    if (r.status === efeito.status && (efeito.status !== "gravando" || r.captura_inicio)) return r;
    if (r.status === "gravando" && efeito.status === "entrando") return r;
    return atualizarReuniao(r, {
      status: efeito.status,
      erro: null,
      ...(efeito.status === "gravando" && !r.captura_inicio ? { captura_inicio: new Date().toISOString() } : {}),
    });
  }
  if (efeito.tipo === "falhou") {
    return atualizarReuniao(r, { status: "erro", erro: efeito.motivo, captura_erro: ultimo.sub });
  }
  if (efeito.tipo === "baixar") return finalizarCaptura(r, bot);
  if (ultimo.code === "call_ended" && jaGravou(r) && r.status !== "transcrevendo") {
    return atualizarReuniao(r, { status: "transcrevendo", transcricao_provedor: "recall", erro: null });
  }
  return r;
}

async function finalizarCaptura(r: Reuniao, botInformado?: unknown): Promise<Reuniao> {
  if (r.status === "pronta" || r.status === "resumindo") return r;
  if (r.status === "erro" && !(r.falas || []).length) return r;

  const { data: ganhou, error } = await banco()
    .from(TABELA)
    .update({ status: "resumindo" })
    .eq("dono", r.dono)
    .eq("id", r.id)
    .in("status", ["entrando", "gravando", "transcrevendo"])
    .select("id")
    .maybeSingle();
  falhou(error, "Erro ao fechar a captura");
  if (!ganhou) return obterReuniao(r.dono, r.id);

  try {
    const bot = botInformado ?? (r.captura_ref ? await lerBot(r.captura_ref) : null);
    let atual = await obterReuniao(r.dono, r.id);
    const urlTranscricao = bot ? downloadDe(bot, "transcript") : null;
    if (urlTranscricao) {
      const doArquivo = falasDoRecall(await baixarJson(urlTranscricao));
      if (doArquivo.length) {
        atual = await atualizarReuniao(atual, { falas: doArquivo, participantes: nomesDe(doArquivo), duracao_seg: duracaoDe(doArquivo), transcricao_provedor: "recall" });
      }
    }
    const falas = atual.falas || [];
    if (!falas.length) {
      const audioUrl = bot ? downloadDe(bot, "audio_mixed") : null;
      if (audioUrl && cfg.transcricao.chave) {
        const salvo = await guardarAudio(atual, audioUrl);
        if (salvo) return transcreverPeloAssembly(atual, salvo);
      }
      return atualizarReuniao(atual, { status: "erro", erro: "A reunião terminou sem falas para transcrever." });
    }
    if (!atual.duracao_seg) atual = await atualizarReuniao(atual, { duracao_seg: duracaoDe(falas), participantes: nomesDe(falas) });
    const audioUrl = bot ? downloadDe(bot, "audio_mixed") : null;
    if (audioUrl) {
      try {
        const salvo = await guardarAudio(atual, audioUrl);
        if (salvo) atual = await atualizarReuniao(atual, { audio_path: salvo.path, audio_mime: salvo.mime, audio_bytes: salvo.bytes });
      } catch (e) {
        console.error("[ipd-notes] áudio da reunião", atual.id, mensagemDe(e));
      }
    }
    return await gerarResumo(atual.dono, atual.id, { statusFinal: "pronta" });
  } catch (e) {
    console.error("[ipd-notes] fechar captura", r.id, e);
    const atual = await obterReuniao(r.dono, r.id).catch(() => r);
    if (atual.status === "pronta") return atual;
    return atualizarReuniao(atual, { status: "erro", erro: curto(`Não consegui fechar a reunião: ${mensagemDe(e)}`) });
  }
}

function nomesDe(falas: Fala[]): string[] {
  return [...new Set(falas.map((f) => f.falante).filter((f): f is string => Boolean(f)))];
}

function duracaoDe(falas: Fala[]): number | null {
  const fim = falas.reduce((m, f) => Math.max(m, f.fim || 0), 0);
  return fim > 0 ? Math.round(fim) : null;
}

async function guardarAudio(r: Reuniao, url: string): Promise<{ path: string; mime: string; bytes: number } | null> {
  const audio = await baixarAudio(url);
  if (!audio) return null;
  const ext = extDe(audio.mime);
  const path = `${r.dono}/${r.id}/captura.${ext}`;
  const { error } = await gravacoes().upload(path, audio.bytes, { contentType: audio.mime, upsert: true });
  if (error) throw new Error(`Não consegui guardar o áudio: ${error.message}`);
  return { path, mime: audio.mime, bytes: audio.bytes.length };
}

function extDe(mime: string): string {
  if (mime.includes("mpeg") || mime.includes("mp3")) return "mp3";
  if (mime.includes("webm")) return "webm";
  if (mime.includes("wav")) return "wav";
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("mp4") || mime.includes("m4a")) return "m4a";
  return "m4a";
}

async function transcreverPeloAssembly(r: Reuniao, audio: { path: string; mime: string; bytes: number }): Promise<Reuniao> {
  const comAudio = await atualizarReuniao(r, {
    audio_path: audio.path,
    audio_mime: audio.mime,
    audio_bytes: audio.bytes,
    status: "transcrevendo",
    transcricao_provedor: "assemblyai",
    erro: null,
  });
  try {
    const { data: link, error } = await gravacoes().createSignedUrl(audio.path, 60 * 60 * 24);
    if (error || !link) throw new Error(`Não consegui gerar o link do áudio: ${error?.message ?? "sem resposta"}`);
    const base = cfg.urlPublica;
    const ref = await iniciarTranscricao({
      chave: cfg.transcricao.chave,
      audioUrl: link.signedUrl,
      idioma: r.idioma || "pt",
      modelo: cfg.transcricao.modelo,
      webhookUrl: base.startsWith("https://") ? `${base}/api/webhooks/assemblyai` : undefined,
      segredoWebhook: segredoDaPorta("assemblyai").valor,
    });
    return await atualizarReuniao(comAudio, { transcricao_ref: ref });
  } catch (e) {
    return atualizarReuniao(comAudio, { status: "erro", erro: curto(mensagemDe(e)) });
  }
}
