# Apostilas do Método Elevart — como ligar a venda (R$ 29,90 cada)

As 4 apostilas são vendidas no próprio sistema, **fora da matrícula
dos cursos**: o aluno abre a página `apostilas.html`, escolhe a
apostila, paga o Pix e baixa o PDF na hora, sem login e sem
matrícula. Cada arquivo é um produto separado, **R$ 29,90 cada**.

> **Atenção:** a venda usa o **mesmo token do Mercado Pago** dos
> cursos, da loja e da Escola (`MERCADO_PAGO_ACCESS_TOKEN`). Não
> precisa criar outro aplicativo nem outra conta. A taxa é a mesma:
> **0,99% por venda**.

## O que é cada coisa (em palavras simples)

- **apostila_products:** a tabela do catálogo (título, preço,
  páginas, tamanho e o caminho do PDF no Storage). O preço vem
  daqui — nunca do navegador.
- **apostila_orders:** a tabela dos pedidos (quem comprou, qual
  apostila, valor, QR Code e se já pagou).
- **create-apostila-pix-payment:** a função que gera o QR Code do
  Pix para a apostila escolhida. É uma cópia da
  `create-escola-pix-payment`, adaptada para as apostilas.
- **check-apostila-payment:** a função que a página chama a cada
  10 segundos para conferir se o Pix foi pago e marcar o pedido
  como aprovado.
- **get-apostila-download:** a função que gera o link de download
  (URL assinada, válida 1 hora), **só para pedidos pagos**. O PDF
  fica no bucket privado `apostilas` — ninguém baixa sem pagar.
- **apostilas.html:** a página pública de venda (catálogo, Pix e
  download). O link dela já está no hub `apps.html` e na seção
  Loja do `index.html`.

## Passo 1 — Rodar as tabelas no Supabase

No Supabase, em SQL Editor > New query, cole o arquivo
`supabase/schema-apostilas.sql` inteiro e toque em Run. Tem que
aparecer "Success". Isso cria as tabelas `apostila_products` e
`apostila_orders` e já cadastra as **4 apostilas**:

| Apostila | Preço | Páginas | Tamanho |
|---|---|---|---|
| Método de Teclado — Modos Gregos e Escalas | R$ 29,90 | 85 | 0,7 MB |
| Curso Avançado de Guitarra | R$ 29,90 | 101 | 58,6 MB |
| Dicionário de Escalas (todo rosa) | R$ 29,90 | 35 | 1,5 MB |
| Campo Harmônico com Acordes | R$ 29,90 | 3 | 0,4 MB |

> Para trocar o preço depois, edite direto a tabela
> `apostila_products` no Table Editor do Supabase — a função lê o
> preço de lá.

## Passo 2 — Criar o bucket privado e subir os 4 PDFs

Os PDFs **não** vão para o GitHub (o repositório é público —
qualquer um baixaria de graça). Vão para o Supabase Storage:

1. No Supabase, em Storage > New bucket, crie o bucket
   **`apostilas`** e deixe ele **privado** (não marque "Public
   bucket"). Não precisa criar nenhuma política: só as funções
   (chave de serviço) leem dele.
2. Suba os 4 arquivos abaixo **com exatamente estes nomes** (o
   caminho tem que ser igual ao que está na tabela):

| Arquivo local (em `~/workspace/your_files/metodo-elevart/`) | Nome no bucket |
|---|---|
| `metodo-teclado-modos-gregos-escalas.pdf` | `teclado-modos-gregos-escalas.pdf` |
| `curso-avancado-guitarra-capa-elevart.pdf` | `curso-avancado-guitarra.pdf` |
| `dicionario-de-escalas-rosa-leve.pdf` | `dicionario-de-escalas-rosa.pdf` |
| `campo-harmonico-com-acordes.pdf` | `campo-harmonico-acordes.pdf` |

> O PDF do Curso Avançado de Guitarra tem **58,6 MB**. Se o
> upload pelo painel do Storage falhar por causa do tamanho, suba
> pela API (no computador, com a chave `service_role` — nunca
> cole essa chave no site nem no chat):
>
> ```bash
> curl -X POST "https://qpbrzruafinsktztwiax.supabase.co/storage/v1/object/apostilas/curso-avancado-guitarra.pdf" \
>   -H "Authorization: Bearer COLE_AQUI_A_SERVICE_ROLE_KEY" \
>   -H "Content-Type: application/pdf" \
>   -H "x-upsert: true" \
>   --data-binary @curso-avancado-guitarra-capa-elevart.pdf
> ```
>
> Troque o nome do arquivo e o caminho do bucket para cada uma
> das outras 3 apostilas.

## Passo 3 — Deploy das 3 funções

No computador com o Supabase CLI instalado e logado (ou no painel:
Edge Functions > Create Function, cole o `index.ts`):

```bash
supabase link --project-ref qpbrzruafinsktztwiax
supabase functions deploy create-apostila-pix-payment
supabase functions deploy check-apostila-payment
supabase functions deploy get-apostila-download
```

As 3 usam verificação de JWT — **não** marque `--no-verify-jwt`.
Não precisa de segredo novo: o token do Mercado Pago já está
configurado (`MERCADO_PAGO_ACCESS_TOKEN`, hoje em produção).

## Passo 4 — Testar antes de divulgar

1. Abra a página de venda (depois do push):
   `https://renatolimaray-droid.github.io/elevart-gestao/apostilas.html`
2. As 4 apostilas têm que aparecer com preço R$ 29,90.
3. Compre a mais barata de baixar (Dicionário de Escalas, 1,5 MB)
   com um e-mail de teste do Mercado Pago (`@testuser.com`): no
   sandbox, o Pix é aprovado sozinho e o botão de download tem
   que aparecer — baixe o PDF e confira se abre.
4. Confira o pedido na tabela `apostila_orders` (Table Editor):
   tem que estar com status `approved` e `paid_at` preenchido.
5. Teste o "Baixar de novo": feche e abra a página no mesmo
   celular — o botão aparece na apostila comprada.

> **Não pague com dinheiro de verdade para testar.** O teste
> acima usa o sandbox do Mercado Pago e não move dinheiro.

## Depois de aprovado: como acompanhar as vendas

- Pedidos: tabela `apostila_orders` no Table Editor (filtre por
  `status = approved` para ver as vendas pagas).
- Se um aluno perder o link de download: o pedido continua
  aprovado para sempre — ele volta na página `apostilas.html` no
  mesmo celular e baixa de novo. Se trocou de celular, o Renato
  confere o pedido na tabela (pelo WhatsApp/e-mail) e pode gerar
  o link pelo painel do Storage (botão de download do arquivo,
  ou uma URL assinada temporária).
- O aluno baixa o PDF e guarda no celular — o link da página
  vale 1 hora, mas o arquivo baixado é dele para sempre.
