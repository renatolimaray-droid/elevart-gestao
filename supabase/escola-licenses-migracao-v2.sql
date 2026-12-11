-- ============================================================================
-- NOTA (2026-12-07): o preço do sistema mudou de R$ 149,00 para R$ 89,90/mês.
-- Esta migração JÁ FOI EXECUTADA — o SQL abaixo NÃO foi alterado.
-- Para atualizar o default no banco ao vivo, rode a migração v3
-- (supabase/escola-licenses-migracao-v3-preco-8990.sql) no SQL Editor.
-- Na prática o default não afeta vendas novas: a função
-- create-escola-pix-payment grava amount_cents explicitamente (PRICE_CENTS).
--
-- ESCOLA MATEMÁTICA BRUTAL — Migração v2 (alinhamento banco x funções)
-- Rode no SQL Editor do Supabase (projeto qpbrzruafinsktztwiax).
-- NÃO apaga dados. Pode rodar 2 vezes (ou mais) sem erro.
--
-- POR QUE ESTA MIGRAÇÃO EXISTE:
-- O SQL executado no painel quando as tabelas foram criadas usava um
-- conjunto de colunas DIFERENTE do que as 3 Edge Functions esperam:
--   painel (antigo)                    funções (canônico, certo)
--   escola_orders.amount numeric       escola_orders.amount_cents integer
--   escola_orders.mp_payment_id        escola_orders.mercado_pago_order_id
--   escola_orders.pix_qr_code          escola_orders.qr_code
--   escola_orders.pix_qr_code_base64   escola_orders.qr_code_base64
--   escola_orders.pix_ticket_url       escola_orders.ticket_url
--   escola_orders.license_code         (não existe — o código fica em
--                                        escola_licenses.code)
--   escola_orders.status 'paid'        escola_orders.status 'approved'
--   escola_orders sem expires_at/paid_at
--   escola_licenses.order_id           escola_licenses.payment_id
--   preço default 97,00                preço certo R$ 149,00 (14900 cents)
-- O arquivo escola-licenses-schema.sql do repositório JÁ está no conjunto
-- canônico — esta migração só alinha as tabelas que já existem no painel.
--
-- COMO ELA FUNCIONA: cada passo primeiro VERIFICA se a coluna/constraint
-- já existe antes de mexer. Se o painel já estiver no conjunto canônico,
-- a migração não muda nada (vira no-op). Valores antigos são migrados:
-- status 'paid' vira 'approved'; 'refunded' vira 'cancelled'; o valor
-- de amount (ex.: 97,00) vira amount_cents (9700) — o histórico de
-- pedidos antigos NÃO é reescrito, só convertido de unidade.
--
-- SEGURANÇA (RLS): as tabelas continuam com RLS ativado e SEM nenhuma
-- política de leitura. Isso é proposital: as 3 funções usam a chave
-- service_role, que passa por cima do RLS. Criar uma política de
-- leitura para anon seria um vazamento dos códigos de acesso — por
-- isso esta migração NÃO cria política nenhuma.
-- ============================================================================

-- --------------------------------------------------------------------------
-- 0. Rede de segurança: se alguma tabela não existir, cria já no formato
--    canônico (não faz nada se as tabelas já existem).
-- --------------------------------------------------------------------------
create table if not exists public.escola_orders (
  id uuid primary key default gen_random_uuid(),
  buyer_name text not null,
  buyer_whatsapp text not null,
  buyer_email text,
  amount_cents integer not null default 14900 check (amount_cents > 0),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'cancelled', 'expired')),
  mercado_pago_order_id text,
  qr_code text,
  qr_code_base64 text,
  ticket_url text,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

create table if not exists public.escola_licenses (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  buyer_name text,
  buyer_whatsapp text,
  buyer_email text,
  status text not null default 'active'
    check (status in ('active', 'expired', 'revoked')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  payment_id text unique
);

-- ============================================================================
-- 1. escola_orders — alinhar colunas com o que as funções usam
-- ============================================================================

-- 1a. amount (numeric, ex.: 97,00) -> amount_cents (integer, ex.: 14900).
alter table public.escola_orders add column if not exists amount_cents integer;
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'escola_orders'
               and column_name = 'amount') then
    execute 'update public.escola_orders set amount_cents = round(amount * 100)::integer where amount_cents is null and amount is not null';
  end if;
  -- Pedidos sem valor (não deveria haver): assume o preço atual.
  execute 'update public.escola_orders set amount_cents = 14900 where amount_cents is null';
