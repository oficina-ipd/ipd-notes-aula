import type { ArquivoImportado, Nota, OpcoesDeImportacao, ResultadoImportacao, ResumoNota } from "./cofre";
import type { ResultadoDeBusca } from "./indice";

/**
 * Onde as notas moram. O app, a API e o MCP só falam com esta interface:
 * - ArmazemLocal: pasta de arquivos .md no computador (src/core/armazem-local.ts)
 * - ArmazemSupabase: banco online (src/online/armazem-supabase.ts)
 * - ArmazemRemoto: o site online visto de fora, com uma chave pessoal (src/online/armazem-remoto.ts)
 * As regras (nomes seguros, conflito por versão, links e tags) são as mesmas nos três.
 */
export interface Armazem {
  readonly tipo: "local" | "online";
  /** Texto curto para mostrar onde estão as notas. */
  descricao(): Promise<{ onde: string; indice?: string; total: number }>;

  listar(): Promise<ResumoNota[]>;
  pastas(): Promise<string[]>;
  tags(): Promise<Array<{ tag: string; total: number }>>;
  naoResolvidos(): Promise<Array<{ titulo: string; origens: number }>>;
  /** Todas as ligações entre notas: caminho de origem → título citado (para a visão em rede). */
  ligacoes(): Promise<Array<{ origem: string; alvoChave: string; alvoTitulo: string }>>;
  ler(caminho: string): Promise<Nota>;
  resolverTitulo(titulo: string, pastaDeOrigem?: string): Promise<string | null>;
  buscar(texto: string, limite?: number): Promise<ResultadoDeBusca[]>;

  criar(entrada: { titulo: unknown; pasta?: unknown; corpo?: unknown; tags?: string[] }): Promise<Nota>;
  salvar(entrada: { caminho: string; corpo?: string; tags?: string[]; fixada?: boolean; baseHash: string; forcar?: boolean }): Promise<Nota>;
  renomear(caminho: string, novoTitulo: unknown): Promise<{ nota: Nota; notasAtualizadas: number }>;
  mover(caminho: string, pasta: unknown): Promise<Nota>;
  jogarNaLixeira(caminho: string): Promise<{ lixeira: string }>;
  diario(data?: string): Promise<Nota>;
  acrescentar(caminho: string, texto: string): Promise<Nota>;

  salvarAnexo(nomeOriginal: string, dados: Uint8Array, caminhoDaNota: string): Promise<{ arquivo: string; relativo: string }>;
  lerImagem(caminho: string): Promise<{ dados: Uint8Array; tipo: string }>;

  importar(arquivos: ArquivoImportado[], opcoes?: OpcoesDeImportacao): Promise<ResultadoImportacao>;
  exportarZip(): Promise<Uint8Array>;
  reconstruirIndice(): Promise<{ total: number }>;
}

export class NaoAutenticado extends Error {
  readonly status = 401;
  constructor(mensagem = "Entre na sua conta para ver as notas.") {
    super(mensagem);
    this.name = "NaoAutenticado";
  }
}
