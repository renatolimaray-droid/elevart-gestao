-- ============================================================================
-- ELEVART GESTÃO — banco de dados (Supabase / PostgreSQL)
-- Centro Educacional Musical Elevart
-- Como usar: no Supabase, abra SQL Editor > New query, cole este arquivo
-- inteiro e clique em Run. Rode UMA vez. Se der erro, não rode de novo
-- sem ler a mensagem: a maior parte deste arquivo pode ser rodada de novo
-- sem duplicar nada (IF NOT EXISTS / ON CONFLICT).
-- ============================================================================

create extension if not exists "pgcrypto";

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text,
  role text not null default 'student'
    check (role in ('admin', 'student')),
  student_id uuid,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Função auxiliar: diz se quem está logado é admin.
-- SECURITY DEFINER = ela roda com permissão do banco, não do usuário,
-- para não travar nas próprias regras de acesso (RLS) da tabela profiles.
-- ---------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
security definer
stable
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- ---------------------------------------------------------------------------
-- profiles — uma linha por pessoa que tem login.
-- id é o mesmo id do login (auth.users). role = 'admin' ou 'student'.
-- student_id liga o login ao cadastro do aluno (quando o aluno já existe).
-- ---------------------------------------------------------------------------

-- Quando alguém cria um login, o banco cria o perfil sozinho (como aluno).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    'student'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- courses — catálogo de cursos da escola.
-- ---------------------------------------------------------------------------
create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.courses (name) values
  ('Violão'),
  ('Guitarra'),
  ('Teclado'),
  ('Bateria'),
  ('Técnicas vocais')
on conflict (name) do nothing;