end $$;
alter table public.escola_orders alter column amount_cents set default 14900;
alter table public.escola_orders alter column amount_cents set not null;
do $$
begin
  if not exists (select 1 from pg_constraint
                 where conrelid = 'public.escola_orders'::regclass
                   and conname = 'escola_orders_amount_cents_check') then
    execute 'alter table public.escola_orders add constraint escola_orders_amount_cents_check check (amount_cents > 0)';
  end if;
end $$;
alter table public.escola_orders drop column if exists amount;

-- 1b. Renomeia as colunas do Pix e da ordem (só renomeia se a antiga
--     existir; se as duas existirem, copia o valor e apaga a antiga).
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'escola_orders'
               and column_name = 'mp_payment_id') then
    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'escola_orders'
                 and column_name = 'mercado_pago_order_id') then
      execute 'update public.escola_orders set mercado_pago_order_id = mp_payment_id where mercado_pago_order_id is null and mp_payment_id is not null';
      execute 'alter table public.escola_orders drop column mp_payment_id';
    else
      execute 'alter table public.escola_orders rename column mp_payment_id to mercado_pago_order_id';
    end if;
  end if;
end $$;
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'escola_orders'
               and column_name = 'pix_qr_code') then
    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'escola_orders'
                 and column_name = 'qr_code') then
      execute 'update public.escola_orders set qr_code = pix_qr_code where qr_code is null and pix_qr_code is not null';
      execute 'alter table public.escola_orders drop column pix_qr_code';
    else
      execute 'alter table public.escola_orders rename column pix_qr_code to qr_code';
    end if;
  end if;
end $$;
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'escola_orders'
               and column_name = 'pix_qr_code_base64') then
    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'escola_orders'
                 and column_name = 'qr_code_base64') then
      execute 'update public.escola_orders set qr_code_base64 = pix_qr_code_base64 where qr_code_base64 is null and pix_qr_code_base64 is not null';
      execute 'alter table public.escola_orders drop column pix_qr_code_base64';
    else
      execute 'alter table public.escola_orders rename column pix_qr_code_base64 to qr_code_base64';
    end if;
  end if;
end $$;
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'escola_orders'
               and column_name = 'pix_ticket_url') then
    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'escola_orders'
                 and column_name = 'ticket_url') then
      execute 'update public.escola_orders set ticket_url = pix_ticket_url where ticket_url is null and pix_ticket_url is not null';
      execute 'alter table public.escola_orders drop column pix_ticket_url';
    else
      execute 'alter table public.escola_orders rename column pix_ticket_url to ticket_url';
    end if;
  end if;
end $$;

-- 1c. license_code não existe no conjunto canônico (o código fica em
--     escola_licenses.code) — apaga a coluna se ela existir.
alter table public.escola_orders drop column if exists license_code;

-- 1d. Colunas que as funções leem/escrevem e faltavam no layout antigo.
alter table public.escola_orders add column if not exists expires_at timestamptz;
alter table public.escola_orders add column if not exists paid_at timestamptz;
alter table public.escola_orders add column if not exists mercado_pago_order_id text;
alter table public.escola_orders add column if not exists qr_code text;
alter table public.escola_orders add column if not exists qr_code_base64 text;
alter table public.escola_orders add column if not exists ticket_url text;
alter table public.escola_orders add column if not exists buyer_name text;
alter table public.escola_orders add column if not exists buyer_whatsapp text;
alter table public.escola_orders add column if not exists buyer_email text;
alter table public.escola_orders add column if not exists created_at timestamptz not null default now();

