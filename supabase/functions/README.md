# Edge Functions — PIX automático (Mercado Pago)

Duas funções, no projeto Supabase `qpbrzruafinsktztwiax`:

| Função | Para quê | JWT |
| --- | --- | --- |
| `create-pix-payment` | Cria o pagamento Pix no Mercado Pago, grava em `pix_payments` e devolve QR Code + Copia e Cola. Quando chamada de novo, consulta o status real e libera o curso se aprovado. | Sim (só aluno logado) |
| `mercadopago-webhook` | Recebe o aviso do Mercado Pago, confirma o status e libera o curso (`course_access.paid = true`). | Não (o Mercado Pago chama sem login) |

URLs depois do deploy:

- `https://qpbrzruafinsktztwiax.supabase.co/functions/v1/create-pix-payment`
- `https://qpbrzruafinsktztwiax.supabase.co/functions/v1/mercadopago-webhook`

## Segredos (nunca vão para o GitHub nem para o `index.html`)

```bash
# 1. Rode o schema-pix.sql no SQL Editor antes (cria a tabela pix_payments).
# 2. No computador com o Supabase CLI instalado e logado:
supabase link --project-ref qpbrzruafinsktztwiax

# Token do Mercado Pago — comece com o de TESTE, troque pelo de produção depois:
supabase secrets set MERCADO_PAGO_ACCESS_TOKEN=TEST-xxxxxxxx

# Chave secreta do webhook (Suas integrações > Webhooks no painel do Mercado Pago):
supabase secrets set MERCADO_PAGO_WEBHOOK_SECRET=xxxxxxxx

# 3. Deploy das funções:
supabase functions deploy create-pix-payment
supabase functions deploy mercadopago-webhook --no-verify-jwt
```

Sem o CLI, dá para fazer tudo no painel do Supabase: Edge Functions >
Create Function (cole o `index.ts`), e Edge Functions > Secrets para os
dois segredos. `SUPABASE_URL`, `SUPABASE_ANON_KEY` e
`SUPABASE_SERVICE_ROLE_KEY` já existem em toda função — não configure.

## Ver os erros

```bash
supabase functions logs create-pix-payment
supabase functions logs mercadopago-webhook
```

## Como o dinheiro chega

Taxa do Pix online no Mercado Pago: **0,99% por venda**, dinheiro na
hora. Numa venda de R$ 97, a taxa é R$ 0,96 e o Renato recebe R$ 96,04.
A taxa pode variar por conta — a que vale é a que aparece em
"Seu negócio > Custos" no painel do Mercado Pago.

O QR Code gerado vale **30 minutos**. Se vencer sem pagamento, o aluno
toca em "Comprar com PIX" de novo e gera outro — o anterior é marcado
como expirado.
