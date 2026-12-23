import type { Nota, ResumoNota, ResultadoImportacao } from "@/core/cofre";
import type { ResultadoDeBusca } from "@/core/indice";
import { buscarNaCopia } from "@/offline/busca";
import * as dispositivo from "./dispositivo";

export type { Nota, ResumoNota, ResultadoDeBusca, ResultadoImportacao };

export type Lista = {
  notas: ResumoNota[];
  pastas: string[];
  tags: Array<{ tag: string; total: number }>;
  naoResolvidos: Array<{ titulo: string; origens: number }>;
};

/** Perguntar às notas (ver src/perguntar/). */
export type EscopoDaPergunta = { tipo: "nota"; caminho: string } | { tipo: "pasta"; pasta: string } | { tipo: "todas" };
export type TrechoDaPergunta = {
  caminho: string;
  titulo: string;
  pasta: string;
  hash: string;
  data: string | null;
  diario: boolean;
  indice: number;
  texto: string;
  secao: string | null;
  horario: string | null;
};
export type RespostaDaPergunta = { frases: Array<{ texto: string; fontes: number[] }>; lacuna: string | null; conflito: string | null };
type PedidoDePergunta = { pergunta: string; anterior?: string; modo: "pergunta" | "retomar"; escopo: EscopoDaPergunta };

export type VersaoDoDisco = { corpo: string; hash: string; tags: string[]; fixada: boolean };

export class ErroApi extends Error {
  constructor(
    mensagem: string,
    readonly status: number,
    readonly codigo: string,
    readonly disco?: VersaoDoDisco,
  ) {
    super(mensagem);
  }
  get semConexao() {
    return this.status === 0 || this.codigo === "sem-conexao";
  }
}

async function pedir<T>(metodo: string, url: string, corpo?: unknown, opcoes: { keepalive?: boolean } = {}): Promise<T> {
  let resposta: Response;
  try {
    const ehForm = typeof FormData !== "undefined" && corpo instanceof FormData;
    resposta = await fetch(url, {
      method: metodo,
      headers: { "X-IPD-Notes": "1", ...(corpo !== undefined && !ehForm ? { "Content-Type": "application/json" } : {}) },
      body: corpo === undefined ? undefined : ehForm ? (corpo as FormData) : JSON.stringify(corpo),
      cache: "no-store",
      keepalive: opcoes.keepalive,
    });
  } catch {
    throw new ErroApi("Sem conexão com o servidor de notas. Ele pode ter sido fechado no terminal.", 0, "sem-conexao");
  }
  let dados: Record<string, unknown> = {};
  try {
    dados = await resposta.json();
  } catch {
    /* resposta sem JSON */
  }
  if (!resposta.ok) {
    // Sessão expirou no modo online: volta para a tela de entrar.
    if (resposta.status === 401 && dados.codigo === "NaoAutenticado" && typeof window !== "undefined") {
      window.location.href = "/entrar";
    }
    throw new ErroApi(
      typeof dados.erro === "string" ? dados.erro : `O servidor respondeu com erro ${resposta.status}.`,
      resposta.status,
      typeof dados.codigo === "string" ? dados.codigo : "erro",
      dados.disco as VersaoDoDisco | undefined,
    );
  }
  return dados as T;
}

const q = (v: string) => encodeURIComponent(v);

/** Notas já abertas nesta sessão: reabrir é instantâneo, e a versão nova chega logo atrás. */
const cache = new Map<string, Nota>();
const guardar = (n: Nota) => {
  cache.set(n.caminho, n);
  if (cache.size > 300) cache.delete(cache.keys().next().value as string);
  return n;
};
const aquecendo = new Set<string>();

async function comCopia<T>(pedirRede: () => Promise<T>, daCopia: () => Promise<T | null>): Promise<T> {
  try {
    return await pedirRede();
  } catch (e) {
    if (e instanceof ErroApi && e.semConexao) {
      const guardado = await daCopia().catch(() => null);
      if (guardado) return guardado;
    }
    throw e;
  }
}

