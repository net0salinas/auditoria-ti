-- ===========================================================================
-- Auditoria TI — esquema do banco no Supabase
--
-- Como usar: no painel do projeto, abra Database > SQL Editor, cole este
-- arquivo inteiro e execute. Pode ser executado novamente sem erro.
--
-- Regras aplicadas:
--   - Só usuários autenticados e com perfil ativo leem ou gravam dados.
--   - Cada auditoria guarda quem a enviou (enviado_por) e quem a executou
--     logado no aplicativo (auditado_por).
--   - O mesmo arquivo não é gravado duas vezes (coluna hash única).
--   - Papéis: tecnico, admin e total (acesso total).
--
-- Depois de rodar, promova o seu usuário para acesso total:
--   update public.perfis set papel = 'total' where email = 'seu@email';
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

-- Perfil de cada usuário. A senha fica em auth.users; aqui ficam nome e papel.
-- O campo login permite entrar com um nome curto (ex.: ti.valdir). Nesse caso o
-- e-mail interno no Supabase é login@auditoria.local.
create table if not exists public.perfis (
  id            uuid primary key references auth.users (id) on delete cascade,
  nome          text,
  email         text,
  login         text,
  papel         text not null default 'tecnico'
                check (papel in ('tecnico', 'admin', 'total')),
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

alter table public.perfis add column if not exists login text;
create unique index if not exists perfis_login_uk
  on public.perfis (lower(login)) where login is not null;

-- Troca de senha obrigatória no primeiro acesso.
-- A coluna nasce falsa para não obrigar quem já usa o aplicativo; contas novas
-- passam a usar o padrão verdadeiro a partir de agora.
alter table public.perfis add column if not exists deve_trocar_senha boolean not null default false;
alter table public.perfis alter column deve_trocar_senha set default true;

create index if not exists auditorias_computador_data_idx
  on public.auditorias (upper(computador), data_hora_geracao desc);

create index if not exists auditorias_criado_em_idx
  on public.auditorias (criado_em desc);

create index if not exists auditoria_itens_auditoria_idx
  on public.auditoria_itens (auditoria_id);

create index if not exists perfis_papel_idx on public.perfis (papel);

-- Pastas para organizar as auditorias enviadas (ex.: "Dezembro 2026").
create table if not exists public.pastas (
  id        uuid primary key default gen_random_uuid(),
  nome      text not null,
  criado_por uuid references auth.users (id) on delete set null,
  criado_em timestamptz not null default now()
);

create unique index if not exists pastas_nome_uk on public.pastas (lower(nome));

alter table public.auditorias
  add column if not exists pasta_id uuid references public.pastas (id) on delete set null;

create index if not exists auditorias_pasta_idx on public.auditorias (pasta_id);

-- Quem auditou: o usuário que estava logado no aplicativo quando a auditoria
-- foi iniciada. A conta do Windows que executou o script (elevada) continua
-- registrada em usuario_execucao.
alter table public.auditorias add column if not exists auditado_por text;

create or replace view public.pastas_com_total
with (security_invoker = true) as
select
  p.id,
  p.nome,
  p.criado_em,
  count(a.id)::integer as total_auditorias
from public.pastas p
left join public.auditorias a on a.pasta_id = p.id
group by p.id, p.nome, p.criado_em;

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

-- 3. Papel do usuário logado ----------------------------------------------

-- SECURITY DEFINER para poder ser usada nas próprias políticas da tabela perfis.
create or replace function public.meu_papel()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select p.papel from public.perfis p where p.id = auth.uid() and p.ativo),
    'nenhum'
  );
$$;

revoke all on function public.meu_papel() from public;
revoke all on function public.meu_papel() from anon;
grant execute on function public.meu_papel() to authenticated;

-- Marca que o usuário já definiu a própria senha. SECURITY DEFINER porque o
-- técnico não tem permissão de alterar a própria linha em perfis (só o papel).
create or replace function public.marcar_senha_alterada()
returns void
language sql
security definer
set search_path = public
as $$
  update public.perfis
  set deve_trocar_senha = false, atualizado_em = now()
  where id = auth.uid();
$$;

revoke all on function public.marcar_senha_alterada() from public;
revoke all on function public.marcar_senha_alterada() from anon;
grant execute on function public.marcar_senha_alterada() to authenticated;

-- Pastas: criação, renomeação e exclusão ------------------------------------

