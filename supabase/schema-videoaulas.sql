-- ============================================================================
-- ELEVART GESTÃO — videoaulas (cursos online)
-- Centro Educacional Musical Elevart
-- Rode DEPOIS do supabase/schema.sql, no mesmo projeto Supabase:
-- SQL Editor > New query, cole este arquivo inteiro e clique em Run.
-- Pode rodar de novo sem duplicar nada (IF NOT EXISTS / ON CONFLICT).
--
-- Produto: 2 cursos online — Guitarra do Zero e Teclado do Zero.
-- 10 aulas curtas cada (5 a 10 min). Aula 1 é grátis (prévia).
-- Pagamento único de R$ 97 via PIX, confirmado à mão pelo admin:
-- o aluno paga, manda o comprovante, o admin libera o acesso no sistema.
-- Vídeos no YouTube como "não listado" (só quem tem o link vê).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- online_courses — os cursos online à venda.
-- price_cents: preço em centavos (9700 = R$ 97,00).
-- ---------------------------------------------------------------------------
create table if not exists public.online_courses (
  id uuid primary key default gen_random_uuid(),
  title text not null unique,
  instrument text not null, -- Guitarra ou Teclado
  description text,
  price_cents integer not null default 9700 check (price_cents >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- IDs fixos, para o seed das aulas sempre apontar para o curso certo.
insert into public.online_courses (id, title, instrument, description, price_cents) values
  ('11111111-1111-4111-8111-111111111111', 'Guitarra do Zero', 'Guitarra',
   'Do zero à primeira música: acordes, ritmo e repertório em 10 aulas curtas.', 9700),
  ('22222222-2222-4222-8222-222222222222', 'Teclado do Zero', 'Teclado',
   'Do zero à primeira música: notas, acordes e ritmo em 10 aulas curtas.', 9700)
on conflict (title) do nothing;

-- ---------------------------------------------------------------------------
-- lessons — as aulas de cada curso online.
-- position: ordem da aula dentro do curso (1, 2, 3...).
-- youtube_url: link do vídeo no YouTube (não listado). Vazio (NULL) até o
-- admin colar o link — a aula aparece como "Vídeo em breve".
-- is_free: true só na aula 1 de cada curso (prévia grátis).
-- ---------------------------------------------------------------------------
create table if not exists public.lessons (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.online_courses (id) on delete cascade,
  position integer not null check (position >= 1),
  title text not null,
  duration_minutes integer check (duration_minutes is null or duration_minutes > 0),
  youtube_url text,
  is_free boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (course_id, position)
);

-- Guitarra do Zero — 10 aulas (aula 1 grátis).
insert into public.lessons (course_id, position, title, duration_minutes, is_free) values
  ('11111111-1111-4111-8111-111111111111', 1, 'Boas-vindas: como segurar a guitarra e afinar', 7, true),
  ('11111111-1111-4111-8111-111111111111', 2, 'Seus primeiros acordes: Em e G', 8, false),
  ('11111111-1111-4111-8111-111111111111', 3, 'Troca de acordes sem travar', 7, false),
  ('11111111-1111-4111-8111-111111111111', 4, 'Ritmo básico: batida para baixo', 8, false),
  ('11111111-1111-4111-8111-111111111111', 5, 'Acordes C e D', 9, false),
  ('11111111-1111-4111-8111-111111111111', 6, 'Sua primeira música inteira', 10, false),
  ('11111111-1111-4111-8111-111111111111', 7, 'Pestana sem dor: o segredo do F', 8, false),
  ('11111111-1111-4111-8111-111111111111', 8, 'Ritmos: baixo, pop e balada', 9, false),
  ('11111111-1111-4111-8111-111111111111', 9, 'Dedilhado fácil para começar', 8, false),
  ('11111111-1111-4111-8111-111111111111', 10, 'Monte seu repertório: 3 músicas para tocar', 10, false)
on conflict (course_id, position) do nothing;

-- Teclado do Zero — 10 aulas (aula 1 grátis).
insert into public.lessons (course_id, position, title, duration_minutes, is_free) values
  ('22222222-2222-4222-8222-222222222222', 1, 'Boas-vindas: postura, dedos e teclas', 7, true),
  ('22222222-2222-4222-8222-222222222222', 2, 'Notas e oitavas: ache qualquer nota', 8, false),
  ('22222222-2222-4222-8222-222222222222', 3, 'Acordes maiores com as duas mãos', 9, false),
  ('22222222-2222-4222-8222-222222222222', 4, 'Ritmo: acompanhando com a mão esquerda', 8, false),
  ('22222222-2222-4222-8222-222222222222', 5, 'Acordes menores e a primeira música', 9, false),
  ('22222222-2222-4222-8222-222222222222', 6, 'Inversões: soe profissional', 8, false),
  ('22222222-2222-4222-8222-222222222222', 7, 'Escala de Dó maior e improvisação', 9, false),
  ('22222222-2222-4222-8222-222222222222', 8, 'Ritmos: valsa, pop e balada', 8, false),
  ('22222222-2222-4222-8222-222222222222', 9, 'Pedal e dinâmica: toque com sentimento', 7, false),
  ('22222222-2222-4222-8222-222222222222', 10, 'Sua primeira música completa no teclado', 10, false)
on conflict (course_id, position) do nothing;

-- ---------------------------------------------------------------------------
-- course_access — quem pode assistir a qual curso online.
-- user_id: o login do aluno (auth.users). student_id: o cadastro do aluno
-- na tabela students, quando existir (pode ficar vazio).
-- paid: true quando o admin confirma o pagamento (PIX, à mão, por enquanto).
-- ---------------------------------------------------------------------------
create table if not exists public.course_access (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  student_id uuid references public.students (id) on delete set null,
  course_id uuid not null references public.online_courses (id) on delete cascade,
  paid boolean not null default false,
  paid_date date,
  method text not null default 'PIX'
    check (method in ('PIX', 'Dinheiro', 'Cartão', 'Transferência', 'Outro')),
  granted_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (user_id, course_id)
);

-- ---------------------------------------------------------------------------
-- lesson_progress — aula assistida por cada aluno.
-- Uma linha por aluno e aula (unique): marcar de novo só atualiza a data.
-- ---------------------------------------------------------------------------
create table if not exists public.lesson_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  lesson_id uuid not null references public.lessons (id) on delete cascade,
  watched boolean not null default true,
  watched_at timestamptz not null default now(),
  unique (user_id, lesson_id)
);

create index if not exists lessons_course_id_idx on public.lessons (course_id, position);
create index if not exists course_access_user_id_idx on public.course_access (user_id);
create index if not exists course_access_course_id_idx on public.course_access (course_id);
create index if not exists lesson_progress_user_id_idx on public.lesson_progress (user_id);

-- ============================================================================
-- RLS — Row Level Security (regras de acesso por linha).
--   admin vê e mexe em tudo;
--   aluno logado vê o catálogo de cursos, a aula 1 grátis de cada curso e
--   todas as aulas dos cursos que ele já pagou (course_access com paid);
--   aluno vê só o próprio acesso e o próprio progresso.
-- ============================================================================
alter table public.online_courses enable row level security;
alter table public.lessons enable row level security;
alter table public.course_access enable row level security;
alter table public.lesson_progress enable row level security;

-- online_courses: todo mundo logado vê o catálogo; só admin cria/edita/apaga.
drop policy if exists "online_courses_select_all" on public.online_courses;
create policy "online_courses_select_all" on public.online_courses
  for select using (auth.role() = 'authenticated');

drop policy if exists "online_courses_admin_write" on public.online_courses;
create policy "online_courses_admin_write" on public.online_courses
  for all using (public.is_admin()) with check (public.is_admin());

-- lessons: admin vê todas; aluno vê a aula grátis e as aulas dos cursos pagos.
drop policy if exists "lessons_select_free_or_paid_or_admin" on public.lessons;
create policy "lessons_select_free_or_paid_or_admin" on public.lessons
  for select using (
    public.is_admin()
    or is_free
    or exists (
      select 1 from public.course_access
      where course_access.course_id = lessons.course_id
        and course_access.user_id = auth.uid()
        and course_access.paid = true
    )
  );

drop policy if exists "lessons_admin_write" on public.lessons;
create policy "lessons_admin_write" on public.lessons
  for all using (public.is_admin()) with check (public.is_admin());

-- course_access: admin vê todos; aluno vê só o próprio acesso.
drop policy if exists "course_access_select_admin_or_own" on public.course_access;
create policy "course_access_select_admin_or_own" on public.course_access
  for select using (public.is_admin() or user_id = auth.uid());

drop policy if exists "course_access_admin_write" on public.course_access;
create policy "course_access_admin_write" on public.course_access
  for all using (public.is_admin()) with check (public.is_admin());

-- lesson_progress: admin vê tudo; aluno vê e marca só o próprio progresso.
drop policy if exists "lesson_progress_select_admin_or_own" on public.lesson_progress;
create policy "lesson_progress_select_admin_or_own" on public.lesson_progress
  for select using (public.is_admin() or user_id = auth.uid());

drop policy if exists "lesson_progress_insert_own_or_admin" on public.lesson_progress;
create policy "lesson_progress_insert_own_or_admin" on public.lesson_progress
  for insert with check (public.is_admin() or user_id = auth.uid());

drop policy if exists "lesson_progress_update_own_or_admin" on public.lesson_progress;
create policy "lesson_progress_update_own_or_admin" on public.lesson_progress
  for update using (public.is_admin() or user_id = auth.uid())
  with check (public.is_admin() or user_id = auth.uid());

drop policy if exists "lesson_progress_admin_delete" on public.lesson_progress;
create policy "lesson_progress_admin_delete" on public.lesson_progress
  for delete using (public.is_admin());

-- ============================================================================
-- Fim. Depois de rodar, o admin cola os links do YouTube nas aulas:
-- no sistema, em Videoaulas (como admin), use o formulário "Adicionar /
-- editar aula" com o mesmo número da aula para trocar o link.
-- ============================================================================
