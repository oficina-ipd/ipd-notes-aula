import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import { consertarNome, emLotes, limparTitulo, prepararImportacao } from "@/core/importacao";
import { tituloSeguro } from "@/core/nomes";

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (d: Uint8Array) => new TextDecoder().decode(d);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const ID1 = "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d";
const ID2 = "ffeeddccbbaa99887766554433221100";

describe("preparar importação", () => {
  it("Notion: abre o zip, tira os códigos dos nomes e transforma links em [[...]]", () => {
    const zip = zipSync({
      [`Projetos ${ID1}.md`]: enc(`# Projetos\n\n[Plano da loja](Projetos%20${ID1}/Plano%20da%20loja%20${ID2}.md)\n[Base](Projetos%20${ID1}/Tarefas%20${ID2}.csv)\n`),
      [`Projetos ${ID1}/Plano da loja ${ID2}.md`]: enc(`# Plano da loja\n\n![foto](Plano%20da%20loja%20${ID2}/vitrine%20nova.png)\nVer [o índice](../Projetos%20${ID1}.md) e [site](https://exemplo.com).\n`),
      [`Projetos ${ID1}/Plano da loja ${ID2}/vitrine nova.png`]: PNG,
      [`Projetos ${ID1}/Tarefas ${ID2}.csv`]: enc("a,b"),
      "__MACOSX/lixo": enc("x"),
    });
    const r = prepararImportacao([{ caminho: "Export-0f1e2d3c-aaaa.zip", dados: zip }]);
    expect(r.origem).toBe("notion");
    expect(r.arquivos.map((a) => a.caminho).sort()).toEqual(["Notion/Projetos.md", "Notion/Projetos/Plano da loja.md", "Notion/Projetos/Plano da loja/vitrine nova.png"]);
    expect(r.ignorados).toEqual({ csv: 1 });
    const indice = dec(r.arquivos.find((a) => a.caminho === "Notion/Projetos.md")!.dados);
    expect(indice).toContain("[[Plano da loja]]");
    expect(indice).toContain("\nBase\n");
    const plano = dec(r.arquivos.find((a) => a.caminho.endsWith("Plano da loja.md"))!.dados);
    expect(plano).toContain("![foto](Plano%20da%20loja/vitrine%20nova.png)");
    expect(plano).toContain("[[Projetos|o índice]]");
    expect(plano).toContain("[site](https://exemplo.com)");
  });

  it("Notion novo: pasta só com código some e código curto de visão sai do nome", () => {
    const r = prepararImportacao([
      { caminho: `Export-22a36816-d8d4/Meu espaço/391c3fd9c7ac812085b00042718ea4d8/Início ${ID1}.md`, dados: enc("[OKRs](In%C3%ADcio/OKRs%20" + ID2 + ".md)") },
      { caminho: `Export-22a36816-d8d4/Meu espaço/391c3fd9c7ac812085b00042718ea4d8/Início/OKRs ${ID2}.md`, dados: enc("metas") },
      { caminho: `Export-22a36816-d8d4/Meu espaço/391c3fd9c7ac812085b00042718ea4d8/Início/OKRs a90c-ea1c/Estabilidade ${ID1}.md`, dados: enc("x") },
    ]);
    expect(r.arquivos.map((a) => a.caminho).sort()).toEqual(["Notion/Meu espaço/Início.md", "Notion/Meu espaço/Início/OKRs.md", "Notion/Meu espaço/Início/OKRs/Estabilidade.md"]);
    expect(dec(r.arquivos.find((a) => a.caminho.endsWith("Início.md"))!.dados)).toBe("[[OKRs]]");
  });

  it("Notion: cada linha da base vira nota, com as colunas no topo e um índice", () => {
    const r = prepararImportacao([
      { caminho: `Clientes ${ID1}.csv`, dados: enc('Nome,Status\nLoja,"Aberta\nhoje"\nAna,Fechada\n') },
      { caminho: `Clientes ${ID1}/Loja ${ID2}.md`, dados: enc("texto da página") },
    ]);
    const loja = dec(r.arquivos.find((a) => a.caminho.endsWith("/Loja.md"))!.dados);
    expect(loja.startsWith("**Status:** Aberta")).toBe(true);
    expect(loja).toContain("texto da página");
    const ana = dec(r.arquivos.find((a) => a.caminho.endsWith("/Ana.md"))!.dados);
    expect(ana).toContain("**Status:** Fechada");
    const indice = dec(r.arquivos.find((a) => a.caminho.endsWith("/Clientes.md"))!.dados);
    expect(indice).toContain("[[Loja]]");
    expect(indice).toContain("[[Ana]]");
    expect(indice).toContain("Aberta hoje");
    expect(r.ignorados.csv).toBeUndefined();
  });

  it("Notion: link para página que não veio vira só texto", () => {
    const r = prepararImportacao([{ caminho: `Export-22a36816-d8d4/Raiz ${ID1}.md`, dados: enc(`Ver [Gastos](Gastos%20${ID2}.md) e [base](Base%20${ID2}.csv).`) }]);
    expect(dec(r.arquivos[0].dados)).toBe("Ver Gastos e base.");
  });

  it("Craft/TextBundle: vira nota com os anexos ao lado", () => {
    const r = prepararImportacao([
      { caminho: "Meu espaço/Reunião.textbundle/text.md", dados: enc("# Reunião\n\n![](assets/quadro.png)\n") },
      { caminho: "Meu espaço/Reunião.textbundle/assets/quadro.png", dados: PNG },
      { caminho: "Meu espaço/Reunião.textbundle/info.json", dados: enc("{}") },
    ]);
    expect(r.origem).toBe("craft");
    expect(r.arquivos.map((a) => a.caminho).sort()).toEqual(["Meu espaço/Reunião.assets/quadro.png", "Meu espaço/Reunião.md"]);
    expect(dec(r.arquivos.find((a) => a.caminho.endsWith(".md"))!.dados)).toContain("![](Reuni%C3%A3o.assets/quadro.png)");
  });

  it("pasta comum: mantém a estrutura, aceita .markdown e dá uma pasta-raiz a arquivos soltos", () => {
    const r = prepararImportacao([
      { caminho: "Ideias.markdown", dados: enc("Ver [Plano](Plano.md)") },
      { caminho: "Plano.md", dados: enc("x") },
      { caminho: ".obsidian/app.json", dados: enc("{}") },
    ]);
    expect(r.arquivos.map((a) => a.caminho).sort()).toEqual(["Importação/Ideias.md", "Importação/Plano.md"]);
    expect(dec(r.arquivos[0].dados)).toBe("Ver [[Plano]]");
  });

  it("Craft em Markdown: pastas .assets e nomes de imagem com parênteses", () => {
    const r = prepararImportacao([
      { caminho: "Meu Espaço/Acesso.md", dados: enc("![Image.png](Acesso.assets/Image%20(2).png)") },
      { caminho: "Meu Espaço/Acesso.assets/Image (2).png", dados: PNG },
    ]);
    expect(r.origem).toBe("craft");
    expect(dec(r.arquivos.find((a) => a.caminho.endsWith(".md"))!.dados)).toBe("![Image.png](Acesso.assets/Image%20(2).png)");
    expect(r.imagens).toBe(1);
  });

  it("zip do Finder: conserta nomes com acento, ignora __MACOSX e não duplica a pasta", () => {
    // O Finder grava o nome em UTF-8 sem marcar; a biblioteca de zip devolve os bytes como latin1.
    const embaralhar = (t: string) => String.fromCharCode(...new TextEncoder().encode(t));
    const zip = zipSync({
      [embaralhar("Meu Espaço/Não Ordenado/Reunião.md")]: enc("oi"),
      [embaralhar("__MACOSX/Meu Espaço/._Não Ordenado")]: enc("x"),
      [embaralhar("Meu Espaço/.DS_Store")]: enc("x"),
    });
    const r = prepararImportacao([{ caminho: "Meu Espaço.zip", dados: zip }]);
    expect(r.arquivos.map((a) => a.caminho)).toEqual(["Meu Espaço/Não Ordenado/Reunião.md"]);
    expect(r.ignorados).toEqual({});
  });

  it("não mexe em nome que já está certo", () => {
    expect(consertarNome("Reunião com Ana.md")).toBe("Reunião com Ana.md");
    expect(consertarNome("plano.md")).toBe("plano.md");
    expect(consertarNome("æ—¥è¨˜.md")).toBe("æ—¥è¨˜.md"); // tem caractere fora de 1 byte: não é o caso do Finder
  });

  it("zip que não abre avisa em vez de sumir", () => {
    expect(() => prepararImportacao([{ caminho: "quebrado.zip", dados: enc("isto não é um zip") }])).toThrow("Não consegui abrir “quebrado.zip”");
  });

  it("limpa títulos igual ao servidor", () => {
    for (const t of ["Reunião: fornecedor / café?", "  [[Projeto]] #1  ", "...oculto.", "a|b*c"]) {
      expect(limparTitulo(t)).toBe(tituloSeguro(t));
    }
  });

  it("divide em lotes pequenos, notas primeiro, e separa o que é grande demais", () => {
    const arquivos = [
      { caminho: "R/a.png", dados: new Uint8Array(600) },
      { caminho: "R/1.md", dados: new Uint8Array(500) },
      { caminho: "R/2.md", dados: new Uint8Array(500) },
      { caminho: "R/enorme.png", dados: new Uint8Array(5000) },
    ];
    const { lotes, grandes } = emLotes(arquivos, 1500);
    expect(grandes).toEqual(["R/enorme.png"]);
    expect(lotes.map((l) => l.map((a) => a.caminho))).toEqual([["R/1.md"], ["R/2.md"], ["R/a.png"]]);
  });
});
