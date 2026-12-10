-- ============================================================================
-- ELEVART GESTÃO — Apostilas do Método Elevart (venda de PDFs por Pix)
-- Rode no SQL Editor do Supabase (mesmo projeto qpbrzruafinsktztwiax),
-- DEPOIS do supabase/schema.sql. Pode rodar de novo sem duplicar nada
-- (IF NOT EXISTS / ON CONFLICT).
--
-- Para que serve: cada apostila do Método Elevart é um produto digital
-- vendido SEPARADAMENTE, por R$ 29,90, no próprio sistema — fora da
-- matrícula dos cursos. O aluno escolhe a apostila na página
-- apostilas.html, paga o Pix e baixa o PDF na hora, sem precisar de
-- login nem de matrícula.
--
-- Tabelas:
--   apostila_products — catálogo das 4 apostilas (preço, páginas,
--     tamanho, caminho do arquivo no Storage). O preço vem daqui —
--     nunca do navegador.
--   apostila_orders — pedidos (quem comprou, qual apostila, valor,
--     QR Code, status). Quem grava aqui é a Edge Function
--     create-apostila-pix-payment (service_role, passa por cima do RLS).
--
-- O PDF em si NÃO fica no GitHub (repositório público — qualquer um
-- baixaria de graça). Fica no Supabase Storage, bucket privado
-- "apostilas" (criado no passo 2 do COMO_LIGAR_APOSTILAS.md), e o
-- download sai por URL assinada (válida 1 hora) gerada pela função
-- get-apostila-download, só para pedidos com status "approved".
-- ============================================================================

create table if not exists public.apostila_products (
  slug text primary key, -- ex.: 'guitarra-curso-avancado' (nunca muda)
  title text not null,
  description text not null default '',
  price_cents integer not null check (price_cents > 0),
  pages integer not null default 0 check (pages >= 0),
  file_size_mb numeric not null default 0 check (file_size_mb >= 0),
  storage_path text not null, -- caminho do PDF no bucket privado "apostilas"
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.apostila_orders (
  id uuid primary key default gen_random_uuid(),
  apostila_slug text not null references public.apostila_products (slug) on delete restrict,
  buyer_name text not null,
  buyer_whatsapp text not null,
  buyer_email text not null,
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

-- Catálogo real: 4 apostilas, R$ 29,90 cada (decisão do Renato,
-- 2026-12-10 — cada arquivo é um produto separado). O ON CONFLICT
-- abaixo não atualiza preço de apostila que já existe — para trocar
-- o preço depois, edite direto a tabela apostila_products no
-- Table Editor do Supabase (a função lê o preço daqui).
insert into public.apostila_products
  (slug, title, description, price_cents, pages, file_size_mb, storage_path) values
  ('teclado-modos-gregos-escalas',
   'Método de Teclado — Modos Gregos e Escalas',
   'Notas, teclas, cifras, tom e semitom, escalas maiores e menores e os modos gregos (Jônio, Dórico, Frígio, Lídio...).',
   2990, 85, 0.7, 'teclado-modos-gregos-escalas.pdf'),
  ('guitarra-curso-avancado',
   'Curso Avançado de Guitarra',
   'Curso completo de guitarra do Renato Lima: introdução, exercícios e percepção musical, com ditados rítmicos. Capa nova Elevart.',
   2990, 101, 58.6, 'curso-avancado-guitarra.pdf'),
  ('guitarra-dicionario-escalas',
   'Dicionário de Escalas',
   'Todas as escalas maiores no teclado visual colorido — agora todo rosa, na cor da escola. Versão leve, baixa rápido no celular.',
   2990, 35, 1.5, 'dicionario-de-escalas-rosa.pdf'),
  ('guitarra-campo-harmonico',
   'Campo Harmônico com Acordes',
   'Os campos harmônicos maiores em tríades, com os acordes no teclado.',
   2990, 3, 0.4, 'campo-harmonico-acordes.pdf')
on conflict (slug) do nothing;

create index if not exists apostila_products_active_idx
  on public.apostila_products (active);
create index if not exists apostila_orders_slug_idx
  on public.apostila_orders (apostila_slug);
create index if not exists apostila_orders_buyer_idx
  on public.apostila_orders (buyer_whatsapp, buyer_email);
create index if not exists apostila_orders_mp_id_idx
  on public.apostila_orders (mercado_pago_order_id);
create index if not exists apostila_orders_created_at_idx
  on public.apostila_orders (created_at desc);

-- ============================================================================
-- RLS — Row Level Security.
-- apostila_products: catálogo público — qualquer pessoa (mesmo sem
-- login) vê as apostilas ativas, porque a página de venda é pública.
-- Só o admin cadastra, edita ou apaga.
-- apostila_orders: NINGUÉM lê pelo site — só as Edge Functions
-- (service_role) gravam e consultam. O comprador nunca vê pedidos
-- de outras pessoas; o admin vê todos no Table Editor.
-- ============================================================================
alter table public.apostila_products enable row level security;
alter table public.apostila_orders enable row level security;

drop policy if exists "apostila_products_select_public" on public.apostila_products;
create policy "apostila_products_select_public" on public.apostila_products
  for select using (active = true);

drop policy if exists "apostila_products_admin_write" on public.apostila_products;
create policy "apostila_products_admin_write" on public.apostila_products
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "apostila_orders_admin_all" on public.apostila_orders;
create policy "apostila_orders_admin_all" on public.apostila_orders
  for all using (public.is_admin()) with check (public.is_admin());
