// O caminho de uma gravação:
//   Storage → transcrição → revisão das vozes (presencial) → resumo → nota.
// Se o webhook se perder, a tela e a tarefa diária conferem o andamento (sincronizar).
import { ErroDeUso } from "@/core/erros";
import { segredoDaPorta } from "@/servidor/segredos";
import { cfg } from "./config";
import { modeloOuPadrao, modeloPorId } from "./modelos";
import { guardarPessoasDaReuniao, publicarNota, recriarNota } from "./publicacao";
import { nomesNaTranscricao } from "./identificacao";
import { limparRecortes } from "./recortes";
import { TABELA, atualizarReuniao, banco, gravacoes, obterReuniao, trechosDaReuniao, trocarEtapa } from "./reunioes";
import { resumir, sugerirNomes } from "./resumo";
import type { Reuniao, StatusDaReuniao } from "./tipos";
import { falasDaAssemblyAI, iniciarTranscricao, obterTranscricao, type TranscricaoAssemblyAI } from "./transcricao";
import { mensagemDe } from "./util";

const curto = (texto: string) => texto.replace(/\s+/g, " ").trim().slice(0, 500);

/** Depois do upload (ou num "tentar de novo"): confere o arquivo e manda transcrever. */
export async function processarReuniao(dono: string, id: string): Promise<Reuniao> {
  const r = await obterReuniao(dono, id);
  if (r.status !== "aguardando_envio" && r.status !== "erro") return r;
  if (!r.audio_path || r.audio_apagado_em) throw new ErroDeUso("O áudio desta reunião não está mais guardado. Envie a gravação de novo.");
  const partes = r.audio_path.split("/");
  const nome = partes.pop() ?? "";
  const { data: arquivos, error: erroLista } = await gravacoes().list(partes.join("/"), { search: nome });
  if (erroLista) throw new Error(`Não consegui conferir o arquivo no armazenamento: ${erroLista.message}`);
  if (!arquivos?.some((a) => a.name === nome)) throw new ErroDeUso("O arquivo ainda não chegou ao armazenamento. Envie a gravação de novo.");
  const iniciada = await trocarEtapa(r, { status: "transcrevendo", erro: null, transcricao_provedor: "assemblyai", transcricao_ref: null });
  if (!iniciada) return obterReuniao(dono, id);
  try {
    const { data: link, error } = await gravacoes().createSignedUrl(r.audio_path, 60 * 60 * 24);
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
    return await atualizarReuniao(iniciada, { transcricao_ref: ref });
  } catch (e) {
    // a gravação está guardada: a reunião aparece com erro e dá para tentar de novo
    return atualizarReuniao(iniciada, { status: "erro", erro: curto(mensagemDe(e)) });
  }
}

function camposDaTranscricao(t: TranscricaoAssemblyAI): Partial<Reuniao> {
  const falas = falasDaAssemblyAI(t);
  return {
    falas,
    participantes: [...new Set(falas.map((f) => f.falante).filter((f): f is string => Boolean(f)))],
    duracao_seg: t.audio_duration ? Math.round(t.audio_duration) : null,
  };
}

type Conclusao = { andamento?: string; ignorado?: string; erro?: string; reuniao?: Reuniao };

/** Quando a transcrição termina: grava as falas e resume. Só um processo ganha a vez. */
export async function concluirTranscricao(ref: string): Promise<Conclusao> {
  // Pedido sem usuário (webhook ou tarefa agendada): acha a reunião pela referência
  // e, dali em diante, tudo filtra pelo dono dela. Linhas sem dono são do app antigo.
  const { data: alvo, error } = await banco().from(TABELA).select("*").eq("transcricao_ref", ref).not("dono", "is", null).maybeSingle();
  if (error) throw new Error(`Erro ao procurar a reunião da transcrição: ${error.message}`);
  if (!alvo) return { ignorado: "transcrição desconhecida" };
  const r = alvo as Reuniao;
  if (r.status !== "transcrevendo") return { ignorado: "já processada" };

  const t = await obterTranscricao(cfg.transcricao.chave, ref);
  if (t.status === "queued" || t.status === "processing") return { andamento: t.status };
  if (t.status === "error") {
    await trocarEtapa(r, { status: "erro", erro: curto(`A transcrição falhou: ${t.error || "sem detalhe"}`) });
    return { erro: t.error || "sem detalhe" };
  }
  const ganhou = await trocarEtapa(r, { ...camposDaTranscricao(t), status: "resumindo" });
  if (!ganhou) return { ignorado: "já processada" };

  if (ganhou.revisar_falantes) return { reuniao: await pedirIdentificacao(ganhou) };
  return { reuniao: await gerarResumo(r.dono, r.id, { statusFinal: "pronta" }) };
}