create or replace function public.criar_pasta(p_nome text)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_nome text := btrim(coalesce(p_nome, ''));
  v_id   uuid;
begin
  if length(v_nome) < 2 then
    raise exception 'Informe um nome de pasta com pelo menos 2 caracteres.';
  end if;
  if length(v_nome) > 60 then
    raise exception 'O nome da pasta deve ter no máximo 60 caracteres.';
  end if;
  if not exists (select 1 from public.perfis p where p.id = auth.uid() and p.ativo) then
    raise exception 'Usuário sem perfil ativo.';
  end if;

  insert into public.pastas (nome, criado_por) values (v_nome, auth.uid())
  returning id into v_id;

  return v_id;
exception
  when unique_violation then
    raise exception 'Já existe uma pasta com este nome.';
end;
$$;

create or replace function public.renomear_pasta(p_id uuid, p_nome text)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_nome text := btrim(coalesce(p_nome, ''));
begin
  if public.meu_papel() not in ('admin', 'total') then
    raise exception 'Somente administradores podem renomear pastas.';
  end if;
  if length(v_nome) < 2 then
    raise exception 'Informe um nome de pasta com pelo menos 2 caracteres.';
  end if;
  if length(v_nome) > 60 then
    raise exception 'O nome da pasta deve ter no máximo 60 caracteres.';
  end if;

  update public.pastas set nome = v_nome where id = p_id;
  if not found then
    raise exception 'Pasta não encontrada.';
  end if;
exception
  when unique_violation then
    raise exception 'Já existe uma pasta com este nome.';
end;
$$;

