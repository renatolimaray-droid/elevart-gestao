-- ============================================================================
-- PERFUMARIA — migração do catálogo do bot @desejointimobot
-- (2026-12-13, a pedido do Renato: transformar a lojinha toda em
-- perfumaria, sem produtos adultos).
--
-- Rode UMA vez no Supabase: SQL Editor > New query, cole este arquivo
-- inteiro e clique em Run. Pode rodar de novo sem duplicar nada.
--
-- O que faz:
--   1. Desativa (active = false) todos os produtos que NÃO são das
--      categorias de perfumaria — os adultos somem do bot na hora,
--      sem apagar o histórico de pedidos.
--   2. Insere o catálogo inicial de perfumaria (12 produtos), se ainda
--      não existir produto com o mesmo nome.
--
-- Preços são de BASE e editáveis: para ajustar, mude price_cents na
-- tabela adult_products (nome antigo da tabela, mantido para não
-- quebrar o bot; R$ 89,90 = 8990). Marcas ainda não definidas — os
-- nomes são genéricos de propósito, o Renato troca pelos produtos
-- reais dele depois.
-- ============================================================================

-- 1. Some com tudo que não é perfumaria.
update public.adult_products
set active = false
where category not in (
  'Perfumes femininos',
  'Perfumes masculinos',
  'Body splash',
  'Hidratantes corporais',
  'Kits e presentes',
  'Cuidados e banho'
);

-- 2. Catálogo inicial de perfumaria (preços de base — ajustar depois).
insert into public.adult_products (name, description, price_cents, category)
select v.name, v.description, v.price_cents, v.category
from (values
  ('Perfume floral 100ml', 'Fragrância floral leve e elegante, ideal para o dia a dia.', 8990, 'Perfumes femininos'),
  ('Perfume doce de baunilha 100ml', 'Fragrância doce e marcante, com toque de baunilha.', 9490, 'Perfumes femininos'),
  ('Perfume amadeirado 100ml', 'Fragrância amadeirada e intensa, presença marcante.', 8990, 'Perfumes masculinos'),
  ('Perfume cítrico refrescante 100ml', 'Fragrância cítrica e fresca, perfeita para o calor.', 8490, 'Perfumes masculinos'),
  ('Body splash frutas vermelhas 200ml', 'Perfume corporal leve de frutas vermelhas, para reaplicar o dia todo.', 4490, 'Body splash'),
  ('Body splash baunilha 200ml', 'Perfume corporal leve e doce de baunilha.', 4490, 'Body splash'),
  ('Hidratante corporal karité 400ml', 'Hidratação intensa com manteiga de karité, pele macia o dia todo.', 3990, 'Hidratantes corporais'),
  ('Hidratante corporal morango 400ml', 'Hidratação perfumada de morango, textura leve.', 3790, 'Hidratantes corporais'),
  ('Kit perfume + hidratante', 'Kit para presentear: perfume 100ml + hidratante corporal.', 12990, 'Kits e presentes'),
  ('Kit body splash + hidratante', 'Kit para presentear: body splash 200ml + hidratante corporal.', 7990, 'Kits e presentes'),
  ('Sabonete líquido perfumado 250ml', 'Banho perfumado com espuma cremosa.', 2990, 'Cuidados e banho'),
  ('Óleo corporal perfumado 200ml', 'Óleo corporal perfumado para pele macia e cheirosa.', 4990, 'Cuidados e banho')
) as v(name, description, price_cents, category)
where not exists (
  select 1 from public.adult_products p where p.name = v.name
);

-- Se um produto de perfumaria tiver sido desativado antes, reativa.
update public.adult_products
set active = true
where category in (
  'Perfumes femininos',
  'Perfumes masculinos',
  'Body splash',
  'Hidratantes corporais',
  'Kits e presentes',
  'Cuidados e banho'
);
