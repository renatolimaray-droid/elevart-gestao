-- ============================================================================
-- Elevart — SongStarter IA (Lyria) — créditos e gerações (2026-12-17)
-- Rodar no SQL Editor do Supabase ANTES do deploy da função
-- gerar-musica-lyria. Nada aqui cobra ninguém: é só a estrutura.
--
-- Desenho de preço (AGUARDA aprovação final do Renato):
--   1 crédito = 1 música IA  ->  R$ 2,90
--   pacote 5 créditos        ->  R$ 12,90  (R$ 2,58/música)
--   pacote 10 créditos       ->  R$ 19,90  (R$ 1,99/música)
-- Custo Google ~US$ 0,10/música (~R$ 0,57) + taxa Pix 0,99%.
-- A venda Pix (create-musica-pix-payment + check, mesmo padrão da
-- Universidade) só entra depois do teste real de geração aprovado.
-- ============================================================================

create table if not exists public.musica_creditos (
  user_id uuid primary key references auth.users (id) on delete cascade,
  saldo integer not null default 0 check (saldo >= 0),
  atualizado_em timestamptz not null default now()
);

create table if not exists public.musica_geracoes (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  estilo text not null default 'pop',
  instrumental boolean not null default false,
  modelo text not null default 'lyria-4',
  criado_em timestamptz not null default now()
);
create index if not exists musica_geracoes_user_dia
  on public.musica_geracoes (user_id, criado_em);

-- Pedidos Pix de pacotes de crédito (estrutura pronta; venda desligada
-- até o teste real). Preço em centavos, fixo no servidor.
create table if not exists public.musica_pedidos (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  pacote text not null check (pacote in ('1', '5', '10')),
  creditos integer not null check (creditos > 0),
  valor_centavos integer not null check (valor_centavos > 0),
  status text not null default 'pendente'
    check (status in ('pendente', 'aprovado', 'expirado')),
  mp_order_id text,
  criado_em timestamptz not null default now(),
  aprovado_em timestamptz
);

alter table public.musica_creditos enable row level security;
alter table public.musica_geracoes enable row level security;
alter table public.musica_pedidos enable row level security;

-- Aluno só LÊ o que é dele. Escrita só pelo servidor (service role
-- nas Edge Functions) — navegador nunca altera saldo.
drop policy if exists "musica_creditos_le_proprio" on public.musica_creditos;
create policy "musica_creditos_le_proprio" on public.musica_creditos
  for select using (auth.uid() = user_id);

drop policy if exists "musica_geracoes_le_proprio" on public.musica_geracoes;
create policy "musica_geracoes_le_proprio" on public.musica_geracoes
  for select using (auth.uid() = user_id);

drop policy if exists "musica_pedidos_le_proprio" on public.musica_pedidos;
create policy "musica_pedidos_le_proprio" on public.musica_pedidos
  for select using (auth.uid() = user_id);
