import { describe, expect, it } from "vitest";
import { separar, juntar } from "@/core/frontmatter";
import {
  extrairLinks,
  extrairTags,
  reescreverLinks,
  reescreverCaminhosRelativos,
  resumo,
  trechoDaMencao,
} from "@/core/referencias";
import { consultaDeBusca, partesDoTrecho } from "@/core/busca";
import { nomeDeAnexo, pastaSegura, resolverDentro, tituloSeguro, ehDataValida } from "@/core/nomes";

describe("nomes seguros", () => {
  it("limpa caracteres que quebram arquivos e links", () => {
    expect(tituloSeguro("  Reunião: fornecedor / café?  ")).toBe("Reunião fornecedor café");
    expect(tituloSeguro("[[Projeto]] #1")).toBe("Projeto 1");
    expect(tituloSeguro("...oculto")).toBe("oculto");
    expect(tituloSeguro("CON")).toBe("CON (nota)");
  });

  it("recusa título vazio ou longo demais", () => {
    expect(() => tituloSeguro("   ")).toThrow("Dê um nome");
    expect(() => tituloSeguro("///")).toThrow("Dê um nome");
    expect(() => tituloSeguro("a".repeat(121))).toThrow("120");
    expect(() => tituloSeguro(42)).toThrow();
  });

  it("aceita pastas aninhadas e barra tentativa de sair da pasta", () => {
    expect(pastaSegura("Projetos//Loja/ ")).toBe("Projetos/Loja");
    expect(pastaSegura("")).toBe("");
    expect(() => pastaSegura("../fora")).toThrow();
    expect(() => resolverDentro("/tmp/cofre", "../segredo.md")).toThrow();
    expect(() => resolverDentro("/tmp/cofre", "/etc/passwd")).toThrow();
    expect(() => resolverDentro("/tmp/cofre", ".ipd-notes/lixeira/x.md")).toThrow();
    expect(resolverDentro("/tmp/cofre", "a/b.md")).toBe("/tmp/cofre/a/b.md");
  });

  it("gera nome de anexo seguro e recusa o que não é imagem", () => {
    expect(nomeDeAnexo("Foto da loja!!.JPEG")).toBe("Foto da loja!!.jpg");
    expect(nomeDeAnexo("a/b\\c.png")).toBe("c.png");
    expect(() => nomeDeAnexo("script.svg")).toThrow("imagens");
    expect(() => nomeDeAnexo("virus.exe")).toThrow();
  });

  it("valida datas do diário", () => {
    expect(ehDataValida("2026-11-18")).toBe(true);
    expect(ehDataValida("2026-02-30")).toBe(false);
    expect(ehDataValida("18/11/2026")).toBe(false);
  });
});

describe("cabeçalho YAML", () => {
  it("lê tags e fixada e preserva outras chaves", () => {
    const texto = "---\ntitulo_antigo: x # comentário\ntags: [Loja, '#Ideias']\nfixada: true\n---\nCorpo\n";
    const s = separar(texto);
    expect(s.tags).toEqual(["loja", "ideias"]);
    expect(s.fixada).toBe(true);
    expect(s.corpo).toBe("Corpo\n");
    const novo = juntar(s, s.corpo, { fixada: false, tags: ["loja"] });
    expect(novo).toContain("titulo_antigo: x # comentário");
    expect(novo).toContain("tags: [ loja ]");
    expect(novo).not.toContain("fixada");
  });

  it("nota sem cabeçalho continua sem cabeçalho", () => {
    const s = separar("# Oi\n");
    expect(s.bruto).toBeNull();
    expect(juntar(s, "# Oi\n")).toBe("# Oi\n");
    expect(juntar(s, "x", { fixada: true })).toBe("---\nfixada: true\n---\nx");
  });

  it("remove o cabeçalho quando fica vazio", () => {
    const s = separar("---\nfixada: true\n---\nTexto");
    expect(juntar(s, s.corpo, { fixada: false })).toBe("Texto");
  });

  it("não mexe em YAML quebrado", () => {
    const texto = "---\ntags: [aberto\n---\nCorpo";
    const s = separar(texto);
    expect(s.invalido).toBe(true);
    expect(juntar(s, s.corpo, { fixada: true })).toBe(texto);
  });
});

