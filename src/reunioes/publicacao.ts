// Liga a tabela de reuniões às notas: cria/atualiza a nota no armazém do dono
// e guarda em reunioes.nota_caminho / nota_hash onde ela ficou e como foi gerada.
import { ArmazemSupabase } from "@/online/armazem-supabase";
import { clienteDeServico } from "@/online/clientes";
import { ErroDeUso, JaExiste } from "@/core/erros";
import { tituloDoCaminho } from "@/core/nomes";
import { projetoDaConversa, tituloDoIndice } from "@/organizar/casas";
import { modeloOuPadrao } from "./modelos";
import { garantirPessoas, projetosParaNota } from "./pessoas";
import { TAG_DA_REUNIAO } from "./nota";
import { escreverNota, garantirNota, renomearFalantesNaNota, renomearNota, type Ligacao } from "./nota-no-armazem";
import { TABELA, banco, falhou, obterReuniao } from "./reunioes";
import type { IdentidadeFalante, Reuniao } from "./tipos";
import { ehUuid } from "./util";

// Tabela das notas do modo online (src/online/armazem-supabase.ts). Daqui só se LÊ,
// para achar uma nota pelo id da reunião; toda escrita passa pelo ArmazemSupabase.
const NOTAS = "ipd_notes_notas";

const armazemDe = (dono: string) => new ArmazemSupabase(clienteDeServico(), dono);

export async function guardarPessoasDaReuniao(r: Reuniao): Promise<IdentidadeFalante[]> {
  const identidades = r.identidades ?? [];
  await garantirPessoas(armazemDe(r.dono), identidades);
  const caminhos = [...new Set(identidades.flatMap((i) => i.nota && !i.nota_id ? [i.nota] : []))];
  if (!caminhos.length) return identidades;
  const { data, error } = await banco().from(NOTAS).select("id,caminho").eq("dono", r.dono).is("na_lixeira_em", null).in("caminho", caminhos);
  falhou(error, "Erro ao ligar as notas das pessoas");
  const ids = new Map(data?.map(({ id, caminho }) => [caminho as string, id as string]));
  return identidades.map((i) => {
    if (!i.nota || i.nota_id) return i;
    const nota_id = ids.get(i.nota);
    if (!nota_id) throw new ErroDeUso(`A nota de “${i.nome}” não está mais disponível. Selecione outra na revisão.`);
    return { ...i, criar: false, nota_id };
  });
}

async function dadosParaNota(notas: ArmazemSupabase, r: Reuniao) {
  if (!r.identidades) return r;
  const ids = [...new Set(r.identidades.flatMap((i) => i.nota_id ? [i.nota_id] : []))];
  const [lista, porId] = await Promise.all([
    notas.listar(),
    (async () => {
      if (!ids.length) return new Map<string, string>();
      const { data, error } = await banco().from(NOTAS).select("id,titulo").eq("dono", r.dono).is("na_lixeira_em", null).in("id", ids);
      falhou(error, "Erro ao procurar as pessoas da reunião");
      return new Map(data?.map(({ id, titulo }) => [id as string, titulo as string]));
    })(),
  ]);
  const porCaminho = new Map(lista.map((n) => [n.caminho, n.titulo]));
  return {
    ...r,
    vinculos: r.identidades.map(({ falante, nome, papel, nota, nota_id }) =>
      ({ falante, nome, papel, alvo: nota_id ? porId.get(nota_id) : nota ? porCaminho.get(nota) : undefined })),
    projetos: projetosParaNota(lista, r),
  };
}

/**
 * Caminho atual da nota que tem `reuniao: <id>` no cabeçalho. Serve para quando
 * a pessoa moveu ou renomeou a nota e o caminho guardado ficou velho.
 */
export async function localizarNota(dono: string, reuniaoId: string): Promise<string | null> {
  if (!ehUuid(reuniaoId)) return null;
  const { data, error } = await banco()
    .from(NOTAS)
    .select("caminho")
    .eq("dono", dono)
    .is("na_lixeira_em", null)
    .like("texto", `%reuniao: ${reuniaoId.toLowerCase()}%`)
    .order("atualizada_em", { ascending: false })
    .limit(1);
  falhou(error, "Erro ao procurar a nota da reunião");
  return (data?.[0]?.caminho as string | undefined) ?? null;
}

/**
 * Guarda a ligação só se ninguém mexeu nela enquanto a nota era escrita. Se
 * outro processo ligou uma nota antes (webhook e tela ao mesmo tempo), fica a
 * dele, e a nota que acabou de ser criada aqui vai para a lixeira.
 */
async function ligar(r: Reuniao, lig: Ligacao): Promise<Reuniao> {
  const base = banco()
    .from(TABELA)
    .update({ nota_caminho: lig.caminho, nota_hash: lig.hash, ...(r.status === "pronta" ? { erro: null } : {}) })
    .eq("dono", r.dono)
    .eq("id", r.id);
  const { data, error } = await (r.nota_caminho == null ? base.is("nota_caminho", null) : base.eq("nota_caminho", r.nota_caminho)).select("*").maybeSingle();
  falhou(error, "Erro ao guardar a ligação com a nota");
  if (data) return data as Reuniao;
  if (lig.criada) await armazemDe(r.dono).jogarNaLixeira(lig.caminho).catch(() => {});
  return obterReuniao(r.dono, r.id);
}

