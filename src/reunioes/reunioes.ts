// Acesso ao banco: criar, ler, listar, editar e apagar reuniões.
// Tudo passa pelo cliente de serviço (as tabelas não têm política de RLS), por
// isso TODA consulta daqui filtra por `dono`. As únicas exceções são as buscas
// do webhook e da tarefa agendada, que não têm usuário: elas exigem `dono`
// preenchido e, a partir da linha achada, seguem filtrando pelo dono dela.
import { randomUUID } from "node:crypto";
import { ErroDeUso, NaoEncontrada } from "@/core/erros";
import { clienteDeServico } from "@/online/clientes";
import { cfg } from "./config";
import { escolherModelo, modeloPorId } from "./modelos";
import { textoBusca } from "./nota";
import type { EnvioAssinado, Reuniao, ReuniaoNaLista } from "./tipos";
import { ehUuid, hms, hojeSP, nomeEData, slug, tituloDoNome, trechoEhDoRecorte, trocarNome } from "./util";

export const TABELA = "reunioes";

export const banco = () => clienteDeServico();
export const gravacoes = () => clienteDeServico().storage.from(cfg.balde);

type ErroDoBanco = { message: string } | null;

export function falhou(erro: ErroDoBanco, contexto: string): void {
  if (erro) throw new Error(`${contexto}: ${erro.message}`);
}

const EXT_PERMITIDAS = new Set(["m4a", "mp3", "mp4", "mov", "wav", "webm", "ogg", "opus", "aac", "flac", "mkv", "mpga", "mpeg"]);
const CAMPOS_QUE_MUDAM_A_BUSCA = ["titulo", "participantes", "tags", "resumo", "falas", "identidades"] as const;

/** Cria a reunião e devolve um link para o navegador enviar o arquivo direto ao Storage. */
export async function criarReuniao(
  dono: string,
  entrada: { arquivo: string; tamanho?: number; mime?: string; data?: string; modelo?: string; presencial?: boolean },
): Promise<{ reuniao: Reuniao; envio: EnvioAssinado }> {
  const arquivo = String(entrada.arquivo).split(/[\\/]/).pop()?.slice(0, 200) ?? "";
  const ext = arquivo.includes(".") ? (arquivo.split(".").pop() ?? "").toLowerCase() : "";
  if (!EXT_PERMITIDAS.has(ext)) {
    throw new ErroDeUso(`Formato não suportado${ext ? `: .${ext}` : ""}. Envie um áudio ou vídeo (m4a, mp3, mp4, webm, wav…).`);
  }
  const dataInformada = entrada.data && /^\d{4}-\d{2}-\d{2}$/.test(entrada.data) ? entrada.data : hojeSP();
  const { data, nome } = nomeEData(arquivo, dataInformada);
  const modelo = entrada.modelo ? modeloPorId(entrada.modelo) : escolherModelo(arquivo);

  // o slug é único por dono
  const base = `${data}-${nome}`;
  let slugLivre = base;
  for (let n = 2; ; n++) {
    const { data: existe, error } = await banco().from(TABELA).select("id").eq("dono", dono).eq("slug", slugLivre).maybeSingle();
    falhou(error, "Não consegui conferir o nome da reunião");
    if (!existe) break;
    slugLivre = `${base}-${n}`;
  }

  const id = randomUUID();
  const audioPath = `${dono}/${id}/${slug(nome)}.${ext}`;
  const { data: r, error } = await banco()
    .from(TABELA)
    .insert({
      id,
      dono,
      slug: slugLivre,
      titulo: tituloDoNome(nome),
      data,
      modelo: modelo.id,
      status: "aguardando_envio",
      ...(entrada.presencial ? { revisar_falantes: true } : {}),
      arquivo_original: arquivo,
      audio_path: audioPath,
      audio_mime: entrada.mime ? String(entrada.mime).slice(0, 100) : null,
      audio_bytes: Number.isFinite(entrada.tamanho) && Number(entrada.tamanho) > 0 ? Math.round(Number(entrada.tamanho)) : null,
    })
    .select("*")
    .single();
  falhou(error, "Não consegui criar a reunião");

  const { data: up, error: e2 } = await gravacoes().createSignedUploadUrl(audioPath);
  if (e2 || !up) {
    await banco().from(TABELA).delete().eq("dono", dono).eq("id", id);
    throw new Error(`Não consegui gerar o link de envio: ${e2?.message ?? "sem resposta"}`);
  }
  return { reuniao: r as Reuniao, envio: { url: up.signedUrl, token: up.token, path: up.path } };
}