describe("links e tags", () => {
  const md = [
    "Falei com [[Fornecedor Café]] e [[Loja Centro|a loja]] sobre [[Metas 2027#Vendas]].",
    "Ver também [arquivo](../Pasta/Plano%20de%20Vendas.md) e [site](https://exemplo.com/a.md).",
    "",
    "`[[Não é link]]` #ideia #loja/estoque e #2026 não é tag. ![foto](../anexos/x.png)",
    "",
    "```",
    "[[Dentro do código]] #nao",
    "```",
    "# Título não é tag",
  ].join("\n");

  it("extrai links fora de código", () => {
    expect(extrairLinks(md).map((l) => l.alvo)).toEqual(["Fornecedor Café", "Loja Centro", "Metas 2027", "Plano de Vendas"]);
    expect(extrairLinks(md)[1].apelido).toBe("a loja");
    expect(extrairLinks(md)[2].secao).toBe("Vendas");
  });

  it("não confunde código de cor com tag", () => {
    const texto = "Paleta: #0b3d4a #2E8B57 #6b6b6b #fff #FFFFFF #fafafa #c69c6d80, tags: #miami #facada #abc1 #a1";
    expect(extrairTags(texto).sort()).toEqual(["a1", "abc1", "facada", "miami"]);
  });

  it("extrai tags fora de código e de títulos", () => {
    expect(extrairTags(md).sort()).toEqual(["ideia", "loja/estoque"]);
  });

  it("reescreve links ao renomear, mantendo seção, apelido e código", () => {
    const texto = "[[Loja Centro]], [[loja centro|apelido]], [[Loja Centro#Caixa]], `[[Loja Centro]]`, [x](Loja%20Centro.md#topo)";
    const r = reescreverLinks(texto, "Loja Centro", "Loja Matriz");
    expect(r.trocas).toBe(4);
    expect(r.texto).toBe(
      "[[Loja Matriz]], [[Loja Matriz|apelido]], [[Loja Matriz#Caixa]], `[[Loja Centro]]`, [x](Loja%20Matriz.md#topo)",
    );
  });

  it("recalcula caminhos de imagem ao mover de pasta", () => {
    const corpo = "![a](anexos/a.png) ![b](../anexos/b.png) [nota](Outra.md) ![c](https://x.com/c.png)";
    expect(reescreverCaminhosRelativos(corpo, "", "Projetos/Loja")).toBe(
      "![a](../../anexos/a.png) ![b](../anexos/b.png) [nota](Outra.md) ![c](https://x.com/c.png)",
    );
    expect(reescreverCaminhosRelativos("![b](../anexos/b.png)", "Projetos", "")).toBe("![b](anexos/b.png)");
    expect(reescreverCaminhosRelativos("![b](N.assets/Image%20(2).png)", "", "P")).toBe("![b](../N.assets/Image%20(2).png)");
  });

  it("gera resumo e trecho de menção legíveis", () => {
    expect(resumo("\n# Título\n\n- [ ] Ligar para [[Ana|a Ana]] **hoje**")).toBe("Título");
    expect(resumo("- [ ] Ligar para [[Ana|a Ana]] **hoje**")).toBe("Ligar para a Ana hoje");
    expect(trechoDaMencao("Linha 1\n- Falar com [[Ana]] amanhã\n", "ana")).toBe("Falar com [[Ana]] amanhã");
  });
});

describe("busca", () => {
  it("monta consulta segura com prefixo", () => {
    expect(consultaDeBusca("reuniao forn")).toBe('"reuniao"* "forn"*');
    expect(consultaDeBusca('a" OR b*')).toBe('"a"* "OR"* "b"*');
    expect(consultaDeBusca("  -- ")).toBeNull();
  });

  it("divide trecho com destaque", () => {
    expect(partesDoTrecho("a \u0001b\u0002 c")).toEqual([
      { texto: "a ", destaque: false },
      { texto: "b", destaque: true },
      { texto: " c", destaque: false },
    ]);
  });
});

describe("busca online", () => {
  it("monta consulta do Postgres sem acento e sem operadores", async () => {
    const { consultaTsquery } = await import("@/core/busca");
    expect(consultaTsquery("Reunião & forn|")).toBe("reuniao:* & forn:*");
    expect(consultaTsquery("!!")).toBeNull();
  });

  it("marca o trecho encontrado ignorando acento", async () => {
    const { trechoComDestaque } = await import("@/core/busca");
    expect(trechoComDestaque("Pedir orçamento ao fornecedor amanhã", "orcamento")).toBe("Pedir \u0001orçamento\u0002 ao fornecedor amanhã");
  });
});

describe("endereço dos arquivos no Storage", () => {
  it("troca acentos e sinais por =XX e mantém o que é seguro", async () => {
    const { chaveNoStorage } = await import("@/online/armazem-supabase");
    expect(chaveNoStorage("u1", "anexos/foto (2).png")).toBe("u1/anexos/foto (2).png");
    expect(chaveNoStorage("u1", "importadas/Não Ordenado/Captura às 10:00.png")).toBe("u1/importadas/N=C3=A3o Ordenado/Captura =C3=A0s 10=3A00.png");
    expect(chaveNoStorage("u1", "a=b.png")).toBe("u1/a=3Db.png");
  });
});

describe("resumo da nota", () => {
  it("não repete o título, mesmo com pontuação diferente ou (2) no nome", async () => {
    const { derivar } = await import("@/core/derivar");
    expect(derivar("Certili (2).md", "# Certili\n\nPlataforma de certificados.\n").resumo).toBe("Plataforma de certificados.");
    expect(derivar("Êxodo de NY para Miami Impactos.md", "# Êxodo de NY para Miami: Impactos\n\nResumo do estudo.\n").resumo).toBe("Resumo do estudo.");
    expect(derivar("Ideia.md", "Ideia\n\nBolo de pote.\n").resumo).toBe("Bolo de pote.");
    expect(derivar("Plano.md", "Começar pelas encomendas.\n").resumo).toBe("Começar pelas encomendas.");
  });
});

describe("links quebrados do Notion", () => {
  it("não viram ligação nem nota a criar", () => {
    const md = "[Expenses](Expenses%20eb34434fde1641a394bcc01aa8a0b1c2.md) e [Plano](Plano.md)";
    expect(extrairLinks(md).map((l) => l.alvo)).toEqual(["Plano"]);
  });
});