create or replace function public.excluir_pasta(p_id uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  if public.meu_papel() not in ('admin', 'total') then
    raise exception 'Somente administradores podem excluir pastas.';
  end if;

  delete from public.pastas where id = p_id;
  if not found then
    raise exception 'Pasta não encontrada.';
  end if;
end;
$$;

revoke all on function public.criar_pasta(text) from public;
revoke all on function public.criar_pasta(text) from anon;
grant execute on function public.criar_pasta(text) to authenticated;

revoke all on function public.renomear_pasta(uuid, text) from public;
revoke all on function public.renomear_pasta(uuid, text) from anon;
grant execute on function public.renomear_pasta(uuid, text) to authenticated;

revoke all on function public.excluir_pasta(uuid) from public;
revoke all on function public.excluir_pasta(uuid) from anon;
grant execute on function public.excluir_pasta(uuid) to authenticated;

-- Histórico: listagem filtrada e download ---------------------------------

-- A assinatura antiga precisa ser removida: parâmetros novos com valor padrão
-- criariam uma segunda função e o Supabase ficaria em dúvida sobre qual usar.
drop function if exists public.listar_auditorias(date, date, text, uuid, text, integer, integer);

create or replace function public.listar_auditorias(
  p_de date default null,
  p_ate date default null,
  p_setor text default null,
  p_pasta uuid default null,
  p_computador text default null,
  p_limite integer default 50,
  p_offset integer default 0,
  p_ordem text default null,
  p_situacao text default null
)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with filtro as (
    select
      a.id, a.data_hora_geracao, a.computador, a.setor, a.pasta_id,
      a.aprovados, a.em_atencao, a.reprovados, a.total_itens, a.arquivo,
      a.criado_em, a.auditado_por, f.nome as pasta_nome
    from public.auditorias a
    left join public.pastas f on f.id = a.pasta_id
    where (p_de is null or a.data_hora_geracao::date >= p_de)
      and (p_ate is null or a.data_hora_geracao::date <= p_ate)
      and (p_setor is null or upper(a.setor) = upper(p_setor))
      and (p_pasta is null or a.pasta_id = p_pasta)
      and (p_computador is null or a.computador ilike '%' || p_computador || '%')
      and (
        p_situacao is null
        or (p_situacao = 'com_reprovados' and a.reprovados > 0)
        or (p_situacao = 'sem_reprovados' and a.reprovados = 0)
        or (p_situacao = 'com_atencao' and a.em_atencao > 0)
      )
  ),
  pagina as (
    select * from filtro
    order by
      case when p_ordem = 'data_asc' then data_hora_geracao end asc nulls last,
      case when p_ordem = 'computador_asc' then upper(computador) end asc nulls last,
      case when p_ordem = 'computador_desc' then upper(computador) end desc nulls last,
      case when p_ordem = 'setor_asc' then upper(setor) end asc nulls last,
      case when p_ordem = 'setor_desc' then upper(setor) end desc nulls last,
      case when p_ordem = 'auditado_asc' then upper(auditado_por) end asc nulls last,
      case when p_ordem = 'auditado_desc' then upper(auditado_por) end desc nulls last,
      case when p_ordem = 'pasta_asc' then upper(pasta_nome) end asc nulls last,
      case when p_ordem = 'pasta_desc' then upper(pasta_nome) end desc nulls last,
      case when p_ordem = 'aprovados_asc' then aprovados end asc nulls last,
      case when p_ordem = 'aprovados_desc' then aprovados end desc nulls last,
      case when p_ordem = 'atencao_asc' then em_atencao end asc nulls last,
      case when p_ordem = 'atencao_desc' then em_atencao end desc nulls last,
      case when p_ordem = 'reprovados_asc' then reprovados end asc nulls last,
      case when p_ordem = 'reprovados_desc' then reprovados end desc nulls last,
      case when p_ordem = 'itens_asc' then total_itens end asc nulls last,
      case when p_ordem = 'itens_desc' then total_itens end desc nulls last,
      data_hora_geracao desc nulls last,
      criado_em desc
    limit greatest(coalesce(p_limite, 50), 1)
    offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from filtro),
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'data', p.data_hora_geracao,
        'computador', p.computador,
        'setor', p.setor,
        'auditadoPor', p.auditado_por,
        'pastaId', p.pasta_id,
        'pastaNome', p.pasta_nome,
        'aprovados', p.aprovados,
        'atencao', p.em_atencao,
        'reprovados', p.reprovados,
        'totalItens', p.total_itens,
        'arquivo', p.arquivo
      ) order by
        case when p_ordem = 'data_asc' then p.data_hora_geracao end asc nulls last,
        case when p_ordem = 'computador_asc' then upper(p.computador) end asc nulls last,
        case when p_ordem = 'computador_desc' then upper(p.computador) end desc nulls last,
        case when p_ordem = 'setor_asc' then upper(p.setor) end asc nulls last,
        case when p_ordem = 'setor_desc' then upper(p.setor) end desc nulls last,
        case when p_ordem = 'auditado_asc' then upper(p.auditado_por) end asc nulls last,
        case when p_ordem = 'auditado_desc' then upper(p.auditado_por) end desc nulls last,
        case when p_ordem = 'pasta_asc' then upper(p.pasta_nome) end asc nulls last,
        case when p_ordem = 'pasta_desc' then upper(p.pasta_nome) end desc nulls last,
        case when p_ordem = 'aprovados_asc' then p.aprovados end asc nulls last,
        case when p_ordem = 'aprovados_desc' then p.aprovados end desc nulls last,
        case when p_ordem = 'atencao_asc' then p.em_atencao end asc nulls last,
        case when p_ordem = 'atencao_desc' then p.em_atencao end desc nulls last,
        case when p_ordem = 'reprovados_asc' then p.reprovados end asc nulls last,
        case when p_ordem = 'reprovados_desc' then p.reprovados end desc nulls last,
        case when p_ordem = 'itens_asc' then p.total_itens end asc nulls last,
        case when p_ordem = 'itens_desc' then p.total_itens end desc nulls last,
        p.data_hora_geracao desc nulls last, p.criado_em desc)
      from pagina p
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.listar_auditorias(date, date, text, uuid, text, integer, integer, text, text) from public;
revoke all on function public.listar_auditorias(date, date, text, uuid, text, integer, integer, text, text) from anon;
grant execute on function public.listar_auditorias(date, date, text, uuid, text, integer, integer, text, text) to authenticated;

