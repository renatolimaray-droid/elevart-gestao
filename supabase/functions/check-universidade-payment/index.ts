// ============================================================================
// Universidade Digital — check-universidade-payment
// Confere o Pix de R$ 49,90 (polling 10s da página). Aprovado no
// Mercado Pago => marca o pedido e libera o acesso da conta em
// curso_acessos (upsert idempotente: pagar uma vez nunca duplica).
// Exige login e o pedido precisa ser do próprio usuário.
// Deploy COM verificação de JWT. Segredo: MERCADO_PAGO_ACCESS_TOKEN.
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
      universidadeOrderId?: string;
      paymentId?: string;
    };
    const orderId = (body.universidadeOrderId ?? body.paymentId ?? "").trim();
    if (!orderId) return json({ error: "Informe o pedido." }, 400);

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const authHeader = req.headers.get("Authorization") ?? "";
    const { data: userData, error: userError } = await admin.auth.getUser(
      authHeader.replace("Bearer ", ""),
    );
    if (userError || !userData?.user) {
      return json({ error: "Entre na sua conta." }, 401);
    }

    const { data: order, error: orderError } = await admin
      .from("universidade_orders")
      .select("*")
      .eq("id", orderId)
      .maybeSingle();
    if (orderError || !order || order.user_id !== userData.user.id) {
      return json({ error: "Pedido não encontrado." }, 404);
    }

    const liberarAcesso = async () => {
      await admin.from("curso_acessos").upsert({
        user_id: order.user_id,
        curso: "universidade",
        order_id: order.id,
        pago_em: new Date().toISOString(),
      }, { onConflict: "user_id,curso" });
    };

    // Já aprovado antes: devolve aprovado de novo (idempotente).
    if (order.status === "approved") {
      await liberarAcesso();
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
      await admin.from("universidade_orders").update({
        status: "approved",
        paid_at: new Date().toISOString(),
      }).eq("id", order.id);
      await liberarAcesso();
      return json({ status: "approved" });
    }

    if (["cancelled", "canceled", "expired"].includes(
      String(mpOrder.status ?? ""),
    )) {
      const st = mpOrder.status === "expired" ? "expired" : "cancelled";
      await admin.from("universidade_orders").update({ status: st })
        .eq("id", order.id);
      return json({ status: st });
    }

    if (order.expires_at && new Date(order.expires_at) < new Date()) {
      await admin.from("universidade_orders").update({ status: "expired" })
        .eq("id", order.id);
      return json({ status: "expired" });
    }

    return json({ status: "pending" });
  } catch (e) {
    console.error(e);
    return json({ error: "Erro interno ao conferir o pagamento." }, 500);
  }
});
