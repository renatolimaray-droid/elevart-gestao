-- Liberar aulas 2-20 da Trajetória para o dono (2026-12-26)
-- Rodar uma vez no SQL Editor do Supabase (projeto ELEVART).
-- Promove o perfil do dono a admin e garante linha de acesso
-- Universidade. Aluno sem pago continua barrado no get-aula-url.

update public.profiles
set role = 'admin'
where id in (select id from auth.users where lower(email) = 'renatolimaray@gmail.com');

insert into public.curso_acessos (user_id, curso)
select id, 'universidade' from auth.users
where lower(email) = 'renatolimaray@gmail.com'
on conflict do nothing;
