import type { Armazem } from "../core/armazem";
import { NaoAutenticado } from "../core/armazem";
import type { Nota, ResumoNota, ResultadoImportacao } from "../core/cofre";
import type { ResultadoDeBusca } from "../core/indice";
import { Conflito, ErroDeUso, JaExiste, NaoEncontrada } from "../core/erros";

/**
 * Endereço do site para a chave pessoal viajar. Só https, para a chave não ir em texto aberto.
 * A exceção é o próprio computador (localhost, 127.0.0.1, [::1]), usado em teste.
 */
export function enderecoSeguro(url: string): string {
  const base = String(url ?? "").trim().replace(/\/+$/, "");
  let u: URL;
  try {
    u = new URL(base);
  } catch {
    throw new ErroDeUso("IPD_NOTES_URL precisa começar com https://");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname.toLowerCase());
  if (u.protocol === "https:" || (u.protocol === "http:" && local)) return base;
  throw new ErroDeUso("IPD_NOTES_URL precisa começar com https:// (http só vale para este computador).");
}

/**
 * O ipd-notes online visto de fora (pelo MCP do agente e pelo backup),
 * usando uma chave pessoal. Fala com a mesma API que a tela usa.
 */
export class ArmazemRemoto implements Armazem {
  readonly tipo = "online" as const;
  private readonly base: string;

  constructor(url: string, private readonly chave: string) {
    this.base = enderecoSeguro(url);
  }

  private async pedir<T>(metodo: string, caminho: string, corpo?: unknown): Promise<T> {
    let r: Response;
    try {
      r = await fetch(`${this.base}${caminho}`, {
        method: metodo,
        headers: { Authorization: `Bearer ${this.chave}`, ...(corpo !== undefined ? { "Content-Type": "application/json" } : {}) },
        body: corpo === undefined ? undefined : JSON.stringify(corpo),
        signal: AbortSignal.timeout(60_000),
      });
    } catch {
      throw new Error(`Sem conexão com ${this.base}. Confira a internet e o endereço em IPD_NOTES_URL.`);
    }
    if (caminho.startsWith("/api/exportar") && r.ok) return new Uint8Array(await r.arrayBuffer()) as T;
    const dados = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    if (r.ok) return dados as T;
    const msg = typeof dados.erro === "string" ? dados.erro : `Erro ${r.status} do servidor.`;
    if (r.status === 401) throw new NaoAutenticado(msg);
    if (r.status === 404) throw new NaoEncontrada(msg);
    if (dados.codigo === "conflito") throw new Conflito(dados.disco as Conflito["disco"]);
    if (r.status === 409) throw new JaExiste(msg);
    if (r.status === 400) throw new ErroDeUso(msg);
    throw new Error(msg);
  }

  async descricao() {
    const s = await this.pedir<{ pasta: string; notas: number }>("GET", "/api/saude");
    return { onde: `${s.pasta} via ${this.base}`, total: s.notas };
  }
  private lista() {
    return this.pedir<{ notas: ResumoNota[]; pastas: string[]; tags: Array<{ tag: string; total: number }>; naoResolvidos: Array<{ titulo: string; origens: number }> }>(
      "GET",
      "/api/notas",
    );
  }
  async listar() {
    return (await this.lista()).notas;
  }
  async pastas() {
    return (await this.lista()).pastas;
  }
  async tags() {
    return (await this.lista()).tags;
  }
  async naoResolvidos() {
    return (await this.lista()).naoResolvidos;
  }
  async ligacoes() {
    return (await this.pedir<{ ligacoes: Array<{ origem: string; alvoChave: string; alvoTitulo: string }> }>("GET", "/api/rede")).ligacoes;
  }
  async ler(caminho: string) {
    return (await this.pedir<{ nota: Nota }>("GET", `/api/nota?caminho=${encodeURIComponent(caminho)}`)).nota;
  }
  async resolverTitulo(titulo: string, pasta = "") {
    const chave = titulo.normalize("NFC").trim().toLocaleLowerCase("pt-BR");
    const candidatas = (await this.listar()).filter((n) => n.chave === chave).sort((a, b) => a.caminho.length - b.caminho.length);
    return (candidatas.find((n) => n.pasta === pasta) ?? candidatas[0])?.caminho ?? null;
  }
  async buscar(texto: string, limite = 30) {
    return (await this.pedir<{ resultados: ResultadoDeBusca[] }>("GET", `/api/busca?q=${encodeURIComponent(texto)}&limite=${limite}`)).resultados;
  }
  async criar(entrada: { titulo: unknown; pasta?: unknown; corpo?: unknown; tags?: string[] }) {
    return (await this.pedir<{ nota: Nota }>("POST", "/api/notas", entrada)).nota;
  }
  async salvar(entrada: Parameters<Armazem["salvar"]>[0]) {
    return (await this.pedir<{ nota: Nota }>("PUT", "/api/nota", entrada)).nota;
  }
  async renomear(caminho: string, titulo: unknown) {
    return this.pedir<{ nota: Nota; notasAtualizadas: number }>("POST", "/api/nota/renomear", { caminho, titulo });
  }
  async mover(caminho: string, pasta: unknown) {
    return (await this.pedir<{ nota: Nota }>("POST", "/api/nota/mover", { caminho, pasta })).nota;
  }
  async jogarNaLixeira(caminho: string) {
    return this.pedir<{ lixeira: string }>("DELETE", "/api/nota", { caminho });
  }
  async diario(data?: string) {
    return (await this.pedir<{ nota: Nota }>("POST", "/api/diario", data ? { data } : {})).nota;
  }
  async acrescentar(caminho: string, texto: string) {
    return (await this.pedir<{ nota: Nota }>("POST", "/api/nota/acrescentar", { caminho, texto })).nota;
  }
  async salvarAnexo(): Promise<{ arquivo: string; relativo: string }> {
    throw new ErroDeUso("Anexar imagens só pela tela do ipd-notes.");
  }
  async lerImagem(): Promise<{ dados: Uint8Array; tipo: string }> {
    throw new ErroDeUso("Abra as imagens pela tela do ipd-notes.");
  }
  async importar(): Promise<ResultadoImportacao> {
    throw new ErroDeUso("Importe pela tela do ipd-notes (Biblioteca → Importar).");
  }
  async exportarZip() {
    return this.pedir<Uint8Array>("GET", "/api/exportar");
  }
  async reconstruirIndice() {
    return this.pedir<{ total: number }>("POST", "/api/indice");
  }
}
