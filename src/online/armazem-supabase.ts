import type { SupabaseClient } from "@supabase/supabase-js";
import { zipSync } from "fflate";
import type { Armazem } from "../core/armazem";
import { pastaParaContinuar, type ArquivoImportado, type Nota, type OpcoesDeImportacao, type ResultadoImportacao, type ResumoNota } from "../core/cofre";
import type { ResultadoDeBusca } from "../core/indice";
import { derivar, hashDe } from "../core/derivar";
import { Conflito, ErroDeUso, JaExiste, NaoEncontrada } from "../core/erros";
import { juntar, limparTag, separar } from "../core/frontmatter";
import { consultaTsquery, trechoComDestaque } from "../core/busca";
import { redigirCamposSeguros } from "../core/campo-seguro";
import {
  EXTENSOES_DE_IMAGEM,
  PASTA_ANEXOS,
  PASTA_DIARIO,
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
  pastaDoCaminho,
  pastaSegura,
  tituloDoCaminho,
  tituloSeguro,
} from "../core/nomes";
import { extrairTags, reescreverCaminhosRelativos, reescreverLinks, relativoPosix, trechoDaMencao } from "../core/referencias";

const TABELA = "ipd_notes_notas";
const LINKS = "ipd_notes_links";
const ARQUIVOS = "ipd_notes_arquivos";
const BALDE = "ipd-notes-anexos";
const COLUNAS_RESUMO = "id,caminho,titulo,chave,pasta,fixada,diario,atualizada_em,tamanho,hash,resumo,tags";
const LIMITE_NOTA = 5 * 1024 * 1024;
const LIMITE_ANEXO = 20 * 1024 * 1024;
const LIMITE_IMPORTACAO = 300 * 1024 * 1024;

type Linha = {
  id: string;
  caminho: string;
  titulo: string;
  chave: string;
  pasta: string;
  fixada: boolean;
  diario: boolean;
  atualizada_em: string;
  tamanho: number;
  hash: string;
  resumo: string;
  tags: string[];
  texto?: string;
};

type Erro = { code?: string; message: string } | null;

/**
 * O Storage do Supabase só aceita letras sem acento e alguns sinais no nome do arquivo.
 * Tudo fora disso vira "=XX" (bytes UTF-8 em hexadecimal): "Não/Foto às 10.png" → "N=C3=A3o/Foto =C3=A0s 10.png".
 * A tabela ipd_notes_arquivos guarda o caminho de verdade; isto é só o endereço interno do arquivo.
 */
export function chaveNoStorage(dono: string, caminho: string): string {
  const seguro = caminho
    .normalize("NFC")
    .split("/")
    .map((parte) =>
      Array.from(new TextEncoder().encode(parte), (b) => {
        const c = String.fromCharCode(b);
        return /[A-Za-z0-9_\-. ()]/.test(c) ? c : `=${b.toString(16).toUpperCase().padStart(2, "0")}`;
      }).join(""),
    )
    .join("/");
  return `${dono}/${seguro}`;
}

/**
 * Notas no Supabase. Cada linha de ipd_notes_notas equivale a um arquivo .md.
 * Funciona com o cliente da sessão (RLS) ou com o cliente de serviço; nos dois casos
 * toda consulta filtra pelo dono, então uma pessoa nunca alcança notas de outra.
 */
export class ArmazemSupabase implements Armazem {
  readonly tipo = "online" as const;

  constructor(
    private readonly db: SupabaseClient,
    readonly dono: string,
    private readonly rotulo = "Supabase",
  ) {}

  // ───────── apoio ─────────

  private tabela() {
    return this.db.from(TABELA);
  }

  private falhar(erro: Erro, contexto: string): never {
    if (erro?.code === "23505") throw new JaExiste("Já existe uma nota com esse nome. Use outro para os links não se confundirem.");
    if (erro?.code === "23514") throw new ErroDeUso("Nome ou caminho inválido, ou texto grande demais.");
    throw new Error(`Falha no banco ao ${contexto}: ${erro?.message ?? "erro desconhecido"}`);
  }

  private validarCaminho(caminho: unknown): string {
    if (typeof caminho !== "string") throw new ErroDeUso("Caminho inválido.");
    const rel = normalizar(caminho).replace(/\\/g, "/");
    if (!ehNota(rel) || rel.startsWith("/") || rel.split("/").some((p) => p === ".." || p === "" || p.startsWith(".")) || rel.length > 1024) {
      throw new ErroDeUso("Caminho de nota inválido.");
    }
    return rel;
  }

