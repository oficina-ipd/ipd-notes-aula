import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { zipSync } from "fflate";
import { Indice, type LinhaNota, type ResultadoDeBusca } from "./indice";
import { derivar, hashDe } from "./derivar";
import { separar, juntar, limparTag } from "./frontmatter";
import {
  extrairLinks,
  extrairTags,
  reescreverLinks,
  reescreverCaminhosRelativos,
  relativoPosix,
  resumo,
  trechoDaMencao,
} from "./referencias";
import {
  PASTA_ANEXOS,
  PASTA_DIARIO,
  PASTA_INTERNA,
  caminhoDaNota,
  chaveDoTitulo,
  dataLocal,
  ehDataValida,
  ehImagem,
  ehNota,
  ehNotaDoDiario,
  nomeDeAnexo,
  nomeLivre,
  normalizar,
  paraPosix,
  pastaDoCaminho,
  pastaSegura,
  resolverDentro,
  tituloDoCaminho,
  tituloSeguro,
} from "./nomes";
import { Conflito, ErroDeUso, JaExiste, NaoEncontrada } from "./erros";

export type Nota = {
  caminho: string;
  titulo: string;
  pasta: string;
  corpo: string;
  tags: string[];
  /** Tags guardadas no cabeçalho (as outras estão escritas no texto como #tag). */
  tagsDoCabecalho: string[];
  fixada: boolean;
  /** Id da reunião que gerou esta nota, se houver (cabeçalho `reuniao:`). */
  reuniao: string | null;
  hash: string;
  atualizada: number;
  diario: boolean;
  /** O cabeçalho YAML existe mas está quebrado: o app não mexe nele e avisa. */
  cabecalhoInvalido: boolean;
  backlinks: Array<{ caminho: string; titulo: string; trecho: string }>;
  links: Array<{ titulo: string; caminho: string | null }>;
};

export type ResumoNota = LinhaNota;

export type ArquivoImportado = { caminho: string; dados: Uint8Array };

/** `continuar`: pasta devolvida pelo primeiro lote, para os lotes seguintes caírem no mesmo lugar. */
export type OpcoesDeImportacao = { destino?: string; continuar?: string };

/** Valida a pasta de continuação de uma importação em lotes (tem que estar dentro de `base`). */
export function pastaParaContinuar(continuar: string | undefined, base: string): string | null {
  if (!continuar) return null;
  const limpa = pastaSegura(continuar);
  if (!limpa.startsWith(`${base}/`)) throw new ErroDeUso("Pasta de continuação inválida.");
  return limpa;
}

export type ResultadoImportacao = {
  pasta: string;
  notas: number;
  imagens: number;
  ignorados: number;
  renomeadas: number;
};

const LIMITE_ANEXO = 20 * 1024 * 1024;
const LIMITE_IMPORTACAO = 300 * 1024 * 1024;
const LIMITE_NOTA = 5 * 1024 * 1024;
const SUFIXO_TEMPORARIO = ".ipd-tmp";

export { hashDe };

export class Cofre {
  readonly raiz: string;
  readonly indice: Indice;

  constructor(raiz: string, arquivoIndice: string) {
    this.raiz = path.resolve(raiz);
    fs.mkdirSync(this.raiz, { recursive: true });
    this.indice = new Indice(arquivoIndice);
  }

  fechar() {
    this.indice.fechar();
  }

  // ───────────────────────── índice ─────────────────────────

  /** Compara a pasta com o índice e atualiza só o que mudou. */
  sincronizar(): { indexadas: number; removidas: number; total: number } {
    const assinaturas = this.indice.assinaturas();
    const vistos = new Set<string>();
    let indexadas = 0;
    for (const rel of this.listarArquivosDeNota()) {
      vistos.add(rel);
      const st = this.statSeguro(rel);
      if (!st) continue;
      const atual = assinaturas.get(rel);
      if (atual && atual.atualizada === Math.floor(st.mtimeMs) && atual.tamanho === st.size) continue;
      if (this.indexar(rel)) indexadas++;
    }
    let removidas = 0;
    for (const rel of assinaturas.keys()) {
      if (!vistos.has(rel)) {
        this.indice.apagar(rel);
        removidas++;
      }
    }
    return { indexadas, removidas, total: this.indice.total() };
  }

  /** Apaga o índice inteiro e lê todos os arquivos de novo. */
  reconstruirIndice() {
    this.indice.limpar();
    return this.sincronizar();
  }

