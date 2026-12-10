-- ===========================================================================
-- Auditoria TI — esquema do banco no Supabase
--
-- Como usar: no painel do projeto, abra Database > SQL Editor, cole este
-- arquivo inteiro e execute uma vez. Pode ser executado novamente sem erro
-- (as tabelas, políticas e funções são recriadas).
--
-- Regras aplicadas:
--   - Só usuários autenticados leem ou gravam dados.
--   - Cada auditoria guarda quem a enviou (enviado_por).
--   - O mesmo arquivo não é gravado duas vezes (coluna hash única).
-- ===========================================================================

-- 1. Tabelas ---------------------------------------------------------------

create table if not exists public.auditorias (
  id                uuid primary key default gen_random_uuid(),
  hash              text not null,
  arquivo           text,
  computador        text not null,
  setor             text,
  usuario_execucao  text,
  execucao_elevada  boolean not null default false,
  data_hora_geracao timestamptz,
  schema_version    text,
  relatorio         text,
  total_itens       integer not null default 0,
  aprovados         integer not null default 0,
  em_atencao        integer not null default 0,
  reprovados        integer not null default 0,
  informativos      integer not null default 0,
  enviado_por       uuid references auth.users (id) on delete set null,
  criado_em         timestamptz not null default now(),
  constraint auditorias_hash_uk unique (hash)
);

create table if not exists public.auditoria_itens (
  id           bigserial primary key,
  auditoria_id uuid not null references public.auditorias (id) on delete cascade,
  categoria    text,
  item         text,
  status       text not null,
  detalhes     text,
  data_hora    timestamptz
);

create index if not exists auditorias_computador_data_idx
  on public.auditorias (upper(computador), data_hora_geracao desc);

create index if not exists auditorias_criado_em_idx
  on public.auditorias (criado_em desc);

create index if not exists auditoria_itens_auditoria_idx
  on public.auditoria_itens (auditoria_id);

-- 2. Visão com a auditoria mais recente de cada computador ------------------

create or replace view public.ultimas_auditorias
with (security_invoker = true) as
select distinct on (upper(a.computador))
  a.id,
  a.computador,
  a.setor,
  a.data_hora_geracao,
  a.usuario_execucao,
  a.execucao_elevada,
  a.arquivo,
  a.total_itens,
  a.aprovados,
  a.em_atencao,
  a.reprovados,
  a.informativos,
  a.criado_em
from public.auditorias a
order by upper(a.computador), a.data_hora_geracao desc nulls last, a.criado_em desc;

-- 3. Segurança por linha (RLS) --------------------------------------------

alter table public.auditorias enable row level security;
alter table public.auditoria_itens enable row level security;

drop policy if exists auditorias_leitura on public.auditorias;
create policy auditorias_leitura on public.auditorias
  for select to authenticated using (true);

drop policy if exists auditorias_insercao on public.auditorias;
create policy auditorias_insercao on public.auditorias
  for insert to authenticated with check (enviado_por = auth.uid());

drop policy if exists itens_leitura on public.auditoria_itens;
create policy itens_leitura on public.auditoria_itens
  for select to authenticated using (true);

drop policy if exists itens_insercao on public.auditoria_itens;
create policy itens_insercao on public.auditoria_itens
  for insert to authenticated
  with check (exists (
    select 1 from public.auditorias a
    where a.id = auditoria_id and a.enviado_por = auth.uid()
  ));

-- 4. Permissões ------------------------------------------------------------

grant usage on schema public to authenticated;
grant select, insert on public.auditorias to authenticated;
grant select, insert on public.auditoria_itens to authenticated;
grant usage, select on sequence public.auditoria_itens_id_seq to authenticated;
grant select on public.ultimas_auditorias to authenticated;

-- 5. Envio de uma auditoria (grava o cabeçalho e os itens de uma vez) ------