  private paraResumo(l: Linha): ResumoNota {
    return {
      caminho: l.caminho,
      titulo: l.titulo,
      chave: l.chave,
      pasta: l.pasta,
      fixada: l.fixada,
      diario: l.diario,
      atualizada: Date.parse(l.atualizada_em),
      tamanho: l.tamanho,
      hash: l.hash,
      resumo: l.resumo,
      tags: l.tags ?? [],
    };
  }

  private async linhaPorCaminho(rel: string): Promise<(Linha & { texto: string }) | null> {
    const { data, error } = await this.tabela()
      .select(`${COLUNAS_RESUMO},texto`)
      .eq("dono", this.dono)
      .eq("caminho", rel)
      .is("na_lixeira_em", null)
      .maybeSingle();
    if (error) this.falhar(error, "ler a nota");
    return data as (Linha & { texto: string }) | null;
  }

  private async caminhosPorChave(chave: string): Promise<string[]> {
    const { data, error } = await this.tabela().select("caminho").eq("dono", this.dono).eq("chave", chave).is("na_lixeira_em", null);
    if (error) this.falhar(error, "procurar a nota");
    return (data ?? []).map((l) => l.caminho as string).sort((a, b) => a.length - b.length || a.localeCompare(b));
  }

  private colunasDe(rel: string, texto: string) {
    if (Buffer.byteLength(texto) > LIMITE_NOTA) throw new ErroDeUso("Texto grande demais para uma nota (máximo 5 MB).");
    const d = derivar(rel, texto);
    return {
      derivados: d,
      colunas: {
        caminho: rel,
        titulo: d.titulo,
        chave: d.chave,
        pasta: d.pasta,
        texto,
        tags: d.tags,
        tags_texto: d.tags.join(" "),
        fixada: d.fixada,
        diario: d.diario,
        resumo: d.resumo,
        hash: d.hash,
        tamanho: Buffer.byteLength(texto),
      },
    };
  }

  private async gravarLinks(id: string, links: Array<{ chave: string; titulo: string }>) {
    const apagar = await this.db.from(LINKS).delete().eq("dono", this.dono).eq("origem", id);
    if (apagar.error) this.falhar(apagar.error, "atualizar os links");
    if (!links.length) return;
    const inserir = await this.db
      .from(LINKS)
      .insert(links.map((l) => ({ dono: this.dono, origem: id, alvo_chave: l.chave, alvo_titulo: l.titulo })));
    if (inserir.error) this.falhar(inserir.error, "atualizar os links");
  }

  /** Cria a linha de uma nota. */
  private async inserir(rel: string, texto: string): Promise<string> {
    const { colunas, derivados } = this.colunasDe(rel, texto);
    const { data, error } = await this.tabela()
      .insert({ ...colunas, dono: this.dono })
      .select("id")
      .single();
    if (error) this.falhar(error, "criar a nota");
    await this.gravarLinks(data.id as string, derivados.links);
    return data.id as string;
  }

  /** Cria várias notas de uma vez (importação). Se o bloco falhar, tenta uma a uma para salvar o que der. */
  private async inserirVarias(notas: Array<{ rel: string; texto: string }>): Promise<number> {
    let criadas = 0;
    for (let de = 0; de < notas.length; de += 50) {
      const parte = notas.slice(de, de + 50).map((n) => ({ rel: n.rel, ...this.colunasDe(n.rel, n.texto) }));
      const { data, error } = await this.tabela()
        .insert(parte.map((p) => ({ ...p.colunas, dono: this.dono })))
        .select("id,caminho");
      if (error) {
        for (const p of parte) {
          try {
            await this.inserir(p.rel, p.colunas.texto);
            criadas++;
          } catch (e) {
            console.error("[ipd-notes] nota não importada:", p.rel, e instanceof Error ? e.message : e);
          }
        }
        continue;
      }
      const idPorCaminho = new Map((data ?? []).map((l) => [l.caminho as string, l.id as string]));
      const links = parte.flatMap((p) => {
        const id = idPorCaminho.get(p.rel);
        return id ? p.derivados.links.map((l) => ({ dono: this.dono, origem: id, alvo_chave: l.chave, alvo_titulo: l.titulo })) : [];
      });
      for (let i = 0; i < links.length; i += 500) {
        const r = await this.db.from(LINKS).insert(links.slice(i, i + 500));
        if (r.error) this.falhar(r.error, "gravar as ligações");
      }
      criadas += data?.length ?? 0;
    }
    return criadas;
  }

