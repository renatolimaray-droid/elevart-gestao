-- ============================================================================
-- ESCOLA MATEMÁTICA BRUTAL — Migração v3 (preço do sistema R$ 149,00 -> R$ 89,90)
-- Rode no SQL Editor do Supabase (projeto qpbrzruafinsktztwiax).
-- NÃO apaga dados. Pode rodar 2 vezes (ou mais) sem erro.
--
-- POR QUE: em 2026-12-07 o Renato baixou o preço do sistema para
-- R$ 89,90/mês (8990 cents) para ficar mais barato que os concorrentes.
-- A função create-escola-pix-payment já grava amount_cents explicitamente
-- (PRICE_CENTS = 8990), então esta migração só alinha o DEFAULT da coluna
-- para instalações/inserções futuras que não informarem o valor.
-- ============================================================================

alter table public.escola_orders alter column amount_cents set default 8990;
