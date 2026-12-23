// Chamadas HTTP do módulo de reuniões (mesmo contrato de src/ui/api.ts:
// cabeçalho X-IPD-Notes em tudo que grava e volta para /entrar se a sessão caiu).
import type { AgendaDaTela, AnotadorEnviado, DetalheDaReuniao, Identificacao, ListaDeReunioes, RecorteCriado, RecorteDoDono, RecortePublico, ReuniaoCriada, StatusDaReuniao } from "@/reunioes/tipos";

export class ErroDeReunioes extends Error {
  constructor(
    mensagem: string,
    readonly status: number,
    readonly codigo: string,
  ) {
    super(mensagem);
  }
  get semConexao() {
    return this.status === 0;
  }
}

async function pedir<T>(metodo: "GET" | "POST" | "PATCH" | "DELETE", url: string, corpo?: unknown): Promise<T> {
  let resposta: Response;
  try {
    resposta = await fetch(url, {
      method: metodo,
      headers: {
        ...(metodo !== "GET" ? { "X-IPD-Notes": "1" } : {}),
        ...(corpo !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      cache: "no-store",
    });
  } catch {
    throw new ErroDeReunioes("Sem conexão com o servidor. Confira a internet e tente de novo.", 0, "sem-conexao");
  }
  let dados: Record<string, unknown> = {};
  try {
    dados = (await resposta.json()) as Record<string, unknown>;
  } catch {
    /* resposta sem JSON */
  }
  if (!resposta.ok) {
    // Sessão expirou: volta para a tela de entrar.
    if (resposta.status === 401 && dados.codigo === "NaoAutenticado" && typeof window !== "undefined") {
      window.location.href = "/entrar";
    }
    throw new ErroDeReunioes(
      typeof dados.erro === "string" ? dados.erro : `O servidor respondeu com erro ${resposta.status}.`,
      resposta.status,
      typeof dados.codigo === "string" ? dados.codigo : "erro",
    );
  }
  return dados as T;
}

const id = (v: string) => encodeURIComponent(v);

export const apiReunioes = {
  listar: () => pedir<ListaDeReunioes>("GET", "/api/reunioes"),
  criar: (entrada: { arquivo: string; tamanho: number; mime: string; modelo?: string; presencial?: boolean }) => pedir<ReuniaoCriada>("POST", "/api/reunioes", entrada),
  processar: (reuniao: string) => pedir<{ id: string; status: StatusDaReuniao; erro: string | null }>("POST", `/api/reunioes/${id(reuniao)}/processar`),
  detalhe: (reuniao: string, revisao = false) => pedir<DetalheDaReuniao>("GET", `/api/reunioes/${id(reuniao)}${revisao ? "?revisao=1" : ""}`),
  identificar: (reuniao: string, falantes: Identificacao[]) =>
    pedir<{ id: string; status: StatusDaReuniao }>("POST", `/api/reunioes/${id(reuniao)}/identificar`, { falantes }),
  resumir: (reuniao: string, modelo?: string) =>
    pedir<{ id: string; resumo_erro: string | null; nota_caminho: string | null; erro: string | null }>(
      "POST",
      `/api/reunioes/${id(reuniao)}/resumir`,
      modelo ? { modelo } : {},
    ),
  editar: (reuniao: string, mudancas: { titulo?: string; modelo?: string; falantes?: Record<string, string>; recriar_nota?: boolean }) =>
    pedir<DetalheDaReuniao>("PATCH", `/api/reunioes/${id(reuniao)}`, mudancas),
  apagar: (reuniao: string) => pedir<{ apagada: string }>("DELETE", `/api/reunioes/${id(reuniao)}`),
  recortar: (reuniao: string, momento: number) => pedir<RecorteCriado>("POST", `/api/reunioes/${id(reuniao)}/recortes`, { momento }),
  confirmarRecorte: (reuniao: string, token: string) => pedir<RecorteDoDono>("POST", `/api/reunioes/${id(reuniao)}/recortes/${id(token)}`),
  cancelarRecorte: (reuniao: string, token: string) => pedir<{ cancelado: string }>("DELETE", `/api/reunioes/${id(reuniao)}/recortes/${id(token)}`),
  recortes: (reuniao: string) => pedir<{ recortes: RecorteDoDono[] }>("GET", `/api/reunioes/${id(reuniao)}/recortes`),
  recortePublico: (token: string) => pedir<RecortePublico>("GET", `/api/recortes/${id(token)}`),
  enviarAnotador: (entrada: { url: string; titulo?: string; inicio?: string; evento?: string; modelo?: string; contas?: string[] }) =>
    pedir<AnotadorEnviado>("POST", "/api/reunioes/meet", entrada),
  sair: (reuniao: string) => pedir<DetalheDaReuniao>("POST", `/api/reunioes/${id(reuniao)}/sair`),
  agenda: () => pedir<AgendaDaTela>("GET", "/api/reunioes/agenda"),
  desconectarGoogle: (conta: string) => pedir<{ desconectada: string }>("DELETE", `/api/reunioes/google?id=${id(conta)}`),
};

export const mensagemDoErro = (e: unknown, padrao: string): string => (e instanceof Error && e.message ? e.message : padrao);