  /** Troca o texto (e o caminho, se mudar) só se a versão no banco ainda for `hashAtual`. */
  private async atualizar(id: string, rel: string, texto: string, hashAtual: string): Promise<void> {
    const { colunas, derivados } = this.colunasDe(rel, texto);
    const { data, error } = await this.tabela()
      .update({ ...colunas, atualizada_em: new Date().toISOString() })
      .eq("dono", this.dono)
      .eq("id", id)
      .eq("hash", hashAtual)
      .is("na_lixeira_em", null)
      .select("id");
    if (error) this.falhar(error, "salvar a nota");
    if (!data?.length) {
      const { data: atual } = await this.tabela().select("caminho,texto").eq("dono", this.dono).eq("id", id).is("na_lixeira_em", null).maybeSingle();
      if (!atual) throw new NaoEncontrada();
      const d = derivar(atual.caminho as string, atual.texto as string);
      throw new Conflito({ corpo: d.corpo, hash: d.hash, tags: d.tags, fixada: d.fixada });
    }
    await this.gravarLinks(id, derivados.links);
  }

  // ───────── leitura ─────────

  async descricao() {
    const { count, error } = await this.tabela().select("id", { count: "exact", head: true }).eq("dono", this.dono).is("na_lixeira_em", null);
    if (error) this.falhar(error, "contar as notas");
    return { onde: this.rotulo, total: count ?? 0 };
  }

  async listar(): Promise<ResumoNota[]> {
    const saida: ResumoNota[] = [];
    for (let de = 0; ; de += 1000) {
      const { data, error } = await this.tabela()
        .select(COLUNAS_RESUMO)
        .eq("dono", this.dono)
        .is("na_lixeira_em", null)
        .order("atualizada_em", { ascending: false })
        .range(de, de + 999);
      if (error) this.falhar(error, "listar as notas");
      saida.push(...(data as Linha[]).map((l) => this.paraResumo(l)));
      if (!data || data.length < 1000) break;
    }
    return saida;
  }

  async pastas(): Promise<string[]> {
    const pastas = new Set<string>();
    for (const n of await this.listar()) {
      const partes = n.pasta ? n.pasta.split("/") : [];
      for (let i = 1; i <= partes.length; i++) pastas.add(partes.slice(0, i).join("/"));
    }
    pastas.delete(PASTA_ANEXOS);
    return [...pastas].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }

  async tags() {
    const contagem = new Map<string, number>();
    for (const n of await this.listar()) for (const t of n.tags) contagem.set(t, (contagem.get(t) ?? 0) + 1);
    return [...contagem.entries()].map(([tag, total]) => ({ tag, total })).sort((a, b) => a.tag.localeCompare(b.tag));
  }

  async naoResolvidos() {
    const existentes = new Set((await this.listar()).map((n) => n.chave));
    const { data, error } = await this.db.from(LINKS).select("origem,alvo_chave,alvo_titulo").eq("dono", this.dono).limit(20000);
    if (error) this.falhar(error, "ler os links");
    const grupos = new Map<string, { titulo: string; origens: Set<string> }>();
    for (const l of data ?? []) {
      if (existentes.has(l.alvo_chave)) continue;
      const g = grupos.get(l.alvo_chave) ?? { titulo: l.alvo_titulo, origens: new Set<string>() };
      g.origens.add(l.origem);
      if (l.alvo_titulo < g.titulo) g.titulo = l.alvo_titulo;
      grupos.set(l.alvo_chave, g);
    }
    return [...grupos.values()].map((g) => ({ titulo: g.titulo, origens: g.origens.size })).sort((a, b) => a.titulo.localeCompare(b.titulo));
  }

  async ligacoes() {
    const saida: Array<{ origem: string; alvoChave: string; alvoTitulo: string }> = [];
    for (let de = 0; ; de += 1000) {
      const { data, error } = await this.db
        .from(LINKS)
        .select("alvo_chave,alvo_titulo,nota:ipd_notes_notas!inner(caminho,na_lixeira_em)")
        .eq("dono", this.dono)
        .is("nota.na_lixeira_em", null)
        .range(de, de + 999);
      if (error) this.falhar(error, "ler as ligações");
      for (const l of (data ?? []) as unknown as Array<{ alvo_chave: string; alvo_titulo: string; nota: { caminho: string } }>) {
        saida.push({ origem: l.nota.caminho, alvoChave: l.alvo_chave, alvoTitulo: l.alvo_titulo });
      }
      if (!data || data.length < 1000) break;
    }
    return saida;
  }

