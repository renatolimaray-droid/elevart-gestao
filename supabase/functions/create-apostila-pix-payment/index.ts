// ============================================================================
// Método Elevart — create-apostila-pix-payment (Supabase Edge Function)
// Cria um pagamento Pix de R$ 29,90 no Mercado Pago para comprar UMA
// apostila do Método Elevart e devolve o QR Code + o código Pix Copia
// e Cola para o comprador pagar.
//
// É o mesmo fluxo da Escola (create-escola-pix-payment), adaptado:
//   - O preço vem do banco (tabela apostila_products), nunca do
//     navegador. Cada arquivo é um produto separado, R$ 29,90 cada.
//   - O comprador NÃO precisa ter login nem matrícula no curso: a
//     página de venda é pública. A função USA verificação de JWT (o
//     navegador manda a chave anon, que é um JWT válido do projeto),
//     mas não exige usuário logado.
//   - Se já existir um Pix pendente e ainda válido para esse comprador
//     e essa apostila (mesmo WhatsApp + e-mail + slug), devolve o
//     mesmo QR Code.
//   - Mercado Pago Orders API, 3 passos (igual à Escola e à loja):
//       1. POST /v1/orders (manual, sem transactions)
//       2. POST /v1/orders/{id}/transactions (Pix bank_transfer)
//       3. POST /v1/orders/{id}/process (gera o QR Code)
//     Cada passo com a sua própria chave de idempotência.
//   - A confirmação do pagamento é feita por check-apostila-payment
//     (polling da página de venda, 10 em 10 s) — esta função só gera
//     o Pix. O webhook do Mercado Pago continua quebrado (401) e NÃO
//     foi mexido. Depois de aprovado, o download sai por
//     get-apostila-download (URL assinada, 1 hora).
//
// Segredos (nunca coloque no código nem no site):
//   MERCADO_PAGO_ACCESS_TOKEN — token de acesso do Mercado Pago
//   (o mesmo dos cursos, da loja e da Escola).
//   SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY já vêm
//   prontos em toda Edge Function.
//
// Deploy: supabase functions deploy create-apostila-pix-payment
// (USA verificação de JWT — não marque --no-verify-jwt.)
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const MP_ORDERS_API = "https://api.mercadopago.com/v1/orders";
const PIX_VALID_MINUTES = 30; // O QR Code vale 30 minutos.

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Uma ordem Pix está aprovada quando status=processed e accredited.
function orderApproved(order: Record<string, unknown>): boolean {
  return order.status === "processed" &&
    order.status_detail === "accredited";
}

function orderPayment(
  order: Record<string, unknown>,
): Record<string, unknown> {
  const payments = (order.transactions as
    | { payments?: Record<string, unknown>[] }
    | undefined)?.payments ?? [];
  return payments[0] ?? {};
}

