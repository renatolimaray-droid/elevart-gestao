// ============================================================================
// Escola Matemática Brutal — check-escola-payment (Supabase Edge Function)
// Confere se o Pix de R$ 149,00 foi pago e, se foi, cria a licença de
// acesso (código ESCOLA-XXXX-XXXX, válido por 30 dias) e devolve o código.
//
// É a função que a página de venda chama a cada 10 segundos (polling)
// depois de mostrar o QR Code — o webhook do Mercado Pago está com a
// validação de assinatura quebrada (401), então o polling é a via
// principal de confirmação, igual à loja.
//
// Idempotência: se a licença já existir para este pedido (payment_id),
// devolve o MESMO código — pagar uma vez nunca gera dois códigos.
// A unicidade do payment_id no banco protege até contra duas chamadas
// ao mesmo tempo.
//
// O código é gerado aqui: "ESCOLA-" + 8 caracteres (sem 0/O/1/I, para
// não confundir na hora de digitar), em dois grupos de 4.
//
// Deploy: supabase functions deploy check-escola-payment
// (USA verificação de JWT — não marque --no-verify-jwt.)
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const MP_ORDERS_API = "https://api.mercadopago.com/v1/orders";
const LICENSE_DAYS = 30; // Cada pagamento vale 30 dias de acesso.

// Alfabeto sem 0/O/1/I — o código é digitado à mão, não pode confundir.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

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

function makeCode(): string {
  const pick = () =>
    CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  const group = () => pick() + pick() + pick() + pick();
  return `ESCOLA-${group()}-${group()}`;
}

// Cria a licença (ou devolve a que já existe, se outra chamada chegou
// primeiro). Tenta até 5 códigos diferentes caso haja colisão.
async function createLicense(
  admin: ReturnType<typeof createClient>,
  order: Record<string, unknown>,
): Promise<{ code: string; expires_at: string } | null> {
  const expiresAt = new Date(
    Date.now() + LICENSE_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();

  const { data: existing } = await admin
    .from("escola_licenses")
    .select("code, expires_at")
    .eq("payment_id", String(order.id))
    .maybeSingle();
  if (existing) {
    return {
      code: existing.code as string,
      expires_at: existing.expires_at as string,
    };
  }

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = makeCode();
    const { data, error } = await admin
      .from("escola_licenses")
      .insert({
        code,
        buyer_name: order.buyer_name,
        buyer_whatsapp: order.buyer_whatsapp,
        buyer_email: order.buyer_email,
        status: "active",
        expires_at: expiresAt,
        payment_id: String(order.id),
      })
      .select("code, expires_at")
      .single();
    if (!error && data) {
      return {
        code: data.code as string,
        expires_at: data.expires_at as string,
      };
    }
    // Se outra chamada criou a licença ao mesmo tempo, devolve a dela.
    const { data: raced } = await admin
      .from("escola_licenses")
      .select("code, expires_at")
      .eq("payment_id", String(order.id))
      .maybeSingle();
    if (raced) {
      return {
        code: raced.code as string,
        expires_at: raced.expires_at as string,
      };
    }
  }
  return null;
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
      escolaOrderId?: string;
      paymentId?: string;
    };
    const orderId = (body.escolaOrderId ?? body.paymentId ?? "").trim();
    if (!orderId) return json({ error: "Informe o pedido." }, 400);

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: order, error: orderError } = await admin
      .from("escola_orders")
      .select("*")
      .eq("id", orderId)
      .maybeSingle();
    if (orderError || !order) {
      return json({ error: "Pedido não encontrado." }, 404);
    }

    // Já aprovado antes: devolve o código que já existe (idempotente).
    if (order.status === "approved") {
      const { data: lic } = await admin
        .from("escola_licenses")
        .select("code, expires_at")
        .eq("payment_id", String(order.id))
        .maybeSingle();
      if (lic) {
        return json({
          status: "approved",
          code: lic.code,
          expires_at: lic.expires_at,
        });
      }
      // Aprovado sem licença (não deveria acontecer): cria agora.
      const created = await createLicense(admin, order);
      if (created) {
        return json({
          status: "approved",
          code: created.code,
          expires_at: created.expires_at,
        });
      }
      return json({ error: "Não consegui criar o código de acesso." }, 500);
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
      const created = await createLicense(admin, order);
      if (!created) {
        return json(
          { error: "Pagamento aprovado, mas não consegui criar o código." },
          500,
        );
      }
      await admin.from("escola_orders").update({
        status: "approved",
        paid_at: new Date().toISOString(),
      }).eq("id", order.id);
      return json({
        status: "approved",
        code: created.code,
        expires_at: created.expires_at,
      });
    }

    if (["cancelled", "canceled", "expired"].includes(
      String(mpOrder.status ?? ""),
    )) {
      const st = mpOrder.status === "expired" ? "expired" : "cancelled";
      await admin.from("escola_orders").update({ status: st })
        .eq("id", order.id);
      return json({ status: st });
    }

    if (order.expires_at && new Date(order.expires_at) < new Date()) {
      await admin.from("escola_orders").update({ status: "expired" })
        .eq("id", order.id);
      return json({ status: "expired" });
    }

    return json({ status: "pending" });
  } catch (e) {
    console.error(e);
    return json({ error: "Erro interno ao conferir o pagamento." }, 500);
  }
});