-- ---------------------------------------------------------------------------
-- students — cadastro do aluno.
-- user_id liga o aluno ao login dele (quando ele já tem login).
-- Se o aluno ainda não tem login, user_id fica vazio até ele criar.
-- ---------------------------------------------------------------------------
create table if not exists public.students (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users (id) on delete set null,
  name text not null,
  guardian text,
  phone text,
  email text,
  course_id uuid references public.courses (id) on delete set null,
  monthly_fee numeric(10, 2) not null default 0 check (monthly_fee >= 0),
  enrollment_date date,
  due_day integer not null default 10 check (due_day between 1 and 28),
  status text not null default 'Ativo'
    check (status in ('Ativo', 'Inativo', 'Trancado')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- profiles.student_id aponta para students.id (criado depois de students).
do $$
begin
  if not exists (
    select 1 from information_schema.table_constraints
    where constraint_name = 'profiles_student_id_fkey'
  ) then
    alter table public.profiles
      add constraint profiles_student_id_fkey
      foreign key (student_id) references public.students (id)
      on delete set null;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- enrollments — matrícula: qual aluno está em qual curso, desde quando.
-- Um aluno só pode ter UMA matrícula ativa no mesmo curso.
-- ---------------------------------------------------------------------------
create table if not exists public.enrollments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  course_id uuid not null references public.courses (id) on delete restrict,
  monthly_fee numeric(10, 2) not null default 0 check (monthly_fee >= 0),
  start_date date not null default current_date,
  end_date date,
  status text not null default 'Ativa'
    check (status in ('Ativa', 'Encerrada', 'Trancada')),
  created_at timestamptz not null default now()
);

create unique index if not exists enrollments_one_active_per_course
  on public.enrollments (student_id, course_id)
  where status = 'Ativa';

-- ---------------------------------------------------------------------------
-- payments — mensalidades e pagamentos.
-- student_name fica gravado junto: se o aluno for excluído, o histórico
-- do pagamento não some (o vínculo vira vazio, mas o nome e o valor ficam).
-- ---------------------------------------------------------------------------
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid references public.students (id) on delete set null,
  enrollment_id uuid references public.enrollments (id) on delete set null,
  student_name text not null,
  reference text not null, -- mês/ano, formato AAAA-MM, ex.: 2026-12
  amount numeric(10, 2) not null check (amount > 0),
  method text not null default 'PIX'
    check (method in ('PIX', 'Dinheiro', 'Cartão', 'Transferência', 'Outro')),
  paid_date date not null default current_date,
  note text,
  status text not null default 'Pago' check (status in ('Pago', 'Pendente')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- attendance — frequência: presença por aluno, curso e dia de aula.
-- Um aluno só tem um registro por dia em cada curso.
-- ---------------------------------------------------------------------------
create table if not exists public.attendance (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  course_id uuid references public.courses (id) on delete restrict,
  class_date date not null default current_date,
  present boolean not null default true,
  note text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (student_id, course_id, class_date)
);

-- ---------------------------------------------------------------------------
-- audit_log — trilha de auditoria: quem fez o quê e quando.
-- Só o admin pode ler. Ninguém edita nem apaga pela aplicação.
-- ---------------------------------------------------------------------------
create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  action text not null,      -- INSERT, UPDATE ou DELETE
  table_name text not null,
  record_id uuid,
  details jsonb,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Atualiza updated_at sozinho quando o aluno é editado.
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists students_set_updated_at on public.students;
create trigger students_set_updated_at
  before update on public.students
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Auditoria automática: toda criação, edição ou exclusão de aluno,
-- matrícula ou pagamento deixa um registro em audit_log.
-- ---------------------------------------------------------------------------
create or replace function public.audit_changes()
returns trigger
language plpgsql
security definer
as $$
begin
  insert into public.audit_log (user_id, action, table_name, record_id, details)
  values (
    auth.uid(),
    TG_OP,
    TG_TABLE_NAME,
    coalesce((case when TG_OP = 'DELETE' then old.id else new.id end)),
    to_jsonb(case when TG_OP = 'DELETE' then old else new end)
  );
  return coalesce(new, old);
end;
$$;

drop trigger if exists students_audit on public.students;
create trigger students_audit
  after insert or update or delete on public.students
  for each row execute function public.audit_changes();

drop trigger if exists enrollments_audit on public.enrollments;
create trigger enrollments_audit
  after insert or update or delete on public.enrollments
  for each row execute function public.audit_changes();

drop trigger if exists payments_audit on public.payments;
create trigger payments_audit
  after insert or update or delete on public.payments
  for each row execute function public.audit_changes();

-- ---------------------------------------------------------------------------
-- Índices (deixam as buscas rápidas quando a escola crescer).
-- ---------------------------------------------------------------------------
create index if not exists students_user_id_idx on public.students (user_id);
create index if not exists students_course_id_idx on public.students (course_id);
create index if not exists students_email_idx on public.students (email);
create index if not exists enrollments_student_id_idx on public.enrollments (student_id);
create index if not exists payments_student_id_idx on public.payments (student_id);
create index if not exists payments_reference_idx on public.payments (reference);
create index if not exists attendance_student_date_idx on public.attendance (student_id, class_date);
create index if not exists audit_log_created_at_idx on public.audit_log (created_at desc);

-- ============================================================================
-- RLS — Row Level Security (regras de acesso por linha).
-- Sem RLS, qualquer pessoa com a chave do app leria tudo. Com RLS:
--   admin vê e mexe em tudo;
--   aluno vê SÓ a própria matrícula, os próprios pagamentos e a própria
--   frequência, e não vê os dados dos outros alunos.
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.courses enable row level security;
alter table public.students enable row level security;
alter table public.enrollments enable row level security;
alter table public.payments enable row level security;
alter table public.attendance enable row level security;
alter table public.audit_log enable row level security;

-- profiles: cada um vê o próprio perfil; admin vê todos.
drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin" on public.profiles
  for select using (id = auth.uid() or public.is_admin());

drop policy if exists "profiles_update_own_or_admin" on public.profiles;
create policy "profiles_update_own_or_admin" on public.profiles
  for update using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert with check (id = auth.uid());

-- courses: todo mundo logado pode ver; só admin cria, edita ou apaga.
drop policy if exists "courses_select_all" on public.courses;
create policy "courses_select_all" on public.courses
  for select using (auth.role() = 'authenticated');

drop policy if exists "courses_admin_write" on public.courses;
create policy "courses_admin_write" on public.courses
  for all using (public.is_admin()) with check (public.is_admin());

-- students: admin vê todos; aluno vê só o próprio cadastro.
drop policy if exists "students_select_admin_or_own" on public.students;
create policy "students_select_admin_or_own" on public.students
  for select using (public.is_admin() or user_id = auth.uid());

drop policy if exists "students_admin_insert" on public.students;
create policy "students_admin_insert" on public.students
  for insert with check (public.is_admin());

drop policy if exists "students_admin_update" on public.students;
create policy "students_admin_update" on public.students
  for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "students_admin_delete" on public.students;
create policy "students_admin_delete" on public.students
  for delete using (public.is_admin());

-- enrollments: admin vê todas; aluno vê só as próprias.
drop policy if exists "enrollments_select_admin_or_own" on public.enrollments;
create policy "enrollments_select_admin_or_own" on public.enrollments
  for select using (
    public.is_admin()
    or student_id in (select id from public.students where user_id = auth.uid())
  );

drop policy if exists "enrollments_admin_write" on public.enrollments;
create policy "enrollments_admin_write" on public.enrollments
  for all using (public.is_admin()) with check (public.is_admin());

-- payments: admin vê todos; aluno vê só os próprios.
drop policy if exists "payments_select_admin_or_own" on public.payments;
create policy "payments_select_admin_or_own" on public.payments
  for select using (
    public.is_admin()
    or student_id in (select id from public.students where user_id = auth.uid())
  );

drop policy if exists "payments_admin_insert" on public.payments;
create policy "payments_admin_insert" on public.payments
  for insert with check (public.is_admin());

drop policy if exists "payments_admin_update" on public.payments;
create policy "payments_admin_update" on public.payments
  for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "payments_admin_delete" on public.payments;
create policy "payments_admin_delete" on public.payments
  for delete using (public.is_admin());

-- attendance: admin vê tudo; aluno vê só a própria frequência.
drop policy if exists "attendance_select_admin_or_own" on public.attendance;
create policy "attendance_select_admin_or_own" on public.attendance
  for select using (
    public.is_admin()
    or student_id in (select id from public.students where user_id = auth.uid())
  );

drop policy if exists "attendance_admin_write" on public.attendance;
create policy "attendance_admin_write" on public.attendance
  for all using (public.is_admin()) with check (public.is_admin());

-- audit_log: só admin lê. A gravação é feita pelos gatilhos (triggers),
-- que rodam com permissão do banco, por isso não há política de insert aqui.
drop policy if exists "audit_log_admin_select" on public.audit_log;
create policy "audit_log_admin_select" on public.audit_log
  for select using (public.is_admin());

-- ============================================================================
-- Fim. Para transformar a primeira conta em admin, rode no SQL Editor
-- (troque o e-mail pelo e-mail da conta do Renato):
--
--   update public.profiles set role = 'admin'
--   where email = 'seu-email@exemplo.com';
--
-- Depois disso, entre de novo no sistema com essa conta.
-- ============================================================================