  async ler(caminho: string): Promise<Nota> {
    const rel = this.validarCaminho(caminho);
    const linha = await this.linhaPorCaminho(rel);
    if (!linha) throw new NaoEncontrada();
    const d = derivar(rel, linha.texto);
    const donos = await this.caminhosPorChave(d.chave);
    const recebeLinks = donos.length === 0 || donos[0] === rel;

    let backlinks: Nota["backlinks"] = [];
    if (recebeLinks) {
      const { data: links, error } = await this.db.from(LINKS).select("origem").eq("dono", this.dono).eq("alvo_chave", d.chave);
      if (error) this.falhar(error, "ler quem cita a nota");
      const ids = [...new Set((links ?? []).map((l) => l.origem as string))].filter((id) => id !== linha.id);
      if (ids.length) {
        const { data: origens, error: e2 } = await this.tabela()
          .select("caminho,titulo,texto")
          .eq("dono", this.dono)
          .in("id", ids.slice(0, 500))
          .is("na_lixeira_em", null);
        if (e2) this.falhar(e2, "ler quem cita a nota");
        backlinks = (origens ?? [])
          .map((o) => ({ caminho: o.caminho as string, titulo: o.titulo as string, trecho: trechoDaMencao(separar(o.texto as string).corpo, d.titulo) }))
          .sort((a, b) => a.caminho.localeCompare(b.caminho));
      }
    }

    const todos = d.links.length ? await this.listar() : [];
    const links = d.links.map((l) => {
      const candidatos = todos.filter((n) => n.chave === l.chave).sort((a, b) => a.caminho.length - b.caminho.length || a.caminho.localeCompare(b.caminho));
      const alvo = candidatos.find((n) => n.pasta === d.pasta) ?? candidatos[0];
      return { titulo: l.titulo, caminho: alvo?.caminho ?? null };
    });

    return {
      caminho: rel,
      titulo: d.titulo,
      pasta: d.pasta,
      corpo: d.corpo,
      tags: d.tags,
      tagsDoCabecalho: d.tagsDoCabecalho,
      fixada: d.fixada,
      reuniao: d.reuniao,
      hash: d.hash,
      atualizada: Date.parse(linha.atualizada_em),
      diario: d.diario,
      cabecalhoInvalido: d.cabecalhoInvalido,
      backlinks,
      links,
    };
  }

  async resolverTitulo(titulo: string, pastaDeOrigem = ""): Promise<string | null> {
    const candidatos = await this.caminhosPorChave(chaveDoTitulo(titulo));
    if (!candidatos.length) return null;
    return candidatos.find((c) => pastaDoCaminho(c) === pastaDeOrigem) ?? candidatos[0];
  }

  async buscar(texto: string, limite = 30): Promise<ResultadoDeBusca[]> {
    const consulta = consultaTsquery(texto);
    if (!consulta) return [];
    const { data, error } = await this.db.rpc("ipd_notes_buscar", { p_dono: this.dono, p_consulta: consulta, p_limite: limite });
    if (error) this.falhar(error, "buscar");
    return ((data ?? []) as Array<{ caminho: string; titulo: string; pasta: string; diario: boolean; texto: string }>).map((r) => ({
      caminho: r.caminho,
      titulo: r.titulo,
      pasta: r.pasta,
      diario: r.diario,
      trecho: trechoComDestaque(redigirCamposSeguros(separar(r.texto).corpo), texto),
    }));
  }

  // ───────── escrita ─────────

  async criar(entrada: { titulo: unknown; pasta?: unknown; corpo?: unknown; tags?: string[] }): Promise<Nota> {
    const titulo = tituloSeguro(entrada.titulo);
    const pasta = pastaSegura(entrada.pasta);
    if (pasta.split("/")[0] === PASTA_ANEXOS) throw new ErroDeUso("A pasta de anexos é só para imagens.");
    const corpo = typeof entrada.corpo === "string" ? entrada.corpo : "";
    const rel = caminhoDaNota(pasta, titulo);
    if ((await this.caminhosPorChave(chaveDoTitulo(titulo))).length) {
      throw new JaExiste(`Já existe uma nota chamada “${titulo}”. Use outro nome para os links não se confundirem.`);
    }
    const texto = entrada.tags?.length ? juntar({ bruto: null, invalido: false }, corpo, { tags: entrada.tags }) : corpo;
    await this.inserir(rel, texto);
    return this.ler(rel);
  }

