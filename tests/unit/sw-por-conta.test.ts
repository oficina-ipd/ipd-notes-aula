import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

/**
 * Roda o public/sw.js de verdade numa caixa de areia, com caches e rede de mentira.
 * Não substitui o navegador, mas confere a regra: notas guardadas só para a conta da sessão.
 */

const CODIGO = readFileSync(path.resolve(__dirname, "../../public/sw.js"), "utf8");
const ORIGEM = "https://notas.exemplo.test";

class CachesDeMentira {
  caixas = new Map<string, Map<string, Response>>();
  async open(nome: string) {
    if (!this.caixas.has(nome)) this.caixas.set(nome, new Map());
    const m = this.caixas.get(nome)!;
    const chave = (r: Request | string) => (typeof r === "string" ? r : r.url);
    return {
      match: async (r: Request | string) => m.get(chave(r))?.clone(),
      put: async (r: Request | string, resposta: Response) => void m.set(chave(r), resposta),
      delete: async (r: Request | string) => m.delete(chave(r)),
      addAll: async () => {},
    };
  }
  async keys() {
    return [...this.caixas.keys()];
  }
  async delete(nome: string) {
    return this.caixas.delete(nome);
  }
  comNotas() {
    return [...this.caixas.entries()].filter(([n, m]) => n.includes("-dados") && m.size > 0).map(([n]) => n);
  }
}

function subirSw(caches: CachesDeMentira) {
  const ouvintes: Record<string, (e: unknown) => void> = {};
  let semRede = false;
  let respostaDaRede = "do servidor";
  const self = {
    location: { origin: ORIGEM },
    addEventListener: (tipo: string, f: (e: unknown) => void) => (ouvintes[tipo] = f),
    skipWaiting: () => {},
    clients: { claim: async () => {} },
  };
  const fetch = async () => {
    if (semRede) throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify({ texto: respostaDaRede }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  vm.runInNewContext(CODIGO, { self, caches, fetch, Response, Request, URL, JSON, Promise, console });

  const esperar = () => new Promise((r) => setTimeout(r, 10));
  return {
    rede(ligada: boolean, texto = "do servidor") {
      semRede = !ligada;
      respostaDaRede = texto;
    },
    async pedir(caminho: string) {
      let resposta: Promise<Response> | undefined;
      ouvintes.fetch({ request: new Request(ORIGEM + caminho), respondWith: (p: Promise<Response>) => (resposta = p) });
      const r = await resposta!;
      await esperar();
      return { status: r.status, corpo: (await r.json()) as { texto?: string; codigo?: string } };
    },
    async mensagem(dados: unknown) {
      let feito: Promise<unknown> = Promise.resolve();
      let resposta: unknown;
      ouvintes.message({ data: dados, ports: [{ postMessage: (m: unknown) => (resposta = m) }], waitUntil: (p: Promise<unknown>) => (feito = p) });
      await feito;
      await esperar();
      return resposta;
    },
    async ativar() {
      let feito: Promise<unknown> = Promise.resolve();
      ouvintes.activate({ waitUntil: (p: Promise<unknown>) => (feito = p) });
      await feito;
    },
  };
}

const NOTA = "/api/nota?caminho=Proposta.md";

describe("service worker separado por conta", () => {
  it("sem conta, não guarda nota e, sem rede, não devolve nada guardado", async () => {
    const caches = new CachesDeMentira();
    const sw = subirSw(caches);
    expect((await sw.pedir(NOTA)).corpo.texto).toBe("do servidor");
    expect(caches.comNotas()).toEqual([]);
    sw.rede(false);
    const r = await sw.pedir(NOTA);
    expect(r.status).toBe(503);
    expect(r.corpo.codigo).toBe("sem-conexao");
  });

  it("com a conta da sessão, guarda numa caixa dela e devolve sem rede", async () => {
    const caches = new CachesDeMentira();
    const sw = subirSw(caches);
    expect(await sw.mensagem({ tipo: "conta", dono: "conta-a" })).toEqual({ ok: true });
    sw.rede(true, "nota de A");
    await sw.pedir(NOTA);
    expect(caches.comNotas()).toEqual(["ipd-notes-v4-dados-conta-a"]);
    sw.rede(false);
    expect((await sw.pedir(NOTA)).corpo.texto).toBe("nota de A");
  });

  it("outra conta entrando apaga a caixa da anterior e não recebe as notas dela", async () => {
    const caches = new CachesDeMentira();
    const sw = subirSw(caches);
    await sw.mensagem({ tipo: "conta", dono: "conta-a" });
    sw.rede(true, "nota de A");
    await sw.pedir(NOTA);
    await sw.mensagem({ tipo: "conta", dono: "conta-b" });
    expect(caches.comNotas()).toEqual([]);
    sw.rede(false);
    expect((await sw.pedir(NOTA)).status).toBe(503);
  });

  it("ao sair, apaga as notas guardadas e esquece a conta, mesmo depois de reiniciar", async () => {
    const caches = new CachesDeMentira();
    const sw = subirSw(caches);
    await sw.mensagem({ tipo: "conta", dono: "conta-a" });
    await sw.pedir(NOTA);
    expect(await sw.mensagem({ tipo: "sair" })).toEqual({ ok: true });
    expect(caches.comNotas()).toEqual([]);
    sw.rede(true, "resposta depois de sair");
    await sw.pedir(NOTA);
    expect(caches.comNotas()).toEqual([]);

    const reiniciado = subirSw(caches);
    reiniciado.rede(false);
    expect((await reiniciado.pedir(NOTA)).status).toBe(503);
  });

  it("lembra a conta quando o navegador reinicia o service worker", async () => {
    const caches = new CachesDeMentira();
    const sw = subirSw(caches);
    await sw.mensagem({ tipo: "conta", dono: "conta-a" });
    sw.rede(true, "nota de A");
    await sw.pedir(NOTA);
    const reiniciado = subirSw(caches);
    reiniciado.rede(false);
    expect((await reiniciado.pedir(NOTA)).corpo.texto).toBe("nota de A");
  });

  it("recusa conta com nome estranho", async () => {
    const caches = new CachesDeMentira();
    const sw = subirSw(caches);
    await sw.mensagem({ tipo: "conta", dono: "../outra" });
    await sw.pedir(NOTA);
    expect(caches.comNotas()).toEqual([]);
  });

  it("a versão nova apaga a caixa antiga, que misturava contas", async () => {
    const caches = new CachesDeMentira();
    (await caches.open("ipd-notes-v3-dados")).put(ORIGEM + NOTA, new Response("{}"));
    await caches.open("ipd-notes-v3-app");
    const sw = subirSw(caches);
    await sw.ativar();
    expect((await caches.keys()).filter((n) => n.startsWith("ipd-notes-v3"))).toEqual([]);
  });
});
