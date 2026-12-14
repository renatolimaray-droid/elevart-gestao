-- ============================================================================
-- ELEVART — Universidade Digital: venda do acesso (R$ 49,90 único)
-- Preço aprovado por Renato em 2026-12-14. Rode no SQL Editor do
-- Supabase (projeto qpbrzruafinsktztwiax). Idempotente.
--
-- universidade_orders — pedidos Pix (quem comprou, valor, QR, status).
--   Só as Edge Functions (service_role) gravam/consultam.
-- curso_acessos — acesso liberado por conta e curso. A função
--   get-aula-url exige uma linha aqui (curso='universidade') antes de
--   assinar videoaula aula-*; admin (profiles.role='admin') assiste
--   sem comprar. Matemática/Inglês não mudam.
-- ============================================================================

create table if not exists public.universidade_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  buyer_name text not null,
  buyer_whatsapp text not null,
  buyer_email text not null,
  amount_cents integer not null check (amount_cents > 0),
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

create table if not exists public.curso_acessos (
  user_id uuid not null references auth.users (id) on delete cascade,
  curso text not null,
  order_id uuid references public.universidade_orders (id) on delete set null,
  pago_em timestamptz not null default now(),
  primary key (user_id, curso)
);

create index if not exists universidade_orders_user_idx
  on public.universidade_orders (user_id, status);
create index if not exists universidade_orders_mp_idx
  on public.universidade_orders (mercado_pago_order_id);

alter table public.universidade_orders enable row level security;
alter table public.curso_acessos enable row level security;

-- Pedidos: ninguém lê pelo site; admin vê tudo no Table Editor.
drop policy if exists "universidade_orders_admin_all" on public.universidade_orders;
create policy "universidade_orders_admin_all" on public.universidade_orders
  for all using (public.is_admin()) with check (public.is_admin());

-- Acessos: cada aluno vê só o próprio (a página mostra "acesso
-- liberado"); escrita só via Edge Function (service_role) ou admin.
drop policy if exists "curso_acessos_select_own" on public.curso_acessos;
create policy "curso_acessos_select_own" on public.curso_acessos
  for select using (user_id = auth.uid() or public.is_admin());

drop policy if exists "curso_acessos_admin_write" on public.curso_acessos;
create policy "curso_acessos_admin_write" on public.curso_acessos
  for all using (public.is_admin()) with check (public.is_admin());