  async salvar(entrada: { caminho: string; corpo?: string; tags?: string[]; fixada?: boolean; baseHash: string; forcar?: boolean }): Promise<Nota> {
    const rel = this.validarCaminho(entrada.caminho);
    const linha = await this.linhaPorCaminho(rel);
    if (!linha) throw new NaoEncontrada();
    const sep = separar(linha.texto);
    if (linha.hash !== entrada.baseHash && !entrada.forcar) {
      const d = derivar(rel, linha.texto);
      throw new Conflito({ corpo: d.corpo, hash: d.hash, tags: d.tags, fixada: d.fixada });
    }
    const corpo = entrada.corpo ?? sep.corpo;
    if (sep.invalido && (entrada.tags !== undefined || entrada.fixada !== undefined)) {
      throw new ErroDeUso("O cabeçalho desta nota está com erro de formatação. Corrija no modo texto para mudar tags ou fixar.");
    }
    const novo = juntar(sep, corpo, {
      ...(entrada.tags !== undefined ? { tags: entrada.tags.filter((t) => !extrairTags(corpo).includes(limparTag(t))) } : {}),
      ...(entrada.fixada !== undefined ? { fixada: entrada.fixada } : {}),
    });
    if (novo !== linha.texto) await this.atualizar(linha.id, rel, novo, linha.hash);
    return this.ler(rel);
  }

  async renomear(caminho: string, novoTitulo: unknown) {
    const rel = this.validarCaminho(caminho);
    const titulo = tituloSeguro(novoTitulo);
    const antigo = tituloDoCaminho(rel);
    if (ehNotaDoDiario(rel)) throw new ErroDeUso("Notas do diário são nomeadas pela data. Mova a nota para outra pasta antes de renomear.");
    const linha = await this.linhaPorCaminho(rel);
    if (!linha) throw new NaoEncontrada();
    if (titulo === antigo) return { nota: await this.ler(rel), notasAtualizadas: 0 };
    const chaveAntiga = chaveDoTitulo(antigo);
    const mudaSoMaiuscula = chaveDoTitulo(titulo) === chaveAntiga;
    if (!mudaSoMaiuscula && (await this.caminhosPorChave(chaveDoTitulo(titulo))).length) {
      throw new JaExiste(`Já existe uma nota chamada “${titulo}”. Use outro nome para os links não se confundirem.`);
    }
    const donos = await this.caminhosPorChave(chaveAntiga);
    const novoRel = caminhoDaNota(pastaDoCaminho(rel), titulo);
    await this.atualizar(linha.id, novoRel, linha.texto, linha.hash);

    let notasAtualizadas = 0;
    if (donos.length <= 1) {
      const { data: links, error } = await this.db.from(LINKS).select("origem").eq("dono", this.dono).eq("alvo_chave", chaveAntiga);
      if (error) this.falhar(error, "atualizar os links");
      const ids = [...new Set((links ?? []).map((l) => l.origem as string))];
      if (ids.length) {
        const { data: origens, error: e2 } = await this.tabela().select("id,caminho,texto,hash").eq("dono", this.dono).in("id", ids).is("na_lixeira_em", null);
        if (e2) this.falhar(e2, "atualizar os links");
        for (const o of origens ?? []) {
          const sep = separar(o.texto as string);
          const { texto: corpo, trocas } = reescreverLinks(sep.corpo, antigo, titulo);
          if (!trocas) continue;
          try {
            await this.atualizar(o.id as string, o.caminho as string, juntar(sep, corpo), o.hash as string);
            notasAtualizadas++;
          } catch (e) {
            if (!(e instanceof Conflito)) throw e; // editada agora mesmo em outro lugar: segue com as outras
          }
        }
      }
    }
    return { nota: await this.ler(novoRel), notasAtualizadas };
  }

  async mover(caminho: string, pastaDestino: unknown): Promise<Nota> {
    const rel = this.validarCaminho(caminho);
    const pasta = pastaSegura(pastaDestino);
    if (pasta.split("/")[0] === PASTA_ANEXOS) throw new ErroDeUso("A pasta de anexos é só para imagens.");
    const pastaAntiga = pastaDoCaminho(rel);
    if (pasta === pastaAntiga) return this.ler(rel);
    const linha = await this.linhaPorCaminho(rel);
    if (!linha) throw new NaoEncontrada();
    const novoRel = caminhoDaNota(pasta, tituloDoCaminho(rel));
    const sep = separar(linha.texto);
    const corpo = reescreverCaminhosRelativos(sep.corpo, pastaAntiga, pasta);
    await this.atualizar(linha.id, novoRel, corpo === sep.corpo ? linha.texto : juntar(sep, corpo), linha.hash);
    return this.ler(novoRel);
  }