async function pedirIdentificacao(r: Reuniao): Promise<Reuniao> {
  const nomes_sugeridos = await sugerirNomes(r.falas || [], cfg.resumo).catch(() => ({}));
  return (await trocarEtapa(r, { status: "aguardando_identificacao", nomes_sugeridos })) ?? obterReuniao(r.dono, r.id);
}

/**
 * Gera (ou refaz) o resumo com a IA configurada e escreve a nota.
 * Falha no resumo não perde a transcrição: na primeira vez (`statusFinal`), a
 * nota sai só com a transcrição e o motivo fica em `resumo_erro`; ao refazer,
 * o resumo e a nota anteriores ficam como estavam.
 */
export async function gerarResumo(dono: string, id: string, { modelo, statusFinal }: { modelo?: string; statusFinal?: StatusDaReuniao } = {}): Promise<Reuniao> {
  let r = await obterReuniao(dono, id);
  if (!statusFinal && r.status !== "pronta") throw new ErroDeUso("Esta reunião ainda não terminou de processar.");
  if (r.revisar_falantes && !r.identidades) throw new ErroDeUso("Revise os falantes antes de consolidar a reunião.");
  if (r.identidades?.some((i) => i.nota && !i.nota_id) && r.status === "resumindo") {
    try {
      r = await atualizarReuniao(r, { identidades: await guardarPessoasDaReuniao(r) });
    } catch (e) {
      return atualizarReuniao(r, { status: "aguardando_identificacao", erro: curto(`Não consegui salvar as notas de pessoas: ${mensagemDe(e)}`) });
    }
  }
  const m = modelo ? modeloPorId(modelo) : modeloOuPadrao(r.modelo);
  const final = statusFinal ? { status: statusFinal } : {};
  const publicarAntes = r.revisar_falantes && Boolean(statusFinal);
  const durante = publicarAntes ? {} : final;

  let pronta: Reuniao;
  try {
    if (!(r.falas || []).length) throw new Error("A transcrição veio vazia: nenhuma fala foi reconhecida na gravação.");
    if (cfg.resumo.provedor === "nenhum") throw new Error("Falta configurar a IA do resumo no servidor (ANTHROPIC_API_KEY).");
    const falas = r.identidades ? nomesNaTranscricao(r.falas, r.identidades) : r.falas;
    const resumo = await resumir(falas, m, cfg.resumo, { contexto: { nomeArquivo: r.arquivo_original, data: r.data, identidades: r.identidades ?? undefined } });
    if (!resumo) throw new Error("A IA não devolveu um resumo.");
    pronta = await atualizarReuniao(r, {
      ...durante,
      modelo: m.id,
      resumo: { titulo: resumo.titulo, secoes: resumo.secoes, ...(r.revisar_falantes ? {} : { falantes_sugeridos: resumo.falantes }) },
      resumo_por: resumo.por,
      resumo_erro: null,
      // o título da IA só vale antes de a nota existir: depois, o nome da nota é da pessoa
      titulo: r.titulo_fixo || r.nota_caminho ? r.titulo : resumo.titulo || r.titulo,
    });
  } catch (e) {
    const comErro = await atualizarReuniao(r, { ...durante, resumo_erro: curto(mensagemDe(e)) });
    if (!statusFinal) return comErro; // refazer falhou: resumo e nota anteriores continuam valendo
    pronta = comErro;
  }

  try {
    const publicada = await publicarNota(pronta);
    return publicarAntes ? atualizarReuniao(publicada, { ...final, erro: null }) : publicada;
  } catch (e) {
    console.error("[ipd-notes] reunião sem nota", pronta.id, e);
    return atualizarReuniao(pronta, { ...final, erro: curto(`Não consegui criar a nota: ${mensagemDe(e)}`) });
  }
}

