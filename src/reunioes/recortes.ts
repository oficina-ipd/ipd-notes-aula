// Recorte = link público /c/<token> que toca só um pedaço do áudio.
//
// A página pública nunca recebe o link da gravação inteira. Quando o dono cria o
// recorte, o navegador dele corta o trecho, monta um WAV pequeno e manda para o
// Storage em <dono>/<reunião>/recortes/<uuid>.wav. O servidor confere o arquivo
// (tamanho, formato e duração) e só então o link passa a tocar. A página pública
// assina só esse arquivo.
//
// Recorte antigo, sem arquivo de trecho, mostra só o título e a frase.
// Todo recorte vence (30 dias por padrão) e o dono pode cancelar o link.
import { randomUUID } from "node:crypto";
import { ErroDeUso, NaoEncontrada } from "@/core/erros";
import { cfg } from "./config";
import { banco, falhou, gravacoes, obterReuniao } from "./reunioes";
import type { RecorteCriado, RecorteDoDono, RecortePublico } from "./tipos";
import { pastaDosTrechos, segundosDe, trechoEhDoRecorte } from "./util";
import { lerWav } from "./wav";

const TABELA_RECORTES = "recortes";

/** Duração máxima de um recorte, em segundos. */
export const RECORTE_MAX_SEGUNDOS = 60;
/** Prazo padrão do link e o maior prazo aceito, em dias. */
export const RECORTE_DIAS = 30;
export const RECORTE_DIAS_MAX = 90;
/** 60 s em WAV mono de 16 bits a 48 kHz dá 5,8 MB. Nada maior que isso é trecho. */
export const TRECHO_MAX_BYTES = 6 * 1024 * 1024;
/** O link assinado do áudio do trecho vale 15 minutos; recarregar a página gera outro. */
const LINK_DO_TRECHO_SEGUNDOS = 15 * 60;
/** Folga na duração do arquivo enviado (arredondamentos do navegador). */
const FOLGA_SEGUNDOS = 2;

const ehToken = (t: unknown): t is string => typeof t === "string" && /^[0-9a-f]{32}$/.test(t);
const linkDe = (token: string, base: string) => `${(cfg.urlPublica || base).replace(/\/+$/, "")}/c/${token}`;
const vencido = (expira: string | null, agora = Date.now()) => !expira || !(new Date(expira).getTime() > agora);

type LinhaDoDono = {
  token: string;
  inicio: number;
  fim: number;
  expira_em: string | null;
  trecho_path: string | null;
  trecho_pronto_em: string | null;
};

function paraDono(l: LinhaDoDono, base: string): RecorteDoDono {
  return {
    token: l.token,
    link: linkDe(l.token, base),
    inicio: Number(l.inicio),
    fim: Number(l.fim),
    expira_em: l.expira_em ?? "",
    com_audio: Boolean(l.trecho_pronto_em && l.trecho_path),
  };
}

/**
 * Cria o recorte em volta de um momento (segundos ou "hh:mm:ss") e devolve o link de envio do
 * arquivo do trecho. O link público só toca depois de `confirmarTrecho`.
 * `base` é o endereço do app para montar o link.
 */
export async function criarRecorte(
  dono: string,
  id: string,
  momento: number | string,
  {
    antes = cfg.recorteSegundos,
    depois = cfg.recorteSegundos,
    dias = RECORTE_DIAS,
    base = "",
  }: { antes?: number; depois?: number; dias?: number; base?: string } = {},
): Promise<RecorteCriado> {
  const r = await obterReuniao(dono, id);
  if (!r.audio_path || r.audio_apagado_em) throw new ErroDeUso("O áudio desta reunião não está mais guardado, então não dá para criar recorte.");
  let m: number;
  try {
    m = segundosDe(momento);
  } catch {
    throw new ErroDeUso("Horário inválido. Use segundos ou hh:mm:ss.");
  }
  if (!(antes > 0) || !(depois > 0) || antes + depois > RECORTE_MAX_SEGUNDOS) {
    throw new ErroDeUso(`O recorte pode ter no máximo ${RECORTE_MAX_SEGUNDOS} segundos.`);
  }
  if (!Number.isInteger(dias) || dias < 1 || dias > RECORTE_DIAS_MAX) {
    throw new ErroDeUso(`O link pode valer de 1 a ${RECORTE_DIAS_MAX} dias.`);
  }
  const inicio = Math.max(0, m - antes);
  const fim = r.duracao_seg ? Math.min(r.duracao_seg, m + depois) : m + depois;
  if (fim <= inicio) throw new ErroDeUso("Esse horário está depois do fim da gravação.");
  const fala = (r.falas || []).filter((f) => f.inicio < m + 1).at(-1);
  const trechoPath = `${pastaDosTrechos(dono, r.id)}/${randomUUID()}.wav`;
  const { data, error } = await banco()
    .from(TABELA_RECORTES)
    .insert({
      dono,
      reuniao_id: r.id,
      momento: m,
      inicio,
      fim,
      texto: fala ? `${fala.falante ? `${fala.falante}: ` : ""}${fala.texto}`.slice(0, 500) : null,
      expira_em: new Date(Date.now() + dias * 86400 * 1000).toISOString(),
      trecho_path: trechoPath,
    })
    .select("token, inicio, fim, expira_em, trecho_path, trecho_pronto_em")
    .single();
  falhou(error, "Erro ao criar o recorte");
  const linha = data as LinhaDoDono;

  const { data: up, error: e2 } = await gravacoes().createSignedUploadUrl(trechoPath);
  if (e2 || !up) {
    await banco().from(TABELA_RECORTES).delete().eq("dono", dono).eq("token", linha.token);
    throw new Error(`Não consegui gerar o link de envio do trecho: ${e2?.message ?? "sem resposta"}`);
  }
  return { ...paraDono(linha, base), envio: { url: up.signedUrl, token: up.token, path: up.path } };
}

