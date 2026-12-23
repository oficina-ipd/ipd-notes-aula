-- ipd-notes · modo online
-- Tudo com prefixo ipd_notes_ para conviver com outras tabelas do mesmo projeto.
-- Cada linha tem um dono (auth.users). RLS garante que cada pessoa só vê e mexe nas próprias notas.

create extension if not exists unaccent with schema extensions;

-- Texto sem acento e em minúsculas, para a busca achar "reuniao" em "Reunião".
create or replace function public.ipd_notes_sem_acento(t text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$ select lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(t, ''))) $$;

-- ───────────── notas ─────────────
-- Cada linha equivale a um arquivo .md: `texto` é o arquivo inteiro (com o cabeçalho YAML).
-- As outras colunas são calculadas pelo app a partir do texto e servem para listar e buscar.
create table if not exists public.ipd_notes_notas (
  id uuid primary key default gen_random_uuid(),
  dono uuid not null default auth.uid() references auth.users (id) on delete cascade,
  caminho text not null,
  titulo text not null,
  chave text not null,
  pasta text not null default '',
  texto text not null default '',
  tags text[] not null default '{}',
  tags_texto text not null default '',
  fixada boolean not null default false,
  diario boolean not null default false,
  resumo text not null default '',
  hash text not null,
  tamanho integer not null default 0,
  criada_em timestamptz not null default now(),
  atualizada_em timestamptz not null default now(),
  na_lixeira_em timestamptz,
  busca tsvector generated always as (
    setweight(to_tsvector('simple'::regconfig, public.ipd_notes_sem_acento(titulo)), 'A') ||
    setweight(to_tsvector('simple'::regconfig, public.ipd_notes_sem_acento(tags_texto)), 'B') ||
    setweight(to_tsvector('simple'::regconfig, public.ipd_notes_sem_acento(texto)), 'C')
  ) stored,
  constraint ipd_notes_caminho_valido check (
    caminho ~ '\.md$' and caminho !~ '(^|/)\.\.(/|$)' and caminho !~ '^/' and length(caminho) <= 1024
  ),
  constraint ipd_notes_texto_tamanho check (octet_length(texto) <= 5242880)
);

create unique index if not exists ipd_notes_notas_caminho_unico on public.ipd_notes_notas (dono, caminho) where na_lixeira_em is null;
create unique index if not exists ipd_notes_notas_titulo_unico on public.ipd_notes_notas (dono, chave) where na_lixeira_em is null;
create index if not exists ipd_notes_notas_recentes on public.ipd_notes_notas (dono, atualizada_em desc);
create index if not exists ipd_notes_notas_busca on public.ipd_notes_notas using gin (busca);

-- Para o tempo real mandar o caminho antigo quando uma nota é renomeada ou apagada.
alter table public.ipd_notes_notas replica identity full;

-- ───────────── links entre notas ─────────────
create table if not exists public.ipd_notes_links (
  dono uuid not null default auth.uid() references auth.users (id) on delete cascade,
  origem uuid not null references public.ipd_notes_notas (id) on delete cascade,
  alvo_chave text not null,
  alvo_titulo text not null,
  primary key (origem, alvo_chave)
);
create index if not exists ipd_notes_links_alvo on public.ipd_notes_links (dono, alvo_chave);

-- ───────────── anexos (imagens) ─────────────
-- O arquivo fica no Storage em <dono>/<caminho>; esta tabela lista o que existe.
create table if not exists public.ipd_notes_arquivos (
  dono uuid not null default auth.uid() references auth.users (id) on delete cascade,
  caminho text not null,
  tipo text not null,
  tamanho integer not null,
  hash text not null,
  criado_em timestamptz not null default now(),
  primary key (dono, caminho),
  constraint ipd_notes_arquivo_caminho_valido check (caminho !~ '(^|/)\.\.(/|$)' and caminho !~ '^/' and length(caminho) <= 1024)
);

