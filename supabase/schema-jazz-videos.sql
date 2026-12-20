-- ============================================================================
-- JAZZ GUITAR ACADEMY — vídeos do professor (Video Lessons)
-- Rode no Supabase: SQL Editor > New query, cole este arquivo inteiro e Run.
-- Pode rodar de novo sem duplicar (IF NOT EXISTS / DROP POLICY IF EXISTS).
--
-- O que cria:
--   1. Tabela public.jazz_videos (título, descrição, categoria, nível,
--      episódio, ordem, miniatura, YouTube não listado OU arquivo enviado).
--   2. Bucket público "jazz-videos" para upload de vídeo/miniatura
--      (leitura pública; escrita só admin). Limite do plano grátis: 50 MB
--      por arquivo — vídeo longo vai melhor como YouTube não listado.
-- Segurança: leitura pública só de vídeos ativos; criar/editar/apagar só
-- quem tem role='admin' em public.profiles (o mesmo login da Gestão).
-- ============================================================================

create table if not exists public.jazz_videos (
  id uuid primary key default gen_random_uuid(),
  episode_id text,                 -- ex.: 's1e1' (Temporada 1, Episódio 1) ou null = vídeo avulso
  title text not null,
  description text,
  category text not null default 'Aula do professor',
  level text not null default 'Todos os níveis',
  position integer not null default 1 check (position >= 1),  -- ordem de exibição
  source_type text not null default 'youtube' check (source_type in ('youtube','upload')),
  youtube_url text,                -- link não listado do YouTube
  file_url text,                   -- URL pública do arquivo no bucket jazz-videos
  thumbnail_url text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.jazz_videos enable row level security;

drop policy if exists "jazz_videos leitura publica" on public.jazz_videos;
create policy "jazz_videos leitura publica" on public.jazz_videos
  for select using (active = true);

drop policy if exists "jazz_videos admin total" on public.jazz_videos;
create policy "jazz_videos admin total" on public.jazz_videos
  for all
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

-- Bucket de uploads (vídeo e miniatura)
insert into storage.buckets (id, name, public)
values ('jazz-videos', 'jazz-videos', true)
on conflict (id) do nothing;

drop policy if exists "jazz-videos leitura publica" on storage.objects;
create policy "jazz-videos leitura publica" on storage.objects
  for select using (bucket_id = 'jazz-videos');

drop policy if exists "jazz-videos admin escreve" on storage.objects;
create policy "jazz-videos admin escreve" on storage.objects
  for insert with check (
    bucket_id = 'jazz-videos'
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

drop policy if exists "jazz-videos admin atualiza" on storage.objects;
create policy "jazz-videos admin atualiza" on storage.objects
  for update using (
    bucket_id = 'jazz-videos'
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

drop policy if exists "jazz-videos admin apaga" on storage.objects;
create policy "jazz-videos admin apaga" on storage.objects
  for delete using (
    bucket_id = 'jazz-videos'
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));
