-- ============================================================================
-- LOJA ÍNTIMA VIP — grupo pago no Telegram (vídeos de demonstração)
-- Projeto SEPARADO do grupo VIP da música e da loja: outro bot, outras tabelas
-- (intima_vip_payments / intima_vip_config / intima_vip_age_confirmations),
-- outra Edge Function (telegram-intima-vip-bot). Nada aqui fala de cursos,
-- nada de música, nada de menores de idade: o bot só atende quem
-- confirma ter 18 anos ou mais.
--
-- Rode no mesmo projeto Supabase (qpbrzruafinsktztwiax):
-- SQL Editor > New query, cole este arquivo inteiro e clique em Run.
-- Pode rodar de novo sem duplicar nada (IF NOT EXISTS / ON CONFLICT).
--
-- Para que serve: o bot vende o acesso ao grupo VIP da Loja Íntima por
-- R$ 19,90 (pagamento único, via PIX do Mercado Pago). No grupo, o
-- Renato posta vídeos de demonstração dos produtos e prévias exclusivas.
-- A Edge Function telegram-intima-vip-bot grava cada tentativa de compra
-- nesta tabela e, quando o pagamento é aprovado, manda o link de convite
-- do grupo para o comprador (vale 24h, para 1 pessoa).
--
-- Fluxo: /start no bot → PORTÃO 18+ → pitch do grupo → botão
-- "Quero entrar — R$ 19,90" → o bot pede o e-mail → cria a ordem Pix
-- no Mercado Pago → manda o QR Code → o comprador toca em "Já paguei"
-- → a função confere a ordem e, se aprovada, cria o link de convite
-- do grupo e manda para ele.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- intima_vip_payments — uma linha por tentativa de compra. O id vira a
-- chave de idempotência e a referência externa da ordem no Mercado Pago
-- (igual ao VIP). Preço fixo: R$ 19,90 = 1990 centavos.
-- status: awaiting_email → pending → approved | cancelled | expired
-- ---------------------------------------------------------------------------
create table if not exists public.intima_vip_payments (
  id uuid primary key default gen_random_uuid(),
  telegram_user_id bigint not null,
  telegram_username text,
  email text,
  order_id text, -- id da ordem no Mercado Pago ("ORD...")
  amount_cents integer not null default 1990, -- R$ 19,90 (pagamento único)
  status text not null default 'awaiting_email'
    check (status in ('awaiting_email', 'pending', 'approved', 'cancelled', 'expired')),
  invite_link text, -- link de convite do grupo, criado depois da aprovação
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

create index if not exists intima_vip_payments_user_idx
  on public.intima_vip_payments (telegram_user_id);
create index if not exists intima_vip_payments_order_idx
  on public.intima_vip_payments (order_id);

-- ---------------------------------------------------------------------------
-- intima_vip_config — configuração do grupo VIP (uma única linha, id = 1).
-- group_chat_id: o id do grupo no Telegram. O bot aprende sozinho:
-- quando ele é adicionado ao grupo, ou quando alguém manda /start
-- dentro do grupo, a função grava o id aqui. O Renato não precisa
-- descobrir o número do grupo à mão.
-- A linha de id = 1 já nasce aqui (group_chat_id nulo até o bot
-- aprender o grupo) — é só um marcador, o valor vem depois.
-- ---------------------------------------------------------------------------
create table if not exists public.intima_vip_config (
  id integer primary key default 1,
  group_chat_id bigint,
  updated_at timestamptz not null default now()
);

insert into public.intima_vip_config (id, group_chat_id)
values (1, null)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- intima_vip_age_confirmations — quem confirmou ter 18 anos ou mais.
-- O bot só mostra o grupo e o pagamento depois dessa confirmação.
-- Uma linha por usuário do Telegram (on conflict atualiza a data).
-- Tabela própria deste bot: não compartilha nada com o grupo VIP da
-- música nem com a loja (cada bot tem a sua tabela de confirmação).
-- ---------------------------------------------------------------------------
create table if not exists public.intima_vip_age_confirmations (
  telegram_user_id bigint primary key,
  telegram_username text,
  confirmed_at timestamptz not null default now()
);

-- ============================================================================
-- RLS — Row Level Security.
-- Ninguém mexe nestas tabelas direto pelo Telegram: quem grava aqui é
-- a Edge Function, que usa a chave de serviço do banco (service_role)
-- e passa por cima do RLS. O admin vê as linhas no painel do Supabase,
-- para acompanhar as vendas do VIP da Loja Íntima.
-- ============================================================================
alter table public.intima_vip_payments enable row level security;
alter table public.intima_vip_config enable row level security;
alter table public.intima_vip_age_confirmations enable row level security;

drop policy if exists "intima_vip_payments_admin_all" on public.intima_vip_payments;
create policy "intima_vip_payments_admin_all" on public.intima_vip_payments
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "intima_vip_config_admin_all" on public.intima_vip_config;
create policy "intima_vip_config_admin_all" on public.intima_vip_config
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "intima_vip_age_confirmations_admin_all" on public.intima_vip_age_confirmations;
create policy "intima_vip_age_confirmations_admin_all" on public.intima_vip_age_confirmations
  for all using (public.is_admin()) with check (public.is_admin());
