import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Nota } from "@/core/cofre";
import { BANCO_SEM_DONO, MARCADOR_DA_CONTA, cachesDeNotas, escolherDono, nomeDoBanco } from "@/offline/conta";
import * as dispositivo from "@/ui/dispositivo";
import { limparAparelho, type Ambiente } from "@/ui/conta-do-aparelho";

// ───────────── IndexedDB de mentira: só o que dispositivo.ts usa ─────────────

type Loja = { keyPath: string; dados: Map<string, unknown> };
type Pedido = { result?: unknown; error?: unknown; onsuccess?: () => void; onerror?: () => void; onupgradeneeded?: () => void; onblocked?: () => void };

class BancoDeMentira {
  bancos = new Map<string, Map<string, Loja>>();
  abertos: string[] = [];

  open(nome: string) {
    const pedido: Pedido = {};
    setTimeout(() => {
      const novo = !this.bancos.has(nome);
      if (novo) this.bancos.set(nome, new Map());
      const lojas = this.bancos.get(nome)!;
      pedido.result = {
        objectStoreNames: { contains: (n: string) => lojas.has(n) },
        createObjectStore: (n: string, o: { keyPath: string }) => lojas.set(n, { keyPath: o.keyPath, dados: new Map() }),
        transaction: () => transacao(lojas),
        close: () => {},
      };
      this.abertos.push(nome);
      if (novo) pedido.onupgradeneeded?.();
      pedido.onsuccess?.();
    }, 0);
    return pedido;
  }
}

function transacao(lojas: Map<string, Loja>) {
  const t: { oncomplete?: () => void; onerror?: () => void; onabort?: () => void; objectStore: (n: string) => unknown } = {
    objectStore: () => null,
  };
  let pendentes = 0;
  let feita = false;
  const fim = () => {
    if (pendentes || feita) return;
    feita = true;
    setTimeout(() => t.oncomplete?.(), 0);
  };
  const pedir = (fazer: () => unknown) => {
    const p: Pedido = {};
    pendentes++;
    setTimeout(() => {
      p.result = fazer();
      p.onsuccess?.();
      pendentes--;
      fim();
    }, 0);
    return p;
  };
  t.objectStore = (n: string) => {
    const loja = lojas.get(n)!;
    return {
      get: (k: string) => pedir(() => structuredClone(loja.dados.get(k))),
      getAll: () => pedir(() => [...loja.dados.values()].map((v) => structuredClone(v))),
      put: (v: Record<string, unknown>) => pedir(() => void loja.dados.set(v[loja.keyPath] as string, structuredClone(v))),
      delete: (k: string) => pedir(() => void loja.dados.delete(k)),
      clear: () => pedir(() => loja.dados.clear()),
    };
  };
  setTimeout(fim, 0);
  return t;
}

const nota = (caminho: string, corpo: string): Nota => ({
  caminho,
  titulo: caminho.replace(/\.md$/, ""),
  pasta: "",
  corpo,
  tags: [],
  tagsDoCabecalho: [],
  fixada: false,
  reuniao: null,
  hash: "a".repeat(40),
  atualizada: 0,
  diario: false,
  cabecalhoInvalido: false,
  backlinks: [],
  links: [],
});

let idb: BancoDeMentira;

beforeEach(() => {
  idb = new BancoDeMentira();
  vi.stubGlobal("indexedDB", idb);
  dispositivo.reiniciarParaTeste();
});

afterEach(() => {
  dispositivo.reiniciarParaTeste();
  vi.unstubAllGlobals();
});

