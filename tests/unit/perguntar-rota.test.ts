// A rota /api/perguntar de ponta a ponta, com o armazém local e a IA falsa (fetch trocado).
// Dados inventados.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArmazemLocal } from "@/core/armazem-local";
import { Cofre } from "@/core/cofre";

let base: string;
let cofre: Cofre;
let notas: ArmazemLocal;

vi.mock("@/servidor/armazem", () => ({ armazemDoPedido: async () => notas }));
const { POST } = await import("../../app/api/perguntar/route");

const NOTA = "Projetos/Lumen/2026-12-08 Reunião Lumen.md";
const ambiente = { ...process.env };

beforeEach(async () => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), "ipd-notes-perguntar-rota-"));
  cofre = new Cofre(path.join(base, "notas"), path.join(base, "cache", "indice.sqlite"));
  notas = new ArmazemLocal(cofre);
  await notas.criar({
    titulo: "2026-12-08 Reunião Lumen",
    pasta: "Projetos/Lumen",
    corpo: "## Decisões\n\n- Abertura da loja Lumen passa de 12/12 para 19/12 · `00:06:32`\n- Letreiro com orçamento de R$ 840, sem pagamento ainda\n",
  });
});

afterEach(() => {
  cofre.fechar();
  fs.rmSync(base, { recursive: true, force: true });
  process.env = { ...ambiente };
  vi.unstubAllGlobals();
});

const pedido = (corpo: unknown, headers: Record<string, string> = {}) =>
  new Request("http://127.0.0.1/api/perguntar", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(corpo) });

async function buscar(pergunta: string) {
  const r = await POST(pedido({ acao: "buscar", pergunta, escopo: { tipo: "todas" } }));
  expect(r.status).toBe(200);
  return (await r.json()) as { trechos: Array<{ caminho: string; hash: string; indice: number; texto: string }>; ia: boolean };
}

describe("/api/perguntar", () => {
  it("busca sem IA e diz se a IA está ligada", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const r = await buscar("abertura da loja");
    expect(r.trechos[0]).toMatchObject({ caminho: NOTA });
    expect(r.ia).toBe(false);
  });

  it("recusa chave pessoal (Bearer) e respeita o desligamento", async () => {
    expect((await POST(pedido({ acao: "buscar", pergunta: "x", escopo: { tipo: "todas" } }, { authorization: "Bearer ipdn_x" }))).status).toBe(403);
    process.env.IPD_NOTES_PERGUNTAR = "desligado";
    expect((await POST(pedido({ acao: "buscar", pergunta: "x", escopo: { tipo: "todas" } }))).status).toBe(404);
  });

  it("responde com a IA, citando só trechos válidos, e não manda caminho de arquivo", async () => {
    process.env.ANTHROPIC_API_KEY = "chave-de-teste";
    const achados = await buscar("abertura da loja");
    let enviado = "";
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      enviado = String(init.body);
      return new Response(
        JSON.stringify({
          content: [{ type: "tool_use", input: { frases: [{ texto: "A abertura passou para 19/12.", fontes: ["F1"] }, { texto: "Foi para 25/12.", fontes: ["F1"] }] } }],
        }),
        { status: 200 },
      );
    });
    const r = await POST(
      pedido({ acao: "responder", pergunta: "Para quando ficou a abertura?", escopo: { tipo: "todas" }, hoje: "2026-12-14", trechos: achados.trechos.map(({ caminho, hash, indice }) => ({ caminho, hash, indice })) }),
    );
    const corpo = (await r.json()) as { resposta: { frases: Array<{ texto: string; fontes: number[] }> }; trechos: unknown[] };
    expect(corpo.resposta.frases).toEqual([{ texto: "A abertura passou para 19/12.", fontes: [0] }]);
    expect(enviado).toContain("Hoje é 14/12/2026");
    expect(enviado).not.toContain(".md");
  });

  it("nota que mudou depois da busca: não chama a IA", async () => {
    process.env.ANTHROPIC_API_KEY = "chave-de-teste";
    const achados = await buscar("abertura da loja");
    const nota = await notas.ler(NOTA);
    await notas.salvar({ caminho: NOTA, corpo: nota.corpo.replace("19/12", "21/12"), baseHash: nota.hash });
    const chamada = vi.fn();
    vi.stubGlobal("fetch", chamada);
    const r = await POST(
      pedido({ acao: "responder", pergunta: "abertura?", escopo: { tipo: "todas" }, trechos: achados.trechos.map(({ caminho, hash, indice }) => ({ caminho, hash, indice })) }),
    );
    expect(await r.json()).toEqual({ mudou: true });
    expect(chamada).not.toHaveBeenCalled();
  });

  it("erro da IA volta como aviso, sem estourar", async () => {
    process.env.ANTHROPIC_API_KEY = "chave-de-teste";
    const achados = await buscar("abertura da loja");
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 529 }));
    const r = await POST(
      pedido({ acao: "responder", pergunta: "abertura?", escopo: { tipo: "todas" }, trechos: achados.trechos.map(({ caminho, hash, indice }) => ({ caminho, hash, indice })) }),
    );
    expect(r.status).toBe(200);
    expect(((await r.json()) as { erroIa: string }).erroIa).toMatch(/^A IA está ocupada/);
  });
});
