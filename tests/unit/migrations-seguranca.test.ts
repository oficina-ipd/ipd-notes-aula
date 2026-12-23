// Migrations de segurança testadas num Postgres local (PGlite), sem tocar o banco real.
// O PGlite não é dependência do projeto (é grande). Para rodar:
//   PGLITE_MODULE_PATH=/tmp/<pasta>/node_modules/@electric-sql/pglite/dist/index.js npx vitest run tests/unit/migrations-seguranca.test.ts
// Sem a variável, os testes são pulados.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { comandosSql } from "../../scripts/preparar-logica";

const MODULO = process.env.PGLITE_MODULE_PATH?.trim() || "";
const PASTA = path.resolve(__dirname, "../../supabase/migrations");
const BASE = "20261119000000_ipd_notes.sql";
const NOVAS = ["20261213000000_chaves_validade_e_revogacao.sql", "20261213010000_conta_tentativas.sql"];

const DONA = "11111111-1111-4111-8111-111111111111";
const OUTRA = "22222222-2222-4222-8222-222222222222";

// O mínimo do Supabase que as migrations usam: papéis, auth, storage e os grants padrão.
const AMBIENTE = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
create schema extensions;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
`;

type Db = {
  exec: (sql: string) => Promise<unknown>;
  query: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<{ rows: T[] }>;
  close: () => Promise<void>;
};

let db: Db;
const sem = !MODULO;

async function aplicar(arquivo: string) {
  for (const comando of comandosSql(fs.readFileSync(path.join(PASTA, arquivo), "utf8"))) await db.exec(comando);
}

/** Roda como a pessoa logada (authenticated, auth.uid() = dono). */
async function comoDona<T>(fn: () => Promise<T>, dono = DONA): Promise<T> {
  await db.exec(`set request.jwt.claim.sub = '${dono}'; set role authenticated;`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role; reset request.jwt.claim.sub;");
  }
}

async function comoServico<T>(fn: () => Promise<T>): Promise<T> {
  await db.exec("set role service_role;");
  try {
    return await fn();
  } finally {
    await db.exec("reset role;");
  }
}

async function comoAnon<T>(fn: () => Promise<T>): Promise<T> {
  await db.exec("set role anon;");
  try {
    return await fn();
  } finally {
    await db.exec("reset role;");
  }
}

async function chave(nome: string, dono = DONA, extra = "") {
  const hash = `${nome}`.padEnd(64, "0");
  const r = await db.query<{ id: string }>(
    `insert into public.ipd_notes_chaves (dono, nome, hash, prefixo${extra ? ", expira_em" : ""}) values ($1, $2, $3, 'ipdn_abcd'${extra ? `, ${extra}` : ""}) returning id`,
    [dono, nome, hash],
  );
  return r.rows[0].id;
}

describe.skipIf(sem)("migrations de segurança (PGlite)", () => {
  beforeAll(async () => {
    const { PGlite } = (await import(pathToFileURL(MODULO).href)) as { PGlite: new (o?: unknown) => Db };
    const { unaccent } = (await import(pathToFileURL(path.join(path.dirname(MODULO), "contrib", "unaccent.js")).href)) as { unaccent: unknown };
    db = new PGlite({ extensions: { unaccent } });
    await db.exec(AMBIENTE);
    await aplicar(BASE);
    for (const n of NOVAS) await aplicar(n);
    await db.exec(`insert into auth.users (id, email) values ('${DONA}', 'dona@exemplo.com'), ('${OUTRA}', 'outra@exemplo.com');`);
  }, 60_000);

  afterAll(async () => {
    await db?.close();
  });

  it("aplica de novo sem erro (idempotente)", async () => {
    for (const n of NOVAS) await aplicar(n);
  });

  describe("chaves pessoais", () => {
    it("a dona revoga a própria chave e a data vem do banco", async () => {
      const id = await chave("a");
      await comoDona(() => db.query("update public.ipd_notes_chaves set revogada_em = '2999-01-01' where id = $1", [id]));
      const { rows } = await db.query<{ revogada_em: Date }>("select revogada_em from public.ipd_notes_chaves where id = $1", [id]);
      expect(rows[0].revogada_em).not.toBeNull();
      expect(rows[0].revogada_em.getFullYear()).toBeLessThan(2999);
    });

    it("chave revogada não volta a valer, nem pela dona nem pelo servidor", async () => {
      const id = await chave("b");
      await comoDona(() => db.query("update public.ipd_notes_chaves set revogada_em = now() where id = $1", [id]));
      await expect(comoDona(() => db.query("update public.ipd_notes_chaves set revogada_em = null where id = $1", [id]))).rejects.toThrow(/não volta/);
      await expect(comoServico(() => db.query("update public.ipd_notes_chaves set revogada_em = null where id = $1", [id]))).rejects.toThrow(/não volta/);
    });

    it("revogar de novo mantém a data da primeira revogação", async () => {
      const id = await chave("c");
      await comoDona(() => db.query("update public.ipd_notes_chaves set revogada_em = now() where id = $1", [id]));
      const antes = (await db.query<{ revogada_em: Date }>("select revogada_em from public.ipd_notes_chaves where id = $1", [id])).rows[0].revogada_em;
      await db.exec("select pg_sleep(0.01)");
      await comoDona(() => db.query("update public.ipd_notes_chaves set revogada_em = now() + interval '1 hour' where id = $1", [id]));
      const depois = (await db.query<{ revogada_em: Date }>("select revogada_em from public.ipd_notes_chaves where id = $1", [id])).rows[0].revogada_em;
      expect(depois.getTime()).toBe(antes.getTime());
    });

    it("a dona não troca hash, dono, nome, validade nem uso pela sessão", async () => {
      const id = await chave("d");
      for (const coluna of ["hash = repeat('f', 64)", `dono = '${OUTRA}'`, "nome = 'outro'", "expira_em = now() + interval '1 day'", "usada_em = now()", "prefixo = 'x'"]) {
        await expect(comoDona(() => db.query(`update public.ipd_notes_chaves set ${coluna} where id = $1`, [id]))).rejects.toThrow(/permission denied|permissão negada/i);
      }
    });

    it("nem o servidor troca hash, dono ou validade; usada_em continua livre para ele", async () => {
      const id = await chave("e");
      for (const coluna of ["hash = repeat('f', 64)", `dono = '${OUTRA}'`, "expira_em = now() + interval '1 day'"]) {
        await expect(comoServico(() => db.query(`update public.ipd_notes_chaves set ${coluna} where id = $1`, [id]))).rejects.toThrow(/só revogada/);
      }
      await comoServico(() => db.query("update public.ipd_notes_chaves set usada_em = now() where id = $1", [id]));
      const { rows } = await db.query<{ usada_em: Date | null }>("select usada_em from public.ipd_notes_chaves where id = $1", [id]);
      expect(rows[0].usada_em).not.toBeNull();
    });

    it("a sessão não cria, não apaga e não revoga chave de outra pessoa", async () => {
      const alheia = await chave("f", OUTRA);
      await expect(comoDona(() => db.query("insert into public.ipd_notes_chaves (dono, nome, hash, prefixo) values ($1, 'x', repeat('9', 64), 'p')", [DONA]))).rejects.toThrow(/permission denied|permissão negada/i);
      await expect(comoDona(() => db.query("delete from public.ipd_notes_chaves where id = $1", [alheia]))).rejects.toThrow(/permission denied|permissão negada/i);
      await comoDona(() => db.query("update public.ipd_notes_chaves set revogada_em = now() where id = $1", [alheia]));
      const { rows } = await db.query<{ revogada_em: Date | null }>("select revogada_em from public.ipd_notes_chaves where id = $1", [alheia]);
      expect(rows[0].revogada_em).toBeNull();
    });

    it("anon não lê nem mexe nas chaves", async () => {
      await expect(comoAnon(() => db.query("select * from public.ipd_notes_chaves"))).rejects.toThrow(/permission denied|permissão negada/i);
      await expect(comoAnon(() => db.query("update public.ipd_notes_chaves set revogada_em = now()"))).rejects.toThrow(/permission denied|permissão negada/i);
    });

    it("validade opcional: nula vale, futura vale, antes da criação é recusada", async () => {
      await chave("g");
      await chave("h", DONA, "now() + interval '30 days'");
      await expect(chave("i", DONA, "now() - interval '1 day'")).rejects.toThrow(/ipd_notes_chaves_validade/);
      const { rows } = await comoDona(() => db.query<{ expira_em: Date | null }>("select expira_em from public.ipd_notes_chaves where nome = 'h'"));
      expect(rows[0].expira_em).not.toBeNull();
    });
  });

  describe("tentativas da conta", () => {
    const h = (c: string) => c.repeat(64);

    it("soma por chave e por janela, só pelo servidor", async () => {
      const total = async () => (await comoServico(() => db.query<{ n: number }>("select public.ipd_notes_conta_tentar($1, 900) as n", [h("a")]))).rows[0].n;
      expect(await total()).toBe(1);
      expect(await total()).toBe(2);
      expect(await total()).toBe(3);
      const outra = await comoServico(() => db.query<{ n: number }>("select public.ipd_notes_conta_tentar($1, 900) as n", [h("b")]));
      expect(outra.rows[0].n).toBe(1);
    });

    it("anon e authenticated não chamam a função nem leem a tabela", async () => {
      await expect(comoAnon(() => db.query("select public.ipd_notes_conta_tentar($1, 900)", [h("c")]))).rejects.toThrow(/permission denied|permissão negada/i);
      await expect(comoDona(() => db.query("select public.ipd_notes_conta_tentar($1, 900)", [h("c")]))).rejects.toThrow(/permission denied|permissão negada/i);
      await expect(comoAnon(() => db.query("select * from public.ipd_notes_conta_tentativas"))).rejects.toThrow(/permission denied|permissão negada/i);
      await expect(comoDona(() => db.query("select * from public.ipd_notes_conta_tentativas"))).rejects.toThrow(/permission denied|permissão negada/i);
    });

    it("recusa chave que não é hash e janela fora do intervalo", async () => {
      await expect(comoServico(() => db.query("select public.ipd_notes_conta_tentar('dona@exemplo.com', 900)"))).rejects.toThrow(/inválida/);
      await expect(comoServico(() => db.query("select public.ipd_notes_conta_tentar($1, 1)", [h("d")]))).rejects.toThrow(/inválida/);
    });

    it("apaga janelas com mais de um dia", async () => {
      await db.query("insert into public.ipd_notes_conta_tentativas (chave, janela, total) values ($1, now() - interval '2 days', 5)", [h("e")]);
      await comoServico(() => db.query("select public.ipd_notes_conta_tentar($1, 900)", [h("f")]));
      const { rows } = await db.query("select * from public.ipd_notes_conta_tentativas where chave = $1", [h("e")]);
      expect(rows).toHaveLength(0);
    });
  });
});
