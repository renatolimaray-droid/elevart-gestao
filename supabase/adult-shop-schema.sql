-- ============================================================================
-- LOJA ÍNTIMA — bot de Telegram para venda de produtos adultos (sex shop)
-- Projeto SEPARADO do Elevart VIP: outro bot, outras tabelas, outra
-- Edge Function (telegram-adult-shop-bot). Nada aqui fala de cursos,
-- nada de Elevart, nada de menores de idade: o bot só atende quem
-- confirma ter 18 anos ou mais.
--
-- Rode no mesmo projeto Supabase (qpbrzruafinsktztwiax):
-- SQL Editor > New query, cole este arquivo inteiro e clique em Run.
-- Pode rodar de novo sem duplicar nada (IF NOT EXISTS / ON CONFLICT).
--
-- Para que serve: o bot (@bot novo, a criar no BotFather) mostra o
-- catálogo por categoria, vende cada produto com PIX do Mercado Pago
-- (mesmo fluxo do VIP: Orders API em 3 passos) e, depois do pagamento
-- aprovado, pede o endereço para combinar a entrega pelo chat.
--
-- Fluxo: /start → portão 18+ → menu por categoria → produto →
-- "Comprar" → pede o e-mail → gera o PIX (QR + Copia e Cola) →
-- "Já paguei" → confere a ordem → aprovado → pede o endereço →
-- pedido registrado, entrega combinada pelo chat.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- adult_products — catálogo da loja. Preço em centavos (R$ 89,90 = 8990).
-- O preço que vale é o do banco, nunca o que vem do Telegram.
-- ---------------------------------------------------------------------------
create table if not exists public.adult_products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  price_cents integer not null check (price_cents > 0),
  category text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists adult_products_category_idx
  on public.adult_products (category);
create index if not exists adult_products_active_idx
  on public.adult_products (active);

-- Catálogo inicial (preços de base — o Renato ajusta depois).
insert into public.adult_products (name, description, price_cents, category) values
  ('Vibrador bullet', 'Discreto e silencioso, com várias intensidades. Ideal para começar.', 8990, 'Vibradores'),
  ('Vibrador golfinho', 'Formato anatômico, vibração potente e recarregável por USB.', 11990, 'Vibradores'),
  ('Lubrificante íntimo à base de água 100ml', 'À base de água, compatível com preservativos. Hidrata e facilita.', 3990, 'Lubrificantes e géis'),
  ('Gel comestível morango', 'Gel sabor morango para massagem e preliminares.', 3490, 'Lubrificantes e géis'),
  ('Anel peniano vibratório', 'Anel com vibração para prolongar o prazer do casal.', 4990, 'Anéis'),
  ('Plug anal iniciante', 'Tamanho pequeno, material macio e seguro para quem está começando.', 5990, 'Plugs e bolinhas'),
  ('Bolinhas explosivas (óleo de massagem)', 'Bolinhas de óleo que derretem com o calor do corpo. Massagem sensual.', 2990, 'Plugs e bolinhas'),
  ('Lingerie sensual (tamanho único)', 'Peça sensual em renda, tamanho único (veste P ao G).', 9990, 'Lingerie'),
  ('Algemas de pelúcia', 'Algemas forradas com pelúcia macia, com chave de segurança.', 4490, 'Acessórios'),
  ('Preservativos texturizados (cx c/ 12)', 'Caixa com 12 unidades texturizadas, lubrificados.', 2990, 'Preservativos')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- adult_orders — um pedido por compra. O id vira a chave de idempotência
-- e a referência externa da ordem no Mercado Pago (igual ao VIP).
-- status: awaiting_email → pending → approved | cancelled | expired
-- ---------------------------------------------------------------------------
create table if not exists public.adult_orders (
  id uuid primary key default gen_random_uuid(),
  telegram_user_id bigint not null,
  telegram_username text,
  product_id uuid references public.adult_products (id),
  product_name text not null,
  amount_cents integer not null check (amount_cents > 0),
  email text,
  order_id text, -- id da ordem no Mercado Pago ("ORD...")
  status text not null default 'awaiting_email'
    check (status in ('awaiting_email', 'pending', 'awaiting_address', 'approved', 'cancelled', 'expired')),
  qr_code text, -- código Pix Copia e Cola
  qr_code_base64 text, -- imagem do QR Code (base64)
  delivery_address text, -- endereço informado após o pagamento aprovado
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

create index if not exists adult_orders_user_idx
  on public.adult_orders (telegram_user_id);
create index if not exists adult_orders_order_idx
  on public.adult_orders (order_id);
create index if not exists adult_orders_status_idx
  on public.adult_orders (status);

-- ---------------------------------------------------------------------------
-- adult_age_confirmations — quem confirmou ter 18 anos ou mais.
-- O bot só mostra o catálogo depois dessa confirmação. Uma linha por
-- usuário do Telegram (on conflict atualiza a data da confirmação).
-- ---------------------------------------------------------------------------
create table if not exists public.adult_age_confirmations (
  telegram_user_id bigint primary key,
  telegram_username text,
  confirmed_at timestamptz not null default now()
);

-- ============================================================================
-- RLS — Row Level Security.
-- Ninguém mexe nestas tabelas direto pelo Telegram: quem grava aqui é
-- a Edge Function, que usa a chave de serviço do banco (service_role)
-- e passa por cima do RLS. O admin vê as linhas no painel do Supabase,
-- para acompanhar os pedidos da loja.
-- ============================================================================
alter table public.adult_products enable row level security;
alter table public.adult_orders enable row level security;
alter table public.adult_age_confirmations enable row level security;

drop policy if exists "adult_products_admin_all" on public.adult_products;
create policy "adult_products_admin_all" on public.adult_products
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "adult_orders_admin_all" on public.adult_orders;
create policy "adult_orders_admin_all" on public.adult_orders
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "adult_age_confirmations_admin_all" on public.adult_age_confirmations;
create policy "adult_age_confirmations_admin_all" on public.adult_age_confirmations
  for all using (public.is_admin()) with check (public.is_admin());
