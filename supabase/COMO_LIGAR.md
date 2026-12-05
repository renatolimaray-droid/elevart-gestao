# Como ligar o Elevart Gestão no banco de dados

Este é o passo a passo para o sistema sair da demonstração e passar a
funcionar de verdade: os dados ficam guardados na internet, com login e
senha, e não se perdem quando você troca de celular ou limpa o navegador.

> **Não precisa entender tudo.** Siga os passos na ordem. Se travar em
> algum passo, pare nele e peça ajuda — não pule.

## O que é cada coisa (em palavras simples)

- **Supabase:** é o serviço gratuito que guarda o banco de dados do
  sistema. Pense nele como o "cofre" onde ficam alunos, cursos e
  pagamentos. É ele que o sistema vai consultar pela internet.
- **Banco de dados:** as tabelas onde os dados ficam guardados, como
  uma planilha organizada. O arquivo `schema.sql` cria essas tabelas.
- **Login (e-mail e senha):** é o que impede qualquer pessoa de abrir
  o painel da escola. Só entra quem tem conta.
- **Admin:** a conta da escola, que vê e mexe em tudo.
- **Aluno:** a conta do aluno, que vê só a própria matrícula, os
  próprios pagamentos e a própria frequência.
- **Chave anon:** é uma chave pública do projeto. Ela **não** é senha:
  ela só diz ao sistema qual projeto Supabase usar. Mesmo assim, não
  poste essa chave em rede social — ela fica dentro do arquivo
  `index.html`, que é o arquivo do sistema.

## Passo 1 — Criar o projeto no Supabase (grátis)

1. No celular ou no computador, abra o navegador e entre em
   **supabase.com**.
2. Toque em **Start your project** e crie uma conta. Pode entrar com
   a conta do Google ou com e-mail e senha. Anote essa senha em um
   lugar seguro.
3. Depois de entrar, toque em **New project**.
4. Escolha um nome para o projeto, por exemplo `elevart-gestao`.
5. Crie uma **senha do banco de dados** (é uma senha diferente da
   senha da sua conta — é a senha do "cofre"). Anote ela também.
6. Escolha a região mais próxima, por exemplo **South America
   (São Paulo)**, e toque em **Create new project**.
7. Espere 1 ou 2 minutos até o projeto ficar pronto. Não feche a
   página.

## Passo 2 — Criar as tabelas (colar o schema.sql)

1. Dentro do projeto, no menu da esquerda, toque em **SQL Editor**.
2. Toque em **New query** (nova consulta).
3. Abra o arquivo `supabase/schema.sql` deste repositório, copie
   **todo o conteúdo** dele e cole na janela do SQL Editor.
4. Toque em **Run** (executar).
5. Se aparecer "Success. No rows returned", deu certo. As tabelas
   foram criadas e os 5 cursos já estão lá: Violão, Guitarra,
   Teclado, Bateria e Técnicas vocais.
6. Se aparecer algum erro em vermelho, **não rode de novo**. Copie a
   mensagem de erro e peça ajuda.

## Passo 3 — Ligar o login por e-mail

1. No menu da esquerda, toque em **Authentication** e depois em
   **Providers** (provedores).
2. Confirme que **Email** está ligado (Enabled). É o login por e-mail
   e senha.
3. Em **Authentication > Settings**, deixe **Confirm email**
   (confirmar e-mail) **desligado** no começo, para você conseguir
   testar o login sem esperar e-mail de confirmação. Depois, quando
   for usar com alunos de verdade, ligue de novo.

## Passo 4 — Copiar a URL e a chave do projeto

1. No menu da esquerda, toque em **Settings** (o ícone de engrenagem,
   embaixo) e depois em **API**.
2. Copie dois valores:
   - **Project URL** — começa com `https://` e termina com
     `.supabase.co`. Exemplo: `https://abcdefgh.supabase.co`.
   - **anon public** (chave anônima) — um texto bem comprido, que
     começa com `eyJ`.
3. Guarde os dois em um lugar seguro. A chave **service_role**
   (chave de serviço) **nunca** deve ser usada no `index.html` nem
   enviada a ninguém — ela dá acesso total ao banco.

## Passo 5 — Colar a URL e a chave no index.html

1. Abra o arquivo `index.html` deste repositório para editar.
2. Logo no começo do código JavaScript, há estas duas linhas:
   ```js
   const SUPABASE_URL = 'COLE_AQUI_A_URL_DO_SUPABASE';
   const SUPABASE_ANON_KEY = 'COLE_AQUI_A_CHAVE_ANON_DO_SUPABASE';
   ```
3. Troque `COLE_AQUI_A_URL_DO_SUPABASE` pela Project URL copiada no
   Passo 4, e `COLE_AQUI_A_CHAVE_ANON_DO_SUPABASE` pela chave anon.
   Não apague as aspas simples (`'`) ao redor.
4. Salve o arquivo e envie a nova versão para o GitHub (o Muse faz
   isso para você, quando você pedir).
5. Se abrir o sistema e aparecer a mensagem "Falta ligar o banco de
   dados", é porque as chaves ainda estão com o texto
   `COLE_AQUI...` — volte ao Passo 5 e confira.

## Passo 6 — Criar a conta da escola (admin)