function textoDaConversa(r: Reuniao): string {
  const pedacos = [r.titulo];
  if (r.resumo?.titulo) pedacos.push(r.resumo.titulo);
  for (const valor of Object.values(r.resumo?.secoes ?? {})) {
    if (typeof valor === "string") pedacos.push(valor);
    else if (Array.isArray(valor)) {
      for (const item of valor) {
        if (!item || typeof item !== "object") continue;
        if ("texto" in item && typeof item.texto === "string") pedacos.push(item.texto);
        if ("tarefa" in item && typeof item.tarefa === "string") pedacos.push(item.tarefa);
      }
    }
  }
  for (const fala of (r.falas ?? []).slice(0, 40)) pedacos.push(fala.texto);
  return pedacos.join("\n");
}

/** Deixa um link da reunião no índice do projeto. A nota em si continua em Reuniões/ano/mês. */
export async function apontarNoProjeto(dono: string, r: Reuniao, caminho: string): Promise<void> {
  const pasta = projetoDaConversa(textoDaConversa(r));
  if (!pasta) return;
  const notas = armazemDe(dono);
  const titulo = tituloDoCaminho(caminho);
  const indiceTitulo = tituloDoIndice(pasta);
  const linha = `- [[${titulo}]]`;
  const lista = await notas.listar();
  let atual = lista.find((n) => n.titulo === indiceTitulo && (n.pasta === pasta || n.pasta.startsWith(`${pasta}/`)));
  if (!atual) {
    try {
      await notas.criar({ titulo: indiceTitulo, pasta, corpo: `# ${indiceTitulo}\n\n${linha}\n` });
      return;
    } catch (e) {
      if (!(e instanceof JaExiste)) throw e;
      atual = (await notas.listar()).find((n) => n.titulo === indiceTitulo);
      if (!atual) return;
    }
  }
  const nota = await notas.ler(atual.caminho);
  if (nota.corpo.includes(`[[${titulo}]]`)) return;
  await notas.acrescentar(nota.caminho, linha);
}

/** Escreve o resumo atual na nota (regra da nota editada em nota-no-armazem.ts). */
export async function publicarNota(r: Reuniao): Promise<Reuniao> {
  const notas = armazemDe(r.dono);
  const lig = await escreverNota(notas, await dadosParaNota(notas, r), modeloOuPadrao(r.modelo), () => localizarNota(r.dono, r.id));
  const salva = await ligar(r, lig);
  if (!r.revisar_falantes && salva.nota_caminho === lig.caminho) {
    await apontarNoProjeto(r.dono, r, lig.caminho).catch((e) => console.error("[ipd-notes] índice do projeto", e));
  }
  return salva;
}

/** Cria a nota de uma reunião pronta que ficou sem (veio do app antigo, foi apagada…). Não mexe em nota que existe. */
export async function recriarNota(r: Reuniao): Promise<Reuniao> {
  if (r.status !== "pronta") throw new ErroDeUso("Esta reunião ainda não terminou de processar.");
  const notas = armazemDe(r.dono);
  const lig = await garantirNota(notas, await dadosParaNota(notas, r), modeloOuPadrao(r.modelo), () => localizarNota(r.dono, r.id));
  if (!lig.criada && lig.caminho === r.nota_caminho) return r;
  return ligar(r, lig);
}

/** Leva para a nota os nomes dados a quem falou (`r` já com os nomes novos). */
export async function levarFalantesParaNota(r: Reuniao, pares: Array<[string, string]>): Promise<Reuniao> {
  const lig = await renomearFalantesNaNota(armazemDe(r.dono), r, pares, modeloOuPadrao(r.modelo), () => localizarNota(r.dono, r.id));
  if (!lig || (lig.caminho === r.nota_caminho && lig.hash === r.nota_hash)) return r;
  return ligar(r, lig);
}

/** Leva para a nota o título novo da reunião (`r` já com o título novo). */
export async function levarTituloParaNota(r: Reuniao): Promise<Reuniao> {
  const lig = await renomearNota(armazemDe(r.dono), r, () => localizarNota(r.dono, r.id));
  if (!lig || lig.caminho === r.nota_caminho) return r;
  return ligar(r, lig);
}

const CONSERTOS_POR_PEDIDO = 5;

/**
 * Confere, com uma consulta só, se as notas das reuniões ainda estão onde o
 * banco diz. Nota movida ou renomeada: conserta o caminho guardado. Nota que
 * sumiu (lixeira): devolve o id em `semNota`, e a tela oferece criar de novo.
 */
export async function conferirNotas<T extends Pick<Reuniao, "id" | "nota_caminho">>(dono: string, reunioes: T[]): Promise<{ reunioes: T[]; semNota: Set<string> }> {
  const semNota = new Set<string>();
  if (!reunioes.some((r) => r.nota_caminho)) return { reunioes, semNota };
  const { data, error } = await banco()
    .from(NOTAS)
    .select("caminho")
    .eq("dono", dono)
    .is("na_lixeira_em", null)
    .contains("tags", [TAG_DA_REUNIAO])
    .limit(5000);
  if (error || !data) return { reunioes, semNota }; // na dúvida, mostra como está
  const existentes = new Set(data.map((l) => l.caminho as string));
  let consertos = 0;
  const saida: T[] = [];
  for (const r of reunioes) {
    if (!r.nota_caminho || existentes.has(r.nota_caminho) || consertos >= CONSERTOS_POR_PEDIDO) {
      saida.push(r);
      continue;
    }
    consertos++;
    const achado = await localizarNota(dono, r.id).catch(() => r.nota_caminho);
    if (!achado) {
      semNota.add(r.id);
      saida.push(r);
    } else if (achado === r.nota_caminho) {
      saida.push(r); // a nota está lá, só perdeu a tag
    } else {
      const { error: e2 } = await banco().from(TABELA).update({ nota_caminho: achado }).eq("dono", dono).eq("id", r.id).eq("nota_caminho", r.nota_caminho);
      saida.push(e2 ? r : { ...r, nota_caminho: achado });
    }
  }
  return { reunioes: saida, semNota };
}
