-- ============================================================================
-- ESCOLA MATEMÁTICA BRUTAL — Venda automática (licenças de acesso)
-- Centro Educacional Musical Elevart / Renato Lima
-- Rode no SQL Editor do Supabase (mesmo projeto qpbrzruafinsktztwiax),
-- DEPOIS do supabase/schema.sql. Pode rodar de novo sem duplicar nada
-- (IF NOT EXISTS / ON CONFLICT).
--
-- Para que serve: quando uma escola compra o sistema (R$ 89,90/mês), ela
-- paga o Pix na página de venda e recebe um código de acesso
-- (ESCOLA-XXXX-XXXX) válido por 30 dias. A renovação é um novo
-- pagamento, que gera um novo código. O sistema só abre com um código
-- válido — a trava fica em escola-lock-snippet.html.
--
-- Segurança: RLS ativado nas duas tabelas e NENHUMA política de leitura
-- para anon/autenticado. Os códigos NUNCA podem vazar: só as Edge
-- Functions (com service_role) leem e escrevem aqui.
--   create-escola-pix-payment  — cria o pedido Pix (R$ 89,90)
--   check-escola-payment       — confere o pagamento e cria a licença
--   validate-escola-license    — valida o código na abertura do sistema
-- ============================================================================

-- Pedidos de compra do sistema (um por tentativa de pagamento).
create table if not exists public.escola_orders (
  id uuid primary key default gen_random_uuid(),
  buyer_name text not null,
  buyer_whatsapp text not null,
  buyer_email text,
  amount_cents integer not null default 8990 check (amount_cents > 0),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'cancelled', 'expired')),
  mercado_pago_order_id text, -- id da ordem Pix (começa com "ORD...")
  qr_code text,               -- Pix Copia e Cola
  qr_code_base64 text,       -- imagem do QR Code (base64, sem prefixo data:)
  ticket_url text,            -- página do Mercado Pago com o QR Code
  expires_at timestamptz,     -- validade do QR Code (30 minutos)
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

-- Licenças de acesso ao sistema (uma por pagamento aprovado).
create table if not exists public.escola_licenses (
  id uuid primary key default gen_random_uuid(),
  code text not null unique, -- formato ESCOLA-XXXX-XXXX
  buyer_name text,
  buyer_whatsapp text,
  buyer_email text,
  status text not null default 'active'
    check (status in ('active', 'expired', 'revoked')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null, -- created_at + 30 dias (renovação = novo pagamento)
  payment_id text unique -- id do pedido (escola_orders.id) — idempotência
);

-- Índices para as consultas das funções.
create index if not exists escola_orders_mp_order_idx
  on public.escola_orders (mercado_pago_order_id);
create index if not exists escola_licenses_code_idx
  on public.escola_licenses (code);
create index if not exists escola_licenses_payment_idx
  on public.escola_licenses (payment_id);

-- RLS ativado. Nenhuma política de leitura: nem anon nem usuário
-- autenticado leem estas tabelas. Só o service_role (Edge Functions).
alter table public.escola_orders enable row level security;
alter table public.escola_licenses enable row level security;

-- ============================================================================
-- LICENÇA PERMANENTE DO RENATO (dono — nunca pode ficar travado)
-- Código: ESCOLA-XXXX-XXXX (fácil de lembrar, só ele usa)
-- Validade: 10 anos. Se um dia quiser trocar o código, apague esta linha
-- e crie outra com um código novo.
-- ============================================================================
insert into public.escola_licenses
  (code, buyer_name, buyer_whatsapp, buyer_email, status, expires_at, payment_id)
values
  ('ESCOLA-XXXX-XXXX', 'Renato Lima (dono)', null, 'renatolimaray@gmail.com',
   'active', now() + interval '10 years', 'owner-permanent')
on conflict (code) do nothing;
