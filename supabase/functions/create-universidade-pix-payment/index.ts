// ============================================================================
// Universidade Digital — create-universidade-pix-payment
// Pix de R$ 49,90 (preço aprovado por Renato em 2026-12-14), pagamento
// único pelo acesso às videoaulas de Banco de Dados (Módulos 1 e 2,
// 25 aulas). Mesmo fluxo das apostilas (Mercado Pago Orders API,
// polling de confirmação), com duas diferenças:
//   - exige usuário LOGADO: o acesso fica vinculado à conta
//     (curso_acessos), não a um código solto;
//   - preço fixo no servidor (4990 centavos), nunca do navegador.
// Deploy COM verificação de JWT. Segredo: MERCADO_PAGO_ACCESS_TOKEN.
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
      buyerName?: string;
      buyerWhatsapp?: string;
      buyerEmail?: string;
    };
    const buyerName = (body.buyerName ?? "").trim();
    const buyerWhatsapp = (body.buyerWhatsapp ?? "").trim();
    const buyerEmail = (body.buyerEmail ?? "").trim().toLowerCase();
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

    // --- Usuário logado de verdade? O acesso é da conta. ---
    const authHeader = req.headers.get("Authorization") ?? "";
    const { data: userData, error: userError } = await admin.auth.getUser(
      authHeader.replace("Bearer ", ""),
    );
    if (userError || !userData?.user) {
      return json({ error: "Entre na sua conta para comprar." }, 401);
    }
    const userId = userData.user.id;

    // Já comprou? Não cobra de novo.
    const { data: acesso } = await admin
      .from("curso_acessos")
      .select("curso")
      .eq("user_id", userId)
      .eq("curso", "universidade")
      .maybeSingle();
    if (acesso) return json({ status: "approved" });

    const priceCents = 4990; // R$ 49,90 — aprovado por Renato 2026-12-14.

    // --- Já existe um Pix pendente para este comprador e apostila? ---
    const { data: pending } = await admin
      .from("universidade_orders")
      .select("*")
      .eq("user_id", userId)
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
          // Já foi pago — a página vai chamar check-universidade-payment,
          // que marca o pedido como aprovado e libera o download.
          return json({
            status: "approved",
            universidade_order_id: pending.id,
          });
        }
        if (["cancelled", "canceled", "expired"].includes(
          String(order.status ?? ""),
        )) {
          await admin.from("universidade_orders").update({
            status: order.status === "expired" ? "expired" : "cancelled",
          }).eq("id", pending.id);
        } else if (
          pending.expires_at && new Date(pending.expires_at) < new Date()
        ) {
          await admin.from("universidade_orders").update({ status: "expired" })
            .eq("id", pending.id);
        } else {
          // Ainda pendente e dentro da validade: devolve o mesmo QR Code.
          return json({
            status: "pending",
            universidade_order_id: pending.id,
            mercado_pago_order_id: pending.mercado_pago_order_id,
            qr_code: pending.qr_code,
            qr_code_base64: pending.qr_code_base64,
            ticket_url: pending.ticket_url,
            expires_at: pending.expires_at,
            amount_cents: pending.amount_cents,
            curso: "universidade",
          });
        }
      } else {
        // Não consegui consultar o Mercado Pago agora: devolve o QR
        // que já existe, em vez de criar outro pedido pendente.
        return json({
          status: "pending",
          universidade_order_id: pending.id,
          mercado_pago_order_id: pending.mercado_pago_order_id,
          qr_code: pending.qr_code,
          qr_code_base64: pending.qr_code_base64,
          ticket_url: pending.ticket_url,
          expires_at: pending.expires_at,
          amount_cents: pending.amount_cents,
          curso: "universidade",
        });
      }
    }

    // --- Cria o pedido primeiro (o id vira a chave de idempotência ---
    // --- e a referência externa da ordem). ---
    const { data: row, error: rowError } = await admin
      .from("universidade_orders")
      .insert({
        user_id: userId,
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
        description: "Universidade Digital — Banco de Dados (Módulos 1 e 2)",
        payer: sandboxPayer(buyerEmail),
        processing_mode: "manual",
        capture_mode: "automatic_async",
        expiration_time: "PT30M",
        items: [{
          title: "Universidade Digital — Banco de Dados (Módulos 1 e 2)",
          unit_price: amount,
          quantity: 1,
          description: "Universidade Digital — Banco de Dados (Módulos 1 e 2)",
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
      await admin.from("universidade_orders").update({ status: "cancelled" })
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
      await admin.from("universidade_orders").update({ status: "cancelled" })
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
      await admin.from("universidade_orders").update({ status: "cancelled" })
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
    await admin.from("universidade_orders").update({
      mercado_pago_order_id: orderId,
      status: "pending",
      qr_code: (pm.qr_code as string | null) ?? null,
      qr_code_base64: (pm.qr_code_base64 as string | null) ?? null,
      ticket_url: (pm.ticket_url as string | null) ?? null,
      expires_at: expires.toISOString(),
    }).eq("id", row.id);

    return json({
      status: "pending",
      universidade_order_id: row.id,
      mercado_pago_order_id: orderId,
      qr_code: (pm.qr_code as string | null) ?? null,
      qr_code_base64: (pm.qr_code_base64 as string | null) ?? null,
      ticket_url: (pm.ticket_url as string | null) ?? null,
      expires_at: expires.toISOString(),
      amount_cents: priceCents,
      curso: "universidade",
    });
  } catch (e) {
    console.error(e);
    return json({ error: "Erro interno ao gerar o PIX. Tente de novo." }, 500);
  }
});