describe("cópia do aparelho separada por conta", () => {
  it("cada conta abre o próprio banco e não vê as notas da outra", async () => {
    dispositivo.definirDono("conta-a");
    await dispositivo.guardarNota(nota("Proposta.md", "texto de A"));
    expect(idb.bancos.has(nomeDoBanco("conta-a"))).toBe(true);

    dispositivo.definirDono("conta-b");
    expect(await dispositivo.lerNota("Proposta.md")).toBeNull();
    expect(await dispositivo.todasAsNotas()).toEqual([]);
    expect(idb.abertos).toContain(nomeDoBanco("conta-b"));

    dispositivo.definirDono("conta-a");
    expect((await dispositivo.lerNota("Proposta.md"))?.corpo).toBe("texto de A");
  });

  it("nunca usa o banco antigo, de nome igual para todo mundo", async () => {
    dispositivo.definirDono("conta-a");
    await dispositivo.guardarLista({ notas: [], pastas: [], tags: [], naoResolvidos: [] });
    expect(idb.abertos).not.toContain(BANCO_SEM_DONO);
  });

  it("sem conta, nada é lido nem gravado", async () => {
    dispositivo.definirDono(null);
    await dispositivo.guardarNota(nota("Proposta.md", "texto"));
    expect(await dispositivo.lerNota("Proposta.md")).toBeNull();
    expect(await dispositivo.lerFila()).toEqual([]);
    expect(await dispositivo.baixarNota("Proposta.md")).toBe("parar");
    expect(idb.bancos.size).toBe(0);
  });

  it("espera a tela dizer de quem é a sessão antes de abrir a cópia", async () => {
    let pronto = false;
    const leitura = dispositivo.lerLista().then((l) => ((pronto = true), l));
    await new Promise((r) => setTimeout(r, 5));
    expect(pronto).toBe(false);
    expect(idb.bancos.size).toBe(0);
    dispositivo.definirDono("conta-a");
    expect(await leitura).toBeNull();
    expect(idb.abertos).toEqual([nomeDoBanco("conta-a")]);
  });

  it("a escrita sem internet entra na fila com o dono, e a outra conta não a vê", async () => {
    dispositivo.definirDono("conta-a");
    const base = nota("Proposta.md", "antes");
    await dispositivo.guardarNota(base);
    await dispositivo.aplicarEscritaLocal({ caminho: base.caminho, baseHash: base.hash, corpo: "escrito sem internet" }, null);
    const fila = await dispositivo.lerFila();
    expect(fila).toHaveLength(1);
    expect(fila[0]).toMatchObject({ caminho: "Proposta.md", dono: "conta-a", corpo: "escrito sem internet" });

    dispositivo.definirDono("conta-b");
    expect(await dispositivo.lerFila()).toEqual([]);
    expect(await dispositivo.pendente("Proposta.md")).toBeNull();
  });

  it("um item de outro dono no banco nunca sobe nem aparece na nota", async () => {
    dispositivo.definirDono("conta-a");
    await dispositivo.guardarNota(nota("x.md", "x"));
    const fila = idb.bancos.get(nomeDoBanco("conta-a"))!.get("fila")!;
    fila.dados.set("Proposta.md", { caminho: "Proposta.md", dono: "conta-b", baseHash: "h", corpo: "de B", geracao: 1 });
    fila.dados.set("Velha.md", { caminho: "Velha.md", baseHash: "h", corpo: "sem dono", geracao: 1 });
    expect(await dispositivo.lerFila()).toEqual([]);
    expect(await dispositivo.pendente("Proposta.md")).toBeNull();
    expect(await dispositivo.pendente("Velha.md")).toBeNull();
  });
});

describe("de quem é a cópia", () => {
  const uuidA = "11111111-1111-4111-8111-111111111111";
  const uuidB = "22222222-2222-4222-8222-222222222222";

  it("a sessão aberta manda, mesmo com outra conta lembrada", () => {
    expect(escolherDono({ modo: "online", sessao: uuidB, semRede: false, marcador: uuidA })).toBe(uuidB);
  });

  it("sem rede para conferir a sessão, vale a última conta que entrou aqui", () => {
    expect(escolherDono({ modo: "online", sessao: null, semRede: true, marcador: uuidA })).toBe(uuidA);
    expect(escolherDono({ modo: null, sessao: null, semRede: true, marcador: uuidA })).toBe(uuidA);
  });

  it("com rede e sem sessão, ninguém: a cópia fica fechada", () => {
    expect(escolherDono({ modo: "online", sessao: null, semRede: false, marcador: uuidA })).toBeNull();
    expect(escolherDono({ modo: "online", sessao: null, semRede: true, marcador: null })).toBeNull();
  });

  it("modo local não tem conta", () => {
    expect(escolherDono({ modo: "local", sessao: null, semRede: false, marcador: null })).toBe("local");
    expect(escolherDono({ modo: null, sessao: null, semRede: false, marcador: "local" })).toBe("local");
    expect(escolherDono({ modo: "online", sessao: null, semRede: true, marcador: "local" })).toBeNull();
  });

  it("recusa nomes que virariam outro banco", () => {
    expect(() => nomeDoBanco("../x")).toThrow();
    expect(() => nomeDoBanco("")).toThrow();
    expect(escolherDono({ modo: "online", sessao: "a/b", semRede: true, marcador: null })).toBeNull();
    expect(nomeDoBanco(uuidA)).toBe(`ipd-notes-aparelho:${uuidA}`);
  });

  it("escolhe só as caixas de notas do service worker, de qualquer versão", () => {
    expect(
      cachesDeNotas(["ipd-notes-v3-app", "ipd-notes-v3-dados", "ipd-notes-v4-app", `ipd-notes-v4-dados-${uuidA}`, "ipd-notes-v4-conta", "outro-site-dados"]),
    ).toEqual(["ipd-notes-v3-dados", `ipd-notes-v4-dados-${uuidA}`, "ipd-notes-v4-conta"]);
  });
});

