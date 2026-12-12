-- ============================================================================
-- Vídeos de acesso restrito (2026-12-12)
-- Cria o bucket PRIVADO "aulas-privadas". Sem políticas públicas:
-- ninguém lê/escreve pelo cliente; só a Edge Function get-aula-url
-- (service role) gera URL assinada para usuário logado.
-- Rodar no SQL Editor do Supabase (projeto qpbrzruafinsktztwiax).
-- Reversível: delete from storage.buckets where id = 'aulas-privadas';
-- (só depois de esvaziar o bucket)
-- ============================================================================
insert into storage.buckets (id, name, public)
values ('aulas-privadas', 'aulas-privadas', false)
on conflict (id) do update set public = false;

-- Conferência: deve mostrar aulas-privadas com public = false.
select id, public from storage.buckets order by id;
