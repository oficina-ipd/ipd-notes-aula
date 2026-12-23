import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { classificar, proporPlano } from "@/organizar/ia";

const notas = [
  { caminho: "importadas/Notion/Café.md", titulo: "Café Grão Bom", pasta: "importadas/Notion", tags: ["compras"], resumo: "Contato da Ana" },
  { caminho: "Ideia.md", titulo: "Ideia de produto", pasta: "", tags: [], resumo: "Bolo de pote" },
];
const resposta = (input: unknown) => (async () => new Response(JSON.stringify({ content: [{ type: "tool_use", input }] }), { status: 200 })) as unknown as typeof fetch;

describe("organizador com IA", () => {
  beforeEach(() => {
    process.env.ANTHROPIC_API_KEY = "chave-de-teste";
  });
  afterEach(() => {
    delete process.env.ANTHROPIC_API_KEY;
  });

  it("limpa o plano: sem pastas reservadas, repetidas ou inválidas", async () => {
    const plano = await proporPlano(
      notas,
      ["Projetos"],
      resposta({ pastas: [{ pasta: "Fornecedores", descricao: "Quem vende para a loja" }, { pasta: "fornecedores", descricao: "repetida" }, { pasta: "diario", descricao: "x" }, { pasta: "../fora", descricao: "x" }, { pasta: "Projetos/Loja", descricao: "y" }] }),
    );
    expect(plano.map((p) => p.pasta)).toEqual(["Fornecedores", "Projetos/Loja"]);
  });

  it("só aceita pastas do plano e ignora índice inventado ou tag repetida", async () => {
    const plano = [{ pasta: "Fornecedores", descricao: "" }];
    const s = await classificar(
      notas,
      plano,
      resposta({ notas: [{ indice: 0, pasta: "fornecedores", tags: ["Compras", "#Café", "x y"], motivo: "é um fornecedor" }, { indice: 1, pasta: "Pasta Inventada", tags: [] }, { indice: 9, pasta: "Fornecedores" }] }),
    );
    expect(s).toEqual([{ caminho: "importadas/Notion/Café.md", pasta: "Fornecedores", tags: ["café", "x-y"], motivo: "é um fornecedor" }]);
  });

  it("explica quando falta a chave", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    await expect(proporPlano(notas, [])).rejects.toThrow("ANTHROPIC_API_KEY");
  });
});