export const api = {
  lista: () =>
    comCopia(
      () => pedir<Lista>("GET", "/api/notas").then((l) => (void dispositivo.guardarLista(l).catch(() => {}), l)),
      () => dispositivo.lerLista(),
    ),
  ler: (caminho: string) =>
    comCopia(
      () =>
        pedir<{ nota: Nota }>("GET", `/api/nota?caminho=${q(caminho)}`).then(async (r) => {
          const pendente = await dispositivo.pendente(caminho).catch(() => null);
          if (pendente) return guardar({ ...r.nota, corpo: pendente.corpo, hash: pendente.baseHash });
          void dispositivo.guardarNota(r.nota).catch(() => {});
          return guardar(r.nota);
        }),
      async () => {
        const n = (await dispositivo.lerNota(caminho)) ?? cache.get(caminho) ?? null;
        return n ? guardar(n) : null;
      },
    ),
  emCache: (caminho: string) => cache.get(caminho) ?? null,
  /** Busca a nota em segundo plano (ao passar o mouse), para abrir sem espera. */
  preaquecer: (caminho: string) => {
    if (cache.has(caminho) || aquecendo.has(caminho)) return;
    aquecendo.add(caminho);
    pedir<{ nota: Nota }>("GET", `/api/nota?caminho=${q(caminho)}`)
      .then((r) => (void dispositivo.guardarNota(r.nota).catch(() => {}), guardar(r.nota)))
      .catch(() => {})
      .finally(() => aquecendo.delete(caminho));
  },
  criar: (entrada: { titulo: string; pasta?: string; corpo?: string }) => pedir<{ nota: Nota }>("POST", "/api/notas", entrada).then((r) => guardar(r.nota)),
  /** Manda o áudio só para transcrever. O arquivo não fica no caderno. */
  comecarFala: (audio: Blob) => {
    const form = new FormData();
    form.set("audio", audio, "fala");
    return pedir<{ id: string }>("POST", "/api/voz", form);
  },
  olharFala: (id: string) => pedir<{ estado: "ouvindo" | "pronta" | "erro"; texto?: string; erro?: string }>("GET", `/api/voz?id=${q(id)}`),
  guardarFala: (texto: string) => pedir<{ nota: Nota; pasta: string; reconhecida: boolean }>("POST", "/api/voz", { texto }),
  salvar: async (
    entrada: { caminho: string; baseHash: string; corpo?: string; tags?: string[]; fixada?: boolean; forcar?: boolean },
    opcoes?: { keepalive?: boolean; daFila?: boolean },
  ) => {
    try {
      const r = await pedir<{ nota: Nota }>("PUT", "/api/nota", entrada, opcoes);
      if (!opcoes?.daFila) {
        await dispositivo.descartarFila(entrada.caminho).catch(() => {});
        await dispositivo.guardarNota(r.nota).catch(() => {});
      }
      return guardar(r.nota);
    } catch (e) {
      if (!opcoes?.daFila && e instanceof ErroApi && e.semConexao) {
        const local = await dispositivo.aplicarEscritaLocal(entrada, cache.get(entrada.caminho) ?? null).catch(() => null);
        if (local) return guardar(local);
      }
      throw e;
    }
  },
  renomear: (caminho: string, titulo: string) =>
    pedir<{ nota: Nota; notasAtualizadas: number }>("POST", "/api/nota/renomear", { caminho, titulo }).then((r) => {
      cache.clear(); // os links de outras notas podem ter mudado
      guardar(r.nota);
      return r;
    }),
  mover: (caminho: string, pasta: string) => pedir<{ nota: Nota }>("POST", "/api/nota/mover", { caminho, pasta }).then((r) => (cache.delete(caminho), guardar(r.nota))),
  lixeira: (caminho: string) => pedir<{ lixeira: string }>("DELETE", "/api/nota", { caminho }).finally(() => cache.delete(caminho)),
  esquecer: (caminho?: string) => (caminho ? cache.delete(caminho) : cache.clear()),
  diario: (data?: string) => pedir<{ nota: Nota }>("POST", "/api/diario", data ? { data } : {}).then((r) => guardar(r.nota)),
  buscar: (texto: string) =>
    comCopia(
      () => pedir<{ resultados: ResultadoDeBusca[] }>("GET", `/api/busca?q=${q(texto)}`).then((r) => r.resultados),
      async () => {
        const notas = await dispositivo.todasAsNotas();
        if (!notas.length) return null;
        return buscarNaCopia(notas, texto);
      },
    ),
  anexar: (arquivo: File, nota: string) => {
    const form = new FormData();
    form.append("arquivo", arquivo);
    form.append("nota", nota);
    return pedir<{ arquivo: string; relativo: string }>("POST", "/api/anexos", form);
  },
  /** Um lote da importação. Do segundo em diante, `continuar` é a pasta devolvida pelo primeiro. */
  importar: (arquivos: Array<{ arquivo: Blob; caminho: string }>, continuar?: string) => {
    const form = new FormData();
    for (const a of arquivos) {
      form.append("arquivo", a.arquivo, a.caminho.split("/").pop());
      form.append("caminho", a.caminho);
    }
    if (continuar) form.append("continuar", continuar);
    return pedir<ResultadoImportacao>("POST", "/api/importar", form);
  },
  organizarPlano: (escopo: "soltas" | "todas") =>
    pedir<{ plano: Array<{ pasta: string; descricao: string }>; caminhos: string[]; total: number }>("POST", "/api/organizar", { acao: "plano", escopo }),
  organizarClassificar: (plano: Array<{ pasta: string; descricao: string }>, caminhos: string[]) =>
    pedir<{ sugestoes: Array<{ caminho: string; pasta: string; tags: string[]; motivo: string }> }>("POST", "/api/organizar", { acao: "classificar", plano, caminhos }).then(
      (r) => r.sugestoes,
    ),
  ligarLista: (escopo: "soltas" | "todas") =>
    pedir<{ caminhos: string[]; total: number; biblioteca: number; cortada: boolean }>("POST", "/api/ligar", { acao: "lista", escopo }),
  ligarSugerir: (caminhos: string[]) =>
    pedir<{ sugestoes: Array<{ de: string; para: string; motivo: string }> }>("POST", "/api/ligar", { acao: "sugerir", caminhos }).then((r) => r.sugestoes),
  ligarAplicar: (itens: Array<{ de: string; para: string[] }>) =>
    pedir<{ ligacoes: number; falhas: Array<{ caminho: string; erro: string }> }>("POST", "/api/ligar/aplicar", { itens }).finally(() => cache.clear()),
  organizarAplicar: (itens: Array<{ caminho: string; pasta: string; tags: string[] }>) =>
    pedir<{ feitos: Array<{ de: string; para: string }>; falhas: Array<{ caminho: string; erro: string }> }>("POST", "/api/organizar/aplicar", {
      itens: itens.map((i) => ({ caminho: i.caminho, pasta: i.pasta, tags: i.tags })),
    }).finally(() => cache.clear()),
  perguntarBuscar: (p: PedidoDePergunta) =>
    pedir<{ trechos: TrechoDaPergunta[]; notasLidas: number; parcial: boolean; ia: boolean }>("POST", "/api/perguntar", { acao: "buscar", ...p }),
  perguntarResponder: (p: PedidoDePergunta & { hoje: string; trechos: Array<{ caminho: string; hash: string; indice: number }> }) =>
    pedir<{ resposta?: RespostaDaPergunta; trechos?: TrechoDaPergunta[]; mudou?: boolean; semIa?: boolean; erroIa?: string }>("POST", "/api/perguntar", {
      acao: "responder",
      ...p,
    }),
  reconstruir: () => pedir<{ total: number; ms: number }>("POST", "/api/indice"),
  saude: () =>
    pedir<{
      ok: boolean;
      modo: "local" | "online";
      pasta: string;
      notas: number;
      arquivoDoIndice: string;
      supabaseUrl?: string;
      chavePublica?: string;
      perguntar?: boolean;
      ia?: boolean;
      iaServico?: string;
    }>("GET", "/api/saude"),
  chaves: () =>
    pedir<{
      chaves: Array<{ id: string; nome: string; prefixo: string; criada_em: string; usada_em: string | null; revogada_em: string | null; expira_em?: string | null }>;
    }>(
      "GET",
      "/api/chaves",
    ).then((r) => r.chaves),
  criarChave: (nome: string, validadeDias: number | null = null) =>
    pedir<{ chave: string }>("POST", "/api/chaves", { nome, validade_dias: validadeDias }).then((r) => r.chave),
  revogarChave: (id: string) => pedir<{ ok: boolean }>("DELETE", "/api/chaves", { id }),
  lixeiraOnline: () => pedir<{ itens: Array<{ id: string; caminho: string; quando: number }> }>("GET", "/api/lixeira").then((r) => r.itens),
  restaurar: (id: string) => pedir<{ nota: Nota }>("POST", "/api/lixeira", { id }).then((r) => r.nota),
};
