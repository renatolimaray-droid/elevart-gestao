-- ============================================================================
-- ELEVART GESTÃO — PIX automático (Mercado Pago)
-- Centro Educacional Musical Elevart
-- Rode DEPOIS do supabase/schema.sql e do supabase/schema-videoaulas.sql,
-- no mesmo projeto Supabase: SQL Editor > New query, cole este arquivo
-- inteiro e clique em Run. Pode rodar de novo sem duplicar nada
-- (IF NOT EXISTS / ON CONFLICT / índices IF NOT EXISTS).
--
-- Para que serve: quando o aluno compra um curso com PIX, a Edge Function
-- create-pix-payment cria o pagamento no Mercado Pago e grava uma linha
-- nesta tabela. Quando o Mercado Pago avisa que o pagamento foi aprovado
-- (webhook), a outra Edge Function marca a linha como aprovada e libera
-- o acesso ao curso (course_access.paid = true) — tudo automático.
-- ============================================================================

create table if not exists public.pix_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  course_id uuid not null references public.online_courses (id) on delete cascade,
  mercado_pago_payment_id text, -- id do pagamento (Payments API: número) ou da ordem (Orders API: "ORD...")
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'cancelled', 'expired')),
  amount_cents integer not null check (amount_cents > 0),
  qr_code text,            -- Pix Copia e Cola (texto para colar no banco)
  qr_code_base64 text,    -- imagem do QR Code (base64, sem o prefixo data:)
  ticket_url text,         -- página do Mercado Pago com o QR Code
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Migração (rode junto quando atualizar): a coluna guardava o id numérico
-- do pagamento (Payments API); com a Orders API ela guarda o id da ordem
-- (texto "ORD..."), então o tipo precisa ser texto.
alter table if exists public.pix_payments
  alter column mercado_pago_payment_id type text
  using mercado_pago_payment_id::text;

-- Só pode existir UM Pix pendente por aluno e curso: se o aluno clicar em
-- comprar de novo, o sistema reaproveita o QR Code que ainda vale, em vez
-- de criar outro pagamento.
create unique index if not exists pix_payments_one_pending_per_course
  on public.pix_payments (user_id, course_id)
  where status = 'pending';

create index if not exists pix_payments_mp_id_idx
  on public.pix_payments (mercado_pago_payment_id);
create index if not exists pix_payments_user_id_idx
  on public.pix_payments (user_id);

-- ============================================================================
-- RLS — Row Level Security.
-- O aluno vê só os próprios pagamentos Pix. O admin vê todos. Ninguém
-- cria, edita ou apaga linha desta tabela direto pelo site: quem grava
-- aqui são as Edge Functions, que usam a chave de serviço do banco
-- (service_role) e passam por cima do RLS.
-- ============================================================================
alter table public.pix_payments enable row level security;

drop policy if exists "pix_payments_select_admin_or_own" on public.pix_payments;
create policy "pix_payments_select_admin_or_own" on public.pix_payments
  for select using (public.is_admin() or user_id = auth.uid());

drop policy if exists "pix_payments_admin_all" on public.pix_payments;
create policy "pix_payments_admin_all" on public.pix_payments
  for all using (public.is_admin()) with check (public.is_admin());
