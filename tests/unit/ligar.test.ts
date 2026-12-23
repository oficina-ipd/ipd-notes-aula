import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { acrescentarLigacoes, sugerirLigacoes } from "@/organizar/ligar";
import { extrairLinks } from "@/core/referencias";

const catalogo = [
  { caminho: "Projetos/Padaria/Proposta.md", titulo: "Proposta da padaria", pasta: "Projetos/Padaria", tags: [], resumo: "Proposta comercial" },
  { caminho: "Projetos/Padaria/Entrega.md", titulo: "Entrega da padaria", pasta: "Projetos/Padaria", tags: [], resumo: "Escopo entregue" },
  { caminho: "Pessoais/Terapia.md", titulo: "Terapia", pasta: "Pessoais", tags: [], resumo: "Anotações" },
];
const resposta = (input: unknown) => (async () => new Response(JSON.stringify({ content: [{ type: "tool_use", input }] }), { status: 200 })) as unknown as typeof fetch;

describe("ligar com IA", () => {
  beforeEach(() => {
    process.env.ANTHROPIC_API_KEY = "teste";
  });
  afterEach(() => {
    delete process.env.ANTHROPIC_API_KEY;
  });

  it("valida a resposta: sem auto-ligação, sem índice inventado, sem par repetido nos dois sentidos", async () => {
    const s = await sugerirLigacoes(
      catalogo,
      [catalogo[0].caminho, catalogo[1].caminho],
      new Set(),
      resposta({
        notas: [
          { indice: 0, ligar: [{ indice: 1, motivo: "mesmo assunto" }, { indice: 0, motivo: "ela mesma" }, { indice: 9, motivo: "não existe" }] },
          { indice: 1, ligar: [{ indice: 0, motivo: "mesmo cliente" }] },
          { indice: 2, ligar: [{ indice: 0, motivo: "não foi pedida" }] },
        ],
      }),
    );
    expect(s).toEqual([{ de: catalogo[0].caminho, para: catalogo[1].caminho, motivo: "mesmo assunto" }]);
  });

  it("não sugere o que já está ligado", async () => {
    const ja = new Set([[catalogo[0].caminho, catalogo[1].caminho].sort().join("\u0000")]);
    const s = await sugerirLigacoes(catalogo, [catalogo[0].caminho], ja, resposta({ notas: [{ indice: 0, ligar: [{ indice: 1, motivo: "x" }] }] }));
    expect(s).toEqual([]);
  });

  it("acrescenta a seção Ligadas, completa a existente e não repete", () => {
    const a = acrescentarLigacoes("Texto da nota.\n", ["Entrega da padaria", "entrega da padaria"]);
    expect(a).toBe("Texto da nota.\n\n## Ligadas\n\n- [[Entrega da padaria]]\n");
    const b = acrescentarLigacoes(a, ["Terapia", "Entrega da padaria"], ["Entrega da padaria"]);
    expect(b).toBe("Texto da nota.\n\n## Ligadas\n\n- [[Entrega da padaria]]\n- [[Terapia]]\n");
    expect(extrairLinks(b).map((l) => l.alvo)).toEqual(["Entrega da padaria", "Terapia"]);
    // Se "Ligadas" não é a última seção, cria uma nova no fim (não mexe no meio do texto).
    const c = acrescentarLigacoes("## Ligadas\n\n- [[X]]\n\n## Outra\n\ntexto\n", ["Y"]);
    expect(c.endsWith("## Outra\n\ntexto\n\n## Ligadas\n\n- [[Y]]\n")).toBe(true);
    expect(acrescentarLigacoes("", ["Y"])).toBe("## Ligadas\n\n- [[Y]]\n");
  });
});
