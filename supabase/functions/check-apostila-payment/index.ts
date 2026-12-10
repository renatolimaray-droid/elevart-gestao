// ============================================================================
// Método Elevart — check-apostila-payment (Supabase Edge Function)
// Confere se o Pix de R$ 29,90 de uma apostila foi pago e, se foi,
// marca o pedido como aprovado. A página de venda chama esta função
// a cada 10 segundos (polling) depois de mostrar o QR Code.
//
// É a mesma estrutura da check-escola-payment, sem o código de
// licença: aqui o que é liberado é o download (a página, ao receber
// "approved", chama get-apostila-download, que gera a URL assinada).
// O webhook do Mercado Pago está com a validação de assinatura
// quebrada (401), então o polling é a via principal de confirmação,
// igual à Escola e à loja.
//
// Idempotência: se o pedido já estiver aprovado, devolve
// { status: "approved" } de novo — pagar uma vez nunca duplica nada.
//
// Deploy: supabase functions deploy check-apostila-payment
// (USA verificação de JWT — não marque --no-verify-jwt.)
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const MP_ORDERS_API = "https://api.mercadopago.com/v1/orders";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function orderApproved(order: Record<string, unknown>): boolean {
  return order.status === "processed" &&
    order.status_detail === "accredited";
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
      apostilaOrderId?: string;
      paymentId?: string;
    };
    const orderId = (body.apostilaOrderId ?? body.paymentId ?? "").trim();
    if (!orderId) return json({ error: "Informe o pedido." }, 400);

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: order, error: orderError } = await admin
      .from("apostila_orders")
      .select("*")
      .eq("id", orderId)
      .maybeSingle();
    if (orderError || !order) {
      return json({ error: "Pedido não encontrado." }, 404);
    }

    // Já aprovado antes: devolve aprovado de novo (idempotente).
    if (order.status === "approved") {
      return json({ status: "approved" });
    }
    if (order.status === "cancelled" || order.status === "expired") {
      return json({ status: order.status });
    }
    if (!order.mercado_pago_order_id) {
      return json({ status: "pending" });
    }

    // Consulta a ordem real no Mercado Pago.
    const live = await fetch(
      `${MP_ORDERS_API}/${order.mercado_pago_order_id}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!live.ok) {
      // Não consegui consultar agora: continua pendente, a página tenta
      // de novo em 10 segundos.
      return json({ status: "pending" });
    }
    const mpOrder = await live.json() as Record<string, unknown>;

    if (orderApproved(mpOrder)) {
      await admin.from("apostila_orders").update({
        status: "approved",
        paid_at: new Date().toISOString(),
      }).eq("id", order.id);
      return json({ status: "approved" });
    }

    if (["cancelled", "canceled", "expired"].includes(
      String(mpOrder.status ?? ""),
    )) {
      const st = mpOrder.status === "expired" ? "expired" : "cancelled";
      await admin.from("apostila_orders").update({ status: st })
        .eq("id", order.id);
      return json({ status: st });
    }

    if (order.expires_at && new Date(order.expires_at) < new Date()) {
      await admin.from("apostila_orders").update({ status: "expired" })
        .eq("id", order.id);
      return json({ status: "expired" });
    }

    return json({ status: "pending" });
  } catch (e) {
    console.error(e);
    return json({ error: "Erro interno ao conferir o pagamento." }, 500);
  }
});
