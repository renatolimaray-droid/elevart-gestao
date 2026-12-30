-- ELEVART — Pré-matrícula pública 2027
-- Seguro: público apenas INSERE pedido pendente; não lê, não aprova e não cria acesso.
-- Admin aprova/recusa no Gestão. Rode uma vez no Supabase > SQL Editor.

create extension if not exists pgcrypto;

create table if not exists public.pre_matriculas_2027 (
  id uuid primary key default gen_random_uuid(),
  student_name text not null check (char_length(btrim(student_name)) between 3 and 120),
  guardian_name text check (guardian_name is null or char_length(btrim(guardian_name)) between 3 and 120),
  is_minor boolean not null default false,
  course_name text not null check (course_name in ('Guitarra','Violão','Teclado','Bateria','Técnica vocal')),
  phone text not null check (phone ~ '^[0-9+() .-]{10,20}$'),
  email text not null check (char_length(email) <= 160 and email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  notes text check (notes is null or char_length(notes) <= 500),
  consent_lgpd boolean not null check (consent_lgpd = true),
  consent_at timestamptz not null default now(),
  status text not null default 'pendente' check (status in ('pendente','aprovada','recusada')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  student_id uuid references public.students(id) on delete set null,
  enrollment_id uuid references public.enrollments(id) on delete set null,
  created_at timestamptz not null default now(),
  check (not is_minor or nullif(btrim(coalesce(guardian_name,'')),'') is not null)
);

create unique index if not exists pre_matriculas_2027_pending_unique
  on public.pre_matriculas_2027 (lower(email), lower(btrim(student_name)), course_name)
  where status = 'pendente';
create index if not exists pre_matriculas_2027_status_created_idx
  on public.pre_matriculas_2027 (status, created_at desc);
create index if not exists pre_matriculas_2027_email_idx
  on public.pre_matriculas_2027 (lower(email));

-- Limite razoável no banco: no máximo 3 pedidos/24h por e-mail ou telefone.
create or replace function public.pre_matricula_rate_limit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.pre_matriculas_2027
      where created_at > now() - interval '24 hours'
        and (lower(email) = lower(new.email) or regexp_replace(phone,'\D','','g') = regexp_replace(new.phone,'\D','','g'))) >= 3 then
    raise exception 'Limite de pedidos atingido. Aguarde ou fale com a escola.' using errcode = 'P0001';
  end if;
  new.email := lower(btrim(new.email));
  new.student_name := btrim(new.student_name);
  new.guardian_name := nullif(btrim(coalesce(new.guardian_name,'')),'');
  new.notes := nullif(btrim(coalesce(new.notes,'')),'');
  new.status := 'pendente';
  new.reviewed_by := null; new.reviewed_at := null;
  new.student_id := null; new.enrollment_id := null;
  new.consent_at := now(); new.created_at := now();
  return new;
end $$;

drop trigger if exists pre_matricula_rate_limit_trigger on public.pre_matriculas_2027;
create trigger pre_matricula_rate_limit_trigger
before insert on public.pre_matriculas_2027
for each row execute function public.pre_matricula_rate_limit();

alter table public.pre_matriculas_2027 enable row level security;
revoke all on public.pre_matriculas_2027 from anon, authenticated;
grant insert on public.pre_matriculas_2027 to anon, authenticated;
grant select, update on public.pre_matriculas_2027 to authenticated;

drop policy if exists "pre_matricula_public_insert_pending" on public.pre_matriculas_2027;
create policy "pre_matricula_public_insert_pending"
on public.pre_matriculas_2027 for insert to anon, authenticated
with check (
  status = 'pendente' and consent_lgpd = true
  and reviewed_by is null and reviewed_at is null
  and student_id is null and enrollment_id is null
);

drop policy if exists "pre_matricula_admin_select" on public.pre_matriculas_2027;
create policy "pre_matricula_admin_select"
on public.pre_matriculas_2027 for select to authenticated
using (public.is_admin());

drop policy if exists "pre_matricula_admin_update" on public.pre_matriculas_2027;
create policy "pre_matricula_admin_update"
on public.pre_matriculas_2027 for update to authenticated
using (public.is_admin()) with check (public.is_admin());

-- Aprovação atômica e idempotente: reaproveita aluno pelo e-mail e matrícula ativa do curso.
create or replace function public.aprovar_pre_matricula_2027(
  p_request_id uuid,
  p_monthly_fee numeric,
  p_due_day integer default 10,
  p_start_date date default date '2027-01-01'
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r public.pre_matriculas_2027%rowtype;
  v_course_id uuid; v_student_id uuid; v_enrollment_id uuid; v_user_id uuid;
  v_course_lookup text;
begin
  if not public.is_admin() then raise exception 'Apenas o admin pode aprovar.'; end if;
  if p_monthly_fee is null or p_monthly_fee < 0 then raise exception 'Mensalidade inválida.'; end if;
  if p_due_day not between 1 and 28 then raise exception 'Vencimento deve ser de 1 a 28.'; end if;

  select * into r from public.pre_matriculas_2027 where id = p_request_id for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if r.status = 'aprovada' then
    return jsonb_build_object('student_id',r.student_id,'enrollment_id',r.enrollment_id,'already_approved',true);
  end if;
  if r.status = 'recusada' then raise exception 'Pedido já recusado.'; end if;

  v_course_lookup := case when r.course_name = 'Técnica vocal' then 'Técnicas vocais' else r.course_name end;
  select id into v_course_id from public.courses where lower(name) = lower(v_course_lookup) limit 1;
  if v_course_id is null then
    insert into public.courses(name, active) values (v_course_lookup, true) returning id into v_course_id;
  end if;

  select id into v_user_id from public.profiles where lower(email) = lower(r.email) order by created_at limit 1;

  select id into v_student_id from public.students
   where lower(email) = lower(r.email)
   order by (lower(btrim(name)) = lower(btrim(r.student_name))) desc, created_at
   limit 1;

  if v_student_id is null then
    insert into public.students(user_id,name,guardian,phone,email,course_id,monthly_fee,enrollment_date,due_day,status)
    values (v_user_id,r.student_name,r.guardian_name,r.phone,lower(r.email),v_course_id,p_monthly_fee,p_start_date,p_due_day,'Ativo')
    returning id into v_student_id;
  else
    update public.students set
      user_id = coalesce(v_user_id,user_id), name = r.student_name,
      guardian = coalesce(r.guardian_name,guardian), phone = r.phone,
      email = lower(r.email), course_id = v_course_id, monthly_fee = p_monthly_fee,
      enrollment_date = coalesce(enrollment_date,p_start_date), due_day = p_due_day, status = 'Ativo'
    where id = v_student_id;
  end if;

  if v_user_id is not null then
    update public.profiles set student_id = v_student_id where id = v_user_id;
    update public.students set user_id = v_user_id where id = v_student_id and user_id is null;
  end if;

  select id into v_enrollment_id from public.enrollments
   where student_id = v_student_id and course_id = v_course_id and status = 'Ativa'
   order by created_at limit 1;
  if v_enrollment_id is null then
    select id into v_enrollment_id from public.enrollments
     where student_id = v_student_id and course_id = v_course_id
     order by created_at desc limit 1;
    if v_enrollment_id is null then
      insert into public.enrollments(student_id,course_id,monthly_fee,start_date,status)
      values (v_student_id,v_course_id,p_monthly_fee,p_start_date,'Ativa') returning id into v_enrollment_id;
    else
      update public.enrollments set monthly_fee=p_monthly_fee,start_date=p_start_date,end_date=null,status='Ativa'
      where id=v_enrollment_id;
    end if;
  else
    update public.enrollments set monthly_fee=p_monthly_fee where id=v_enrollment_id;
  end if;

  update public.pre_matriculas_2027 set
    status='aprovada', reviewed_by=auth.uid(), reviewed_at=now(),
    student_id=v_student_id, enrollment_id=v_enrollment_id
  where id=r.id;

  return jsonb_build_object('student_id',v_student_id,'enrollment_id',v_enrollment_id,'already_approved',false);
end $$;

create or replace function public.recusar_pre_matricula_2027(p_request_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Apenas o admin pode recusar.'; end if;
  update public.pre_matriculas_2027
     set status='recusada', reviewed_by=auth.uid(), reviewed_at=now()
   where id=p_request_id and status='pendente';
  return found;
end $$;

revoke all on function public.aprovar_pre_matricula_2027(uuid,numeric,integer,date) from public, anon;
revoke all on function public.recusar_pre_matricula_2027(uuid) from public, anon;
grant execute on function public.aprovar_pre_matricula_2027(uuid,numeric,integer,date) to authenticated;
grant execute on function public.recusar_pre_matricula_2027(uuid) to authenticated;

notify pgrst, 'reload schema';