  /** Lê um arquivo do disco e atualiza o índice. Devolve false se ele não existe ou não dá para ler. */
  indexar(rel: string): boolean {
    const abs = resolverDentro(this.raiz, rel);
    let texto: string;
    let st: fs.Stats;
    try {
      st = fs.statSync(abs);
      if (!st.isFile() || st.size > LIMITE_NOTA) return false;
      texto = fs.readFileSync(abs, "utf8");
    } catch {
      this.indice.apagar(rel);
      return false;
    }
    const d = derivar(rel, texto);
    this.indice.gravar({
      caminho: rel,
      titulo: d.titulo,
      chave: d.chave,
      pasta: d.pasta,
      fixada: d.fixada,
      diario: d.diario,
      atualizada: Math.floor(st.mtimeMs),
      tamanho: st.size,
      hash: d.hash,
      resumo: d.resumo,
      tags: d.tags,
      corpo: d.textoParaBusca,
      links: d.links,
    });
    return true;
  }

  esquecer(rel: string) {
    this.indice.apagar(rel);
  }

  // ───────────────────────── leitura ─────────────────────────

  listar(): ResumoNota[] {
    return this.indice.todas();
  }

  pastas(): string[] {
    const pastas = new Set<string>();
    const andar = (relDir: string) => {
      const abs = relDir ? resolverDentro(this.raiz, relDir) : this.raiz;
      let itens: fs.Dirent[];
      try {
        itens = fs.readdirSync(abs, { withFileTypes: true });
      } catch {
        return;
      }
      for (const item of itens) {
        if (!item.isDirectory() || item.name.startsWith(".") || item.name === "node_modules") continue;
        const rel = relDir ? `${relDir}/${normalizar(item.name)}` : normalizar(item.name);
        if (rel === PASTA_ANEXOS) continue;
        pastas.add(rel);
        andar(rel);
      }
    };
    andar("");
    return [...pastas].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }

  ler(caminho: string): Nota {
    const rel = this.relativoValido(caminho);
    const abs = resolverDentro(this.raiz, rel);
    let texto: string;
    let st: fs.Stats;
    try {
      st = fs.statSync(abs);
      texto = fs.readFileSync(abs, "utf8");
    } catch {
      this.indice.apagar(rel);
      throw new NaoEncontrada();
    }
    const sep = separar(texto);
    const titulo = tituloDoCaminho(rel);
    const chave = chaveDoTitulo(titulo);
    // Notas com o mesmo nome em pastas diferentes: os links vão para a de caminho mais curto.
    const donos = this.indice.porChave(chave);
    const recebeLinks = donos.length === 0 || donos[0] === rel;
    const backlinks = recebeLinks
      ? this.indice
          .origensDe(chave)
          .filter((origem) => origem !== rel)
          .map((origem) => ({
            caminho: origem,
            titulo: tituloDoCaminho(origem),
            trecho: trechoDaMencao(this.indice.corpoIndexado(origem), titulo),
          }))
      : [];
    const links = this.indice.linksDe(rel).map((l) => ({ titulo: l.titulo, caminho: this.resolverTitulo(l.titulo, pastaDoCaminho(rel)) }));
    return {
      caminho: rel,
      titulo,
      pasta: pastaDoCaminho(rel),
      corpo: sep.corpo,
      tags: [...new Set([...sep.tags, ...extrairTags(sep.corpo)])].sort(),
      tagsDoCabecalho: sep.tags,
      fixada: sep.fixada,
      reuniao: sep.reuniao,
      hash: hashDe(texto),
      atualizada: Math.floor(st.mtimeMs),
      diario: ehNotaDoDiario(rel),
      cabecalhoInvalido: sep.invalido,
      backlinks,
      links,
    };
  }

  /** Acha a nota de um título. Com nomes repetidos, prefere a da mesma pasta e depois a de caminho mais curto. */
  resolverTitulo(titulo: string, pastaDeOrigem = ""): string | null {
    const candidatos = this.indice.porChave(chaveDoTitulo(titulo));
    if (!candidatos.length) return null;
    return candidatos.find((c) => pastaDoCaminho(c) === pastaDeOrigem) ?? candidatos[0];
  }

  buscar(texto: string, limite?: number): ResultadoDeBusca[] {
    return this.indice.buscar(texto, limite);
  }

  tags() {
    return this.indice.tags();
  }

