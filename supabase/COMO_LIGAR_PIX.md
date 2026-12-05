# PIX automático no Elevart — Mercado Pago

Agora o aluno paga o curso e o acesso libera sozinho. Ninguém precisa
conferir comprovante.

## O que é cada coisa (em palavras simples)

- **Mercado Pago:** o serviço que recebe o pagamento e gera o QR Code
  do PIX. O dinheiro da venda cai na conta do Mercado Pago do Renato,
  e de lá ele transfere para o banco dele.
- **Token de acesso:** é a senha que o sistema usa para falar com o
  Mercado Pago. Existem dois: o de **teste** (começa com `TEST-`) e o
  de **produção** (começa com `APP_USR-`). O de teste é de mentira —
  nenhum dinheiro real se move. O de produção é o de verdade.
- **Edge Function:** um pedacinho de programa que mora no Supabase e
  faz o trabalho pesado: criar o PIX e ouvir o aviso de pagamento.
  São duas: `create-pix-payment` (gera o QR Code) e
  `mercadopago-webhook` (recebe o aviso e libera o curso).
- **Webhook:** é o aviso que o Mercado Pago manda para o sistema
  quando o pagamento é aprovado. É ele que libera o curso sozinho.

## Quanto custa por venda

Taxa do Pix online no Mercado Pago: **0,99% por venda**, dinheiro na
hora. Numa venda de R$ 97, a taxa é R$ 0,96 e o Renato recebe R$ 96,04.
Não tem mensalidade — só paga quando vende. A taxa pode mudar por
conta: a que vale é a que aparece em "Seu negócio > Custos" no painel
do Mercado Pago.

O QR Code gerado vale **30 minutos**. Se vencer sem pagamento, o aluno
toca em "Comprar com PIX" de novo e gera outro.

## Passo 1 — Criar a conta no Mercado Pago

1. Entre em **mercadopago.com.br** e crie a conta (pode ser com o
   e-mail `renatolimaray@gmail.com`). Complete os dados e confirme a
   identidade, como o Mercado Pago pedir.
2. Cadastre uma **chave Pix** na conta (CPF, e-mail ou telefone) — é
   para onde o dinheiro das vendas vai.
3. **Não compre o próprio curso com a sua conta:** o Mercado Pago não
   deixa o vendedor pagar a si mesmo. O teste é feito com um usuário
   de teste (Passo 5).

## Passo 2 — Rodar a tabela do PIX no Supabase

No Supabase, em SQL Editor > New query, cole o arquivo
`supabase/schema-pix.sql` inteiro e toque em Run. Tem que aparecer
"Success". Isso cria a tabela `pix_payments`, onde ficam os
pagamentos Pix gerados.

## Passo 3 — Pegar o token de acesso (comece com o de TESTE)

1. No painel do Mercado Pago, entre em **Suas integrações** (no menu
   de desenvolvedor) e abra **Credenciais**.
2. Copie o **Access Token de teste** (começa com `TEST-`).
3. Guarde o token de **produção** (começa com `APP_USR-`) para o
   Passo 6 — não use ele ainda.

> **Nunca** cole o token no `index.html`, no WhatsApp ou em rede
> social. Ele é como uma senha: só vai para o cofre de segredos do
> Supabase, no Passo 4.

## Passo 4 — Colocar o token e publicar as funções

Isso é feito no computador, com o Supabase CLI (programa do Supabase),
ou pedindo ajuda para o Muse. Os comandos são:

```bash
supabase link --project-ref qpbrzruafinsktztwiax
supabase secrets set MERCADO_PAGO_ACCESS_TOKEN=TEST-xxxxxxxx
supabase functions deploy create-pix-payment
supabase functions deploy mercadopago-webhook --no-verify-jwt
```

Sem o CLI, dá para fazer no painel do Supabase: Edge Functions >
Create Function (cole o arquivo `index.ts` de cada função) e Edge
Functions > Secrets (crie o segredo `MERCADO_PAGO_ACCESS_TOKEN`).

Os arquivos das funções estão em:

- `supabase/functions/create-pix-payment/index.ts`
- `supabase/functions/mercadopago-webhook/index.ts`
- `supabase/functions/README.md` (detalhes técnicos)

## Passo 5 — Testar com um pagamento de mentira

1. No painel do Mercado Pago, em **Suas integrações > Usuários de
   teste**, crie um usuário comprador de teste.
2. No sistema Elevart, crie uma conta de aluno de teste e entre em
   **Videoaulas**.
3. Toque em **Comprar com PIX** num curso. Tem que aparecer o QR Code
   e o código Copia e Cola.
4. Pague o QR Code com a conta de teste do comprador. Em poucos
   segundos, o curso tem que aparecer liberado no sistema, sem ninguém
   tocar em nada.
5. Se não liberar, veja "Se algo der errado" abaixo — e a liberação
   manual pelo admin continua funcionando como plano B.

## Passo 6 — Ligar a chave secreta do webhook e trocar para produção

1. No painel do Mercado Pago, em **Suas integrações > Webhooks**,
   cadastre a URL da função de aviso:
   `https://qpbrzruafinsktztwiax.supabase.co/functions/v1/mercadopago-webhook`
   com o evento **Pagamentos**, e copie a **chave secreta** gerada.
2. Guarde a chave como segredo:
   `supabase secrets set MERCADO_PAGO_WEBHOOK_SECRET=xxxxxxxx`
   (sem ela, o sistema aceita o aviso sem conferir a assinatura —
   funciona, mas é menos seguro).
3. Troque o token de teste pelo de produção:
   `supabase secrets set MERCADO_PAGO_ACCESS_TOKEN=APP_USR-xxxxxxxx`
   Não precisa publicar as funções de novo — o segredo novo já vale.
4. Faça uma compra real de teste (R$ 97) com outra conta e confira se
   o curso libera e se o dinheiro cai no Mercado Pago.

## Como fica a venda, do começo ao fim

1. Aluno cria a conta no sistema e assiste à aula 1 grátis.
2. Toca em **Comprar com PIX** no curso que quer.
3. Escaneia o QR Code (ou copia o código) e paga no app do banco.
4. Em segundos, o Mercado Pago avisa o sistema e o curso libera
   sozinho. O aluno vê as 10 aulas e marca as assistidas.
5. O dinheiro cai na conta do Mercado Pago do Renato, já com a taxa
   de 0,99% descontada.

Se o aluno pagar e o curso não liberar, o admin ainda pode liberar à
mão em Videoaulas, pelo e-mail da conta do aluno (como antes).

## Se algo der errado

- **"PIX automático ainda não configurado"** — o token não foi
  colocado como segredo, ou as funções não foram publicadas. Volte
  ao Passo 4.
- **QR Code não aparece / erro ao gerar** — veja os logs da função
  (`supabase functions logs create-pix-payment`). Quase sempre é
  token errado ou token de teste usado com e-mail de produção.
- **Pagou e o curso não liberou** — veja os logs da função
  (`supabase functions logs mercadopago-webhook`) e confira na tabela
  `pix_payments` (Table Editor) se o pagamento está como `approved`.
  Se estiver aprovado e o curso não liberou, libere à mão pelo admin
  e peça ajuda — não cobre o aluno de novo.
- **"QR Code venceu"** — normal: o código vale 30 minutos. Toque em
  "Comprar com PIX" de novo para gerar outro.
- **O aluno é o próprio Renato** — o Mercado Pago não deixa o vendedor
  comprar de si mesmo. Teste sempre com outra conta.