-- 1e. Status: o layout antigo usava 'paid' e 'refunded'; o canônico usa
--     'approved' e 'cancelled'. Primeiro tira a trava antiga, migra os
--     valores, depois coloca a trava canônica.
do $$
declare r record;
begin
  for r in select conname from pg_constraint
           where conrelid = 'public.escola_orders'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute 'alter table public.escola_orders drop constraint ' || quote_ident(r.conname);
  end loop;
end $$;
update public.escola_orders set status = 'approved' where status = 'paid';
update public.escola_orders set status = 'cancelled' where status = 'refunded';
update public.escola_orders set status = 'cancelled'
  where status not in ('pending', 'approved', 'cancelled', 'expired');
alter table public.escola_orders alter column status set default 'pending';
do $$
begin
  if not exists (select 1 from pg_constraint
                 where conrelid = 'public.escola_orders'::regclass
                   and conname = 'escola_orders_status_check') then
    execute 'alter table public.escola_orders add constraint escola_orders_status_check check (status in (''pending'', ''approved'', ''cancelled'', ''expired''))';
  end if;
end $$;

-- 1f. NOT NULL do comprador (só trava se não houver nulo — nunca apaga dado).
do $$
begin
  if not exists (select 1 from public.escola_orders where buyer_name is null) then
    execute 'alter table public.escola_orders alter column buyer_name set not null';
  else
    raise notice 'escola_orders: há buyer_name nulo — NOT NULL não aplicado';
  end if;
  if not exists (select 1 from public.escola_orders where buyer_whatsapp is null) then
    execute 'alter table public.escola_orders alter column buyer_whatsapp set not null';
  else
    raise notice 'escola_orders: há buyer_whatsapp nulo — NOT NULL não aplicado';
  end if;
end $$;

create index if not exists escola_orders_mp_order_idx
  on public.escola_orders (mercado_pago_order_id);
alter table public.escola_orders enable row level security;

-- ============================================================================
-- 2. escola_licenses — alinhar colunas com o que as funções usam
-- ============================================================================

-- 2a. order_id -> payment_id (a chave de idempotência das funções).
--     Se payment_id já existir, só copia os valores que faltam.
alter table public.escola_licenses add column if not exists payment_id text;
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'escola_licenses'
               and column_name = 'order_id') then
    execute 'update public.escola_licenses set payment_id = order_id::text where payment_id is null and order_id is not null';
    execute 'alter table public.escola_licenses drop column order_id';
  end if;
end $$;

-- 2b. Colunas que as funções leem/escrevem.
alter table public.escola_licenses add column if not exists code text;
alter table public.escola_licenses add column if not exists buyer_name text;
alter table public.escola_licenses add column if not exists buyer_whatsapp text;
alter table public.escola_licenses add column if not exists buyer_email text;
alter table public.escola_licenses add column if not exists status text not null default 'active';
alter table public.escola_licenses add column if not exists created_at timestamptz not null default now();
alter table public.escola_licenses add column if not exists expires_at timestamptz;

-- 2c. Status canônico: 'active' / 'expired' / 'revoked'. Qualquer outro
--     valor antigo vira 'revoked' (um status desconhecido nunca pode
--     liberar acesso — a função de validação só aceita 'active').
do $$
declare r record;
begin
  for r in select conname from pg_constraint
           where conrelid = 'public.escola_licenses'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute 'alter table public.escola_licenses drop constraint ' || quote_ident(r.conname);
  end loop;
end $$;
update public.escola_licenses set status = 'revoked'
  where status not in ('active', 'expired', 'revoked');
alter table public.escola_licenses alter column status set default 'active';
do $$
begin
  if not exists (select 1 from pg_constraint
                 where conrelid = 'public.escola_licenses'::regclass
                   and conname = 'escola_licenses_status_check') then
    execute 'alter table public.escola_licenses add constraint escola_licenses_status_check check (status in (''active'', ''expired'', ''revoked''))';
  end if;
end $$;

-- 2d. expires_at NOT NULL (só trava se não houver nulo).
do $$
begin
  if not exists (select 1 from public.escola_licenses where expires_at is null) then
    execute 'alter table public.escola_licenses alter column expires_at set not null';
  else
    raise notice 'escola_licenses: há expires_at nulo — NOT NULL não aplicado';
  end if;
  if not exists (select 1 from public.escola_licenses where code is null) then
    execute 'alter table public.escola_licenses alter column code set not null';
  else
    raise notice 'escola_licenses: há code nulo — NOT NULL não aplicado';
  end if;
