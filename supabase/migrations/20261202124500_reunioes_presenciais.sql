-- O fluxo presencial espera a revisão dos falantes antes de gerar a nota.
alter table public.reunioes
  add column if not exists revisar_falantes boolean not null default false,
  add column if not exists identidades jsonb,
  add column if not exists nomes_sugeridos jsonb;

alter table public.reunioes drop constraint if exists reunioes_status_check;
alter table public.reunioes add constraint reunioes_status_check
  check (status in ('aguardando_envio', 'entrando', 'gravando', 'transcrevendo', 'aguardando_identificacao', 'resumindo', 'pronta', 'erro'));