-- Visão da diretoria: contagem por máquina, não por item.
-- "Aprovada" = nenhum item reprovado; itens em atenção não mudam o percentual.
create or replace function public.painel_diretoria(
  p_de date default null,
  p_ate date default null,
  p_pasta uuid default null
)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with base as (
    select a.id, a.computador, a.setor, a.data_hora_geracao, a.criado_em,
           a.em_atencao, a.reprovados
    from public.auditorias a
    where (p_de is null or a.data_hora_geracao::date >= p_de)
      and (p_ate is null or a.data_hora_geracao::date <= p_ate)
      and (p_pasta is null or a.pasta_id = p_pasta)
      and a.data_hora_geracao is not null
  ),
  ultimas as (
    select distinct on (upper(a.computador))
      a.id, a.computador, a.setor, a.data_hora_geracao, a.em_atencao, a.reprovados
    from base a
    order by upper(a.computador), a.data_hora_geracao desc, a.criado_em desc
  ),
  maquinas as (
    select
      u.id,
      u.computador,
      coalesce(nullif(btrim(u.setor), ''), 'Não informado') as setor,
      (u.reprovados = 0) as aprovada,
      (u.em_atencao > 0) as com_atencao
    from ultimas u
  ),
  indicadores as (
    select
      count(*)::integer as auditadas,
      (count(*) filter (where aprovada))::integer as aprovadas,
      (count(*) filter (where not aprovada))::integer as reprovadas,
      (count(*) filter (where com_atencao))::integer as com_atencao,
      coalesce(round(100.0 * count(*) filter (where aprovada) / nullif(count(*), 0), 1), 0) as taxa
    from maquinas
  ),
  por_setor as (
    select
      setor,
      count(*)::integer as maquinas,
      (count(*) filter (where aprovada))::integer as aprovadas,
      (count(*) filter (where not aprovada))::integer as reprovadas,
      round(100.0 * count(*) filter (where aprovada) / count(*), 1) as taxa
    from maquinas
    group by setor
  ),
  por_mes as (
    select
      to_char(date_trunc('month', data_hora_geracao), 'YYYY-MM') as mes,
      count(*)::integer as maquinas,
      (count(*) filter (where reprovados = 0))::integer as aprovadas,
      round(100.0 * count(*) filter (where reprovados = 0) / count(*), 1) as taxa
    from ultimas
    group by 1
  ),
  falhas as (
    select
      u.id as auditoria_id,
      m.setor,
      u.computador,
      coalesce(
        nullif(btrim(i.item), ''),
        nullif(btrim(i.categoria), ''),
        'Verificação não identificada'
      ) as erro
    from ultimas u
    join maquinas m on m.id = u.id
    join public.auditoria_itens i on i.auditoria_id = u.id
    where upper(btrim(i.status)) = 'REPROVADO'
  ),
  top_erros as (
    select
      erro,
      count(distinct computador)::integer as maquinas,
      round(100.0 * count(distinct computador) / nullif((select count(*) from maquinas), 0), 1) as percentual,
      (array_agg(distinct setor order by setor))[1:3] as setores
    from falhas
    group by erro
    order by 2 desc, 1
    limit 8
  ),
  erros_base as (
    select setor, erro, count(distinct computador)::integer as maquinas
    from falhas
    group by setor, erro
  ),
  erros_setor as (
    select
      e.setor, e.erro, e.maquinas,
      round(100.0 * e.maquinas / nullif(s.maquinas, 0), 1) as percentual,
      row_number() over (partition by e.setor order by e.maquinas desc, e.erro) as posicao
    from erros_base e
    join por_setor s on s.setor = e.setor
  )
  select jsonb_build_object(
    'gerado', now(),
    'indicadores', (
      select jsonb_build_object(
        'auditadas', auditadas,
        'aprovadas', aprovadas,
        'reprovadas', reprovadas,
        'comAtencao', com_atencao,
        'taxaAprovacao', taxa
      ) from indicadores
    ),
    'porSetor', coalesce((
      select jsonb_agg(jsonb_build_object(
        'setor', setor,
        'maquinas', maquinas,
        'aprovadas', aprovadas,
        'reprovadas', reprovadas,
        'taxa', taxa
      ) order by maquinas desc, setor)
      from por_setor
    ), '[]'::jsonb),
    'porMes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'mes', mes,
        'maquinas', maquinas,
        'aprovadas', aprovadas,
        'taxa', taxa
      ) order by mes)
      from por_mes
    ), '[]'::jsonb),
    'topErros', coalesce((
      select jsonb_agg(jsonb_build_object(
        'erro', erro,
        'maquinas', maquinas,
        'percentual', percentual,
        'setores', to_jsonb(setores)
      ) order by maquinas desc, erro)
      from top_erros
    ), '[]'::jsonb),
    'errosPorSetor', coalesce((
      select jsonb_agg(jsonb_build_object(
        'setor', setor,
        'erro', erro,
        'maquinas', maquinas,
        'percentual', percentual
      ) order by setor, posicao)
      from erros_setor
      where posicao <= 3
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.painel_diretoria(date, date, uuid) from public;
revoke all on function public.painel_diretoria(date, date, uuid) from anon;
grant execute on function public.painel_diretoria(date, date, uuid) to authenticated;


-- Move auditorias para uma pasta (ou para "Sem pasta", com p_pasta nulo).
-- SECURITY DEFINER porque a tabela não permite UPDATE direto, evitando que
-- alguém altere outras colunas pela API.
create or replace function public.mover_auditorias(p_ids uuid[], p_pasta uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_qtd integer := 0;
begin
  if public.meu_papel() = 'nenhum' then
    raise exception 'Usuário sem perfil ativo.';
  end if;

  if p_ids is null or array_length(p_ids, 1) is null then
    return 0;
  end if;

  if p_pasta is not null and not exists (select 1 from public.pastas f where f.id = p_pasta) then
    raise exception 'Pasta não encontrada.';
  end if;

  update public.auditorias
  set pasta_id = p_pasta
  where id = any (p_ids);

  get diagnostics v_qtd = row_count;
  return v_qtd;
end;
$$;

revoke all on function public.mover_auditorias(uuid[], uuid) from public;
revoke all on function public.mover_auditorias(uuid[], uuid) from anon;
grant execute on function public.mover_auditorias(uuid[], uuid) to authenticated;

-- Devolve as auditorias com os itens, para reconstruir os arquivos no download.
create or replace function public.baixar_auditorias(p_ids uuid[])
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id,
    'hash', a.hash,
    'arquivo', a.arquivo,
    'computador', a.computador,
    'setor', a.setor,
    'auditadoPor', a.auditado_por,
    'pasta', f.nome,
    'usuario', a.usuario_execucao,
    'elevada', a.execucao_elevada,
    'data', a.data_hora_geracao,
    'schema', a.schema_version,
    'relatorio', a.relatorio,
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
        'categoria', i.categoria,
        'item', i.item,
        'status', i.status,
        'detalhes', i.detalhes,
        'dataHora', i.data_hora
      ) order by i.id)
      from public.auditoria_itens i
      where i.auditoria_id = a.id
    ), '[]'::jsonb)
  ) order by a.data_hora_geracao nulls last), '[]'::jsonb)
  from public.auditorias a
  left join public.pastas f on f.id = a.pasta_id
  where a.id = any (coalesce(p_ids, array[]::uuid[]));