// Em TESTE, quando o comprador é usuário de teste do Mercado Pago
// (e-mail @testuser.com), manda também first_name "APRO": no sandbox
// isso faz a ordem Pix ser aprovada sozinha. Nunca mande "APRO" para
// um comprador de verdade.
function sandboxPayer(email: string) {
  if (email.endsWith("@testuser.com")) {
    return { email, first_name: "APRO" };
  }
  return { email };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  try {
    const accessToken = Deno.env.get("MERCADO_PAGO_ACCESS_TOKEN");
    if (!accessToken) {
      return json(
        {
          error:
            "PIX automático ainda não configurado: falta o token do Mercado Pago.",
        },
        500,
      );
    }

    const body = await req.json() as {
      apostilaSlug?: string;
      buyerName?: string;
      buyerWhatsapp?: string;
      buyerEmail?: string;
    };
    const apostilaSlug = (body.apostilaSlug ?? "").trim();
    const buyerName = (body.buyerName ?? "").trim();
    const buyerWhatsapp = (body.buyerWhatsapp ?? "").trim();
    const buyerEmail = (body.buyerEmail ?? "").trim().toLowerCase();
    if (!apostilaSlug) {
      return json({ error: "Escolha uma apostila." }, 400);
    }
    if (!buyerName || !buyerWhatsapp || !buyerEmail) {
      return json(
        { error: "Informe seu nome, o WhatsApp e o e-mail." },
        400,
      );
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail)) {
      return json({ error: "Informe um e-mail válido." }, 400);
    }

    // Cliente com chave de serviço: só a função usa; passa por cima do RLS.
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // --- A apostila existe? O preço é o do banco, nunca o do navegador. ---
    const { data: product, error: productError } = await admin
      .from("apostila_products")
      .select("slug, title, price_cents")
      .eq("slug", apostilaSlug)
      .eq("active", true)
      .maybeSingle();
    if (productError || !product) {
      if ((productError as { code?: string })?.code === "42P01") {
        return json(
          {
            error:
              "O catálogo de apostilas ainda não foi criado no banco (rode o arquivo supabase/schema-apostilas.sql no SQL Editor).",
          },
          500,
        );
      }
      return json({ error: "Apostila não encontrada." }, 404);
    }
    const priceCents = product.price_cents as number;

    // --- Já existe um Pix pendente para este comprador e apostila? ---
    const { data: pending } = await admin
      .from("apostila_orders")
      .select("*")
      .eq("buyer_whatsapp", buyerWhatsapp)
      .eq("buyer_email", buyerEmail)
      .eq("apostila_slug", apostilaSlug)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (pending?.mercado_pago_order_id) {
      const live = await fetch(
        `${MP_ORDERS_API}/${pending.mercado_pago_order_id}`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      if (live.ok) {
        const order = await live.json() as Record<string, unknown>;
        if (orderApproved(order)) {
          // Já foi pago — a página vai chamar check-apostila-payment,
          // que marca o pedido como aprovado e libera o download.
          return json({
            status: "approved",
            apostila_order_id: pending.id,
          });
        }
        if (["cancelled", "canceled", "expired"].includes(
          String(order.status ?? ""),
        )) {
          await admin.from("apostila_orders").update({
            status: order.status === "expired" ? "expired" : "cancelled",
          }).eq("id", pending.id);
        } else if (
          pending.expires_at && new Date(pending.expires_at) < new Date()
        ) {
          await admin.from("apostila_orders").update({ status: "expired" })
            .eq("id", pending.id);
        } else {
          // Ainda pendente e dentro da validade: devolve o mesmo QR Code.
          return json({
            status: "pending",
            apostila_order_id: pending.id,
            mercado_pago_order_id: pending.mercado_pago_order_id,
            qr_code: pending.qr_code,
            qr_code_base64: pending.qr_code_base64,
            ticket_url: pending.ticket_url,
            expires_at: pending.expires_at,
            amount_cents: pending.amount_cents,
            apostila: { slug: product.slug, title: product.title },
          });
        }
      } else {
        // Não consegui consultar o Mercado Pago agora: devolve o QR
        // que já existe, em vez de criar outro pedido pendente.
        return json({
          status: "pending",
          apostila_order_id: pending.id,
          mercado_pago_order_id: pending.mercado_pago_order_id,
          qr_code: pending.qr_code,
          qr_code_base64: pending.qr_code_base64,
          ticket_url: pending.ticket_url,
          expires_at: pending.expires_at,
          amount_cents: pending.amount_cents,
          apostila: { slug: product.slug, title: product.title },
        });
      }
    }

    // --- Cria o pedido primeiro (o id vira a chave de idempotência ---
    // --- e a referência externa da ordem). ---
    const { data: row, error: rowError } = await admin
      .from("apostila_orders")
      .insert({
        apostila_slug: apostilaSlug,
        buyer_name: buyerName,
        buyer_whatsapp: buyerWhatsapp,
        buyer_email: buyerEmail,
        amount_cents: priceCents,
        status: "pending",
      })
      .select("id")
      .single();
    if (rowError || !row) {
      return json(
        { error: "Não consegui criar o pedido: " + (rowError?.message ?? "") },
        500,
      );
    }

    const expires = new Date(Date.now() + PIX_VALID_MINUTES * 60_000);
    const amount = (priceCents / 100).toFixed(2);
    // Cada chamada ao Mercado Pago precisa da sua própria chave de
    // idempotência: reutilizar a mesma chave nas 3 chamadas dá 409
    // "idempotency_key_already_used" no passo 2.
    const mpHeaders = (suffix: string) => ({
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "X-Idempotency-Key": `${row.id}${suffix}`,
    });

    // Passo 1: cria a ordem em modo MANUAL, sem transactions.
    const orderRes = await fetch(MP_ORDERS_API, {
      method: "POST",
      headers: mpHeaders(""),
      body: JSON.stringify({
        type: "online",
        external_reference: row.id,
        total_amount: amount,
        description: `Método Elevart — ${product.title}`,
        payer: sandboxPayer(buyerEmail),
        processing_mode: "manual",
        capture_mode: "automatic_async",
        expiration_time: "PT30M",
        items: [{
          title: `Método Elevart — ${product.title}`,
          unit_price: amount,
          quantity: 1,
          description: `Método Elevart — ${product.title}`,
        }],
      }),
    });
    const order = await orderRes.json() as Record<string, unknown>;
    if (!orderRes.ok || !order.id) {
      console.error(
        "mercadopago create order failed",
        orderRes.status,
        JSON.stringify(order).slice(0, 500),
      );
      await admin.from("apostila_orders").update({ status: "cancelled" })
        .eq("id", row.id);
      return json(
        {
          error: "O Mercado Pago recusou o pagamento: " +
            (order.message ?? order.error ?? "erro desconhecido"),
        },
        502,
      );
    }
    const orderId = String(order.id);

    // Passo 2: adiciona a transação Pix à ordem.
    const txRes = await fetch(`${MP_ORDERS_API}/${orderId}/transactions`, {
      method: "POST",
      headers: mpHeaders("-tx"),
      body: JSON.stringify({
        payments: [{
          amount,
          payment_method: { id: "pix", type: "bank_transfer" },
        }],
      }),
    });
    const tx = await txRes.json() as Record<string, unknown>;
    if (!txRes.ok) {
      console.error(
        "mercadopago add transaction failed",
        txRes.status,
        JSON.stringify(tx).slice(0, 500),
      );
      await admin.from("apostila_orders").update({ status: "cancelled" })
        .eq("id", row.id);
      return json(
        {
          error: "O Mercado Pago recusou o pagamento: " +
            (tx.message ?? tx.error ?? "erro desconhecido"),
        },
        502,
      );
    }

    // Passo 3: processa a ordem — é aqui que o QR Code Pix é gerado.
    const procRes = await fetch(`${MP_ORDERS_API}/${orderId}/process`, {
      method: "POST",
      headers: mpHeaders("-process"),
    });
    const processed = await procRes.json() as Record<string, unknown>;
    if (!procRes.ok || !processed.id) {
      console.error(
        "mercadopago process order failed",
        procRes.status,
        JSON.stringify(processed).slice(0, 500),
      );
      await admin.from("apostila_orders").update({ status: "cancelled" })
        .eq("id", row.id);
      return json(
        {
          error: "O Mercado Pago recusou o pagamento: " +
            (processed.message ?? processed.error ?? "erro desconhecido"),
        },
        502,
      );
    }

    const payment = orderPayment(processed);
    const pm = (payment.payment_method ?? {}) as Record<string, unknown>;
    await admin.from("apostila_orders").update({
      mercado_pago_order_id: orderId,
      status: "pending",
      qr_code: (pm.qr_code as string | null) ?? null,
      qr_code_base64: (pm.qr_code_base64 as string | null) ?? null,
      ticket_url: (pm.ticket_url as string | null) ?? null,
      expires_at: expires.toISOString(),
    }).eq("id", row.id);

    return json({
      status: "pending",
      apostila_order_id: row.id,
      mercado_pago_order_id: orderId,
      qr_code: (pm.qr_code as string | null) ?? null,
      qr_code_base64: (pm.qr_code_base64 as string | null) ?? null,
      ticket_url: (pm.ticket_url as string | null) ?? null,
      expires_at: expires.toISOString(),
      amount_cents: priceCents,
      apostila: { slug: product.slug, title: product.title },
    });
  } catch (e) {
    console.error(e);
    return json({ error: "Erro interno ao gerar o PIX. Tente de novo." }, 500);
  }
});
