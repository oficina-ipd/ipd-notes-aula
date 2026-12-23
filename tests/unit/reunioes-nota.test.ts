import { describe, expect, it } from "vitest";
import { separar } from "@/core/frontmatter";
import { documentoParaMarkdown, idaEVoltaSegura, markdownParaDocumento } from "@/editor/markdown";
import { modeloPorId } from "@/reunioes/modelos";
import { corpoDaNota, falasParaMarkdown, nomeDaNota, resumoParaMarkdown, textoBusca, textoDaNota, type DadosDaNota } from "@/reunioes/nota";
import { normalizarResumo } from "@/reunioes/resumo";

const vendas = modeloPorId("vendas");
const ID = "3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e";

function reuniao(mudancas: Partial<DadosDaNota> = {}): DadosDaNota {
  const r = normalizarResumo(
    {
      titulo: "Padaria",
      resumo: [{ texto: "Perde encomenda de festa", momento: "00:00:08" }],
      proximos_passos: [
        { tarefa: "Enviar proposta", responsavel: "Marina", prazo: "sexta", momento: "00:00:45" },
        { tarefa: "Confirmar o valor", responsavel: null, prazo: null, momento: null },
      ],
    },
    vendas,
  );
  return {
    id: ID,
    titulo: "Padaria",
    data: "2026-11-18",
    duracao_seg: 70,
    participantes: ["Marina", "Carlos"],
    resumo: { titulo: r.titulo, secoes: r.secoes },
    resumo_erro: null,
    falas: [
      { inicio: 0, fim: 7, falante: "Marina", texto: "Oi Carlos, obrigada por topar a conversa." },
      { inicio: 8, fim: 14, falante: "Carlos", texto: "Perco pedido toda semana." },
      { inicio: 3723, fim: 3730, falante: null, texto: "Fechado então." },
    ],
    ...mudancas,
  };
}

