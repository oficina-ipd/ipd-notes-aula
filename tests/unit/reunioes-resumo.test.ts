import { describe, expect, it } from "vitest";
import { modeloPorId } from "@/reunioes/modelos";
import { extrairJson, montarPrompt, normalizarResumo, resumir, transcricaoParaTexto } from "@/reunioes/resumo";
import type { ConfigDoResumo } from "@/reunioes/config";

const vendas = modeloPorId("vendas");
const texto = { ...vendas, secoes: [...vendas.secoes, { chave: "clima", titulo: "Clima", tipo: "texto" as const, instrucao: "" }] };

describe("pedido de resumo para a IA", () => {
  it("monta o prompt com as regras, as seções do modelo e a transcrição com horário", () => {
    const { sistema, usuario } = montarPrompt(vendas, [{ inicio: 9, falante: "Pessoa 2", texto: "Perco pedido." }], { nomeArquivo: "padaria.webm", data: "2026-11-18" });
    expect(sistema).toMatch(/Não invente/);
    expect(sistema.startsWith(vendas.instrucoes)).toBe(true);
    expect(usuario).toMatch(/\[00:00:09\] Pessoa 2: Perco pedido/);
    expect(usuario).toContain("Arquivo: padaria.webm");
    expect(usuario).toContain("Data: 2026-11-18");
    for (const s of vendas.secoes) expect(usuario).toContain(`"${s.chave}"`);
    expect(transcricaoParaTexto([{ inicio: 3723, falante: null, texto: "Fim." }])).toBe("[01:02:03] Fim.");
  });

  it("tira o JSON de resposta com cerca ``` ou texto em volta", () => {
    expect(extrairJson('```json\n{"titulo":"X"}\n```')).toEqual({ titulo: "X" });
    expect(extrairJson('Claro! Aqui está:\n{"titulo":"Y"}\nEspero que ajude.')).toEqual({ titulo: "Y" });
    expect(() => extrairJson("sem json")).toThrow(/JSON/);
    expect(() => extrairJson("{ quebrado")).toThrow(/JSON/);
  });
});

describe("normalização do resumo", () => {
  it("arruma tarefas, prazo sem 'até', nomes sugeridos e seções vazias", () => {
    const bruto = extrairJson(
      '```json\n{"titulo":"X","falantes":{"Pessoa 1":"Marina","Fulano":"x","Pessoa 2":""},"resumo":["a",{"texto":" b ","momento":"1:02"},{"texto":""}],"proximos_passos":[{"tarefa":"enviar","responsavel":"null","prazo":"até sexta-feira","momento":"00:00:45"},"ligar"]}\n```',
    );
    const r = normalizarResumo(bruto, vendas);
    expect(r.titulo).toBe("X");
    expect(r.falantes).toEqual({ "Pessoa 1": "Marina" });
    expect(r.secoes.resumo).toEqual([
      { texto: "a", momento: null },
      { texto: "b", momento: "1:02" },
    ]);
    expect(r.secoes.proximos_passos).toEqual([
      { tarefa: "enviar", responsavel: null, prazo: "sexta-feira", momento: "00:00:45", feita: false },
      { tarefa: "ligar", responsavel: null, prazo: null, momento: null, feita: false },
    ]);
    expect(r.secoes.objecoes).toEqual([]);
    expect(Object.keys(r.secoes)).toEqual(vendas.secoes.map((s) => s.chave)); // só as seções do modelo, na ordem dele
  });

  it("aceita o formato { titulo, secoes: {...} } e item solto fora de lista", () => {
    const r = normalizarResumo({ titulo: "Y", secoes: { resumo: ["b"], dor: { texto: "perde pedido", momento: "99" } } }, vendas);
    expect(r.titulo).toBe("Y");
    expect(r.secoes.resumo).toEqual([{ texto: "b", momento: null }]);
    expect(r.secoes.dor).toEqual([{ texto: "perde pedido", momento: null }]); // horário fora do formato é descartado
  });

  it("seção de texto vira texto; lixo vira resumo vazio, sem quebrar", () => {
    expect(normalizarResumo({ clima: "  Bom.  " }, texto).secoes.clima).toBe("Bom.");
    expect(normalizarResumo({ clima: ["Bom.", "Animado."] }, texto).secoes.clima).toBe("Bom. Animado.");
    for (const lixo of [null, undefined, "texto", 42, []]) {
      const r = normalizarResumo(lixo, texto);
      expect(r.titulo).toBeNull();
      expect(r.falantes).toEqual({});
      expect(r.secoes.resumo).toEqual([]);
      expect(r.secoes.clima).toBe("");
    }
    expect(normalizarResumo({ titulo: "null" }, vendas).titulo).toBeNull();
  });
});

describe("resumir sem chamar a IA", () => {
  const cfg = (provedor: string): ConfigDoResumo => ({ provedor, modelo: "", anthropicChave: "", openaiUrl: "", openaiChave: "" });
  const falas = [{ inicio: 0, fim: 1, falante: null, texto: "Oi." }];

  it("sem IA configurada ou sem fala, devolve null (a nota sai só com a transcrição)", async () => {
    expect(await resumir(falas, vendas, cfg("nenhum"))).toBeNull();
    expect(await resumir([], vendas, cfg("anthropic"))).toBeNull();
  });

  it("falta de chave e provedor inválido dão erro antes de qualquer pedido à rede", async () => {
    await expect(resumir(falas, vendas, cfg("anthropic"))).rejects.toThrow(/ANTHROPIC_API_KEY/);
    await expect(resumir(falas, vendas, cfg("openai"))).rejects.toThrow(/RESUMO_MODELO/);
    await expect(resumir(falas, vendas, cfg("outro"))).rejects.toThrow(/RESUMO_PROVEDOR inválido/);
  });
});
