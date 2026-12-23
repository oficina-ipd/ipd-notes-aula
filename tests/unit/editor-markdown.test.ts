import { describe, expect, it } from "vitest";
import { documentoParaMarkdown, idaEVoltaSegura, markdownParaDocumento } from "@/editor/markdown";

const idaEVolta = (md: string) => documentoParaMarkdown(markdownParaDocumento(md));

describe("Markdown ⇄ editor visual", () => {
  it("mantém um documento completo igual", () => {
    const md = `# Plano da loja

Parágrafo com **negrito**, *itálico*, \`código\`, ~~riscado~~ e [site](https://exemplo.com).

Falar com [[Fornecedor Café]], ver [[Metas#Vendas]] e [[Loja Centro|a loja]]. #ideia

- item um
- item dois
  - sub item

1. primeiro
2. segundo

- [ ] tarefa aberta
- [x] tarefa feita

> citação

\`\`\`ts
const total = 1;
\`\`\`

| Produto | Preço |
| --- | --- |
| Café | 12 |

![vitrine](../anexos/vitrine%20nova.png)

---

Fim.
`;
    expect(idaEVolta(md)).toBe(md);
    expect(idaEVoltaSegura(md)).toBe(true);
  });

  it("transforma [[links]] em nós do editor", () => {
    const doc = markdownParaDocumento("Ver [[Ana|a Ana]] hoje");
    const paragrafo = doc.content?.[0];
    const link = paragrafo?.content?.find((n) => n.type === "wikiLink");
    expect(link?.attrs).toMatchObject({ alvo: "Ana", apelido: "a Ana", secao: null });
  });

  it("é estável: salvar duas vezes dá o mesmo arquivo", () => {
    const md = "* a\n* b\n\n| a|b |\n|-|-|\n|1|2|\n";
    const uma = idaEVolta(md);
    expect(idaEVolta(uma)).toBe(uma);
  });

  it("nota vazia continua vazia", () => {
    expect(idaEVolta("")).toBe("");
  });

  it("manda para o modo texto o que o editor visual não entende", () => {
    expect(idaEVoltaSegura("Texto com <details>html</details>")).toBe(false);
    expect(idaEVoltaSegura("Nota[^1]\n\n[^1]: rodapé")).toBe(false);
  });

  describe("campo seguro", () => {
    const cifra = "v1:c2FsLWRlLXRlc3RlLTE2Yg:aXYtZGUtMTJieXRl:Y2lmcmEtZmFsc2EtcGFyYS10ZXN0ZS1kZS1mb3JtYXRv";
    const outra = "v1:b3V0cm8tc2FsLWRlLTE2Yg:b3V0cm8taXYtMTJi:b3V0cmEtY2lmcmEtZmFsc2EtcGFyYS10ZXN0ZQ";

    it("vira um nó do editor com rótulo e cifra, e volta igual", () => {
      const md = `# Acessos

Banco da loja:

\`\`\`ipd-seguro
rotulo: Senha do banco
${cifra}
\`\`\`

Sem rótulo:

\`\`\`ipd-seguro
${outra}
\`\`\`

Fim.
`;
      const doc = markdownParaDocumento(md);
      const campos = doc.content?.filter((n) => n.type === "campoSeguro") ?? [];
      expect(campos.map((c) => c.attrs)).toEqual([
        { rotulo: "Senha do banco", cifra },
        { rotulo: null, cifra: outra },
      ]);
      expect(idaEVolta(md)).toBe(md);
      expect(idaEVoltaSegura(md)).toBe(true);
    });

    it("dentro de lista e no fim da nota também volta igual", () => {
      // Igual aos blocos de código: dentro de lista o editor grava sem linha em branco antes.
      const md = `- Wi-Fi do escritório
  \`\`\`ipd-seguro
  rotulo: Wi-Fi
  ${cifra}
  \`\`\`
- outro item

\`\`\`ipd-seguro
rotulo: Token da API
${outra}
\`\`\`
`;
      expect(idaEVolta(md)).toBe(md);
      expect(idaEVoltaSegura(md)).toBe(true);
    });

    it("bloco ipd-seguro fora do formato continua bloco de código, intacto", () => {
      const md = "\`\`\`ipd-seguro\nisto não é uma cifra\n\`\`\`\n";
      expect(markdownParaDocumento(md).content?.[0]?.type).toBe("codeBlock");
      expect(idaEVolta(md)).toBe(md);
    });

    it("o documento do editor nunca guarda valor aberto, só rótulo e cifra", () => {
      const doc = markdownParaDocumento(`\`\`\`ipd-seguro\nrotulo: PIN\n${cifra}\n\`\`\`\n`);
      expect(Object.keys(doc.content?.[0]?.attrs ?? {}).sort()).toEqual(["cifra", "rotulo"]);
    });
  });
});