$$;

revoke all on function public.baixar_auditorias(uuid[]) from public;
revoke all on function public.baixar_auditorias(uuid[]) from anon;
grant execute on function public.baixar_auditorias(uuid[]) to authenticated;

-- Exclusão definitiva de auditorias (somente acesso total).
-- Os itens são removidos junto (chave estrangeira com ON DELETE CASCADE).
create or replace function public.excluir_auditorias(p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_qtd integer := 0;
begin
  if public.meu_papel() <> 'total' then
    raise exception 'Somente o acesso total pode excluir auditorias.';
  end if;

  if p_ids is null or array_length(p_ids, 1) is null then
    return 0;
  end if;

  delete from public.auditorias where id = any (p_ids);
  get diagnostics v_qtd = row_count;
  return v_qtd;
end;
$$;

revoke all on function public.excluir_auditorias(uuid[]) from public;
revoke all on function public.excluir_auditorias(uuid[]) from anon;
grant execute on function public.excluir_auditorias(uuid[]) to authenticated;

-- Verificação diária: um computador escolhido consulta o banco todos os dias.
-- Serve para manter o projeto ativo e registrar quantas auditorias existem.
create table if not exists public.verificacoes (
  id                bigserial primary key,
  computador        text not null,
  executado_em      timestamptz not null default now(),
  total_auditorias  integer not null default 0,
  verificado_por    uuid references auth.users (id) on delete set null
);

create index if not exists verificacoes_data_idx
  on public.verificacoes (executado_em desc);

alter table public.verificacoes enable row level security;

drop policy if exists verificacoes_leitura on public.verificacoes;
create policy verificacoes_leitura on public.verificacoes
  for select to authenticated using (public.meu_papel() <> 'nenhum');

grant select on public.verificacoes to authenticated;

-- SECURITY DEFINER: a tarefa agendada só pode inserir por esta função, que
-- confere o perfil ativo e grava o total atual de auditorias.
create or replace function public.registrar_verificacao(p_computador text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total  integer;
  v_id     bigint;
  v_quando timestamptz;
begin
  if not exists (select 1 from public.perfis p where p.id = auth.uid() and p.ativo) then
    raise exception 'Usuário sem perfil ativo.';
  end if;

  select count(*)::integer into v_total from public.auditorias;

  insert into public.verificacoes (computador, total_auditorias, verificado_por)
  values (
    coalesce(nullif(btrim(p_computador), ''), 'NAO IDENTIFICADO'),
    v_total,
    auth.uid()
  )
  returning id, executado_em into v_id, v_quando;

  return jsonb_build_object(
    'id', v_id,
    'executadoEm', v_quando,
    'totalAuditorias', v_total
  );
end;
$$;

revoke all on function public.registrar_verificacao(text) from public;
revoke all on function public.registrar_verificacao(text) from anon;
grant execute on function public.registrar_verificacao(text) to authenticated;

create or replace function public.listar_verificacoes(p_limite integer default 10)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'computador', v.computador,
    'executadoEm', v.executado_em,
    'totalAuditorias', v.total_auditorias
  ) order by v.executado_em desc), '[]'::jsonb)
  from (
    select * from public.verificacoes
    order by executado_em desc
    limit greatest(coalesce(p_limite, 10), 1)
  ) v;