/** Lê uma reunião do dono, pelo id (ou pelo slug). */
export async function obterReuniao(dono: string, idOuSlug: string): Promise<Reuniao> {
  const chave = String(idOuSlug ?? "").trim();
  if (!chave || chave.length > 200) throw new NaoEncontrada("Reunião não encontrada.");
  const { data, error } = await banco()
    .from(TABELA)
    .select("*")
    .eq("dono", dono)
    .eq(ehUuid(chave) ? "id" : "slug", chave)
    .maybeSingle();
  falhou(error, "Erro ao ler a reunião");
  if (!data) throw new NaoEncontrada("Reunião não encontrada.");
  return data as Reuniao;
}

function destaque(r: Pick<Reuniao, "resumo">): string {
  const primeira = Object.values(r.resumo?.secoes || {}).find((v) => Array.isArray(v) && v.length);
  if (!Array.isArray(primeira)) return "";
  const it = primeira[0] as { texto?: string; tarefa?: string };
  return it.texto || it.tarefa || "";
}

/** Nomes sugeridos pela IA que ainda fazem sentido: o rótulo continua na reunião e o nome ainda não. */
function sugestoesPendentes(r: Pick<Reuniao, "resumo" | "participantes">): Record<string, string> {
  const quem = r.participantes || [];
  return Object.fromEntries(
    Object.entries(r.resumo?.falantes_sugeridos || {}).filter(([de, para]) => quem.includes(de) && typeof para === "string" && !quem.includes(para)),
  );
}

/** As colunas que a lista usa (sem as falas, que pesam). */
export type ReuniaoResumida = Pick<
  Reuniao,
  | "id"
  | "dono"
  | "titulo"
  | "data"
  | "modelo"
  | "duracao_seg"
  | "status"
  | "erro"
  | "participantes"
  | "revisar_falantes"
  | "identidades"
  | "resumo"
  | "resumo_erro"
  | "nota_caminho"
  | "nota_hash"
  | "audio_path"
  | "audio_apagado_em"
  | "origem"
  | "meet_codigo"
  | "captura_inicio"
  | "agenda_evento"
  | "agenda_inicio"
>;

export function paraLista(r: ReuniaoResumida): ReuniaoNaLista {
  return {
    id: r.id,
    titulo: r.titulo,
    data: r.data,
    modelo: r.modelo,
    duracao: r.duracao_seg != null ? hms(r.duracao_seg) : "",
    status: r.status,
    erro: r.erro,
    resumo_pendente: r.status === "pronta" && !r.resumo,
    resumo_erro: r.resumo_erro,
    destaque: destaque(r),
    participantes: (r.participantes || []).map((rotulo) => r.identidades?.find((i) => i.falante === rotulo)?.nome || rotulo),
    revisar_falantes: Boolean(r.revisar_falantes),
    falantes_sugeridos: sugestoesPendentes(r),
    nota_caminho: r.nota_caminho,
    nota_ok: Boolean(r.nota_caminho),
    tem_audio: Boolean(r.audio_path) && !r.audio_apagado_em,
    origem: r.origem ?? "arquivo",
    meet_codigo: r.meet_codigo ?? null,
    captura_inicio: r.captura_inicio ?? null,
    agenda_evento: r.agenda_evento ?? null,
    agenda_inicio: r.agenda_inicio ?? null,
  };
}

const CAMPOS_DA_LISTA =
  "id, dono, titulo, data, modelo, duracao_seg, status, erro, participantes, revisar_falantes, identidades, resumo, resumo_erro, nota_caminho, nota_hash, audio_path, audio_apagado_em, origem, meet_codigo, captura_inicio, agenda_evento, agenda_inicio";

/** As reuniões do dono, da mais nova para a mais antiga. Envio que ainda não chegou não aparece. */
export async function listarReunioes(dono: string, { limite = 200 } = {}): Promise<ReuniaoResumida[]> {
  const { data, error } = await banco()
    .from(TABELA)
    .select(CAMPOS_DA_LISTA)
    .eq("dono", dono)
    .neq("status", "aguardando_envio")
    .order("data", { ascending: false })
    .order("criado_em", { ascending: false })
    .limit(limite);
  falhou(error, "Erro ao listar as reuniões");
  return (data ?? []) as unknown as ReuniaoResumida[];
}

/** Grava mudanças numa reunião já lida (e refaz o texto de busca quando ele muda). */
export async function atualizarReuniao(r: Reuniao, campos: Partial<Reuniao>): Promise<Reuniao> {
  const mudaBusca = CAMPOS_QUE_MUDAM_A_BUSCA.some((c) => c in campos);
  const { data, error } = await banco()
    .from(TABELA)
    .update(mudaBusca ? { ...campos, texto_busca: textoBusca({ ...r, ...campos }) } : campos)
    .eq("dono", r.dono)
    .eq("id", r.id)
    .select("*")
    .maybeSingle();
  falhou(error, "Erro ao salvar a reunião");
  if (!data) throw new NaoEncontrada("Reunião não encontrada.");
  return data as Reuniao;
}

