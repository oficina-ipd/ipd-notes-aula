-- ipd-notes · anotador na chamada e duas agendas Google
--
-- Aditiva. Não apaga reunião, não muda nota e não torna coluna obrigatória
-- para o app antigo: origem nasce como 'arquivo' e o status ganha dois
-- valores novos (entrando, gravando) além dos que já existiam.

alter table public.reunioes add column if not exists origem text not null default 'arquivo';
alter table public.reunioes add column if not exists meet_url text;
alter table public.reunioes add column if not exists meet_codigo text;
alter table public.reunioes add column if not exists captura_ref text;
alter table public.reunioes add column if not exists captura_inicio timestamptz;
alter table public.reunioes add column if not exists captura_erro text;
alter table public.reunioes add column if not exists agenda_evento text;
alter table public.reunioes add column if not exists agenda_inicio timestamptz;
alter table public.reunioes add column if not exists agenda_contas text[] not null default '{}';

comment on column public.reunioes.origem is 'arquivo = gravador ou upload; meet = anotador entrou na chamada.';
comment on column public.reunioes.meet_codigo is 'Código estável da sala (abc-defg-hij, zoom-123…). Único enquanto a captura está aberta.';
comment on column public.reunioes.captura_ref is 'Id do bot na Recall. Não é segredo, mas não vai para o navegador.';
comment on column public.reunioes.agenda_evento is 'Id do evento no Google Calendar, quando o envio saiu da agenda.';
comment on column public.reunioes.agenda_inicio is 'Início da ocorrência. A mesma sala na semana seguinte é outra nota.';

-- status: solta a regra antiga e recria com os dois estados da chamada.
do $$
declare
  regra record;
begin
  for regra in
    select con.conname
      from pg_constraint con
     where con.conrelid = 'public.reunioes'::regclass
       and con.contype = 'c'
       and pg_get_constraintdef(con.oid) ilike '%status in%'
  loop
    execute format('alter table public.reunioes drop constraint %I', regra.conname);
  end loop;
end $$;

alter table public.reunioes drop constraint if exists reunioes_status_check;
alter table public.reunioes add constraint reunioes_status_check
  check (status in ('aguardando_envio', 'entrando', 'gravando', 'transcrevendo', 'resumindo', 'pronta', 'erro'));

alter table public.reunioes drop constraint if exists reunioes_origem_check;
alter table public.reunioes add constraint reunioes_origem_check
  check (origem in ('arquivo', 'meet'));

-- Um anotador por sala enquanto ele está entrando ou gravando.
create unique index if not exists reunioes_meet_ativo
  on public.reunioes (dono, meet_codigo)
  where meet_codigo is not null and status in ('entrando', 'gravando');

-- A mesma ocorrência da agenda não ganha duas notas. Erro pode tentar de novo.
create unique index if not exists reunioes_agenda_aberta
  on public.reunioes (dono, agenda_evento, agenda_inicio)
  where agenda_evento is not null and agenda_inicio is not null
    and status in ('entrando', 'gravando', 'transcrevendo', 'resumindo', 'pronta');

create index if not exists reunioes_captura_ref_idx
  on public.reunioes (captura_ref)
  where captura_ref is not null;

-- Contas Google. O refresh token fica cifrado; o navegador nunca lê esta tabela.
create table if not exists public.google_contas (
  id uuid primary key default gen_random_uuid(),
  dono uuid not null references auth.users (id) on delete cascade,
  email text not null,
  refresh_cifrado text not null,
  escopo text not null default '',
  conectada_em timestamptz not null default now(),
  ultimo_erro text,
  unique (dono, email)
);

comment on table public.google_contas is 'Até duas agendas Google por pessoa. O refresh token está cifrado com a chave do servidor.';
comment on column public.google_contas.refresh_cifrado is 'AES-256-GCM. Nunca devolver em API.';

create index if not exists google_contas_dono_idx on public.google_contas (dono, conectada_em);

alter table public.google_contas enable row level security;
revoke all on public.google_contas from anon, authenticated;