$$;

revoke all on function public.listar_verificacoes(integer) from public;
revoke all on function public.listar_verificacoes(integer) from anon;
grant execute on function public.listar_verificacoes(integer) to authenticated;


-- 4. Segurança por linha (RLS) --------------------------------------------

alter table public.auditorias enable row level security;
alter table public.auditoria_itens enable row level security;
alter table public.perfis enable row level security;

drop policy if exists auditorias_leitura on public.auditorias;
create policy auditorias_leitura on public.auditorias
  for select to authenticated using (public.meu_papel() <> 'nenhum');

drop policy if exists auditorias_insercao on public.auditorias;
create policy auditorias_insercao on public.auditorias
  for insert to authenticated
  with check (enviado_por = auth.uid() and public.meu_papel() <> 'nenhum');

drop policy if exists itens_leitura on public.auditoria_itens;
create policy itens_leitura on public.auditoria_itens
  for select to authenticated using (public.meu_papel() <> 'nenhum');

drop policy if exists itens_insercao on public.auditoria_itens;
create policy itens_insercao on public.auditoria_itens
  for insert to authenticated
  with check (
    public.meu_papel() <> 'nenhum'
    and exists (
      select 1 from public.auditorias a
      where a.id = auditoria_id and a.enviado_por = auth.uid()
    )
  );

-- Cada um vê o próprio perfil; admin e total veem todos.
drop policy if exists perfis_leitura on public.perfis;
create policy perfis_leitura on public.perfis
  for select to authenticated
  using (id = auth.uid() or public.meu_papel() in ('admin', 'total'));

-- Total altera qualquer perfil; admin altera apenas técnicos (e não pode
-- transformá-los em admin ou total).
drop policy if exists perfis_atualizacao on public.perfis;
create policy perfis_atualizacao on public.perfis
  for update to authenticated
  using (
    public.meu_papel() = 'total'
    or (public.meu_papel() = 'admin' and papel = 'tecnico')
  )
  with check (
    public.meu_papel() = 'total'
    or (public.meu_papel() = 'admin' and papel = 'tecnico')
  );

-- Pastas: todos os usuários ativos leem e criam; admin e total renomeiam e excluem.
alter table public.pastas enable row level security;

drop policy if exists pastas_leitura on public.pastas;
create policy pastas_leitura on public.pastas
  for select to authenticated using (public.meu_papel() <> 'nenhum');

drop policy if exists pastas_insercao on public.pastas;
create policy pastas_insercao on public.pastas
  for insert to authenticated
  with check (public.meu_papel() <> 'nenhum' and criado_por = auth.uid());

drop policy if exists pastas_atualizacao on public.pastas;
create policy pastas_atualizacao on public.pastas
  for update to authenticated
  using (public.meu_papel() in ('admin', 'total'))
  with check (public.meu_papel() in ('admin', 'total'));

drop policy if exists pastas_exclusao on public.pastas;
create policy pastas_exclusao on public.pastas
  for delete to authenticated
  using (public.meu_papel() in ('admin', 'total'));

