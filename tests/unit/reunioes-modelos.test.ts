import { describe, expect, it } from "vitest";
import { ErroDeUso } from "@/core/erros";
import { escolherModelo, lerModelo, listarModelos, modeloOuPadrao, modeloPorId, separarCabecalho } from "@/reunioes/modelos";
import { MODELOS_EMBUTIDOS } from "@/reunioes/modelos-embutidos";

const modelos = listarModelos();

describe("modelos de resumo", () => {
  it("lê os modelos embutidos (não depende de arquivo em disco)", () => {
    expect(Object.keys(MODELOS_EMBUTIDOS)).toEqual(expect.arrayContaining(["padrao", "vendas", "1a1", "mentoria"]));
    expect(modelos.length).toBeGreaterThanOrEqual(4);
    expect(modelos[0].id).toBe("padrao"); // o padrão é o primeiro da escolha na tela
    for (const m of modelos) {
      expect(m.nome).toBeTruthy();
      expect(m.descricao).toBeTruthy();
      expect(m.instrucoes.length).toBeGreaterThan(20);
      expect(m.secoes.some((s) => s.chave === "resumo"), `${m.id} tem resumo`).toBe(true);
      expect(m.secoes.some((s) => s.tipo === "tarefas"), `${m.id} tem tarefas`).toBe(true);
      expect(new Set(m.secoes.map((s) => s.chave)).size).toBe(m.secoes.length);
    }
  });

  it("separa o cabeçalho YAML das instruções", () => {
    const { dados, corpo } = separarCabecalho("---\nnome: Teste\nprefixos: [a, B]\n---\nInstrução geral.\n");
    expect(dados).toEqual({ nome: "Teste", prefixos: ["a", "B"] });
    expect(corpo).toBe("Instrução geral.\n");
    expect(separarCabecalho("sem cabeçalho")).toEqual({ dados: {}, corpo: "sem cabeçalho" });
  });

  it("lê um modelo: tipo padrão é lista, prefixos em minúsculas", () => {
    const m = lerModelo(
      "obra",
      "---\nnome: Obra\ndescricao: Visita de obra.\nprefixos: [Obra, VISITA]\nsecoes:\n  - chave: resumo\n    titulo: Resumo\n    instrucao: Curto.\n  - chave: pendencias\n    titulo: Pendências\n    tipo: tarefas\n  - chave: clima\n    titulo: Clima\n    tipo: texto\n---\nResuma a visita.\n",
    );
    expect(m).toEqual({
      id: "obra",
      nome: "Obra",
      descricao: "Visita de obra.",
      prefixos: ["obra", "visita"],
      secoes: [
        { chave: "resumo", titulo: "Resumo", tipo: "lista", instrucao: "Curto." },
        { chave: "pendencias", titulo: "Pendências", tipo: "tarefas", instrucao: "" },
        { chave: "clima", titulo: "Clima", tipo: "texto", instrucao: "" },
      ],
      instrucoes: "Resuma a visita.",
    });
  });

  it("recusa modelo malformado com mensagem clara", () => {
    expect(() => lerModelo("x", "---\nnome: X\n---\ntexto")).toThrow(/nenhuma seção/);
    expect(() => lerModelo("x", "---\nsecoes:\n  - chave: a\n---\n")).toThrow(/chave e titulo/);
    expect(() => lerModelo("x", "---\nsecoes:\n  - chave: a\n    titulo: A\n    tipo: tabela\n---\n")).toThrow(/tipo "tabela" inválido/);
  });

  it("escolhe pelo prefixo do nome do arquivo; senão, o padrão", () => {
    expect(escolherModelo("vendas-acme.m4a", modelos).id).toBe("vendas");
    expect(escolherModelo("1on1-joana.m4a", modelos).id).toBe("1a1");
    expect(escolherModelo("Mentoria Zé 2026-11-18.webm", modelos).id).toBe("mentoria");
    expect(escolherModelo("reuniao-x.webm", modelos).id).toBe("padrao");
  });

  it("modelo que não existe: erro para a pessoa, ou o padrão em reunião antiga", () => {
    expect(modeloPorId("vendas").id).toBe("vendas");
    expect(modeloPorId(undefined).id).toBe("padrao");
    expect(() => modeloPorId("nao-existe")).toThrow(ErroDeUso);
    expect(modeloOuPadrao("nao-existe").id).toBe("padrao");
    expect(modeloOuPadrao("1a1").id).toBe("1a1");
  });
});
