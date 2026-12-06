-- ============================================================================
-- ELEVART GESTÃO — Loja online (instrumentos e acessórios)
-- Centro Educacional Musical Elevart
-- Rode DEPOIS do supabase/schema.sql, no mesmo projeto Supabase:
-- SQL Editor > New query, cole este arquivo inteiro e clique em Run.
-- Pode rodar de novo sem duplicar nada
-- (IF NOT EXISTS / ON CONFLICT / índices IF NOT EXISTS).
--
-- Para que serve: a Loja vende instrumentos e acessórios com PIX
-- automático (o mesmo fluxo dos cursos). O cliente escolhe o produto,
-- informa nome, WhatsApp e entrega (retirada ou envio), paga o QR Code
-- e o pedido é confirmado sozinho. O admin cadastra os produtos e vê
-- os pedidos no próprio sistema.
--
-- Os 11 produtos abaixo são a LISTA REAL do Renato (instrumentos e
-- acessórios que ele vende). Os PREÇOS são de EXEMPLO — o Renato ainda
-- não mandou os preços reais, então TROQUE os valores antes de vender
-- de verdade. As fotos estão em images/ (fotos que ele mandou):
--   loja-guitarras.jpg, loja-cordas.jpg, loja-palhetas-correias.jpg,
--   loja-capos-afinador.jpg.
-- "Guitarra e violão" é vendido POR ENCOMENDA (made_to_order = true,
-- estoque 0): o cliente paga e o Renato encomenda o instrumento —
-- por isso ele não tem controle de estoque nem baixa de estoque.
-- ============================================================================

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text,
  price_cents integer not null check (price_cents > 0),
  image_url text, -- link da foto do produto (opcional)
  stock integer not null default 0 check (stock >= 0),
  active boolean not null default true,
  made_to_order boolean not null default false, -- true = vendido por encomenda, sem estoque
  created_at timestamptz not null default now()
);

create table if not exists public.store_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  product_id uuid not null references public.products (id) on delete restrict,
  buyer_name text not null,
  buyer_whatsapp text not null,
  delivery_type text not null default 'retirada'
    check (delivery_type in ('retirada', 'envio')),
  address text, -- obrigatório quando delivery_type = 'envio'
  quantity integer not null default 1 check (quantity > 0),
  amount_cents integer not null check (amount_cents > 0),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'cancelled', 'expired')),
  mercado_pago_order_id text, -- id da ordem Pix (começa com "ORD...")
  qr_code text,            -- Pix Copia e Cola (texto para colar no banco)
  qr_code_base64 text,    -- imagem do QR Code (base64, sem o prefixo data:)
  ticket_url text,         -- página do Mercado Pago com o QR Code
  expires_at timestamptz, -- validade do QR Code (30 minutos)
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

-- Lista REAL de produtos do Renato, com os preços reais que ele mandou
-- em 2026-12-06 (em centavos). "Palhetas finas" ficou R$ 5,00 (ele
-- escreveu "R$ 2–5" — confirmar com ele). O ON CONFLICT abaixo não
-- atualiza preço de produto que já existe — para trocar o preço
-- depois, use o painel Loja do sistema ou edite direto a tabela
-- products no Table Editor do Supabase.
insert into public.products (name, description, price_cents, image_url, stock, made_to_order) values
  ('Guitarra e violão',
   'Instrumentos vendidos POR ENCOMENDA: o cliente paga e o Renato encomenda o instrumento.',
   180000, 'images/loja-guitarras.jpg', 0, true),
  ('Cordas para guitarra',
   'Jogo de cordas para guitarra.',
   6500, 'images/loja-cordas.jpg', 20, false),
  ('Cordas para violão de aço',
   'Jogo de cordas de aço para violão.',
   4500, 'images/loja-cordas.jpg', 20, false),
  ('Cordas para violão de nylon',
   'Jogo de cordas de nylon para violão.',
   4500, 'images/loja-cordas.jpg', 15, false),
  ('Palhetas finas',
   'Palheta fina para violão/guitarra.',
   500, 'images/loja-palhetas-correias.jpg', 50, false),
  ('Palhetas médias',
   'Palheta média para violão/guitarra.',
   500, 'images/loja-palhetas-correias.jpg', 50, false),
  ('Palhetas grossas',
   'Palheta grossa para violão/guitarra.',
   500, 'images/loja-palhetas-correias.jpg', 50, false),
  ('Correias para guitarra',
   'Correia para guitarra.',
   6500, 'images/loja-palhetas-correias.jpg', 12, false),
  ('Capotraste',
   'Capotraste (capo) para violão/guitarra.',
   4500, 'images/loja-capos-afinador.jpg', 10, false),
  ('Afinador digital',
   'Afinador digital de clip.',
   6500, 'images/loja-capos-afinador.jpg', 10, false),
  ('Enrolador de cordas',
   'Enrolador de cordas para trocar as cordas mais rápido.',
   3000, 'images/loja-cordas.jpg', 15, false)
on conflict (name) do nothing;

create index if not exists products_active_idx
  on public.products (active);
create index if not exists store_orders_product_id_idx
  on public.store_orders (product_id);
create index if not exists store_orders_user_id_idx
  on public.store_orders (user_id);
create index if not exists store_orders_mp_id_idx
  on public.store_orders (mercado_pago_order_id);
create index if not exists store_orders_created_at_idx
  on public.store_orders (created_at desc);

-- ============================================================================
-- RLS — Row Level Security.
-- products: todo mundo logado vê os produtos ativos; o admin vê todos
-- (inclusive inativos) e é o único que cadastra, edita ou apaga.
-- store_orders: o comprador vê só os próprios pedidos; o admin vê todos.
-- Ninguém cria pedido direto pelo site: quem grava aqui é a Edge
-- Function create-store-pix-payment, que usa a chave de serviço do
-- banco (service_role) e passa por cima do RLS.
-- ============================================================================
alter table public.products enable row level security;
alter table public.store_orders enable row level security;

drop policy if exists "products_select_active_or_admin" on public.products;
create policy "products_select_active_or_admin" on public.products
  for select using (
    public.is_admin()
    or (active = true and auth.role() = 'authenticated')
  );

drop policy if exists "products_admin_write" on public.products;
create policy "products_admin_write" on public.products
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "store_orders_select_admin_or_own" on public.store_orders;
create policy "store_orders_select_admin_or_own" on public.store_orders
  for select using (public.is_admin() or user_id = auth.uid());

drop policy if exists "store_orders_admin_all" on public.store_orders;
create policy "store_orders_admin_all" on public.store_orders
  for all using (public.is_admin()) with check (public.is_admin());
