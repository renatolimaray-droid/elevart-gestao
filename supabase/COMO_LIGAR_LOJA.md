# Loja Elevart — como ligar (instrumentos e acessórios)

A Loja vende produtos físicos com PIX automático, usando o mesmo
fluxo que já funciona nos cursos: o cliente paga o QR Code e o
pedido é confirmado sozinho, sem comprovante.

> **Atenção:** a loja usa o **mesmo token do Mercado Pago** dos
> cursos (`MERCADO_PAGO_ACCESS_TOKEN`) e o **mesmo webhook**
> (`mercadopago-webhook`). Não precisa criar outro aplicativo nem
> outra conta no Mercado Pago. A taxa é a mesma: **0,99% por venda**.

## O que é cada coisa (em palavras simples)

- **products:** a tabela dos produtos da loja (nome, preço,
  descrição, foto, estoque). O admin cadastra no próprio sistema,
  na seção Loja.
- **store_orders:** a tabela dos pedidos (quem comprou, o quê,
  quantos, retirada ou envio, endereço, valor e se já pagou).
- **create-store-pix-payment:** a função que gera o QR Code do PIX
  para o pedido. É uma cópia da `create-pix-payment` dos cursos,
  adaptada para produtos.
- **mercadopago-webhook:** a função que já existia. Agora, quando o
  Mercado Pago avisa que um pagamento foi aprovado, ela procura
  primeiro em `pix_payments` (curso) e, se não achar, procura em
  `store_orders` (loja) — e marca o pedido como aprovado e baixa o
  estoque. O resto do comportamento dos cursos não mudou.

## Passo 1 — Rodar as tabelas da loja no Supabase

No Supabase, em SQL Editor > New query, cole o arquivo
`supabase/schema-loja.sql` inteiro e toque em Run. Tem que aparecer
"Success". Isso cria as tabelas `products` e `store_orders` e já
cadastra os **11 produtos reais do Renato**:

| Produto | Preço de EXEMPLO | Estoque |
|---|---|---|
| Guitarra e violão (por encomenda) | R$ 899,00 | 0 (encomenda) |
| Cordas para guitarra | R$ 34,90 | 20 |
| Cordas para violão de aço | R$ 29,90 | 20 |
| Cordas para violão de nylon | R$ 32,90 | 15 |
| Palhetas finas | R$ 3,90 | 50 |
| Palhetas médias | R$ 3,90 | 50 |
| Palhetas grossas | R$ 3,90 | 50 |
| Correias para guitarra | R$ 39,90 | 12 |
| Capotraste | R$ 44,90 | 10 |
| Afinador digital | R$ 49,90 | 10 |
| Enrolador de cordas | R$ 19,90 | 15 |

> **Os preços acima são de EXEMPLO e precisam ser trocados pelos
> preços reais antes de vender de verdade.** Troque no painel Loja
> do sistema (o preço ainda não dá para editar por lá — troque
> direto na tabela `products` no Table Editor do Supabase) ou
> edite os valores no arquivo `schema-loja.sql` antes de rodar.

As fotos dos produtos já estão no projeto, na pasta `images/`
(fotos que o Renato mandou):

- `images/loja-guitarras.jpg` — Guitarra e violão
- `images/loja-cordas.jpg` — cordas e enrolador de cordas
- `images/loja-palhetas-correias.jpg` — palhetas e correias
- `images/loja-capos-afinador.jpg` — capotraste e afinador digital

> "Guitarra e violão" é vendido **por encomenda** (estoque 0): o
> cliente paga e o Renato encomenda o instrumento depois. Por isso
> esse produto não tem controle de estoque — o site mostra
> "Sob encomenda" em vez de "Esgotado", e o estoque não baixa
> quando o pedido aprova.

## Passo 2 — Publicar a função da loja

O token do Mercado Pago **já está** no Supabase (é o mesmo dos
cursos) — não precisa colar nada de novo. Só falta publicar a função
nova. No computador, com o Supabase CLI:

```bash
supabase link --project-ref qpbrzruafinsktztwiax
supabase functions deploy create-store-pix-payment
```

Sem o CLI, dá para fazer no painel do Supabase: Edge Functions >
Create Function (cole o arquivo
`supabase/functions/create-store-pix-payment/index.ts`).

A função **USA verificação de JWT** (só comprador logado chama ela),
igual à dos cursos. Não marque `--no-verify-jwt` nela.

Os arquivos das funções estão em:

- `supabase/functions/create-store-pix-payment/index.ts` (nova)
- `supabase/functions/mercadopago-webhook/index.ts` (atualizada:
  agora também confirma pedidos da loja)