  async jogarNaLixeira(caminho: string) {
    const rel = this.validarCaminho(caminho);
    const { data, error } = await this.tabela()
      .update({ na_lixeira_em: new Date().toISOString() })
      .eq("dono", this.dono)
      .eq("caminho", rel)
      .is("na_lixeira_em", null)
      .select("id");
    if (error) this.falhar(error, "mover para a lixeira");
    if (!data?.length) throw new NaoEncontrada();
    return { lixeira: "lixeira (dá para restaurar em Biblioteca)" };
  }

  async lixeira(): Promise<Array<{ id: string; caminho: string; quando: number }>> {
    const { data, error } = await this.tabela()
      .select("id,caminho,na_lixeira_em")
      .eq("dono", this.dono)
      .not("na_lixeira_em", "is", null)
      .order("na_lixeira_em", { ascending: false })
      .limit(200);
    if (error) this.falhar(error, "ler a lixeira");
    return (data ?? []).map((l) => ({ id: l.id as string, caminho: l.caminho as string, quando: Date.parse(l.na_lixeira_em as string) }));
  }

  async restaurar(id: string): Promise<Nota> {
    const { data, error } = await this.tabela().select("id,caminho,chave").eq("dono", this.dono).eq("id", id).not("na_lixeira_em", "is", null).maybeSingle();
    if (error) this.falhar(error, "restaurar");
    if (!data) throw new NaoEncontrada("Essa nota não está mais na lixeira.");
    let caminho = data.caminho as string;
    if ((await this.caminhosPorChave(data.chave as string)).length) {
      const pasta = pastaDoCaminho(caminho);
      const titulo = nomeLivre(`${tituloDoCaminho(caminho)} (restaurada)`, () => false);
      caminho = caminhoDaNota(pasta, titulo);
    }
    const d = derivar(caminho, "");
    const r = await this.tabela()
      .update({ na_lixeira_em: null, caminho, titulo: d.titulo, chave: d.chave, atualizada_em: new Date().toISOString() })
      .eq("dono", this.dono)
      .eq("id", id);
    if (r.error) this.falhar(r.error, "restaurar");
    return this.ler(caminho);
  }

  async diario(data = dataLocal()): Promise<Nota> {
    if (!ehDataValida(data)) throw new ErroDeUso("Data inválida. Use o formato AAAA-MM-DD.");
    const rel = `${PASTA_DIARIO}/${data}.md`;
    if (!(await this.linhaPorCaminho(rel))) {
      try {
        await this.inserir(rel, "");
      } catch (e) {
        if (!(e instanceof JaExiste)) throw e; // criada ao mesmo tempo em outro aparelho
      }
    }
    return this.ler(rel);
  }

  async acrescentar(caminho: string, texto: string): Promise<Nota> {
    const rel = this.validarCaminho(caminho);
    const linha = await this.linhaPorCaminho(rel);
    if (!linha) throw new NaoEncontrada();
    const sep = separar(linha.texto);
    const base = sep.corpo.replace(/\s+$/, "");
    const corpo = base ? `${base}\n\n${texto.trim()}\n` : `${texto.trim()}\n`;
    return this.salvar({ caminho: rel, corpo, baseHash: linha.hash });
  }

  // ───────── anexos ─────────

  private async arquivosExistentes(prefixo: string): Promise<Map<string, string>> {
    const { data, error } = await this.db.from(ARQUIVOS).select("caminho,hash").eq("dono", this.dono).like("caminho", `${prefixo}%`).limit(10000);
    if (error) this.falhar(error, "ler os anexos");
    return new Map((data ?? []).map((a) => [a.caminho as string, a.hash as string]));
  }

  private async enviarArquivo(caminho: string, dados: Uint8Array, hash: string) {
    const tipo = tipoDeImagem(caminho);
    const up = await this.db.storage.from(BALDE).upload(chaveNoStorage(this.dono, caminho), dados, { contentType: tipo, upsert: false });
    if (up.error && !/exists|Duplicate/i.test(up.error.message)) throw new Error(`Falha ao enviar a imagem: ${up.error.message}`);
    const r = await this.db.from(ARQUIVOS).upsert({ dono: this.dono, caminho, tipo, tamanho: dados.byteLength, hash });
    if (r.error) this.falhar(r.error, "registrar a imagem");
  }

