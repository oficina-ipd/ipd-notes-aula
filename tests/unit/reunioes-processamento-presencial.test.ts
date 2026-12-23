import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Reuniao } from "@/reunioes/tipos";

const deps = vi.hoisted(() => {
  let linha: Reuniao;
  let n = 0;
  return {
    colocar: (r: Reuniao) => { linha = r; },
    ler: () => linha,
    salvar: async (_r: Reuniao, campos: Partial<Reuniao>) => linha = { ...linha, ...campos, atualizado_em: `revisão-${++n}` },
    trocar: async (r: Reuniao, campos: Partial<Reuniao>) => r.atualizado_em === linha.atualizado_em ? linha = { ...linha, ...campos, atualizado_em: `revisão-${++n}` } : null,
    transcrever: vi.fn(async () => "transcript-test"),
    transcricao: vi.fn(),
    sugerir: vi.fn(),
    resumir: vi.fn(),
    nota: vi.fn(async (r: Reuniao) => linha = { ...r, nota_caminho: "Reuniões/Teste.md" }),
    pessoas: vi.fn(),
  };
});

vi.mock("@/reunioes/reunioes", () => ({
  TABELA: "reunioes",
  obterReuniao: async () => deps.ler(),
  atualizarReuniao: deps.salvar,
  trocarEtapa: deps.trocar,
  gravacoes: () => ({
    list: async () => ({ data: [{ name: "teste.m4a" }] }),
    createSignedUrl: async () => ({ data: { signedUrl: "https://storage.exemplo/temporario" } }),
  }),
  banco: () => ({ from: () => ({ select: () => ({ eq: () => ({ not: () => ({ maybeSingle: async () => ({ data: deps.ler() }) }) }) }) }) }),
}));

vi.mock("@/reunioes/transcricao", async (original) => ({
  ...await original<typeof import("@/reunioes/transcricao")>(),
  iniciarTranscricao: deps.transcrever,
  obterTranscricao: deps.transcricao,
}));
vi.mock("@/reunioes/resumo", () => ({ resumir: deps.resumir, sugerirNomes: deps.sugerir }));
vi.mock("@/reunioes/config", () => ({ cfg: { urlPublica: "", resumo: { provedor: "anthropic" }, transcricao: { chave: "fake", modelo: "fake" } } }));
vi.mock("@/reunioes/publicacao", () => ({ publicarNota: deps.nota, guardarPessoasDaReuniao: deps.pessoas, recriarNota: vi.fn() }));

import { concluirTranscricao, gerarResumo, processarReuniao } from "@/reunioes/processamento";

const base: Reuniao = {
  id: "reuniao", dono: "dono", titulo: "Teste", data: "2026-12-02", modelo: "padrao",
  slug: "teste", titulo_fixo: false, duracao_seg: null, erro: null, arquivo_original: "teste.m4a",
  status: "aguardando_envio", audio_path: "dono/reuniao/teste.m4a", revisar_falantes: true, audio_mime: "audio/mp4",
  audio_bytes: null, audio_apagado_em: null, transcricao_provedor: null, transcricao_ref: null, idioma: "pt",
  falas: [], participantes: [], resumo: null, resumo_por: null, resumo_erro: null, tags: [],
  nota_caminho: null, nota_hash: null, criado_em: "início", atualizado_em: "início",
};

beforeEach(() => {
  vi.clearAllMocks();
  deps.colocar(base);
  deps.transcricao.mockResolvedValue({
    status: "completed", audio_duration: 12,
    utterances: [{ start: 2000, end: 4500, speaker: "A", text: "Aqui é a Ana." }, { start: 6000, end: 10000, speaker: "B", text: "Podemos começar." }],
  });
  deps.sugerir.mockResolvedValue({ "Pessoa 1": "Ana" });
});

describe("processamento da reunião presencial", () => {
  it("manda uma vez, guarda os rótulos e espera a revisão sem publicar nota", async () => {
    await Promise.all([processarReuniao(base.dono, base.id), processarReuniao(base.dono, base.id)]);
    expect(deps.transcrever).toHaveBeenCalledTimes(1);
    await concluirTranscricao("transcript-test");
    expect(deps.ler()).toMatchObject({
      status: "aguardando_identificacao", participantes: ["Pessoa 1", "Pessoa 2"],
      nomes_sugeridos: { "Pessoa 1": "Ana" },
    });
    expect(deps.resumir).not.toHaveBeenCalled();
    expect(deps.nota).not.toHaveBeenCalled();
    await expect(gerarResumo(base.dono, base.id, { statusFinal: "pronta" })).rejects.toThrow("Revise os falantes");
  });

  it("continua sem sugestão e só fica pronta depois de publicar a nota", async () => {
    deps.sugerir.mockRejectedValue(new Error("Indisponível"));
    await processarReuniao(base.dono, base.id);
    await concluirTranscricao("transcript-test");
    const esperando = deps.ler();
    expect(esperando.nomes_sugeridos).toEqual({});
    await deps.trocar(esperando, {
      status: "resumindo",
      identidades: [{ falante: "Pessoa 1", nome: "Ana", papel: "Sócia", nota: "Pessoas/Ana.md", nota_id: "nota-ana", criar: false }],
    });
    deps.resumir.mockResolvedValue({ titulo: null, secoes: {}, por: "teste", falantes: {} });
    expect(await gerarResumo(base.dono, base.id, { statusFinal: "pronta" })).toMatchObject({ status: "pronta" });
    expect(deps.nota.mock.calls[0]?.[0].status).toBe("resumindo");
    expect(deps.resumir.mock.calls[0]?.[0][0].falante).toBe("Ana");
    expect(deps.resumir.mock.calls[0]?.[3].contexto.identidades[0].papel).toBe("Sócia");
  });
});