  naoResolvidos() {
    return this.indice.naoResolvidos();
  }

  // ───────────────────────── escrita ─────────────────────────

  criar(entrada: { titulo: unknown; pasta?: unknown; corpo?: unknown; tags?: string[] }): Nota {
    const titulo = tituloSeguro(entrada.titulo);
    const pasta = pastaSegura(entrada.pasta);
    if (pasta.split("/")[0] === PASTA_ANEXOS) throw new ErroDeUso("A pasta de anexos é só para imagens.");
    const corpo = typeof entrada.corpo === "string" ? entrada.corpo : "";
    if (Buffer.byteLength(corpo) > LIMITE_NOTA) throw new ErroDeUso("Texto grande demais para uma nota (máximo 5 MB).");
    const rel = caminhoDaNota(pasta, titulo);
    this.garantirTituloLivre(titulo);
    const abs = resolverDentro(this.raiz, rel);
    if (fs.existsSync(abs)) throw new JaExiste(`Já existe uma nota chamada “${titulo}” nessa pasta.`);
    const texto = entrada.tags?.length ? juntar({ bruto: null, invalido: false }, corpo, { tags: entrada.tags }) : corpo;
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    escreverAtomico(abs, texto, true);
    this.indexar(rel);
    return this.ler(rel);
  }

  /**
   * Salva o corpo e/ou o cabeçalho. `baseHash` é o hash do arquivo quando a pessoa abriu a nota:
   * se o arquivo mudou no disco desde então, nada é gravado e volta um Conflito.
   */
  salvar(entrada: {
    caminho: string;
    corpo?: string;
    tags?: string[];
    fixada?: boolean;
    baseHash: string;
    forcar?: boolean;
  }): Nota {
    const rel = this.relativoValido(entrada.caminho);
    const abs = resolverDentro(this.raiz, rel);
    let atual: string;
    try {
      atual = fs.readFileSync(abs, "utf8");
    } catch {
      throw new NaoEncontrada();
    }
    const sep = separar(atual);
    if (hashDe(atual) !== entrada.baseHash && !entrada.forcar) {
      throw new Conflito({
        corpo: sep.corpo,
        hash: hashDe(atual),
        tags: [...new Set([...sep.tags, ...extrairTags(sep.corpo)])].sort(),
        fixada: sep.fixada,
      });
    }
    const corpo = entrada.corpo ?? sep.corpo;
    if (Buffer.byteLength(corpo) > LIMITE_NOTA) throw new ErroDeUso("Texto grande demais para uma nota (máximo 5 MB).");
    if (sep.invalido && (entrada.tags !== undefined || entrada.fixada !== undefined)) {
      throw new ErroDeUso("O cabeçalho desta nota está com erro de formatação. Corrija no modo texto para mudar tags ou fixar.");
    }
    const novo = juntar(sep, corpo, {
      ...(entrada.tags !== undefined ? { tags: entrada.tags.filter((t) => !extrairTags(corpo).includes(limparTag(t))) } : {}),
      ...(entrada.fixada !== undefined ? { fixada: entrada.fixada } : {}),
    });
    if (novo !== atual) escreverAtomico(abs, novo);
    this.indexar(rel);
    return this.ler(rel);
  }

  /** Renomeia a nota e atualiza os links [[...]] nas outras notas. */
  renomear(caminho: string, novoTitulo: unknown): { nota: Nota; notasAtualizadas: number } {
    const rel = this.relativoValido(caminho);
    const titulo = tituloSeguro(novoTitulo);
    const antigo = tituloDoCaminho(rel);
    if (ehNotaDoDiario(rel)) throw new ErroDeUso("Notas do diário são nomeadas pela data. Mova a nota para outra pasta antes de renomear.");
    if (titulo === antigo) return { nota: this.ler(rel), notasAtualizadas: 0 };
    const mudaSoMaiuscula = chaveDoTitulo(titulo) === chaveDoTitulo(antigo);
    if (!mudaSoMaiuscula) this.garantirTituloLivre(titulo);
    const novoRel = caminhoDaNota(pastaDoCaminho(rel), titulo);
    const abs = resolverDentro(this.raiz, rel);
    const novoAbs = resolverDentro(this.raiz, novoRel);
    if (!fs.existsSync(abs)) throw new NaoEncontrada();
    if (!mudaSoMaiuscula && fs.existsSync(novoAbs)) throw new JaExiste(`Já existe “${titulo}” nessa pasta.`);

    // Só reescreve links se esta nota é a que recebe os links desse nome.
    const chaveAntiga = chaveDoTitulo(antigo);
    const donos = this.indice.porChave(chaveAntiga);
    const origens = donos.length <= 1 ? this.indice.origensDe(chaveAntiga) : [];

    fs.renameSync(abs, novoAbs);
    this.indice.apagar(rel);
    this.indexar(novoRel);

    let notasAtualizadas = 0;
    for (const origem of origens) {
      const alvo = origem === rel ? novoRel : origem;
      const absOrigem = resolverDentro(this.raiz, alvo);
      let texto: string;
      try {
        texto = fs.readFileSync(absOrigem, "utf8");
      } catch {
        continue;
      }
      const sep = separar(texto);
      const { texto: corpo, trocas } = reescreverLinks(sep.corpo, antigo, titulo);
      if (!trocas) continue;
      escreverAtomico(absOrigem, juntar(sep, corpo));
      this.indexar(alvo);
      notasAtualizadas++;
    }
    return { nota: this.ler(novoRel), notasAtualizadas };
  }