async function lerDoDono(dono: string, reuniaoId: string, token: string): Promise<LinhaDoDono> {
  if (!ehToken(token)) throw new NaoEncontrada("Recorte não encontrado.");
  const { data, error } = await banco()
    .from(TABELA_RECORTES)
    .select("token, inicio, fim, expira_em, trecho_path, trecho_pronto_em")
    .eq("dono", dono)
    .eq("reuniao_id", reuniaoId)
    .eq("token", token)
    .maybeSingle();
  falhou(error, "Erro ao ler o recorte");
  if (!data) throw new NaoEncontrada("Recorte não encontrado.");
  return data as LinhaDoDono;
}

/** Apaga o arquivo do trecho que não passou na conferência e avisa o dono. */
async function recusar(caminho: string, mensagem: string): Promise<never> {
  await gravacoes().remove([caminho]);
  throw new ErroDeUso(mensagem);
}

/**
 * Confere o arquivo do trecho que o navegador do dono mandou e libera o link.
 * Só aceita o arquivo no caminho que o próprio servidor escolheu, WAV, pequeno e
 * com a duração do recorte.
 */
export async function confirmarTrecho(dono: string, reuniaoId: string, token: string, { base = "" } = {}): Promise<RecorteDoDono> {
  const linha = await lerDoDono(dono, reuniaoId, token);
  if (vencido(linha.expira_em)) throw new ErroDeUso("Esse recorte já venceu. Crie outro.");
  const caminho = linha.trecho_path;
  if (!trechoEhDoRecorte(caminho, dono, reuniaoId)) throw new ErroDeUso("Este recorte não tem lugar para o áudio do trecho. Crie outro.");
  if (linha.trecho_pronto_em) return paraDono(linha, base);

  const { data: info, error } = await gravacoes().info(caminho);
  if (error || !info) throw new ErroDeUso("O áudio do trecho não chegou. Tente criar o recorte de novo.");
  const tamanho = Number(info.size ?? 0);
  if (!(tamanho > 0) || tamanho > TRECHO_MAX_BYTES) return recusar(caminho, "O áudio do trecho veio grande demais. Tente criar o recorte de novo.");

  const { data: arquivo, error: e2 } = await gravacoes().download(caminho);
  if (e2 || !arquivo) throw new Error(`Não consegui conferir o áudio do trecho: ${e2?.message ?? "sem resposta"}`);
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  const wav = lerWav(bytes);
  const duracao = Number(linha.fim) - Number(linha.inicio);
  if (
    bytes.length > TRECHO_MAX_BYTES ||
    !wav ||
    wav.formato !== 1 ||
    wav.canais !== 1 ||
    wav.bits !== 16 ||
    wav.taxa < 8000 ||
    wav.taxa > 48000 ||
    wav.segundos < 0.5 ||
    wav.segundos > duracao + FOLGA_SEGUNDOS
  ) {
    return recusar(caminho, "O áudio do trecho não veio no formato certo. Tente criar o recorte de novo.");
  }

  const { data: pronta, error: e3 } = await banco()
    .from(TABELA_RECORTES)
    .update({ trecho_pronto_em: new Date().toISOString() })
    .eq("dono", dono)
    .eq("reuniao_id", reuniaoId)
    .eq("token", token)
    .select("token, inicio, fim, expira_em, trecho_path, trecho_pronto_em")
    .maybeSingle();
  falhou(e3, "Erro ao liberar o recorte");
  if (!pronta) throw new NaoEncontrada("Recorte não encontrado.");
  return paraDono(pronta as LinhaDoDono, base);
}

/** Cancela o link: some a linha (o link para na hora) e o arquivo do trecho. Só o dono consegue. */
export async function cancelarRecorte(dono: string, reuniaoId: string, token: string): Promise<{ cancelado: string }> {
  const linha = await lerDoDono(dono, reuniaoId, token);
  const { error } = await banco().from(TABELA_RECORTES).delete().eq("dono", dono).eq("reuniao_id", reuniaoId).eq("token", token);
  falhou(error, "Erro ao cancelar o recorte");
  if (trechoEhDoRecorte(linha.trecho_path, dono, reuniaoId)) {
    const { error: e2 } = await gravacoes().remove([linha.trecho_path]);
    if (e2) console.error("[ipd-notes] apagar o áudio do recorte", e2.message);
  }
  return { cancelado: token };
}