-- ───────────── chaves pessoais (agente pelo MCP e backup) ─────────────
-- Só o hash da chave é guardado. A chave em si aparece uma vez, na hora de criar.
create table if not exists public.ipd_notes_chaves (
  id uuid primary key default gen_random_uuid(),
  dono uuid not null default auth.uid() references auth.users (id) on delete cascade,
  nome text not null check (length(nome) between 1 and 80),
  hash text not null unique,
  prefixo text not null,
  criada_em timestamptz not null default now(),
  usada_em timestamptz,
  revogada_em timestamptz
);

-- ───────────── segurança (RLS) ─────────────
alter table public.ipd_notes_notas enable row level security;
alter table public.ipd_notes_links enable row level security;
alter table public.ipd_notes_arquivos enable row level security;
alter table public.ipd_notes_chaves enable row level security;

revoke all on public.ipd_notes_notas, public.ipd_notes_links, public.ipd_notes_arquivos, public.ipd_notes_chaves from anon;

drop policy if exists "ipd_notes_notas_dono" on public.ipd_notes_notas;
create policy "ipd_notes_notas_dono" on public.ipd_notes_notas
  for all to authenticated
  using (dono = (select auth.uid())) with check (dono = (select auth.uid()));

drop policy if exists "ipd_notes_links_dono" on public.ipd_notes_links;
create policy "ipd_notes_links_dono" on public.ipd_notes_links
  for all to authenticated
  using (dono = (select auth.uid())) with check (dono = (select auth.uid()));

drop policy if exists "ipd_notes_arquivos_dono" on public.ipd_notes_arquivos;
create policy "ipd_notes_arquivos_dono" on public.ipd_notes_arquivos
  for all to authenticated
  using (dono = (select auth.uid())) with check (dono = (select auth.uid()));

-- Chaves: a pessoa vê e revoga as suas; criar é só pelo servidor (que calcula o hash).
drop policy if exists "ipd_notes_chaves_ver" on public.ipd_notes_chaves;
create policy "ipd_notes_chaves_ver" on public.ipd_notes_chaves
  for select to authenticated using (dono = (select auth.uid()));
drop policy if exists "ipd_notes_chaves_revogar" on public.ipd_notes_chaves;
create policy "ipd_notes_chaves_revogar" on public.ipd_notes_chaves
  for update to authenticated
  using (dono = (select auth.uid())) with check (dono = (select auth.uid()));
revoke insert, delete on public.ipd_notes_chaves from authenticated;

-- ───────────── busca ─────────────
-- A consulta chega pronta do app (palavras sem acento com :*), sempre filtrada pelo dono.
create or replace function public.ipd_notes_buscar(p_dono uuid, p_consulta text, p_limite integer default 30)
returns table (id uuid, caminho text, titulo text, pasta text, diario boolean, texto text, rank real)
language sql
stable
security invoker
set search_path = ''
as $$
  select n.id, n.caminho, n.titulo, n.pasta, n.diario, n.texto, ts_rank(n.busca, q) as rank
  from public.ipd_notes_notas n, to_tsquery('simple'::regconfig, p_consulta) q
  where n.dono = p_dono and n.na_lixeira_em is null and n.busca @@ q
  order by rank desc, n.atualizada_em desc
  limit least(greatest(p_limite, 1), 50)
$$;
revoke execute on function public.ipd_notes_buscar(uuid, text, integer) from anon, public;
grant execute on function public.ipd_notes_buscar(uuid, text, integer) to authenticated, service_role;

-- ───────────── tempo real ─────────────
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'ipd_notes_notas'
     ) then
    alter publication supabase_realtime add table public.ipd_notes_notas;
  end if;
end $$;

-- ───────────── armazenamento das imagens ─────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ipd-notes-anexos', 'ipd-notes-anexos', false, 20971520,
        array['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'])
on conflict (id) do nothing;

drop policy if exists "ipd_notes_anexos_dono" on storage.objects;
create policy "ipd_notes_anexos_dono" on storage.objects
  for all to authenticated
  using (bucket_id = 'ipd-notes-anexos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'ipd-notes-anexos' and (storage.foldername(name))[1] = (select auth.uid())::text);