  /** Move para outra pasta. Os links continuam funcionando porque apontam pelo nome. */
  mover(caminho: string, pastaDestino: unknown): Nota {
    const rel = this.relativoValido(caminho);
    const pasta = pastaSegura(pastaDestino);
    if (pasta.split("/")[0] === PASTA_ANEXOS) throw new ErroDeUso("A pasta de anexos é só para imagens.");
    const pastaAntiga = pastaDoCaminho(rel);
    if (pasta === pastaAntiga) return this.ler(rel);
    const titulo = tituloDoCaminho(rel);
    const novoRel = caminhoDaNota(pasta, titulo);
    const abs = resolverDentro(this.raiz, rel);
    const novoAbs = resolverDentro(this.raiz, novoRel);
    if (!fs.existsSync(abs)) throw new NaoEncontrada();
    if (fs.existsSync(novoAbs)) throw new JaExiste(`Já existe “${titulo}” na pasta de destino.`);
    const texto = fs.readFileSync(abs, "utf8");
    const sep = separar(texto);
    const corpo = reescreverCaminhosRelativos(sep.corpo, pastaAntiga, pasta);
    fs.mkdirSync(path.dirname(novoAbs), { recursive: true });
    escreverAtomico(novoAbs, corpo === sep.corpo ? texto : juntar(sep, corpo), true);
    fs.rmSync(abs);
    this.indice.apagar(rel);
    this.indexar(novoRel);
    return this.ler(novoRel);
  }

  /** Move a nota para a lixeira (pasta .ipd-notes/lixeira dentro da pasta de notas). */
  jogarNaLixeira(caminho: string): { lixeira: string } {
    const rel = this.relativoValido(caminho);
    const abs = resolverDentro(this.raiz, rel);
    if (!fs.existsSync(abs)) throw new NaoEncontrada();
    const pastaLixeira = path.join(this.raiz, PASTA_INTERNA, "lixeira");
    fs.mkdirSync(pastaLixeira, { recursive: true });
    const carimbo = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
    const destino = nomeLivre(`${carimbo} ${path.basename(abs)}`, (n) => fs.existsSync(path.join(pastaLixeira, n)));
    fs.renameSync(abs, path.join(pastaLixeira, destino));
    this.indice.apagar(rel);
    return { lixeira: `${PASTA_INTERNA}/lixeira/${destino}` };
  }

  /** Abre (e cria se preciso) a nota do dia: diario/AAAA-MM-DD.md */
  diario(data = dataLocal()): Nota {
    if (!ehDataValida(data)) throw new ErroDeUso("Data inválida. Use o formato AAAA-MM-DD.");
    const rel = `${PASTA_DIARIO}/${data}.md`;
    const abs = resolverDentro(this.raiz, rel);
    if (!fs.existsSync(abs)) {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      escreverAtomico(abs, "", true);
      this.indexar(rel);
    }
    return this.ler(rel);
  }

  /** Acrescenta texto ao fim de uma nota (usado pelo MCP e pela captura rápida). */
  acrescentar(caminho: string, texto: string): Nota {
    const rel = this.relativoValido(caminho);
    const abs = resolverDentro(this.raiz, rel);
    let atual: string;
    try {
      atual = fs.readFileSync(abs, "utf8");
    } catch {
      throw new NaoEncontrada();
    }
    const sep = separar(atual);
    const base = sep.corpo.replace(/\s+$/, "");
    const corpo = base ? `${base}\n\n${texto.trim()}\n` : `${texto.trim()}\n`;
    return this.salvar({ caminho: rel, corpo, baseHash: hashDe(atual) });
  }

