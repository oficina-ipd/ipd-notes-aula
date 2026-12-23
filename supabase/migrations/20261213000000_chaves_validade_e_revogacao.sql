-- Chaves pessoais: validade opcional e revogação sem volta.
-- Pela sessão do navegador, a pessoa só consegue revogar as próprias chaves.
-- Trocar o hash, o dono ou a validade, ou desfazer a revogação, fica proibido para todos.

alter table public.ipd_notes_chaves add column if not exists expira_em timestamptz;

alter table public.ipd_notes_chaves drop constraint if exists ipd_notes_chaves_validade;
alter table public.ipd_notes_chaves add constraint ipd_notes_chaves_validade
  check (expira_em is null or expira_em > criada_em);

-- A sessão (authenticated) só mexe em revogada_em. O resto é do servidor.
revoke update on public.ipd_notes_chaves from authenticated;
grant update (revogada_em) on public.ipd_notes_chaves to authenticated;

create or replace function public.ipd_notes_chaves_proteger()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.dono is distinct from old.dono
     or new.hash is distinct from old.hash
     or new.prefixo is distinct from old.prefixo
     or new.criada_em is distinct from old.criada_em
     or new.expira_em is distinct from old.expira_em then
    raise exception 'Chave de acesso não pode ser alterada, só revogada.' using errcode = '42501';
  end if;
  if old.revogada_em is not null then
    if new.revogada_em is null then
      raise exception 'Chave revogada não volta a valer.' using errcode = '42501';
    end if;
    -- Revogar de novo não muda a data da primeira revogação.
    new.revogada_em := old.revogada_em;
  elsif new.revogada_em is not null then
    -- A data da revogação é a do banco, não a que veio no pedido.
    new.revogada_em := now();
  end if;
  return new;
end
$$;

revoke execute on function public.ipd_notes_chaves_proteger() from public, anon, authenticated;

drop trigger if exists ipd_notes_chaves_proteger on public.ipd_notes_chaves;
create trigger ipd_notes_chaves_proteger
  before update on public.ipd_notes_chaves
  for each row execute function public.ipd_notes_chaves_proteger();