/** Só uma sincronização pode concluir a transcrição ou tomar a revisão. */
export async function trocarEtapa(r: Reuniao, campos: Partial<Reuniao>): Promise<Reuniao | null> {
  const { data, error } = await banco()
    .from(TABELA)
    .update({ ...campos, texto_busca: textoBusca({ ...r, ...campos }) })
    .eq("dono", r.dono)
    .eq("id", r.id)
    .eq("status", r.status)
    .eq("atualizado_em", r.atualizado_em)
    .select("*")
    .maybeSingle();
  falhou(error, "Erro ao mudar a etapa da reunião");
  return data as Reuniao | null;
}

function trocarEmTudo<T>(valor: T, de: string, para: string): T {
  if (typeof valor === "string") return trocarNome(valor, de, para) as T;
  if (Array.isArray(valor)) return valor.map((v) => trocarEmTudo(v, de, para)) as T;
  if (valor && typeof valor === "object") {
    return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, trocarEmTudo(v, de, para)])) as T;
  }
  return valor;
}

/** Só os pares que valem: rótulo e nome preenchidos, nome curto e diferente do rótulo. */
export function limparMapaDeFalantes(mapa: Record<string, unknown> | null | undefined): Array<[string, string]> {
  const pares: Array<[string, string]> = [];
  for (const [de, bruto] of Object.entries(mapa || {})) {
    const para = String(bruto ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (!de.trim() || !para || para === de) continue;
    pares.push([de, para]);
  }
  return pares;
}

/** "Pessoa 1" → "Ana" na reunião inteira (falas, resumo, participantes). Não mexe na nota. */
export async function renomearFalantes(r: Reuniao, pares: Array<[string, string]>): Promise<Reuniao> {
  if (!pares.length) return r;
  let falas = r.falas || [];
  let resumo = r.resumo;
  let participantes = r.participantes || [];
  for (const [de, para] of pares) {
    falas = falas.map((f) => ({ ...f, falante: f.falante === de ? para : f.falante, texto: trocarNome(f.texto, de, para) }));
    if (resumo) {
      // os rótulos de falantes_sugeridos são chaves: não entram na troca
      const { falantes_sugeridos, ...resto } = resumo;
      resumo = { ...trocarEmTudo(resto, de, para), ...(falantes_sugeridos ? { falantes_sugeridos } : {}) };
    }
    participantes = participantes.map((p) => (p === de ? para : p));
  }
  return atualizarReuniao(r, { falas, resumo, participantes: [...new Set(participantes)] });
}

/** Link assinado e temporário do áudio. */
export async function linkAudio(r: Pick<Reuniao, "audio_path" | "audio_apagado_em">, segundos = 60 * 60 * 6): Promise<string> {
  if (!r.audio_path || r.audio_apagado_em) throw new NaoEncontrada("O áudio desta reunião não está mais guardado.");
  const { data, error } = await gravacoes().createSignedUrl(r.audio_path, segundos);
  if (error || !data) throw new Error(`Erro ao gerar o link do áudio: ${error?.message ?? "sem resposta"}`);
  return data.signedUrl;
}

/** Os arquivos de áudio dos recortes de uma reunião (cada recorte guarda só o seu trecho). */
export async function trechosDaReuniao(dono: string, reuniaoId: string): Promise<string[]> {
  const { data, error } = await banco().from("recortes").select("trecho_path").eq("dono", dono).eq("reuniao_id", reuniaoId).not("trecho_path", "is", null);
  falhou(error, "Erro ao listar os recortes da reunião");
  return ((data ?? []) as { trecho_path: string | null }[]).map((l) => l.trecho_path).filter((p): p is string => trechoEhDoRecorte(p, dono, reuniaoId));
}

/** Apaga a gravação, a transcrição e os recortes. A nota continua nas notas da pessoa. */
export async function apagarReuniao(dono: string, id: string): Promise<{ apagada: string; nota_caminho: string | null }> {
  const r = await obterReuniao(dono, id);
  const arquivos = [...(r.audio_path ? [r.audio_path] : []), ...(await trechosDaReuniao(dono, r.id))];
  if (arquivos.length) await gravacoes().remove(arquivos);
  const { error } = await banco().from(TABELA).delete().eq("dono", dono).eq("id", r.id);
  falhou(error, "Erro ao apagar a reunião");
  return { apagada: r.id, nota_caminho: r.nota_caminho };
}