  async salvarAnexo(nomeOriginal: string, dados: Uint8Array, caminhoDaNotaQueUsa: string) {
    if (dados.byteLength === 0) throw new ErroDeUso("O arquivo está vazio.");
    if (dados.byteLength > LIMITE_ANEXO) throw new ErroDeUso("Imagem grande demais (máximo 20 MB).");
    if (!pareceImagem(dados)) throw new ErroDeUso("Esse arquivo não parece ser uma imagem.");
    const notaRel = this.validarCaminho(caminhoDaNotaQueUsa);
    const nome = nomeDeAnexo(nomeOriginal);
    const hash = hashDe(dados);
    const existentes = await this.arquivosExistentes(`${PASTA_ANEXOS}/`);
    let final: string | null = null;
    nomeLivre(nome, (n) => {
      const h = existentes.get(`${PASTA_ANEXOS}/${n}`);
      if (h === undefined) return false;
      if (h === hash) final = n;
      return final === null;
    });
    if (final === null) {
      final = nomeLivre(nome, (n) => existentes.has(`${PASTA_ANEXOS}/${n}`));
      await this.enviarArquivo(`${PASTA_ANEXOS}/${final}`, dados, hash);
    }
    const arquivo = `${PASTA_ANEXOS}/${final}`;
    const relativo = relativoPosix(pastaDoCaminho(notaRel), arquivo)
      .split("/")
      .map((p) => (p === ".." ? p : encodeURIComponent(p)))
      .join("/");
    return { arquivo, relativo };
  }

  async lerImagem(caminho: string) {
    const rel = normalizar(caminho);
    if (!ehImagem(rel) || rel.startsWith("/") || rel.split("/").includes("..")) throw new ErroDeUso("Só imagens podem ser abertas por aqui.");
    const { data, error } = await this.db.storage.from(BALDE).download(chaveNoStorage(this.dono, rel));
    if (error || !data) throw new NaoEncontrada("Imagem não encontrada.");
    return { dados: new Uint8Array(await data.arrayBuffer()), tipo: tipoDeImagem(rel) };
  }

  // ───────── importar e exportar ─────────

  async importar(arquivos: ArquivoImportado[], opcoes: OpcoesDeImportacao = {}): Promise<ResultadoImportacao> {
    const { destino = "importadas", continuar } = opcoes;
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
    const notas = await this.listar();
    const pastasUsadas = new Set(notas.map((n) => n.pasta));
    const existentesArq = await this.arquivosExistentes("");
    const pastaFinal =
      pastaParaContinuar(continuar, base) ??
      nomeLivre(`${base}/${nomeDaPasta}`, (p) => [...pastasUsadas].some((u) => u === p || u.startsWith(`${p}/`)) || [...existentesArq.keys()].some((c) => c.startsWith(`${p}/`)));
    const chaves = new Set(notas.map((n) => n.chave));
    const jaImportadas = new Map<string, string[]>();
    for (const n of notas) {
      const k = `${n.pasta}\u0000${n.hash}`;
      jaImportadas.set(k, [...(jaImportadas.get(k) ?? []), n.titulo]);
    }
    const resultado: ResultadoImportacao = { pasta: pastaFinal, notas: 0, imagens: 0, ignorados: 0, renomeadas: 0 };
    const novas: Array<{ rel: string; texto: string }> = [];

    for (let i = 0; i < arquivos.length; i++) {
      const partes = raizComum ? caminhos[i].slice(1) : [...caminhos[i]];
      const nome = partes.pop();
      if (!nome || nome.startsWith(".")) {
        resultado.ignorados++;
        continue;
      }
      let sub: string;
      try {
        sub = pastaSegura(partes.join("/"));
      } catch {
        resultado.ignorados++;
        continue;
      }
      const pastaRel = sub ? `${pastaFinal}/${sub}` : pastaFinal;
      const dados = arquivos[i].dados;
      if (ehNota(nome)) {
        if (dados.byteLength > LIMITE_NOTA) {
          resultado.ignorados++;
          continue;
        }
        let titulo: string;
        try {
          titulo = tituloSeguro(nome.replace(/\.md$/i, ""));
        } catch {
          resultado.ignorados++;
          continue;
        }
        const texto = Buffer.from(dados).toString("utf8").replace(/^\uFEFF/, "");
        // Lote reenviado (a rede falhou no meio): a mesma nota, no mesmo lugar e com o mesmo texto, já entrou.
        // (Vale também para a que entrou com " (2)" no nome por já existir outra igual em outra pasta.)
        const iguais = jaImportadas.get(`${pastaRel}\u0000${hashDe(texto)}`) ?? [];
        if (iguais.some((t) => t === titulo || (t.startsWith(`${titulo} (`) && /\(\d+\)$/.test(t)))) {
          resultado.ignorados++;
          continue;
        }
        const livre = nomeLivre(titulo, (t) => chaves.has(chaveDoTitulo(t)));
        if (livre !== titulo) resultado.renomeadas++;
        chaves.add(chaveDoTitulo(livre));
        novas.push({ rel: caminhoDaNota(pastaRel, livre), texto });
      } else if (ehImagem(nome) && dados.byteLength <= LIMITE_ANEXO && pareceImagem(dados)) {
        const caminho = `${pastaRel}/${nome.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").trim()}`;
        if (existentesArq.has(caminho)) {
          resultado.ignorados++;
          continue;
        }
        try {
          await this.enviarArquivo(caminho, dados, hashDe(dados));
          existentesArq.set(caminho, "");
          resultado.imagens++;
        } catch (e) {
          // Uma imagem que não sobe não pode derrubar as notas do lote.
          console.error("[ipd-notes] imagem não importada:", caminho, e instanceof Error ? e.message : e);
          resultado.ignorados++;
        }
      } else resultado.ignorados++;
    }
    resultado.notas += await this.inserirVarias(novas);
    return resultado;
  }

