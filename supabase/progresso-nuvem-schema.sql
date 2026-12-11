-- ============================================================
-- ECOSSISTEMA PREMIUM — FASE 1: Progresso na nuvem por conta
-- Criado em 2026-12-11 (aprovado pelo Renato).
--
-- O que faz: guarda o progresso de cada aluno (Matemática,
-- Inglês 360° e Universidade Digital) ligado à conta dele,
-- para o progresso acompanhar o aluno em qualquer aparelho.
--
-- Segurança (RLS):
--   * cada aluno só LÊ e ESCREVE o próprio progresso;
--   * admin (profiles.role = 'admin') lê o de todos (gestão);
--   * sem login, ninguém lê nada.
--
-- Reversível: para desfazer, rode no SQL Editor:
--   drop table if exists public.student_progress;
-- (Isso apaga só o progresso da nuvem; o progresso local
--  de cada aparelho continua intacto.)
-- ============================================================

create table if not exists public.student_progress (
  user_id    uuid        not null references auth.users (id) on delete cascade,
  course     text        not null check (course in ('matematica', 'ingles', 'universidade')),
  data       jsonb       not null default '{}'::jsonb,
  xp         integer     not null default 0 check (xp >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, course)
);

alter table public.student_progress enable row level security;

-- Aluno lê o próprio progresso
drop policy if exists "student_progress_select_own" on public.student_progress;
create policy "student_progress_select_own"
  on public.student_progress for select
  to authenticated
  using (auth.uid() = user_id);

-- Aluno cria o próprio progresso
drop policy if exists "student_progress_insert_own" on public.student_progress;
create policy "student_progress_insert_own"
  on public.student_progress for insert
  to authenticated
  with check (auth.uid() = user_id);

-- Aluno atualiza o próprio progresso
drop policy if exists "student_progress_update_own" on public.student_progress;
create policy "student_progress_update_own"
  on public.student_progress for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Admin lê o progresso de todos (painel de gestão / radar futuro)
drop policy if exists "student_progress_select_admin" on public.student_progress;
create policy "student_progress_select_admin"
  on public.student_progress for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  );

-- Mantém updated_at sempre atual
create or replace function public.student_progress_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists student_progress_touch_trg on public.student_progress;
create trigger student_progress_touch_trg
  before update on public.student_progress
  for each row execute function public.student_progress_touch();