-- 5. Perfil automático ao criar usuário -----------------------------------

create or replace function public.criar_perfil_novo_usuario()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.perfis (id, nome, email, login, papel, ativo)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'nome', ''), split_part(new.email, '@', 1)),
    new.email,
    case
      when new.email ilike '%@auditoria.local' then split_part(new.email, '@', 1)
      else null
    end,
    'tecnico',
    true
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists ao_criar_usuario on auth.users;
create trigger ao_criar_usuario
  after insert on auth.users
  for each row execute function public.criar_perfil_novo_usuario();

-- Perfis para usuários que já existiam antes deste script.
insert into public.perfis (id, nome, email, login, papel, ativo)
select
  u.id,
  coalesce(nullif(u.raw_user_meta_data ->> 'nome', ''), split_part(u.email, '@', 1)),
  u.email,
  case when u.email ilike '%@auditoria.local' then split_part(u.email, '@', 1) else null end,
  'tecnico',
  true
from auth.users u
on conflict (id) do nothing;

-- Preenche o login de contas criadas com o domínio interno.
update public.perfis
set login = split_part(email, '@', 1)
where login is null and email ilike '%@auditoria.local';

-- 6. Permissões de tabela --------------------------------------------------

grant usage on schema public to authenticated;
grant select, insert on public.auditorias to authenticated;
grant select, insert on public.auditoria_itens to authenticated;
grant usage, select on sequence public.auditoria_itens_id_seq to authenticated;
grant select on public.ultimas_auditorias to authenticated;
grant select, update on public.perfis to authenticated;
grant select, insert, update, delete on public.pastas to authenticated;
grant select on public.pastas_com_total to authenticated;

-- 7. Envio de uma auditoria (grava o cabeçalho e os itens de uma vez) ------

create or replace function public.registrar_auditoria(payload jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_hash   text := nullif(payload ->> 'hash', '');
  v_pasta  uuid := nullif(payload ->> 'pastaId', '')::uuid;
  v_id     uuid;
  v_item   jsonb;
begin
  if v_hash is null then
    raise exception 'Hash da auditoria ausente.';
  end if;

  if not exists (select 1 from public.perfis p where p.id = auth.uid() and p.ativo) then
    raise exception 'Usuário sem perfil ativo.';
  end if;

  if v_pasta is not null and not exists (select 1 from public.pastas f where f.id = v_pasta) then
    raise exception 'Pasta não encontrada.';
  end if;

  insert into public.auditorias (
    hash, arquivo, computador, setor, auditado_por, usuario_execucao, execucao_elevada,
    data_hora_geracao, schema_version, relatorio, total_itens, aprovados,
    em_atencao, reprovados, informativos, enviado_por, pasta_id
  ) values (
    v_hash,
    payload ->> 'arquivo',
    coalesce(nullif(payload ->> 'computador', ''), 'NAO IDENTIFICADO'),
    payload ->> 'setor',
    payload ->> 'auditadoPor',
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
    auth.uid(),
    v_pasta
  )
  on conflict (hash) do nothing
  returning id into v_id;

  if v_id is null then
    select id into v_id from public.auditorias where hash = v_hash;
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

-- 8. Dados consolidados para o dashboard ---------------------------------

-- A versão anterior sem parâmetro precisa sair: com valor padrão, as duas
-- assinaturas fariam o PostgREST ficar em dúvida sobre qual usar.
drop function if exists public.dashboard_nuvem();

create or replace function public.dashboard_nuvem(p_pasta uuid default null)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with base as (
    select *
    from public.auditorias a
    where p_pasta is null or a.pasta_id = p_pasta
  ),
  ultimas as (
    select distinct on (upper(a.computador))
      a.id, a.computador, a.setor, a.data_hora_geracao, a.usuario_execucao,
      a.execucao_elevada, a.arquivo, a.aprovados, a.em_atencao,
      a.reprovados, a.informativos
    from base a
    order by upper(a.computador), a.data_hora_geracao desc nulls last, a.criado_em desc
  )
  select jsonb_build_object(
    'gerado', now(),
    'totalRelatorios', (select count(*) from base),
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

revoke all on function public.dashboard_nuvem(uuid) from public;
revoke all on function public.dashboard_nuvem(uuid) from anon;
grant execute on function public.dashboard_nuvem(uuid) to authenticated;
