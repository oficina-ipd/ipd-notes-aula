import { describe, expect, it } from "vitest";
import { documentoParaMarkdown, idaEVoltaSegura, markdownParaDocumento } from "@/editor/markdown";
import { MODELOS, corpoDoModeloPessoal, ehModelo, tituloPadrao } from "@/core/modelos";
import { tituloSeguro } from "@/core/nomes";

const DIA = new Date(2026, 10, 29, 10, 0);

describe("modelos de nota", () => {
  for (const m of MODELOS) {
    it(`o modelo ${m.nome} abre no editor visual e volta igual`, () => {
      const md = m.corpo(DIA);
      expect(idaEVoltaSegura(md)).toBe(true);
      const volta = documentoParaMarkdown(markdownParaDocumento(md));
      expect(documentoParaMarkdown(markdownParaDocumento(volta))).toBe(volta);
      expect(volta).toContain("## ");
    });
  }

  it("o nome padrão é um título válido", () => {
    for (const m of MODELOS) expect(tituloSeguro(tituloPadrao(m.nome, DIA))).toBe(`${m.nome} 29-11-2026`);
  });

  it("modelo pessoal: sem cabeçalho e com data e título trocados", () => {
    const corpo = "---\ntags: [modelo]\n---\n# {{titulo}}\nDia {{ data }}.";
    expect(corpoDoModeloPessoal(corpo, "Cliente X", DIA)).toBe("# Cliente X\nDia domingo, 29 de novembro de 2026.");
  });

  it("só a pasta Modelos e as de dentro contam", () => {
    expect(ehModelo("Modelos")).toBe(true);
    expect(ehModelo("Modelos/Clientes")).toBe(true);
    expect(ehModelo("Modelos antigos")).toBe(false);
    expect(ehModelo("")).toBe(false);
  });
});

import { itensDoSumario } from "@/ui/sumario-itens";

describe("sumário da nota", () => {
  it("o nível mais alto usado não fica recuado", () => {
    expect(itensDoSumario([{ nivel: 2, texto: "Resumo" }, { nivel: 3, texto: "Detalhe" }, { nivel: 2, texto: "Transcrição" }])).toEqual([
      { texto: "Resumo", recuo: 0 },
      { texto: "Detalhe", recuo: 1 },
      { texto: "Transcrição", recuo: 0 },
    ]);
  });

  it("título vazio continua na lista para o índice bater", () => {
    const itens = itensDoSumario([{ nivel: 1, texto: "  " }, { nivel: 1, texto: "Fim" }]);
    expect(itens.map((i) => i.texto)).toEqual(["Sem título", "Fim"]);
  });

  it("título muito longo é cortado", () => {
    const [item] = itensDoSumario([{ nivel: 2, texto: "a".repeat(200) }]);
    expect(item.texto.length).toBe(90);
  });
});