/** Os links que ainda valem desta reunião, do mais novo para o mais antigo. */
export async function listarRecortes(dono: string, reuniaoId: string, { base = "" } = {}): Promise<{ recortes: RecorteDoDono[] }> {
  const { data, error } = await banco()
    .from(TABELA_RECORTES)
    .select("token, inicio, fim, expira_em, trecho_path, trecho_pronto_em")
    .eq("dono", dono)
    .eq("reuniao_id", reuniaoId)
    .gt("expira_em", new Date().toISOString())
    .order("criado_em", { ascending: false })
    .limit(50);
  falhou(error, "Erro ao listar os recortes");
  return { recortes: ((data ?? []) as LinhaDoDono[]).filter((l) => !vencido(l.expira_em)).map((l) => paraDono(l, base)) };
}

type LinhaPublica = {
  dono: string | null;
  reuniao_id: string;
  inicio: number;
  fim: number;
  momento: number;
  texto: string | null;
  expira_em: string | null;
  trecho_path: string | null;
  trecho_pronto_em: string | null;
  reunioes: { titulo: string; data: string } | null;
};

/**
 * Recorte público: só o trecho, o título e a frase. Nada mais da reunião.
 * É a única leitura sem dono: quem tem o token (32 hex aleatórios) vê o recorte.
 * A consulta nem pede o caminho da gravação: o único arquivo que pode ser assinado
 * aqui é o do trecho, no caminho conferido.
 */
export async function obterRecorte(token: string): Promise<RecortePublico> {
  if (!ehToken(token)) throw new NaoEncontrada("Recorte não encontrado.");
  const { data, error } = await banco()
    .from(TABELA_RECORTES)
    .select("dono, reuniao_id, inicio, fim, momento, texto, expira_em, trecho_path, trecho_pronto_em, reunioes(titulo, data)")
    .eq("token", token)
    .not("dono", "is", null)
    .maybeSingle();
  const linha = data as unknown as LinhaPublica | null;
  if (error || !linha?.dono || !linha.reunioes) throw new NaoEncontrada("Recorte não encontrado.");
  if (vencido(linha.expira_em)) throw new NaoEncontrada("Esse recorte expirou.");

  let audio: string | null = null;
  if (linha.trecho_pronto_em && trechoEhDoRecorte(linha.trecho_path, linha.dono, linha.reuniao_id)) {
    const { data: assinado, error: e2 } = await gravacoes().createSignedUrl(linha.trecho_path, LINK_DO_TRECHO_SEGUNDOS);
    if (e2) console.error("[ipd-notes] link do áudio do recorte", e2.message);
    audio = assinado?.signedUrl ?? null;
  }
  return {
    titulo: linha.reunioes.titulo,
    data: linha.reunioes.data,
    inicio: Number(linha.inicio),
    fim: Number(linha.fim),
    momento: Number(linha.momento),
    texto: linha.texto,
    audio,
    expira_em: linha.expira_em as string,
  };
}

/**
 * Manutenção: apaga recortes vencidos e os que nunca receberam o áudio (aba fechada
 * no meio), junto com o arquivo do trecho.
 */
export async function limparRecortes(): Promise<number> {
  const agora = new Date().toISOString();
  const umDia = new Date(Date.now() - 86400 * 1000).toISOString();
  const campos = "token, dono, reuniao_id, trecho_path";
  const [vencidos, abandonados] = await Promise.all([
    banco().from(TABELA_RECORTES).select(campos).not("dono", "is", null).lt("expira_em", agora).limit(500),
    banco().from(TABELA_RECORTES).select(campos).not("dono", "is", null).not("trecho_path", "is", null).is("trecho_pronto_em", null).lt("criado_em", umDia).limit(500),
  ]);
  falhou(vencidos.error, "Erro ao listar recortes vencidos");
  falhou(abandonados.error, "Erro ao listar recortes sem áudio");
  type L = { token: string; dono: string; reuniao_id: string; trecho_path: string | null };
  const linhas = new Map<string, L>();
  for (const l of [...((vencidos.data ?? []) as L[]), ...((abandonados.data ?? []) as L[])]) linhas.set(l.token, l);
  let apagados = 0;
  for (const l of linhas.values()) {
    if (trechoEhDoRecorte(l.trecho_path, l.dono, l.reuniao_id)) {
      const { error } = await gravacoes().remove([l.trecho_path]);
      if (error) continue;
    }
    const { error } = await banco().from(TABELA_RECORTES).delete().eq("dono", l.dono).eq("token", l.token);
    if (!error) apagados++;
  }
  return apagados;
}
