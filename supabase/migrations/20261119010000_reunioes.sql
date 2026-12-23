-- ipd-notes · reuniões (módulo portado do Donos Reuniões)
--
-- Migração ADITIVA sobre as tabelas que o Donos Reuniões já criou e ainda usa
-- (public.reunioes, public.recortes, bucket "gravacoes"). Nada é apagado nem
-- renomeado, e nenhuma coluna nova é obrigatória, para o app antigo continuar
-- funcionando nas mesmas tabelas enquanto os dois convivem.
--
-- O que muda:
--   1. cada reunião e cada recorte ganha um dono (auth.users), como as notas;
--   2. a reunião guarda onde está a nota gerada (nota_caminho) e o hash dela
--      como o app gerou (nota_hash), para nunca sobrescrever nota editada;
--   3. o slug deixa de ser único no banco inteiro e passa a ser único por dono.
--
-- Pode rodar mais de uma vez. Em banco novo (sem o Donos Reuniões), cria tudo.

create extension if not exists pg_trgm with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- ───────────── banco novo: mesma estrutura do Donos Reuniões ─────────────
-- (em banco que já tem as tabelas, estes "if not exists" não fazem nada)

create table if not exists public.reunioes (
  id uuid primary key default gen_random_uuid(),
  slug text not null,
  titulo text not null,
  titulo_fixo boolean not null default false,
  data date not null default (now() at time zone 'America/Sao_Paulo')::date,
  modelo text not null default 'padrao',
  duracao_seg integer,
  status text not null default 'aguardando_envio'
    check (status in ('aguardando_envio', 'transcrevendo', 'resumindo', 'pronta', 'erro')),
  erro text,
  arquivo_original text,
  audio_path text,
  audio_mime text,
  audio_bytes bigint,
  audio_apagado_em timestamptz,
  transcricao_provedor text,
  transcricao_ref text,
  idioma text not null default 'pt',
  participantes text[] not null default '{}',
  falas jsonb not null default '[]'::jsonb,
  resumo jsonb,
  resumo_por text,
  resumo_erro text,
  contato_crm jsonb,
  crm_enviado_em timestamptz,
  tags text[] not null default '{}',
  texto_busca text not null default '',
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists public.recortes (
  id uuid primary key default gen_random_uuid(),
  reuniao_id uuid not null references public.reunioes (id) on delete cascade,
  momento numeric not null,
  inicio numeric not null,
  fim numeric not null,
  texto text,
  token text not null unique default encode(extensions.gen_random_bytes(16), 'hex'),
  criado_em timestamptz not null default now(),
  expira_em timestamptz
);

create index if not exists reunioes_data_idx on public.reunioes (data desc, criado_em desc);
create index if not exists reunioes_status_idx on public.reunioes (status);
create index if not exists reunioes_transcricao_ref_idx on public.reunioes (transcricao_ref);
create index if not exists reunioes_busca_trgm_idx on public.reunioes using gin (texto_busca extensions.gin_trgm_ops);
create index if not exists recortes_reuniao_idx on public.recortes (reuniao_id);

create or replace function public.dr_atualizado_em() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.atualizado_em := now();
  return new;
end $$;

-- Só cria o gatilho se ele ainda não existe (no banco atual ele já está lá e não é tocado).
do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'reunioes_atualizado_em' and tgrelid = 'public.reunioes'::regclass and not tgisinternal
  ) then
    create trigger reunioes_atualizado_em before update on public.reunioes
      for each row execute function public.dr_atualizado_em();
  end if;
end $$;

-- ───────────── 1. dono ─────────────
-- Sem "not null": as linhas que o app antigo criou (e as que ele ainda criar)
-- ficam com dono vazio. O ipd-notes só enxerga linhas com dono.

alter table public.reunioes add column if not exists dono uuid references auth.users (id) on delete cascade;
alter table public.recortes add column if not exists dono uuid references auth.users (id) on delete cascade;

comment on column public.reunioes.dono is 'Quem gravou (auth.users). Vazio = criada pelo Donos Reuniões antigo, invisível no ipd-notes.';
comment on column public.recortes.dono is 'Dono da reunião do recorte. Vazio = criado pelo Donos Reuniões antigo.';

-- ───────────── 2. ligação com a nota ─────────────

alter table public.reunioes add column if not exists nota_caminho text;
alter table public.reunioes add column if not exists nota_hash text;

comment on column public.reunioes.nota_caminho is 'Caminho da nota gerada no ipd-notes (ipd_notes_notas.caminho), ex.: Reuniões/2026-11-18 Título.md';
comment on column public.reunioes.nota_hash is 'Hash da nota como o app gerou. Se a nota tem outro hash, a pessoa editou e o app não sobrescreve.';

-- ───────────── índices por dono ─────────────

create index if not exists reunioes_dono_data_idx on public.reunioes (dono, data desc, criado_em desc);
create index if not exists reunioes_dono_status_idx on public.reunioes (dono, status);
create index if not exists recortes_dono_idx on public.recortes (dono);

-- ───────────── 3. slug único por dono ─────────────
-- Primeiro cria os índices novos, depois solta a regra antiga, para o slug
-- nunca ficar sem proteção. Linhas sem dono (app antigo) continuam com slug
-- único entre si, como sempre foi.

create unique index if not exists reunioes_dono_slug_unico on public.reunioes (dono, slug) where dono is not null;
create unique index if not exists reunioes_slug_sem_dono_unico on public.reunioes (slug) where dono is null;
-- Solta a regra "slug único no banco inteiro" (criada como `slug text not null unique`),
-- seja qual for o nome que o Postgres deu a ela.
do $$
declare
  regra record;
begin
  for regra in
    select con.conname
      from pg_constraint con
     where con.conrelid = 'public.reunioes'::regclass
       and con.contype = 'u'
       and con.conkey = array[(
             select att.attnum from pg_attribute att
              where att.attrelid = 'public.reunioes'::regclass and att.attname = 'slug'
           )]
  loop
    execute format('alter table public.reunioes drop constraint %I', regra.conname);
  end loop;
end $$;

-- ───────────── segurança ─────────────
-- RLS ligado e nenhuma política: o navegador não lê nem grava estas tabelas.
-- Só o servidor acessa (chave secreta), e ele filtra por dono em toda consulta.

alter table public.reunioes enable row level security;
alter table public.recortes enable row level security;
revoke all on public.reunioes, public.recortes from anon, authenticated;

-- Gravações: bucket privado. O upload usa link assinado gerado pelo servidor,
-- no caminho <dono>/<id da reunião>/<arquivo>. Não muda nada num bucket que já existe.
insert into storage.buckets (id, name, public, allowed_mime_types)
values ('gravacoes', 'gravacoes', false, array['audio/*', 'video/*', 'application/octet-stream'])
on conflict (id) do nothing;

-- ───────────── opcional: trazer as reuniões antigas para uma conta ─────────────
-- As reuniões gravadas no Donos Reuniões ficam sem dono e não aparecem no
-- ipd-notes. Para vê-las, rode À MÃO, trocando o e-mail pelo da sua conta. O
-- app antigo continua mostrando as mesmas reuniões, e a nota de cada uma é
-- criada no primeiro clique em Reuniões (ou pela tarefa diária).
--
--   update public.reunioes
--      set dono = (select id from auth.users where email = 'voce@exemplo.com')
--    where dono is null;
--   update public.recortes c
--      set dono = r.dono
--     from public.reunioes r
--    where c.reuniao_id = r.id and c.dono is null and r.dono is not null;
