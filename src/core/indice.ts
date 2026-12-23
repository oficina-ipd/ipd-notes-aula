import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { consultaDeBusca } from "./busca";

/**
 * Índice SQLite: só uma cópia organizada do que está nos arquivos .md.
 * Pode ser apagado a qualquer momento; o app o recria a partir da pasta de notas.
 */
const VERSAO = "3";

export type LinhaNota = {
  caminho: string;
  titulo: string;
  chave: string;
  pasta: string;
  fixada: boolean;
  diario: boolean;
  atualizada: number;
  tamanho: number;
  hash: string;
  resumo: string;
  tags: string[];
};

export type DadosParaIndice = Omit<LinhaNota, "tags"> & {
  tags: string[];
  corpo: string;
  links: Array<{ chave: string; titulo: string }>;
};

export type ResultadoDeBusca = {
  caminho: string;
  titulo: string;
  pasta: string;
  trecho: string;
  diario: boolean;
};

export class Indice {
  readonly db: DatabaseSync;

  constructor(readonly arquivo: string) {
    if (arquivo !== ":memory:") fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    this.db = abrir(arquivo);
  }

  fechar() {
    try {
      this.db.close();
    } catch {
      /* já fechado */
    }
  }

  limpar() {
    this.db.exec("DELETE FROM notas; DELETE FROM tags; DELETE FROM links; DELETE FROM busca;");
  }