- `supabase/functions/create-pix-payment/index.ts` (cursos, sem
  mudança)

## Passo 3 — Atualizar o webhook (republicar)

Como o arquivo `mercadopago-webhook/index.ts` mudou, republique ele
também — senão o pedido da loja não é confirmado pelo aviso do
Mercado Pago (o site ainda confirma sozinho pela verificação de
10 em 10 segundos, mas o webhook é o reforço):

```bash
supabase functions deploy mercadopago-webhook --no-verify-jwt
```

Não precisa mudar nada no painel do Mercado Pago: a URL do webhook
e o evento **Order (Mercado Pago)** continuam os mesmos, e a chave
secreta (`MERCADO_PAGO_WEBHOOK_SECRET`) também.

## Passo 4 — Testar com um pagamento de mentira

1. No sistema Elevart, crie uma conta de aluno com o e-mail de
   teste do Mercado Pago (`test_user_<número>@testuser.com`) e entre
   na **Loja**.
2. Escolha um produto, informe nome, WhatsApp e entrega
   (retirada ou envio) e toque em **Comprar com PIX**. Tem que
   aparecer o QR Code e o código Copia e Cola, com o contador em
   30:00.
3. Pague o QR Code com a conta de teste do comprador. Em poucos
   segundos, tem que aparecer **"Pedido confirmado!"** na tela, sem
   ninguém tocar em nada — e o estoque do produto tem que baixar.
4. Na seção Loja, como admin, o pedido tem que aparecer como
   **Pago ✓** na lista de pedidos.

> **Status:** a loja ainda não foi testada (código criado, sem
> deploy). Faça o teste acima antes de vender de verdade.

## Como fica a venda, do começo ao fim

1. O cliente entra no sistema, abre a **Loja** e escolhe o produto.
2. Informa quantidade, nome, WhatsApp e entrega (retirada ou envio
   com endereço).
3. Toca em **Comprar com PIX**, escaneia o QR Code (ou copia o
   código) e paga no app do banco.
4. Em segundos, o Mercado Pago avisa o sistema (ou o sistema
   verifica sozinho) e o pedido é confirmado: o cliente vê
   "Pedido confirmado!" e o estoque baixa sozinho.
5. O Renato vê o pedido na lista (nome, produto, valor, WhatsApp e
   endereço) e combina a entrega com o cliente no WhatsApp.
6. O dinheiro cai na conta do Mercado Pago do Renato, já com a taxa
   de 0,99% descontada.

## Trocar os preços de exemplo pelos reais

- **Pelo Supabase (mais fácil):** abra o Table Editor, tabela
  `products`, e edite a coluna `price_cents` de cada produto
  (o valor é em centavos: R$ 29,90 = 2990). Troque também a
  descrição, que hoje começa com "[Exemplo — preço a confirmar]".
- **Pelo SQL:** edite os valores no `insert into public.products`
  do arquivo `supabase/schema-loja.sql` antes de rodar.
- **Produto novo:** entre como admin, abra a Loja no sistema e
  toque em **+ Novo produto**. Informe nome, preço, descrição,
  estoque e o link da foto (opcional). Para usar uma foto que já
  está no projeto, coloque `images/nome-da-foto.jpg`.

## Se algo der errado

- **"Loja ainda não ligada"** — as tabelas não foram criadas. Volte
  ao Passo 1.
- **"PIX automático ainda não configurado"** — o token não foi
  colocado como segredo, ou a função não foi publicada. Volte ao
  Passo 2 (o token é o mesmo dos cursos — confira se ele existe em
  Edge Functions > Secrets).
- **QR Code não aparece / erro ao gerar** — veja os logs da função
  no painel do Supabase (Edge Functions > create-store-pix-payment
  > Logs). Os erros mais comuns são os mesmos dos cursos: 401
  (token errado), 400 de validação, 409 de chave de idempotência
  repetida, 422 no process (capture_mode errado).
- **Pagou e o pedido não confirmou** — veja os logs da função
  (`mercadopago-webhook`) e confira na tabela `store_orders` (Table
  Editor) se o pedido está como `approved`. Se estiver aprovado e o
  estoque não baixou, confira o log do webhook — não cobre o cliente
  de novo.
- **"Estoque insuficiente"** — o produto acabou ou a quantidade
  pedida é maior que o estoque. Atualize o estoque na tabela
  `products` ou cadastre mais unidades.
- **"QR Code venceu"** — normal: o código vale 30 minutos. Toque em
  "Comprar com PIX" de novo para gerar outro.