  async exportarZip(): Promise<Uint8Array> {
    const entradas: Record<string, Uint8Array> = {};
    for (let de = 0; ; de += 500) {
      const { data, error } = await this.tabela().select("caminho,texto").eq("dono", this.dono).is("na_lixeira_em", null).order("caminho").range(de, de + 499);
      if (error) this.falhar(error, "exportar");
      for (const n of data ?? []) entradas[`ipd-notes/${n.caminho}`] = new TextEncoder().encode(n.texto as string);
      if (!data || data.length < 500) break;
    }
    for (const caminho of (await this.arquivosExistentes("")).keys()) {
      const { data } = await this.db.storage.from(BALDE).download(chaveNoStorage(this.dono, caminho));
      if (data) entradas[`ipd-notes/${caminho}`] = new Uint8Array(await data.arrayBuffer());
    }
    if (!Object.keys(entradas).length) entradas["ipd-notes/"] = new Uint8Array();
    return zipSync(entradas, { level: 6 });
  }

  /** Recalcula títulos, tags, resumos e links a partir do texto de cada nota. */
  async reconstruirIndice() {
    let total = 0;
    for (let de = 0; ; de += 200) {
      const { data, error } = await this.tabela().select("id,caminho,texto").eq("dono", this.dono).is("na_lixeira_em", null).order("id").range(de, de + 199);
      if (error) this.falhar(error, "refazer o índice");
      for (const n of data ?? []) {
        const { colunas, derivados } = this.colunasDe(n.caminho as string, n.texto as string);
        const r = await this.tabela().update(colunas).eq("dono", this.dono).eq("id", n.id);
        if (r.error) this.falhar(r.error, "refazer o índice");
        await this.gravarLinks(n.id as string, derivados.links);
        total++;
      }
      if (!data || data.length < 200) break;
    }
    return { total };
  }
}

function pareceImagem(d: Uint8Array): boolean {
  const comeca = (...bytes: number[]) => bytes.every((b, i) => d[i] === b);
  const texto = (inicio: number, s: string) => [...s].every((c, i) => d[inicio + i] === c.charCodeAt(0));
  return (
    comeca(0x89, 0x50, 0x4e, 0x47) ||
    comeca(0xff, 0xd8, 0xff) ||
    texto(0, "GIF8") ||
    (texto(0, "RIFF") && texto(8, "WEBP")) ||
    (texto(4, "ftyp") && (texto(8, "avif") || texto(8, "avis")))
  );
}

function tipoDeImagem(caminho: string): string {
  const ext = caminho.slice(caminho.lastIndexOf(".")).toLowerCase() as (typeof EXTENSOES_DE_IMAGEM)[number];
  return (
    { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif" }[ext] ??
    "application/octet-stream"
  );
}
