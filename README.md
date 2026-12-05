# CENTRO EDUCACIONAL MUSICAL ELEVART — Gestão (com banco de dados)

Painel administrativo do Centro Educacional Musical Elevart: alunos,
matrículas, cursos, mensalidades e pagamentos, frequência e exportação
CSV. Os dados ficam no Supabase (PostgreSQL), com login por e-mail e
senha. Admin vê e mexe em tudo; aluno vê só os próprios dados.

## O que está implementado
- Painel administrativo responsivo (mesmo visual escuro/rosa da v1)
- Tela de login (e-mail e senha), criar conta e "esqueci a senha"
- Perfis `admin` e `student`, com Row Level Security no banco
- Cadastro de alunos e matrículas (liga o aluno ao login pelo e-mail)
- Catálogo de cursos (Violão, Guitarra, Teclado, Bateria, Técnicas vocais)
- Registro de pagamentos (PIX, dinheiro, cartão, transferência)
- Frequência por aluno, curso e dia de aula
- Indicadores financeiros
- Exportação CSV de alunos e pagamentos (a partir do banco)
- Portal do aluno: própria matrícula, mensalidades e pagamentos
- Trilha de auditoria automática (quem criou, editou ou apagou o quê)
- Estrutura PWA inicial para instalação em Android via navegador

## Arquivos
- `index.html` — o sistema (abra no navegador, depois de ligar o banco)
- `manifest.webmanifest` — dados do app para instalar no celular
- `supabase/schema.sql` — cria as tabelas, regras de acesso e os 5 cursos
- `supabase/COMO_LIGAR.md` — passo a passo simples para ligar tudo
- `README.md` — este arquivo

## Como ligar (resumo)
1. Crie um projeto grátis no Supabase.
2. Rode `supabase/schema.sql` no SQL Editor.
3. Ligue o login por e-mail em Authentication.
4. Copie a Project URL e a chave `anon` (Settings > API).
5. Cole as duas no começo do `index.html`, nas linhas
   `SUPABASE_URL` e `SUPABASE_ANON_KEY`.
6. Crie sua conta no sistema e vire admin com o comando SQL do
   `COMO_LIGAR.md`, Passo 6.
7. Teste com um aluno e um pagamento de teste antes de usar de verdade.

O passo a passo completo, em linguagem simples, está em
[`supabase/COMO_LIGAR.md`](supabase/COMO_LIGAR.md).

## Limitações desta versão
- Sem a URL e a chave do Supabase, o sistema mostra a mensagem
  "Falta ligar o banco de dados" e não deixa entrar. Isso é de
  propósito: sem banco, não há onde guardar os dados com segurança.
- Não há ainda geração de contratos, cobranças recorrentes nem
  publicação na Play Store.
- **Não cadastre dados pessoais reais ou informações financeiras
  reais antes de testar o login e as regras de acesso** (veja
  `COMO_LIGAR.md`, "O que ainda precisa de decisão": aviso de
  privacidade LGPD, primeiro admin, e testes antes do uso real).
- A versão anterior (demonstração com `localStorage`) não migra
  sozinha: os alunos precisam ser cadastrados de novo no banco novo.

## Testar sem o Supabase
Sem as chaves, o sistema abre só a tela de login com o aviso de
configuração. Para testar a tela e o layout sem banco, preencha as
chaves com valores de um projeto Supabase de teste, seguindo o
`COMO_LIGAR.md`.