  // ───────────────────────── anexos ─────────────────────────

  /** Salva uma imagem em anexos/ e devolve o caminho relativo a partir da nota. */
  salvarAnexo(nomeOriginal: string, dados: Uint8Array, caminhoDaNotaQueUsa: string): { arquivo: string; relativo: string } {
    if (dados.byteLength === 0) throw new ErroDeUso("O arquivo está vazio.");
    if (dados.byteLength > LIMITE_ANEXO) throw new ErroDeUso("Imagem grande demais (máximo 20 MB).");
    if (!pareceImagem(dados)) throw new ErroDeUso("Esse arquivo não parece ser uma imagem.");
    const notaRel = this.relativoValido(caminhoDaNotaQueUsa);
    const nome = nomeDeAnexo(nomeOriginal);
    const pasta = path.join(this.raiz, PASTA_ANEXOS);
    fs.mkdirSync(pasta, { recursive: true });
    const hash = hashDe(dados);
    // Mesma imagem enviada de novo: reaproveita o arquivo que já existe com o mesmo conteúdo.
    let final: string | null = null;
    nomeLivre(nome, (n) => {
      const abs = path.join(pasta, n);
      if (!fs.existsSync(abs)) return false;
      if (final === null && hashDe(fs.readFileSync(abs)) === hash) final = n;
      return final === null;
    });
    if (final === null) {
      final = nomeLivre(nome, (n) => fs.existsSync(path.join(pasta, n)));
      fs.writeFileSync(path.join(pasta, final), dados, { flag: "wx" });
    }
    const arquivo = `${PASTA_ANEXOS}/${final}`;
    const relativo = relativoPosix(pastaDoCaminho(notaRel), arquivo)
      .split("/")
      .map((p) => (p === ".." ? p : encodeURIComponent(p)))
      .join("/");
    return { arquivo, relativo };
  }

  /** Lê uma imagem da pasta de notas para mostrar no editor. */
  lerImagem(caminho: string): { dados: Buffer; tipo: string } {
    const rel = normalizar(caminho);
    if (!ehImagem(rel)) throw new ErroDeUso("Só imagens podem ser abertas por aqui.");
    const abs = resolverDentro(this.raiz, rel);
    let dados: Buffer;
    try {
      dados = fs.readFileSync(abs);
    } catch {
      throw new NaoEncontrada("Imagem não encontrada.");
    }
    return { dados, tipo: tipoDeImagem(rel) };
  }

  // ───────────────────────── importar e exportar ─────────────────────────