create or replace function public.registrar_auditoria(payload jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_hash    text := nullif(payload ->> 'hash', '');
  v_id      uuid;
  v_criado  boolean := true;
  v_item    jsonb;
begin
  if v_hash is null then
    raise exception 'Hash da auditoria ausente.';
  end if;

  insert into public.auditorias (
    hash, arquivo, computador, setor, usuario_execucao, execucao_elevada,
    data_hora_geracao, schema_version, relatorio, total_itens, aprovados,
    em_atencao, reprovados, informativos, enviado_por
  ) values (
    v_hash,
    payload ->> 'arquivo',
    coalesce(nullif(payload ->> 'computador', ''), 'NAO IDENTIFICADO'),
    payload ->> 'setor',
    payload ->> 'usuarioExecucao',
    coalesce((payload ->> 'execucaoElevada')::boolean, false),
    nullif(payload ->> 'dataHoraGeracao', '')::timestamptz,
    payload ->> 'schemaVersion',
    payload ->> 'relatorio',
    coalesce((payload ->> 'totalItens')::integer, 0),
    coalesce((payload ->> 'aprovados')::integer, 0),
    coalesce((payload ->> 'emAtencao')::integer, 0),
    coalesce((payload ->> 'reprovados')::integer, 0),
    coalesce((payload ->> 'informativos')::integer, 0),
    auth.uid()
  )
  on conflict (hash) do nothing
  returning id into v_id;

  if v_id is null then
    select id into v_id from public.auditorias where hash = v_hash;
    v_criado := false;
    return jsonb_build_object('id', v_id, 'criado', false);
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(payload -> 'itens', '[]'::jsonb)) loop
    insert into public.auditoria_itens (auditoria_id, categoria, item, status, detalhes, data_hora)
    values (
      v_id,
      v_item ->> 'categoria',
      v_item ->> 'item',
      coalesce(nullif(v_item ->> 'status', ''), 'INFORMATIVO'),
      v_item ->> 'detalhes',
      nullif(v_item ->> 'dataHora', '')::timestamptz
    );
  end loop;

  return jsonb_build_object('id', v_id, 'criado', true);
end;
$$;

revoke all on function public.registrar_auditoria(jsonb) from public;
revoke all on function public.registrar_auditoria(jsonb) from anon;
grant execute on function public.registrar_auditoria(jsonb) to authenticated;

-- 6. Dados consolidados para o dashboard ---------------------------------

create or replace function public.dashboard_nuvem()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with ultimas as (
    select distinct on (upper(a.computador))
      a.id, a.computador, a.setor, a.data_hora_geracao, a.usuario_execucao,
      a.execucao_elevada, a.arquivo, a.aprovados, a.em_atencao,
      a.reprovados, a.informativos
    from public.auditorias a
    order by upper(a.computador), a.data_hora_geracao desc nulls last, a.criado_em desc
  )
  select jsonb_build_object(
    'gerado', now(),
    'totalRelatorios', (select count(*) from public.auditorias),
    'maquinas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'computador', u.computador,
        'setor', u.setor,
        'data', u.data_hora_geracao,
        'usuario', u.usuario_execucao,
        'elevada', u.execucao_elevada,
        'arquivo', u.arquivo,
        'aprovados', u.aprovados,
        'atencao', u.em_atencao,
        'reprovados', u.reprovados,
        'informativos', u.informativos,
        'falhas', coalesce((
          select jsonb_agg(distinct coalesce(
            nullif(i.item, ''),
            nullif(i.categoria, ''),
            'Verificação não identificada'
          ))
          from public.auditoria_itens i
          where i.auditoria_id = u.id
            and upper(trim(i.status)) = 'REPROVADO'
        ), '[]'::jsonb)
      ) order by upper(u.computador))
      from ultimas u
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.dashboard_nuvem() from public;
revoke all on function public.dashboard_nuvem() from anon;
grant execute on function public.dashboard_nuvem() to authenticated;
