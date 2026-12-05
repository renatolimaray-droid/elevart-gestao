# PIX automático no Elevart — Mercado Pago (Orders API)

Agora o aluno paga o curso e o acesso libera sozinho. Ninguém precisa
conferir comprovante.

> **Atualizado em 05/12/2026:** o sistema usa a **Orders API**
> (`POST /v1/orders`), não a Payments API antiga. O aplicativo
> "Elevart Gestão" foi criado no painel do Mercado Pago como
> Checkout Transparente com **API de Orders**.

## O que é cada coisa (em palavras simples)

- **Mercado Pago:** o serviço que recebe o pagamento e gera o QR Code
  do PIX. O dinheiro da venda cai na conta do Mercado Pago do Renato,
  e de lá ele transfere para o banco dele.
- **Token de acesso:** é a senha que o sistema usa para falar com o
  Mercado Pago. No painel novo, o token de **teste** também começa
  com `APP_USR-` — o que diferencia teste de produção é a aba
  **Teste/Produção** na página de credenciais, não o começo do token.
  O de teste é de mentira — nenhum dinheiro real se move. O de
  produção é o de verdade.
- **Edge Function:** um pedacinho de programa que mora no Supabase e
  faz o trabalho pesado: criar o PIX e ouvir o aviso de pagamento.
  São duas: `create-pix-payment` (gera o QR Code) e
  `mercadopago-webhook` (recebe o aviso e libera o curso).
- **Webhook:** é o aviso que o Mercado Pago manda para o sistema
  quando o pagamento é aprovado. É ele que libera o curso sozinho.
  O sistema também verifica o pagamento sozinho a cada 10 segundos
  (polling), então o webhook é um reforço, não a única via.

## Quanto custa por venda

Taxa do Pix online no Mercado Pago: **0,99% por venda**, dinheiro na
hora. Numa venda de R$ 97, a taxa é R$ 0,96 e o Renato recebe R$ 96,04.
Não tem mensalidade — só paga quando vende. A taxa pode mudar por
conta: a que vale é a que aparece em "Seu negócio > Custos" no painel
do Mercado Pago.

O QR Code gerado vale **30 minutos**. Se vencer sem pagamento, o aluno
toca em "Comprar com PIX" de novo e gera outro.

## Como o PIX é gerado (Orders API, 3 passos)

A função `create-pix-payment` faz três chamadas ao Mercado Pago,
nesta ordem — cada uma com a sua própria chave de idempotência
(`X-Idempotency-Key` diferente por passo, senão dá erro 409):

1. **Criar a ordem em modo MANUAL** — `POST /v1/orders`, sem
   transactions, com `processing_mode: "manual"`,
   `capture_mode: "automatic_async"` (o Pix é assíncrono: o aluno
   paga depois) e `expiration_time: "PT30M"`.
2. **Adicionar a transação Pix** —
   `POST /v1/orders/{id}/transactions`, com
   `payment_method: { id: "pix", type: "bank_transfer" }`.
3. **Processar a ordem** — `POST /v1/orders/{id}/process`. É aqui
   que o QR Code Pix é gerado.

Detalhes que já deram erro e estão resolvidos no código:

- A credencial `APP_USR-` de teste **só funciona na Orders API**;
  na Payments API ela devolve 401 "Unauthorized use of live
  credentials".
- O `type: "bank_transfer"` **não pode** ir no create-order (a
  validação rejeita e, sem o type, reclama que ele é obrigatório);
  ele só é aceito no endpoint de adicionar transação.
- O `expiration_time` do pagamento não pode ir no create-order
  (rejeitado com "expected null"); a validade vai no
  `expiration_time` da ordem, e o `expires_at` guardado no banco é
  sempre a nossa validade de 30 minutos, nunca a data do Mercado
  Pago (que vem com 24h).
- `capture_mode: "automatic"` faz o process devolver 422; para Pix
  tem que ser `"automatic_async"`.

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
pagamentos Pix gerados. A coluna `mercado_pago_payment_id` é texto
(guarda o id da ordem, que começa com `ORD...`).