  /** Copia arquivos .md e imagens para importadas/<pasta>, sem sobrescrever nada. */
  importar(arquivos: ArquivoImportado[], opcoes: OpcoesDeImportacao | string = {}): ResultadoImportacao {
    const { destino = "importadas", continuar } = typeof opcoes === "string" ? { destino: opcoes } : opcoes;
    if (!arquivos.length) throw new ErroDeUso("Nenhum arquivo para importar.");
    const total = arquivos.reduce((s, a) => s + a.dados.byteLength, 0);
    if (total > LIMITE_IMPORTACAO) throw new ErroDeUso("Importação grande demais de uma vez (máximo 300 MB).");
    const base = pastaSegura(destino) || "importadas";
    const caminhos = arquivos.map((a) => normalizar(a.caminho).replace(/\\/g, "/").replace(/^\/+/, "").split("/").filter(Boolean));
    const primeiro = caminhos[0]?.[0];
    const raizComum = caminhos.every((p) => p.length > 1 && p[0] === primeiro) ? primeiro : null;
    let nomeDaPasta: string;
    try {
      nomeDaPasta = raizComum ? pastaSegura(raizComum) || dataLocal() : dataLocal();
    } catch {
      nomeDaPasta = dataLocal();
    }
    const pastaFinal = pastaParaContinuar(continuar, base) ?? nomeLivre(`${base}/${nomeDaPasta}`, (p) => fs.existsSync(path.join(this.raiz, ...p.split("/"))));

    const resultado: ResultadoImportacao = { pasta: pastaFinal, notas: 0, imagens: 0, ignorados: 0, renomeadas: 0 };
    const chavesNovas = new Set<string>();
    arquivos.forEach((arquivo, i) => {
      const partes = raizComum ? caminhos[i].slice(1) : caminhos[i];
      const nome = partes.pop();
      if (!nome || nome.startsWith(".")) {
        resultado.ignorados++;
        return;
      }
      let sub: string;
      try {
        sub = pastaSegura(partes.join("/"));
      } catch {
        resultado.ignorados++;
        return;
      }
      if (sub.split("/").includes(PASTA_INTERNA)) {
        resultado.ignorados++;
        return;
      }
      const pastaRel = sub ? `${pastaFinal}/${sub}` : pastaFinal;
      if (ehNota(nome)) {
        if (arquivo.dados.byteLength > LIMITE_NOTA) {
          resultado.ignorados++;
          return;
        }
        let titulo: string;
        try {
          titulo = tituloSeguro(nome.replace(/\.md$/i, ""));
        } catch {
          resultado.ignorados++;
          return;
        }
        const texto = Buffer.from(arquivo.dados).toString("utf8").replace(/^\uFEFF/, "");
        // Lote reenviado: a mesma nota, no mesmo lugar e com o mesmo texto, já entrou.
        const jaLa = resolverDentro(this.raiz, caminhoDaNota(pastaRel, titulo));
        if (fs.existsSync(jaLa) && fs.readFileSync(jaLa, "utf8") === texto) {
          resultado.ignorados++;
          return;
        }
        const ocupado = (t: string) =>
          this.indice.porChave(chaveDoTitulo(t)).length > 0 ||
          chavesNovas.has(chaveDoTitulo(t)) ||
          fs.existsSync(resolverDentro(this.raiz, caminhoDaNota(pastaRel, t)));
        const livre = nomeLivre(titulo, ocupado);
        if (livre !== titulo) resultado.renomeadas++;
        chavesNovas.add(chaveDoTitulo(livre));
        const abs = resolverDentro(this.raiz, caminhoDaNota(pastaRel, livre));
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        escreverAtomico(abs, texto, true);
        resultado.notas++;
      } else if (ehImagem(nome) && arquivo.dados.byteLength <= LIMITE_ANEXO && pareceImagem(arquivo.dados)) {
        // Mantém o nome e a estrutura para os links relativos das notas importadas continuarem valendo.
        const limpo = nome.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").trim();
        const abs = resolverDentro(this.raiz, `${pastaRel}/${limpo}`);
        if (fs.existsSync(abs)) {
          resultado.ignorados++;
          return;
        }
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, arquivo.dados, { flag: "wx" });
        resultado.imagens++;
      } else resultado.ignorados++;
    });
    this.sincronizar();
    return resultado;
  }

  /** Importa uma pasta do computador (usado pelo comando npm run importar). */
  importarPasta(origem: string, destino?: string): ResultadoImportacao {
    const abs = path.resolve(origem);
    if (!fs.statSync(abs, { throwIfNoEntry: false })?.isDirectory()) throw new ErroDeUso("Essa pasta não existe.");
    if (dentroDe(abs, this.raiz) || dentroDe(this.raiz, abs)) {
      throw new ErroDeUso("A pasta de origem não pode estar dentro da pasta de notas (nem conter ela).");
    }
    const nomeBase = path.basename(abs);
    const arquivos: ArquivoImportado[] = [];
    for (const rel of listarRecursivo(abs)) {
      if (!ehNota(rel) && !ehImagem(rel)) continue;
      arquivos.push({ caminho: `${nomeBase}/${rel}`, dados: fs.readFileSync(path.join(abs, ...rel.split("/"))) });
    }
    if (!arquivos.length) throw new ErroDeUso("Não achei arquivos .md nem imagens nessa pasta.");
    return this.importar(arquivos, { destino });
  }

  /** Todos os arquivos da biblioteca num .zip (sem a pasta interna do app). */
  exportarZip(): Uint8Array {
    const entradas: Record<string, Uint8Array> = {};
    for (const rel of listarRecursivo(this.raiz)) {
      entradas[`ipd-notes/${rel}`] = fs.readFileSync(path.join(this.raiz, ...rel.split("/")));
    }
    if (!Object.keys(entradas).length) entradas["ipd-notes/"] = new Uint8Array();
    return zipSync(entradas, { level: 6 });
  }

  /** Copia a biblioteca para uma pasta nova, como arquivos Markdown comuns. */
  exportarPasta(destino: string): { pasta: string; arquivos: number } {
    const abs = path.resolve(destino);
    if (dentroDe(abs, this.raiz)) throw new ErroDeUso("O destino não pode ficar dentro da pasta de notas.");
    if (fs.existsSync(abs) && fs.readdirSync(abs).length > 0) throw new ErroDeUso("A pasta de destino já existe e não está vazia.");
    const arquivos = listarRecursivo(this.raiz);
    for (const rel of arquivos) {
      const alvo = path.join(abs, ...rel.split("/"));
      fs.mkdirSync(path.dirname(alvo), { recursive: true });
      fs.copyFileSync(path.join(this.raiz, ...rel.split("/")), alvo, fs.constants.COPYFILE_EXCL);
    }
    fs.mkdirSync(abs, { recursive: true });
    return { pasta: abs, arquivos: arquivos.length };
  }

  // ───────────────────────── apoio ─────────────────────────

  listarArquivosDeNota(): string[] {
    return listarRecursivo(this.raiz).filter(ehNota);
  }

  private statSeguro(rel: string): fs.Stats | null {
    try {
      return fs.statSync(resolverDentro(this.raiz, rel));
    } catch {
      return null;
    }
  }

  private relativoValido(caminho: unknown): string {
    if (typeof caminho !== "string") throw new ErroDeUso("Caminho inválido.");
    const rel = normalizar(caminho).replace(/\\/g, "/");
    if (!ehNota(rel)) throw new ErroDeUso("Caminho de nota inválido.");
    resolverDentro(this.raiz, rel);
    return rel;
  }

  private garantirTituloLivre(titulo: string) {
    if (this.indice.porChave(chaveDoTitulo(titulo)).length > 0) {
      throw new JaExiste(`Já existe uma nota chamada “${titulo}”. Use outro nome para os links não se confundirem.`);
    }
  }
}