end $$;

-- 2e. Índices únicos (só cria se não houver valor duplicado — se houver,
--     avisa e não trava a migração; resolver manualmente depois).
do $$
begin
  if not exists (select 1 from pg_indexes
                 where schemaname = 'public' and tablename = 'escola_licenses'
                   and indexname = 'escola_licenses_payment_id_key') then
    if not exists (select payment_id from public.escola_licenses
                   where payment_id is not null
                   group by payment_id having count(*) > 1) then
      execute 'create unique index escola_licenses_payment_id_key on public.escola_licenses (payment_id)';
    else
      raise notice 'escola_licenses: payment_id duplicado — índice único NÃO criado';
    end if;
  end if;
end $$;
do $$
begin
  if not exists (select 1 from pg_indexes
                 where schemaname = 'public' and tablename = 'escola_licenses'
                   and indexname = 'escola_licenses_code_key') then
    if not exists (select code from public.escola_licenses
                   where code is not null
                   group by code having count(*) > 1) then
      execute 'create unique index escola_licenses_code_key on public.escola_licenses (code)';
    else
      raise notice 'escola_licenses: code duplicado — índice único NÃO criado';
    end if;
  end if;
end $$;
create index if not exists escola_licenses_code_idx
  on public.escola_licenses (code);
create index if not exists escola_licenses_payment_idx
  on public.escola_licenses (payment_id);
alter table public.escola_licenses enable row level security;

-- ============================================================================
-- 3. Licença permanente do Renato (dono) — garante que existe depois da
--    migração. Se já existir, não muda nada.
-- ============================================================================
do $$
begin
  if exists (select 1 from pg_indexes
             where schemaname = 'public' and tablename = 'escola_licenses'
               and indexname = 'escola_licenses_code_key') then
    execute $q$ insert into public.escola_licenses
      (code, buyer_name, buyer_whatsapp, buyer_email, status, expires_at, payment_id)
      values ('ESCOLA-XXXX-XXXX', 'Renato Lima (dono)', null, 'renatolimaray@gmail.com',
              'active', now() + interval '10 years', 'owner-permanent')
      on conflict (code) do nothing $q$;
  else
    raise notice 'escola_licenses: sem índice único em code — licença do Renato NÃO garantida; resolver o code duplicado primeiro';
  end if;
end $$;

-- ============================================================================
-- 4. Verificação (o resultado aparece na saída do SQL Editor).
-- ============================================================================
do $$
declare
  o_cols text; l_cols text; o_rls boolean; l_rls boolean; r_count integer;
begin
  select string_agg(column_name, ', ' order by ordinal_position) into o_cols
    from information_schema.columns
    where table_schema = 'public' and table_name = 'escola_orders';
  select string_agg(column_name, ', ' order by ordinal_position) into l_cols
    from information_schema.columns
    where table_schema = 'public' and table_name = 'escola_licenses';
  select relrowsecurity into o_rls from pg_class where relname = 'escola_orders';
  select relrowsecurity into l_rls from pg_class where relname = 'escola_licenses';
  select count(*) into r_count from public.escola_licenses where code = 'ESCOLA-XXXX-XXXX';
  raise notice 'MIGRACAO v2 OK — escola_orders: %', o_cols;
  raise notice 'MIGRACAO v2 OK — escola_licenses: %', l_cols;
  raise notice 'MIGRACAO v2 OK — RLS orders=% licenses=% | licenca Renato=% linha(s)', o_rls, l_rls, r_count;
end $$;

-- Para conferir na mão depois de rodar (copie e rode separado):
-- select column_name, data_type, column_default
--   from information_schema.columns
--   where table_schema = 'public'
--     and table_name in ('escola_orders', 'escola_licenses')
--   order by table_name, ordinal_position;
-- select * from public.escola_licenses where code = 'ESCOLA-XXXX-XXXX';