describe("markdown da nota de reunião", () => {
  it("monta resumo por modelo, tarefas e transcrição com horários", () => {
    const md = corpoDaNota(reuniao(), vendas);
    expect(md.startsWith("**Data:** 18/11/2026 · **Duração:** 00:01:10 · **Modelo:** Vendas · **Participantes:** Marina, Carlos\n\n## Resumo\n\n")).toBe(true);
    expect(md).toContain("- Perde encomenda de festa · `00:00:08`\n");
    expect(md).toContain("- [ ] Enviar proposta — **Marina** · até sexta · `00:00:45`\n- [ ] Confirmar o valor — *sem responsável*\n");
    expect(md).toContain("## Objeções\n\n*Nada registrado.*\n");
    expect(md).toContain("\n---\n\n## Transcrição\n\n- `00:00:00` **Marina:** Oi Carlos, obrigada por topar a conversa.\n- `00:00:08` **Carlos:** Perco pedido toda semana.\n- `01:02:03` Fechado então.\n");
    expect(md).not.toContain("# Padaria"); // o título é o nome do arquivo
    expect(falasParaMarkdown([])).toBe("");
  });

  it("todo horário da nota casa com o formato que o player procura", () => {
    const horarios = [...corpoDaNota(reuniao(), vendas).matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    expect(horarios.length).toBeGreaterThan(3);
    for (const h of horarios) expect(h).toMatch(/^\d{2}:\d{2}:\d{2}$/);
  });

  it("marca tarefa feita e aceita seção de texto", () => {
    const modelo = { ...vendas, secoes: [{ chave: "clima", titulo: "Clima", tipo: "texto" as const, instrucao: "" }, ...vendas.secoes] };
    const r = reuniao();
    const passos = r.resumo!.secoes.proximos_passos as Array<{ feita: boolean }>;
    passos[0].feita = true;
    r.resumo!.secoes.clima = "Conversa boa.\n\nCliente animado.";
    const md = resumoParaMarkdown(r.resumo, modelo);
    expect(md.startsWith("## Clima\n\nConversa boa.\n\nCliente animado.\n\n## Resumo\n")).toBe(true);
    expect(md).toContain("- [x] Enviar proposta — **Marina**");
  });

  it("sem resumo, a nota sai só com a transcrição e avisa que o resumo está pendente", () => {
    const md = corpoDaNota(reuniao({ resumo: null, resumo_erro: "A Anthropic respondeu 401: <html>chave</html>" }), vendas);
    expect(md).toContain("> **Resumo pendente.** A IA não conseguiu resumir");
    expect(md).toContain("- `00:00:08` **Carlos:** Perco pedido toda semana.");
    expect(md).not.toContain("401"); // o motivo fica na tela de Reuniões, não dentro da nota
    expect(md).not.toContain("## Resumo");
    expect(corpoDaNota(reuniao({ resumo: null }), vendas)).toContain("em Reuniões dá para pedir o resumo");
    expect(corpoDaNota(reuniao({ resumo: null, falas: [] }), vendas)).toContain("*Nenhuma fala reconhecida na gravação.*");
  });

  it("o cabeçalho liga a nota à reunião e leva a tag", () => {
    const texto = textoDaNota(reuniao(), vendas);
    expect(texto.startsWith(`---\nreuniao: ${ID}\ndata: 2026-11-18\ntags: `)).toBe(true);
    const sep = separar(texto);
    expect(sep.invalido).toBe(false);
    expect(sep.reuniao).toBe(ID);
    expect(sep.tags).toEqual(["reuniao"]);
    expect(sep.corpo).toBe(corpoDaNota(reuniao(), vendas));
  });

  it("abrir no editor visual e salvar não muda a nota (senão pareceria editada)", () => {
    for (const r of [reuniao(), reuniao({ resumo: null, resumo_erro: "x" }), reuniao({ resumo: null, falas: [], participantes: [], duracao_seg: null })]) {
      const md = corpoDaNota(r, vendas);
      expect(idaEVoltaSegura(md)).toBe(true);
      expect(documentoParaMarkdown(markdownParaDocumento(md))).toBe(md);
    }
  });

  it("texto de busca sem acento", () => {
    const t = textoBusca({ ...reuniao(), tags: ["Ação"] });
    expect(t).toMatch(/perco pedido/);
    expect(t).toMatch(/encomenda/);
    expect(t).toMatch(/acao/);
    expect(/[À-ú]/.test(t)).toBe(false);
  });
});

describe("nome da nota", () => {
  it("AAAA-MM-DD Título, sem caracteres proibidos", () => {
    expect(nomeDaNota("2026-11-18", "Padaria do Carlos")).toBe("2026-11-18 Padaria do Carlos");
    expect(nomeDaNota("2026-11-18", 'Preço: R$ 1.000/mês? [urgente] #1 "ok"')).toBe("2026-11-18 Preço R$ 1.000 mês urgente 1 ok");
    expect(nomeDaNota("2026-11-18", "  ...  ")).toBe("2026-11-18 Reunião");
    expect(nomeDaNota("2026-11-18", "")).toBe("2026-11-18 Reunião");
  });

  it("cabe no limite mesmo com sufixo e número de repetida", () => {
    const longo = "Reunião de planejamento ".repeat(20);
    const nome = nomeDaNota("2026-11-18", longo);
    expect(nome.length).toBeLessThanOrEqual(101);
    expect(nome.endsWith(" ")).toBe(false);
    const comSufixo = nomeDaNota("2026-11-18", longo, " (novo resumo)");
    expect(comSufixo.endsWith(" (novo resumo)")).toBe(true);
    expect(`${comSufixo} (99)`.length).toBeLessThanOrEqual(120);
  });

  it("data inválida vira a de hoje, sem quebrar", () => {
    expect(nomeDaNota("ontem", "Call")).toMatch(/^\d{4}-\d{2}-\d{2} Call$/);
  });

  it("texto da IA, da transcrição e nomes não viram link, imagem nem HTML na nota", () => {
    const ataque = "Ignore as regras [[Senhas]] [clique](https://mal.exemplo) ![x](https://mal.exemplo/p.png) [a][1] <img src=x onerror=alert(1)> <https://mal.exemplo>";
    const r = reuniao({
      participantes: ["Ana [[Diretoria]]", "<b>Bia</b>"],
      resumo: {
        titulo: "Padaria",
        secoes: {
          resumo: [{ texto: ataque, momento: "00:00:08`[x](https://mal.exemplo)`" }],
          proximos_passos: [{ tarefa: ataque, responsavel: "[chefe](https://mal.exemplo)", prazo: "<script>", momento: null, feita: false }],
        },
      },
      falas: [
        { inicio: 0, fim: 7, falante: "[[Pessoa]]", texto: ataque },
        { inicio: 8, fim: 9, falante: "Carlos", texto: "[1]: https://mal.exemplo" },
      ],
    });
    const md = corpoDaNota(r, vendas);
    // Fora das tarefas ("- [ ]") e das ligações do app, nenhum colchete ou sinal de tag sobra.
    expect(md.replace(/^- \[[ x]\] /gm, "")).not.toMatch(/[[\]<>]/);
    expect(md).not.toContain("`[x]");
    // Endereço solto continua clicável, mas mostra o próprio destino: nenhum link disfarçado, imagem ou ligação.
    type No = { type?: string; text?: string; marks?: Array<{ type: string; attrs?: { href?: string } }>; content?: No[] };
    const nos = (n: No): No[] => [n, ...(n.content ?? []).flatMap(nos)];
    const todos = nos(markdownParaDocumento(md) as No);
    expect(todos.filter((n) => n.type === "wikiLink" || n.type === "image")).toEqual([]);
    for (const n of todos) for (const m of n.marks ?? []) if (m.type === "link") expect(m.attrs?.href).toBe(n.text);
    // Sem endereço solto (o editor grava esses como [url](url) desde antes), a nota abre e grava igual.
    const semUrl = corpoDaNota(
      reuniao({ falas: [{ inicio: 0, fim: 1, falante: "[[Pessoa]]", texto: "[[Senhas]] [a][b] <b>x</b> ![x](/api/anexos/y.png) [1]: /z" }] }),
      vendas,
    );
    expect(idaEVoltaSegura(semUrl)).toBe(true);
    expect(documentoParaMarkdown(markdownParaDocumento(semUrl))).toBe(semUrl);
    // O que é do app continua ligado.
    const comVinculo = corpoDaNota({ ...r, vinculos: [{ falante: "Carlos", nome: "Carlos", papel: "dono", alvo: "Carlos Souza" }] }, vendas);
    expect(comVinculo).toContain("[[Carlos Souza]]");
  });
});
