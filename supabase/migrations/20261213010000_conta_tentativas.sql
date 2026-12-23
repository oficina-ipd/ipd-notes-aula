-- Limite de tentativas do primeiro acesso, do código e do esqueci a senha.
-- Guarda só um hash (do e-mail ou do IP, com o tipo do pedido) e a contagem por janela de tempo.
-- Nem o e-mail nem o IP ficam em texto. Só o servidor (service_role) lê e grava.

create table if not exists public.ipd_notes_conta_tentativas (
  chave text not null check (chave ~ '^[a-f0-9]{64}$'),
  janela timestamptz not null,
  total integer not null default 1 check (total > 0),
  primary key (chave, janela)
);
create index if not exists ipd_notes_conta_tentativas_janela on public.ipd_notes_conta_tentativas (janela);

alter table public.ipd_notes_conta_tentativas enable row level security;
revoke all on public.ipd_notes_conta_tentativas from public, anon, authenticated;
grant select, insert, update, delete on public.ipd_notes_conta_tentativas to service_role;

-- Soma uma tentativa na janela atual e devolve quantas já houve nela.
-- Aproveita para apagar janelas com mais de um dia.
create or replace function public.ipd_notes_conta_tentar(p_chave text, p_janela_seg integer)
returns integer
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_janela timestamptz;
  v_total integer;
begin
  if p_chave is null or p_chave !~ '^[a-f0-9]{64}$' then
    raise exception 'Chave de tentativa inválida.' using errcode = '22023';
  end if;
  if p_janela_seg is null or p_janela_seg < 10 or p_janela_seg > 86400 then
    raise exception 'Janela inválida.' using errcode = '22023';
  end if;
  v_janela := to_timestamp(floor(extract(epoch from now()) / p_janela_seg) * p_janela_seg);
  delete from public.ipd_notes_conta_tentativas where janela < now() - interval '1 day';
  insert into public.ipd_notes_conta_tentativas as t (chave, janela, total)
  values (p_chave, v_janela, 1)
  on conflict (chave, janela) do update set total = t.total + 1
  returning t.total into v_total;
  return v_total;
end
$$;

revoke execute on function public.ipd_notes_conta_tentar(text, integer) from public, anon, authenticated;
grant execute on function public.ipd_notes_conta_tentar(text, integer) to service_role;
