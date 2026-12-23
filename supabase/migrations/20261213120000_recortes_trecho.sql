-- ipd-notes · recorte com áudio só do trecho, prazo e cancelamento
--
-- Antes, a página pública /c/<token> recebia um link da gravação INTEIRA e o
-- trecho só era respeitado no player. Agora cada recorte guarda o próprio
-- arquivo, já cortado, no bucket privado "gravacoes":
--   <dono>/<id da reunião>/recortes/<uuid>.wav
-- e a página pública só assina esse arquivo.
--
-- O que muda:
--   1. recortes.trecho_path: onde está o áudio do trecho (escolhido pelo servidor);
--   2. recortes.trecho_pronto_em: quando o servidor conferiu o arquivo enviado.
--      Sem isso o link mostra só o título e a frase;
--   3. regra no banco: o arquivo do trecho fica na pasta do dono e da reunião;
--   4. recorte antigo do ipd-notes que nunca vencia passa a vencer em 30 dias.
--
-- Aditiva e pode rodar mais de uma vez. Linhas sem dono (do Donos Reuniões
-- antigo) não são tocadas.

alter table public.recortes add column if not exists trecho_path text;
alter table public.recortes add column if not exists trecho_pronto_em timestamptz;

comment on column public.recortes.trecho_path is 'Áudio só do trecho no bucket gravacoes: <dono>/<reuniao_id>/recortes/<uuid>.wav. Vazio = recorte antigo, sem áudio no link público.';
comment on column public.recortes.trecho_pronto_em is 'Quando o servidor conferiu o arquivo do trecho. Vazio = o link público não toca áudio.';
comment on column public.recortes.expira_em is 'Quando o link para de valer. O ipd-notes sempre preenche (30 dias por padrão).';

-- O arquivo do trecho só pode estar na pasta do dono e da reunião do próprio recorte.
alter table public.recortes drop constraint if exists recortes_trecho_na_pasta;
alter table public.recortes add constraint recortes_trecho_na_pasta check (
  trecho_path is null
  or (
    dono is not null
    and trecho_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/recortes/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.wav$'
    and starts_with(trecho_path, dono::text || '/' || reuniao_id::text || '/recortes/')
  )
);

-- Cada arquivo de trecho pertence a um recorte só.
create unique index if not exists recortes_trecho_path_unico on public.recortes (trecho_path) where trecho_path is not null;
-- A manutenção diária procura os vencidos.
create index if not exists recortes_expira_idx on public.recortes (expira_em) where dono is not null;

-- Recortes antigos do ipd-notes não tinham prazo: passam a valer mais 30 dias.
update public.recortes
   set expira_em = now() + interval '30 days'
 where dono is not null and expira_em is null;

-- Segurança: igual às outras tabelas de reuniões. RLS ligado e nenhuma política:
-- só o servidor (chave secreta) lê e grava, sempre filtrando por dono.
alter table public.recortes enable row level security;
revoke all on public.recortes from anon, authenticated;
