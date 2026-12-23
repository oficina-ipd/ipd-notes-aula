-- Uma linha só: a última vez que o site perguntou se há versão nova.
-- Não guarda nota, nem a chave da compra.

create table if not exists public.ipd_notes_aviso_versao (
  id int primary key default 1,
  versao_instalada text not null default '',
  versao_nova text,
  conferida_em timestamptz not null default now(),
  constraint ipd_notes_aviso_versao_so_uma check (id = 1)
);

alter table public.ipd_notes_aviso_versao enable row level security;
