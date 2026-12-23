// Apoio das rotas de reuniões: quem está pedindo e a forma dos dados que saem.
import { z } from "zod";
import { ErroDeUso, NaoEncontrada } from "@/core/erros";
import { ArmazemSupabase } from "@/online/armazem-supabase";
import { armazemDoPedido } from "@/servidor/armazem";
import { cfg } from "./config";
import { listarModelos } from "./modelos";
import { conferirNotas } from "./publicacao";
import { listarContas } from "./google";
import { linkAudio, listarReunioes, paraLista } from "./reunioes";
import { clienteDeServico } from "@/online/clientes";
import { amostrasDeFalantes, nomesNaTranscricao } from "./identificacao";
import { listarPessoas } from "./pessoas";
import type { DetalheDaReuniao, ListaDeReunioes, Reuniao } from "./tipos";
import { ehUuid } from "./util";

/**
 * O dono do pedido: sessão do navegador ou chave pessoal (Authorization: Bearer ipdn_…).
 * Reuniões precisam do Supabase (áudio no Storage), então só existem no modo online.
 */
export async function donoDoPedido(req: Request): Promise<string> {
  const a = await armazemDoPedido(req);
  if (!(a instanceof ArmazemSupabase)) throw new ErroDeUso("Reuniões funcionam no modo online.");
  return a.dono;
}

export type ComId = { params: Promise<{ id: string }> };

export async function idDoPedido(ctx: ComId): Promise<string> {
  const { id } = await ctx.params;
  if (!ehUuid(id)) throw new NaoEncontrada("Reunião não encontrada.");
  return id.toLowerCase();
}

export const esquemaCriarReuniao = z.object({
  arquivo: z.string({ message: "Informe o nome do arquivo." }).min(1, "Informe o nome do arquivo.").max(300),
  tamanho: z.number().nonnegative().optional(),
  mime: z.string().max(100).optional(),
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida. Use AAAA-MM-DD.").optional(),
  modelo: z.string().max(40).optional(),
  presencial: z.boolean().optional(),
});

export const esquemaEditarReuniao = z.object({
  titulo: z.string().max(200).optional(),
  modelo: z.string().max(40).optional(),
  falantes: z.record(z.string().max(80), z.string().max(80)).optional(),
  recriar_nota: z.boolean().optional(),
});

export const esquemaResumir = z.object({ modelo: z.string().max(40).optional() }).optional();

export const esquemaIdentificar = z.object({
  falantes: z.array(z.object({
    falante: z.string().min(1).max(80),
    nome: z.string().max(80).optional(),
    papel: z.string().max(80).optional(),
    nota: z.string().max(1100).optional(),
  })).max(150),
});

export const esquemaEnviarAnotador = z.object({
  url: z.string({ message: "Cole o link da reunião." }).min(8, "Cole o link da reunião.").max(500),
  titulo: z.string().max(200).optional(),
  inicio: z
    .string()
    .max(40)
    .optional()
    .refine((v) => !v || !Number.isNaN(Date.parse(v)), "Data da reunião inválida."),
  evento: z.string().max(1024).optional(),
  modelo: z.string().max(40).optional(),
  contas: z.array(z.string().max(200)).max(2).optional(),
});

export const esquemaRecorte = z.object({
  momento: z.union([z.number().nonnegative(), z.string().max(12)], { message: "Informe o momento do recorte." }),
  antes: z.number().min(1, "O recorte precisa de pelo menos 1 segundo antes.").max(30, "O recorte pode ter no máximo 30 segundos antes do momento.").optional(),
  depois: z.number().min(1, "O recorte precisa de pelo menos 1 segundo depois.").max(30, "O recorte pode ter no máximo 30 segundos depois do momento.").optional(),
  dias: z.number().int().min(1, "O link precisa valer pelo menos 1 dia.").max(90, "O link pode valer no máximo 90 dias.").optional(),
});

export type ComToken = { params: Promise<{ id: string; token: string }> };

/** O token do recorte na rota: 32 letras hexadecimais. Qualquer outra coisa é "não encontrado". */
export async function tokenDoPedido(ctx: ComToken): Promise<{ id: string; token: string }> {
  const { id, token } = await ctx.params;
  if (!ehUuid(id) || !/^[0-9a-f]{32}$/.test(String(token))) throw new NaoEncontrada("Recorte não encontrado.");
  return { id: id.toLowerCase(), token };
}

export async function listaParaTela(dono: string): Promise<ListaDeReunioes> {
  const { reunioes, semNota } = await conferirNotas(dono, await listarReunioes(dono));
  return {
    reunioes: reunioes.map((r) => ({ ...paraLista(r), nota_ok: Boolean(r.nota_caminho) && !semNota.has(r.id) })),
    modelos: listarModelos().map((m) => ({ id: m.id, nome: m.nome, descricao: m.descricao })),
    servicos: {
      transcricao: Boolean(cfg.transcricao.chave),
      resumo: cfg.resumo.provedor !== "nenhum",
      anotador: Boolean(cfg.anotador.chave),
      google: Boolean(cfg.google.cliente && cfg.google.segredo),
      contas: await listarContas(dono),
    },
  };
}

export async function detalheParaTela(r: Reuniao, { comFalas = false, comRevisao = false } = {}): Promise<DetalheDaReuniao> {
  const temAudio = Boolean(r.audio_path) && !r.audio_apagado_em && r.status !== "aguardando_envio";
  const revisar = comRevisao && r.status === "aguardando_identificacao";
  const [audio, pessoas] = await Promise.all([
    temAudio ? linkAudio(r, revisar ? 60 * 60 : undefined).catch(() => null) : null,
    revisar && r.participantes.length ? listarPessoas(new ArmazemSupabase(clienteDeServico(), r.dono)) : [],
  ]);
  const amostras = revisar ? amostrasDeFalantes(r.falas || []) : null;
  return {
    reuniao: { ...paraLista(r), audio_mime: r.audio_mime, duracao_seg: r.duracao_seg, audio_apagado: Boolean(r.audio_apagado_em) },
    audio,
    ...(comFalas ? { falas: r.identidades ? nomesNaTranscricao(r.falas || [], r.identidades) : r.falas || [] } : {}),
    ...(amostras ? {
      revisao: { pessoas, falantes: r.participantes.map((rotulo) => ({
        rotulo,
        sugestao: r.nomes_sugeridos?.[rotulo] ?? null,
        amostra: amostras.get(rotulo) ?? null,
      })) },
    } : {}),
  };
}