// ───────────── limpeza ao sair ─────────────

function ambienteDeMentira(opcoes: { bloqueado?: string[]; falhaCaches?: boolean; swMudo?: boolean } = {}) {
  const apagados: string[] = [];
  const caixas = new Set(["ipd-notes-v4-app", "ipd-notes-v4-dados-conta-a", "ipd-notes-v4-conta", "ipd-notes-v3-dados"]);
  const mensagens: unknown[] = [];
  const avisos: string[] = [];
  const marcador = new Map([[MARCADOR_DA_CONTA, "conta-a"]]);
  const ambiente: Ambiente = {
    indexedDB: {
      deleteDatabase: (nome: string) => {
        const pedido: Pedido = {};
        setTimeout(() => {
          if (opcoes.bloqueado?.includes(nome)) return pedido.onblocked?.();
          apagados.push(nome);
          pedido.onsuccess?.();
        }, 0);
        return pedido as unknown as IDBOpenDBRequest;
      },
    },
    caches: {
      keys: async () => {
        if (opcoes.falhaCaches) throw new Error("caches indisponível");
        return [...caixas];
      },
      delete: async (n: string) => caixas.delete(n),
    },
    serviceWorker: {
      getRegistration: async () => ({
        active: {
          postMessage: (m: unknown, portas: Transferable[]) => {
            mensagens.push(m);
            if (!opcoes.swMudo) (portas[0] as MessagePort | undefined)?.postMessage({ ok: true });
          },
        },
      }),
    },
    localStorage: { removeItem: (k: string) => void marcador.delete(k) },
    MessageChannel,
    avisar: (m) => void avisos.push(m),
    prazoMs: 200,
  };
  return { ambiente, apagados, caixas, mensagens, avisos, marcador };
}

describe("limpar o aparelho ao sair", () => {
  it("apaga o banco da conta, o banco antigo, as notas do service worker e a conta lembrada", async () => {
    const m = ambienteDeMentira();
    const falhas = await limparAparelho("conta-a", m.ambiente);
    expect(falhas).toEqual([]);
    expect(m.apagados.sort()).toEqual([BANCO_SEM_DONO, nomeDoBanco("conta-a")].sort());
    expect([...m.caixas]).toEqual(["ipd-notes-v4-app"]);
    expect(m.mensagens).toEqual([{ tipo: "sair" }]);
    expect(m.marcador.has(MARCADOR_DA_CONTA)).toBe(false);
    expect(m.avisos).toEqual([]);
  });

  it("uma parte que falha não impede as outras e deixa aviso", async () => {
    const m = ambienteDeMentira({ falhaCaches: true });
    const falhas = await limparAparelho("conta-a", m.ambiente);
    expect(falhas).toEqual(["as notas guardadas pelo service worker"]);
    expect(m.avisos.some((a) => a.includes("service worker"))).toBe(true);
    expect(m.apagados).toContain(nomeDoBanco("conta-a"));
    expect(m.mensagens).toEqual([{ tipo: "sair" }]);
  });

  it("banco preso em outra aba não trava o logout", async () => {
    const m = ambienteDeMentira({ bloqueado: [nomeDoBanco("conta-a")] });
    const falhas = await limparAparelho("conta-a", m.ambiente);
    expect(falhas).toEqual([]);
    expect(m.avisos.some((a) => a.includes("outras abas"))).toBe(true);
    expect(m.mensagens).toEqual([{ tipo: "sair" }]);
  });

  it("service worker que não responde não trava o logout", async () => {
    const m = ambienteDeMentira({ swMudo: true });
    const falhas = await limparAparelho("conta-a", m.ambiente);
    expect(falhas).toEqual(["o service worker"]);
    expect(m.avisos).toHaveLength(1);
    expect([...m.caixas]).toEqual(["ipd-notes-v4-app"]);
  });

  it("sem conta conhecida, ainda apaga o banco antigo e as caixas de notas", async () => {
    const m = ambienteDeMentira();
    await limparAparelho(null, m.ambiente);
    expect(m.apagados).toEqual([BANCO_SEM_DONO]);
    expect([...m.caixas]).toEqual(["ipd-notes-v4-app"]);
  });

  it("sem nada disponível no navegador, não quebra", async () => {
    expect(await limparAparelho("conta-a", { avisar: () => {} })).toEqual([]);
  });
});