/** Confere uma reunião parada (webhook perdido ou função que caiu no meio). */
export async function sincronizar(r: Reuniao): Promise<Reuniao> {
  // Anotador na chamada: o módulo é carregado aqui para não formar um ciclo com este arquivo.
  if (r.origem === "meet" && (r.status === "entrando" || r.status === "gravando" || (r.status === "transcrevendo" && r.transcricao_provedor === "recall"))) {
    const { sincronizarCaptura } = await import("./anotador");
    return sincronizarCaptura(r);
  }
  if (r.status === "transcrevendo" && r.transcricao_ref) {
    const res = await concluirTranscricao(r.transcricao_ref);
    return res.andamento ? r : obterReuniao(r.dono, r.id);
  }
  if (r.status === "transcrevendo" && r.transcricao_provedor === "assemblyai" && !r.transcricao_ref &&
    Date.now() - new Date(r.atualizado_em).getTime() > 2 * 60 * 1000) {
    return (await trocarEtapa(r, { status: "erro", erro: "O início da transcrição foi interrompido. Tente de novo." })) ?? obterReuniao(r.dono, r.id);
  }
  // resumo travado há mais de 10 min: tenta de novo (buscando as falas, se nem elas foram gravadas)
  if (r.status === "resumindo" && Date.now() - new Date(r.atualizado_em).getTime() > 10 * 60 * 1000) {
    let atual = r;
    if (!(r.falas || []).length && r.transcricao_ref) {
      const t = await obterTranscricao(cfg.transcricao.chave, r.transcricao_ref);
      if (t.status === "completed") atual = await atualizarReuniao(r, camposDaTranscricao(t));
    }
    if (atual.revisar_falantes && !atual.identidades) return pedirIdentificacao(atual);
    return gerarResumo(r.dono, r.id, { statusFinal: "pronta" });
  }
  return r;
}

/**
 * Tarefa diária: destrava reuniões, cria notas que faltaram, limpa envios que
 * nunca chegaram e apaga áudios antigos se configurado. Roda para todos os
 * donos; linhas sem dono (do app antigo) não são tocadas.
 */
export async function manutencao() {
  const feito = { sincronizadas: 0, notas_criadas: 0, envios_abandonados: 0, audios_apagados: 0, recortes_apagados: 0 };
  const comDono = () => banco().from(TABELA).select("*").not("dono", "is", null);

  const { data: paradas } = await comDono().in("status", ["entrando", "gravando", "transcrevendo", "resumindo"]).limit(50);
  for (const r of (paradas ?? []) as Reuniao[]) {
    try {
      const novo = await sincronizar(r);
      if (novo.status !== r.status) feito.sincronizadas++;
    } catch (e) {
      console.error("[ipd-notes] manutenção: sincronizar", r.id, e);
    }
  }

  const { data: semNota } = await comDono().eq("status", "pronta").is("nota_caminho", null).limit(20);
  for (const r of (semNota ?? []) as Reuniao[]) {
    try {
      if ((await recriarNota(r)).nota_caminho) feito.notas_criadas++;
    } catch (e) {
      console.error("[ipd-notes] manutenção: criar nota", r.id, e);
    }
  }

  // envio que nunca chegou (aba fechada no meio): some depois de 2 dias
  const doisDias = new Date(Date.now() - 2 * 86400 * 1000).toISOString();
  const { data: abandonadas } = await comDono().eq("status", "aguardando_envio").lt("criado_em", doisDias).limit(200);
  for (const r of (abandonadas ?? []) as Reuniao[]) {
    if (r.audio_path) await gravacoes().remove([r.audio_path]);
    await banco().from(TABELA).delete().eq("dono", r.dono).eq("id", r.id).eq("status", "aguardando_envio");
    feito.envios_abandonados++;
  }

  if (cfg.apagarAudioDias > 0) {
    const limite = new Date(Date.now() - cfg.apagarAudioDias * 86400 * 1000).toISOString();
    const { data: velhas } = await comDono().eq("status", "pronta").is("audio_apagado_em", null).not("audio_path", "is", null).lt("criado_em", limite).limit(200);
    for (const r of (velhas ?? []) as Reuniao[]) {
      // o áudio dos recortes vai junto: áudio velho não fica guardado em pedaços
      const trechos = await trechosDaReuniao(r.dono, r.id).catch(() => null);
      if (!trechos) continue;
      const { error } = await gravacoes().remove([r.audio_path as string, ...trechos]);
      if (error) continue;
      if (trechos.length) await banco().from("recortes").delete().eq("dono", r.dono).eq("reuniao_id", r.id).not("trecho_path", "is", null);
      await banco().from(TABELA).update({ audio_apagado_em: new Date().toISOString() }).eq("dono", r.dono).eq("id", r.id);
      feito.audios_apagados++;
    }
  }

  try {
    feito.recortes_apagados = await limparRecortes();
  } catch (e) {
    console.error("[ipd-notes] manutenção: recortes", e);
  }
  return feito;
}