/** Grava num arquivo temporário e troca de uma vez, para nunca deixar uma nota pela metade. */
export function escreverAtomico(abs: string, texto: string, exclusivo = false) {
  const tmp = `${abs}.${crypto.randomBytes(4).toString("hex")}${SUFIXO_TEMPORARIO}`;
  fs.writeFileSync(tmp, texto, { encoding: "utf8", flag: "wx" });
  try {
    if (exclusivo && fs.existsSync(abs)) throw new JaExiste("Esse arquivo já existe.");
    fs.renameSync(tmp, abs);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

export function ehTemporario(caminho: string): boolean {
  return caminho.endsWith(SUFIXO_TEMPORARIO);
}

/** Lista arquivos (caminhos relativos com "/"), ignorando ocultos, temporários e a pasta interna. */
export function listarRecursivo(raiz: string): string[] {
  const saida: string[] = [];
  const andar = (abs: string, rel: string, profundidade: number) => {
    if (profundidade > 12) return;
    let itens: fs.Dirent[];
    try {
      itens = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of itens) {
      if (item.name.startsWith(".") || item.name === "node_modules" || ehTemporario(item.name)) continue;
      const filhoRel = rel ? `${rel}/${normalizar(item.name)}` : normalizar(item.name);
      const filhoAbs = path.join(abs, item.name);
      if (item.isDirectory()) andar(filhoAbs, filhoRel, profundidade + 1);
      else if (item.isFile()) saida.push(paraPosix(filhoRel));
    }
  };
  andar(raiz, "", 0);
  return saida.sort();
}

function dentroDe(filho: string, pai: string): boolean {
  const rel = path.relative(pai, filho);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function pareceImagem(d: Uint8Array): boolean {
  const comeca = (...bytes: number[]) => bytes.every((b, i) => d[i] === b);
  const texto = (inicio: number, s: string) => [...s].every((c, i) => d[inicio + i] === c.charCodeAt(0));
  return (
    comeca(0x89, 0x50, 0x4e, 0x47) || // png
    comeca(0xff, 0xd8, 0xff) || // jpg
    texto(0, "GIF8") ||
    (texto(0, "RIFF") && texto(8, "WEBP")) ||
    (texto(4, "ftyp") && (texto(8, "avif") || texto(8, "avis")))
  );
}

function tipoDeImagem(caminho: string): string {
  const ext = path.extname(caminho).toLowerCase();
  return (
    { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif" }[
      ext
    ] ?? "application/octet-stream"
  );
}
