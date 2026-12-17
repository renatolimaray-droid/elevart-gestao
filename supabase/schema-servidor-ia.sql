-- ============================================================================
-- Elevart — Separador + Vídeo IA do Afinador (2026-12-17)
-- Rodar no SQL Editor do Supabase ANTES do deploy das funções
-- separar-instrumentos e gerar-video-ia. Nada aqui cobra ninguém.
-- Pré-requisito: schema-musica-ia.sql (créditos são os MESMOS do
-- SongStarter IA: 1 crédito = 1 música IA ou 1 separação;
-- desenho Vídeo IA = 4 créditos por vídeo — preços aguardam o Renato).
-- ============================================================================

-- Registro das tarefas de servidor (teto diário anti-abuso + auditoria).
create table if not exists public.servidor_tarefas (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  tipo text not null check (tipo in ('separador', 'video-ia')),
  creditos integer not null default 1 check (creditos > 0),
  detalhe text not null default '',
  criado_em timestamptz not null default now()
);
create index if not exists servidor_tarefas_user_dia
  on public.servidor_tarefas (user_id, tipo, criado_em);

alter table public.servidor_tarefas enable row level security;
drop policy if exists "servidor_tarefas_le_proprio" on public.servidor_tarefas;
create policy "servidor_tarefas_le_proprio" on public.servidor_tarefas
  for select using (auth.uid() = user_id);
-- Escrita só pelo servidor (service role nas Edge Functions).

-- Bucket PRIVADO onde o aluno envia a música pro Separador.
-- Cada aluno só mexe na própria pasta (<user_id>/...); a função apaga
-- o original depois de separar. Limite 25 MB por arquivo.
insert into storage.buckets (id, name, public, file_size_limit)
values ('servidor-ia', 'servidor-ia', false, 26214400)
on conflict (id) do nothing;

drop policy if exists "servidor_ia_envia_proprio" on storage.objects;
create policy "servidor_ia_envia_proprio" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'servidor-ia'
              and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "servidor_ia_le_proprio" on storage.objects;
create policy "servidor_ia_le_proprio" on storage.objects
  for select to authenticated
  using (bucket_id = 'servidor-ia'
         and (storage.foldername(name))[1] = auth.uid()::text);