## Passo 3 — Pegar o token de acesso (comece com o de TESTE)

1. No painel do Mercado Pago, entre em **Suas integrações** (no menu
   de desenvolvedor) e abra **Credenciais**. Na aba **Teste**, copie o
   **Access Token** (no painel novo ele também começa com `APP_USR-`;
   o que vale é estar na aba Teste).
2. Guarde o token de **produção** (aba Produção) para o Passo 6 — não
   use ele ainda.

> **Nunca** cole o token no `index.html`, no WhatsApp ou em rede
> social. Ele é como uma senha: só vai para o cofre de segredos do
> Supabase, no Passo 4.

## Passo 4 — Colocar o token e publicar as funções

Isso é feito no computador, com o Supabase CLI (programa do Supabase),
ou pedindo ajuda para o Muse. Os comandos são:

```bash
supabase link --project-ref qpbrzruafinsktztwiax
supabase secrets set MERCADO_PAGO_ACCESS_TOKEN=APP_USR-xxxxxxxx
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

1. No painel do Mercado Pago, em **Suas integrações > Contas de
   teste**, veja o usuário comprador de teste (o e-mail dele é
   `test_user_<número>@testuser.com`).
2. No sistema Elevart, crie uma conta de aluno com esse e-mail de
   teste e entre em **Videoaulas**.
3. Toque em **Comprar com PIX** num curso. Tem que aparecer o QR Code
   e o código Copia e Cola, com o contador em 30:00.
4. Pague o QR Code com a conta de teste do comprador. Em poucos
   segundos, o curso tem que aparecer liberado no sistema, sem ninguém
   tocar em nada.
5. Se não liberar, veja "Se algo der errado" abaixo — e a liberação
   manual pelo admin continua funcionando como plano B.

> **Status em 05/12/2026:** a geração do QR Code foi testada e
> funciona nos dois cursos (Guitarra do Zero e Teclado do Zero, R$
> 97, contador em 30:00). Ainda falta testar a aprovação do
> pagamento e a liberação automática do curso.

## Passo 6 — Ligar a chave secreta do webhook e trocar para produção

1. No painel do Mercado Pago, na aplicação "Elevart Gestão", em
   **Webhooks**, cadastre a URL da função de aviso:
   `https://qpbrzruafinsktztwiax.supabase.co/functions/v1/mercadopago-webhook`
   com o evento **Order (Mercado Pago)**, e copie a **chave secreta**
   gerada.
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
4. Em segundos, o Mercado Pago avisa o sistema (ou o sistema
   verifica sozinho) e o curso libera sozinho. O aluno vê as 10 aulas
   e marca as assistidas.
5. O dinheiro cai na conta do Mercado Pago do Renato, já com a taxa
   de 0,99% descontada.

Se o aluno pagar e o curso não liberar, o admin ainda pode liberar à
mão em Videoaulas, pelo e-mail da conta do aluno (como antes).

## Se algo der errado

- **"PIX automático ainda não configurado"** — o token não foi
  colocado como segredo, ou as funções não foram publicadas. Volte
  ao Passo 4.
- **QR Code não aparece / erro ao gerar** — veja os logs da função
  no painel do Supabase (Edge Functions > create-pix-payment >
  Logs). A função registra a linha `mercadopago ... failed` com o
  status e o corpo da resposta do Mercado Pago. Os erros mais comuns:
  401 (token errado ou Payments API), 400 de validação, 409 de chave
  de idempotência repetida, 422 no process (capture_mode errado).
- **Pagou e o curso não liberou** — veja os logs da função
  (`mercadopago-webhook`) e confira na tabela `pix_payments` (Table
  Editor) se o pagamento está como `approved`. Se estiver aprovado e
  o curso não liberou, libere à mão pelo admin e peça ajuda — não
  cobre o aluno de novo.
- **"QR Code venceu"** — normal: o código vale 30 minutos. Toque em
  "Comprar com PIX" de novo para gerar outro.
- **O aluno é o próprio Renato** — o Mercado Pago não deixa o vendedor
  comprar de si mesmo. Teste sempre com outra conta.