  gravar(d: DadosParaIndice) {
    const db = this.db;
    db.exec("BEGIN");
    try {
      this.apagarSemTransacao(d.caminho);
      db.prepare(
        `INSERT INTO notas (caminho, titulo, chave, pasta, fixada, diario, atualizada, tamanho, hash, resumo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(d.caminho, d.titulo, d.chave, d.pasta, d.fixada ? 1 : 0, d.diario ? 1 : 0, d.atualizada, d.tamanho, d.hash, d.resumo);
      const tag = db.prepare("INSERT OR IGNORE INTO tags (caminho, tag) VALUES (?, ?)");
      for (const t of d.tags) tag.run(d.caminho, t);
      const link = db.prepare("INSERT OR IGNORE INTO links (origem, alvo_chave, alvo_titulo) VALUES (?, ?, ?)");
      for (const l of d.links) link.run(d.caminho, l.chave, l.titulo);
      db.prepare("INSERT INTO busca (caminho, titulo, corpo, tags) VALUES (?, ?, ?, ?)").run(
        d.caminho,
        d.titulo,
        d.corpo,
        d.tags.join(" "),
      );
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }

  apagar(caminho: string) {
    this.db.exec("BEGIN");
    try {
      this.apagarSemTransacao(caminho);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  private apagarSemTransacao(caminho: string) {
    this.db.prepare("DELETE FROM notas WHERE caminho = ?").run(caminho);
    this.db.prepare("DELETE FROM tags WHERE caminho = ?").run(caminho);
    this.db.prepare("DELETE FROM links WHERE origem = ?").run(caminho);
    this.db.prepare("DELETE FROM busca WHERE caminho = ?").run(caminho);
  }

  /** Estado resumido de cada arquivo indexado, para saber o que mudou no disco. */
  assinaturas(): Map<string, { atualizada: number; tamanho: number }> {
    const linhas = this.db.prepare("SELECT caminho, atualizada, tamanho FROM notas").all() as Array<{
      caminho: string;
      atualizada: number;
      tamanho: number;
    }>;
    return new Map(linhas.map((l) => [l.caminho, { atualizada: l.atualizada, tamanho: l.tamanho }]));
  }

  todas(): LinhaNota[] {
    const notas = this.db
      .prepare(
        "SELECT caminho, titulo, chave, pasta, fixada, diario, atualizada, tamanho, hash, resumo FROM notas ORDER BY atualizada DESC",
      )
      .all() as Array<Record<string, unknown>>;
    const tagsPorNota = new Map<string, string[]>();
    for (const t of this.db.prepare("SELECT caminho, tag FROM tags ORDER BY tag").all() as Array<{ caminho: string; tag: string }>) {
      const lista = tagsPorNota.get(t.caminho) ?? [];
      lista.push(t.tag);
      tagsPorNota.set(t.caminho, lista);
    }
    return notas.map((n) => paraLinha(n, tagsPorNota.get(n.caminho as string) ?? []));
  }

  porCaminho(caminho: string): LinhaNota | null {
    const n = this.db
      .prepare("SELECT caminho, titulo, chave, pasta, fixada, diario, atualizada, tamanho, hash, resumo FROM notas WHERE caminho = ?")
      .get(caminho) as Record<string, unknown> | undefined;
    if (!n) return null;
    const tags = (this.db.prepare("SELECT tag FROM tags WHERE caminho = ? ORDER BY tag").all(caminho) as Array<{ tag: string }>).map(
      (t) => t.tag,
    );
    return paraLinha(n, tags);
  }

  porChave(chave: string): string[] {
    return (this.db.prepare("SELECT caminho FROM notas WHERE chave = ? ORDER BY length(caminho), caminho").all(chave) as Array<{
      caminho: string;
    }>).map((l) => l.caminho);
  }

  /** Notas que apontam para um título (chave). */
  origensDe(chave: string): string[] {
    return (this.db
      .prepare("SELECT DISTINCT origem FROM links WHERE alvo_chave = ? ORDER BY origem")
      .all(chave) as Array<{ origem: string }>).map((l) => l.origem);
  }

  linksDe(caminho: string): Array<{ chave: string; titulo: string }> {
    return (this.db.prepare("SELECT alvo_chave AS chave, alvo_titulo AS titulo FROM links WHERE origem = ?").all(caminho) as Array<{
      chave: string;
      titulo: string;
    }>);
  }

  ligacoes(): Array<{ origem: string; alvoChave: string; alvoTitulo: string }> {
    return this.db.prepare("SELECT origem, alvo_chave AS alvoChave, alvo_titulo AS alvoTitulo FROM links").all() as Array<{
      origem: string;
      alvoChave: string;
      alvoTitulo: string;
    }>;
  }

  corpoIndexado(caminho: string): string {
    const l = this.db.prepare("SELECT corpo FROM busca WHERE caminho = ?").get(caminho) as { corpo: string } | undefined;
    return l?.corpo ?? "";
  }

  tags(): Array<{ tag: string; total: number }> {
    return this.db.prepare("SELECT tag, count(*) AS total FROM tags GROUP BY tag ORDER BY tag").all() as Array<{
      tag: string;
      total: number;
    }>;
  }

  /** Links para notas que ainda não existem. */
  naoResolvidos(): Array<{ titulo: string; origens: number }> {
    return this.db
      .prepare(
        `SELECT min(alvo_titulo) AS titulo, count(DISTINCT origem) AS origens FROM links
         WHERE alvo_chave NOT IN (SELECT chave FROM notas) GROUP BY alvo_chave ORDER BY titulo`,
      )
      .all() as Array<{ titulo: string; origens: number }>;
  }

  buscar(texto: string, limite = 30): ResultadoDeBusca[] {
    const consulta = consultaDeBusca(texto);
    if (!consulta) return [];
    const linhas = this.db
      .prepare(
        `SELECT b.caminho AS caminho, b.titulo AS titulo, n.pasta AS pasta, n.diario AS diario,
                snippet(busca, 2, '\u0001', '\u0002', '…', 14) AS trecho
         FROM busca b JOIN notas n ON n.caminho = b.caminho
         WHERE busca MATCH ?
         ORDER BY bm25(busca, 0, 8.0, 1.0, 4.0), n.atualizada DESC
         LIMIT ?`,
      )
      .all(consulta, limite) as Array<Record<string, unknown>>;
    return linhas.map((l) => ({
      caminho: String(l.caminho),
      titulo: String(l.titulo),
      pasta: String(l.pasta),
      trecho: String(l.trecho ?? ""),
      diario: Number(l.diario) === 1,
    }));
  }

  total(): number {
    return (this.db.prepare("SELECT count(*) AS n FROM notas").get() as { n: number }).n;
  }
}

function paraLinha(n: Record<string, unknown>, tags: string[]): LinhaNota {
  return {
    caminho: String(n.caminho),
    titulo: String(n.titulo),
    chave: String(n.chave),
    pasta: String(n.pasta),
    fixada: Number(n.fixada) === 1,
    diario: Number(n.diario) === 1,
    atualizada: Number(n.atualizada),
    tamanho: Number(n.tamanho),
    hash: String(n.hash),
    resumo: String(n.resumo ?? ""),
    tags,
  };
}

function abrir(arquivo: string): DatabaseSync {
  let db = new DatabaseSync(arquivo);
  try {
    preparar(db);
  } catch {
    // Índice corrompido ou de outra versão: apaga e recria. Os dados de verdade estão nos .md.
    db.close();
    if (arquivo !== ":memory:") {
      for (const sufixo of ["", "-wal", "-shm"]) fs.rmSync(arquivo + sufixo, { force: true });
    }
    db = new DatabaseSync(arquivo);
    preparar(db);
  }
  return db;
}

function preparar(db: DatabaseSync) {
  db.exec("PRAGMA busy_timeout = 4000");
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = NORMAL");
  db.exec("CREATE TABLE IF NOT EXISTS meta (chave TEXT PRIMARY KEY, valor TEXT)");
  const versao = db.prepare("SELECT valor FROM meta WHERE chave = 'versao'").get() as { valor: string } | undefined;
  if (versao?.valor !== VERSAO) {
    db.exec(`
      DROP TABLE IF EXISTS notas; DROP TABLE IF EXISTS tags; DROP TABLE IF EXISTS links; DROP TABLE IF EXISTS busca;
      CREATE TABLE notas (
        caminho TEXT PRIMARY KEY, titulo TEXT NOT NULL, chave TEXT NOT NULL, pasta TEXT NOT NULL,
        fixada INTEGER NOT NULL DEFAULT 0, diario INTEGER NOT NULL DEFAULT 0,
        atualizada INTEGER NOT NULL, tamanho INTEGER NOT NULL, hash TEXT NOT NULL, resumo TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX notas_chave ON notas(chave);
      CREATE TABLE tags (caminho TEXT NOT NULL, tag TEXT NOT NULL, PRIMARY KEY (caminho, tag));
      CREATE INDEX tags_tag ON tags(tag);
      CREATE TABLE links (origem TEXT NOT NULL, alvo_chave TEXT NOT NULL, alvo_titulo TEXT NOT NULL, PRIMARY KEY (origem, alvo_chave));
      CREATE INDEX links_alvo ON links(alvo_chave);
      CREATE VIRTUAL TABLE busca USING fts5(caminho UNINDEXED, titulo, corpo, tags, tokenize = 'unicode61 remove_diacritics 2');
    `);
    db.prepare("INSERT OR REPLACE INTO meta (chave, valor) VALUES ('versao', ?)").run(VERSAO);
  }
}