1. Abra o sistema e toque em **Criar conta**.
2. Crie a conta com o seu e-mail e uma senha forte. Essa será a conta
   da escola.
3. Volte ao Supabase, abra **SQL Editor > New query** e rode:
   ```sql
   update public.profiles set role = 'admin'
   where email = 'seu-email@exemplo.com';
   ```
   Troque `seu-email@exemplo.com` pelo e-mail da conta que você
   acabou de criar.
4. Saia do sistema e entre de novo com essa conta. Agora você é
   admin: vê todos os alunos, cadastra, registra pagamentos e
   exporta os relatórios.

## Passo 7 — Testar antes de usar de verdade

1. Entre como admin e cadastre **um aluno de teste** (pode ser um
   nome inventado, como "Aluno Teste").
2. Registre **um pagamento de teste** para ele.
3. Saia, crie uma **conta de aluno** e entre com ela: você deve ver
   só os dados desse aluno, e não o painel da escola.
4. Se os 3 testes funcionarem, o sistema está pronto para usar.
5. Apague o aluno e o pagamento de teste antes de cadastrar alunos
   reais.

## Videoaulas — cursos online (Guitarra e Teclado)

Depois que o sistema principal já estiver funcionando, ligue as
videoaulas:

### Passo A — Criar as tabelas das videoaulas

1. No Supabase, abra **SQL Editor > New query**.
2. Abra o arquivo `supabase/schema-videoaulas.sql` deste repositório,
   copie **todo o conteúdo** e cole na janela do SQL Editor.
3. Toque em **Run**. Se aparecer "Success. No rows returned", deu
   certo. Já vêm criados os 2 cursos — **Guitarra do Zero** e
   **Teclado do Zero** — cada um com 10 aulas (a aula 1 é grátis).
   Os links dos vídeos começam vazios; você cola os links depois,
   no sistema.
4. Se aparecer algum erro em vermelho, **não rode de novo**. Copie a
   mensagem de erro e peça ajuda.

> Se o sistema abrir antes de você rodar esse arquivo, não quebra
> nada: a seção Videoaulas só mostra um aviso pedindo para rodar o
> arquivo. Rode e recarregue a página.

### Passo B — Colocar os vídeos no YouTube (não listado)

1. Suba cada aula no YouTube.
2. Na hora de publicar, escolha a visibilidade **Não listado**
   (Unlisted) — só quem tem o link assiste, não aparece na busca.
3. Copie o link do vídeo (ex.: `https://youtu.be/...`).

### Passo C — Colar os links das aulas no sistema

1. Entre no sistema como admin e abra **Videoaulas**.
2. Toque em **+ Nova aula**, escolha o curso, coloque o **mesmo
   número da aula** (1 a 10), o título e cole o link do YouTube.
3. Toque em **Salvar aula**. Para trocar o link de uma aula, faça
   igual, com o mesmo número — ele substitui o link antigo.
4. Enquanto o link estiver vazio, a aula aparece como
   "Vídeo em breve".

### Passo D — Vender e liberar o acesso

1. O aluno paga **R$ 97** no PIX (pagamento único, fica com o curso)
   e te manda o comprovante.
2. No sistema, em **Videoaulas**, no campo "Liberar acesso após
   PIX", digite o **e-mail da conta do aluno** (ele precisa ter
   criado a conta no sistema antes) e escolha o curso.
3. Toque em **Liberar acesso (PIX confirmado)**. Pronto: o curso
   inteiro aparece para ele. A lista de acessos liberados fica logo
   abaixo, na mesma tela.
4. A aula 1 de cada curso é grátis: qualquer aluno logado pode
   assistir, mesmo sem pagar — é a prévia para ele provar o curso.

## O que ainda precisa de decisão (não coloque dados reais antes)

1. **Aviso de privacidade (LGPD):** antes de cadastrar alunos reais,
   a escola precisa de um texto curto dizendo quais dados ela guarda
   (nome, telefone, e-mail), para quê, e que o aluno pode pedir para
   ver ou apagar os dados dele. Esse texto ainda não existe.
2. **Quem é o primeiro admin:** só uma pessoa deve ter a conta admin
   no começo — o Renato. Outras pessoas da escola entram como aluno,
   ou como admin só depois, com senha própria.
3. **Dados reais só depois do teste:** nome, telefone, e-mail e
   valores de mensalidade de alunos reais só entram no sistema depois
   que os testes do Passo 7 passarem. Os dados antigos da versão de
   demonstração (que ficavam só no navegador) **não** passam
   sozinhos para o banco novo — é preciso cadastrar de novo.

## Se algo der errado

- **"Falta ligar o banco de dados"** — as chaves não foram coladas
  no `index.html`. Volte ao Passo 5.
- **"E-mail ou senha inválidos"** — a conta não existe ou a senha
  está errada. Use **Criar conta** ou **Esqueci a senha**.
- **"Você não tem permissão"** — a conta está como aluno, não como
  admin. Volte ao Passo 6 e confira o e-mail no comando SQL.
- **O sistema abre, mas não aparece nenhum aluno** — normal no
  começo: o banco novo está vazio. Cadastre os alunos de novo.
- **Nada disso resolveu** — copie a mensagem de erro exata que
  apareceu na tela e peça ajuda. Não apague nada no Supabase sem
  perguntar.
