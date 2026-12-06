// ============================================================================
// Elevart Gestão — create-store-pix-payment (Supabase Edge Function, Deno)
// Cria um pagamento Pix no Mercado Pago para um produto da Loja e devolve
// o QR Code + o código Pix Copia e Cola para o comprador pagar.
//
// É a mesma estrutura da create-pix-payment (cursos), adaptada para a
// loja — o fluxo do Mercado Pago é EXATAMENTE o mesmo:
//
// IMPORTANTE — API usada: Orders API (POST /v1/orders), NÃO a Payments API
// (POST /v1/payments). O aplicativo "Elevart Gestão" foi criado como
// Checkout Transparente com "API de Orders", e a credencial de teste dele
// começa com APP_USR-. Esse tipo de credencial só funciona na Orders API:
// na Payments API ela devolve 401 "Unauthorized use of live credentials".
//
// Como funciona:
//   1. O site chama esta função já logado (o supabase-js manda o JWT do
//      comprador sozinho). A função confirma quem é o comprador pelo
//      token — nunca confia no e-mail ou no id que vier no corpo.
//   2. O preço vem do banco (tabela products), nunca do navegador.
//      Confere também se o produto está ativo e se tem estoque —
//      exceto quando o produto é vendido por encomenda
//      (made_to_order = true, como Guitarra e violão), que não tem
//      controle de estoque nem baixa de estoque na aprovação.
//   3. Se já existir um Pix pendente e ainda válido para esse comprador
//      e produto (mesma quantidade), devolve o mesmo QR Code.
//   4. Senão, cria uma ordem no Mercado Pago em modo MANUAL
//      (POST /v1/orders, sem transactions), adiciona a transação Pix
//      (POST /v1/orders/{id}/transactions, payment_method id "pix"
//      type "bank_transfer") e processa a ordem
//      (POST /v1/orders/{id}/process), que devolve o QR Code.
//      O Pix NÃO pode ir direto no create-order em modo automático:
//      a validação do create-order rejeita type "bank_transfer" e,
//      sem o type, reclama que ele é obrigatório — o type só é
//      aceito no endpoint de adicionar transação. A validade do QR
//      (30 min) é controlada pela nossa expires_at e pela
//      expiration_time "PT30M" da ordem.
//      Grava a linha em store_orders, guardando o id da ordem (ORD...)
//      em mercado_pago_order_id.
//   5. Quando chamada de novo (o site verifica o pagamento a cada 10
//      segundos), consulta a ordem no Mercado Pago; se status for
//      "processed" com status_detail "accredited", marca o pedido como
//      aprovado e baixa o estoque — isso cobre o caso de o webhook
//      atrasar ou falhar. NÃO libera acesso a curso nenhum.
//
// Segredos (nunca coloque no código nem no index.html):
//   MERCADO_PAGO_ACCESS_TOKEN — token de acesso do Mercado Pago.
//   SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY já vêm
//   prontos em toda Edge Function — não precisa configurar.
//
// Deploy: supabase functions deploy create-store-pix-payment
// (esta função USA verificação de JWT — só comprador logado chama ela.)
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const MP_ORDERS_API = "https://api.mercadopago.com/v1/orders";
// O QR Code vale 30 minutos. Depois disso o comprador gera outro.
const PIX_VALID_MINUTES = 30;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Baixa o estoque do produto (só quando o pedido aprova de verdade).
// Quem chama já conferiu que o pedido ainda estava pendente, para não
// baixar o estoque 2 vezes se o webhook e o polling aprovarem juntos.
async function decreaseStock(
  admin: ReturnType<typeof createClient>,
  productId: string,
  quantity: number,
) {
  const { data: product } = await admin
    .from("products")
    .select("stock")
    .eq("id", productId)
    .maybeSingle();
  if (!product) return;
  await admin.from("products").update({
    stock: Math.max(0, (product.stock ?? 0) - quantity),
  }).eq("id", productId);
}

// Monta o payer. Em produção, só o e-mail. Em TESTE, quando o comprador
// é o usuário de teste do Mercado Pago (e-mail @testuser.com), manda
// também first_name "APRO": no sandbox do Mercado Pago isso faz a
// ordem Pix ser aprovada sozinha, para testar a confirmação do pedido
// sem dinheiro real. Nunca mande "APRO" para um comprador de verdade.
function sandboxPayer(email: string | undefined) {
  if (email?.endsWith("@testuser.com")) {
    return { email, first_name: "APRO" };
  }
  return { email };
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
            "PIX automático ainda não configurado: falta o token do Mercado Pago. Veja supabase/COMO_LIGAR_LOJA.md.",
        },
        500,
      );
    }

    // --- Quem é o comprador? (pelo token JWT que o site mandou) ---
    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: { user }, error: userError } = await userClient.auth
      .getUser();
    if (userError || !user) {
      return json({ error: "Faça login para comprar na loja." }, 401);
    }

    const body = await req.json() as {
      productId?: string;
      quantity?: number;
      buyerName?: string;
      buyerWhatsapp?: string;
      deliveryType?: string;
      address?: string | null;
    };
    const productId = body.productId;
    const quantity = Math.floor(Number(body.quantity) || 1);
    const buyerName = (body.buyerName ?? "").trim();
    const buyerWhatsapp = (body.buyerWhatsapp ?? "").trim();
    const deliveryType = body.deliveryType === "envio" ? "envio" : "retirada";
    const address = (body.address ?? "").trim() || null;
    if (!productId) return json({ error: "Informe o produto." }, 400);
    if (quantity < 1 || quantity > 100) {
      return json({ error: "Quantidade inválida." }, 400);
    }
    if (!buyerName || !buyerWhatsapp) {
      return json({ error: "Informe seu nome e o WhatsApp." }, 400);
    }
    if (deliveryType === "envio" && !address) {
      return json({ error: "Informe o endereço para envio." }, 400);
    }

    // Cliente com chave de serviço: só a função usa; passa por cima do RLS.
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // --- O produto existe? O preço é o do banco, nunca o do navegador. ---
    const { data: product, error: productError } = await admin
      .from("products")
      .select("id, name, price_cents, stock, active, made_to_order")
      .eq("id", productId)
      .eq("active", true)
      .maybeSingle();
    if (productError || !product) {
      return json({ error: "Produto não encontrado." }, 404);
    }
    // Por encomenda (ex.: Guitarra e violão) não tem estoque: o
    // cliente paga e o Renato encomenda o instrumento depois.
    if (!product.made_to_order && (product.stock ?? 0) < quantity) {
      return json({ error: "Estoque insuficiente para essa quantidade." }, 400);
    }
    const amountCents = product.price_cents * quantity;

    // --- Já existe um Pix pendente para este comprador e produto? ---
    const { data: pending } = await admin
      .from("store_orders")
      .select("*")
      .eq("user_id", user.id)
      .eq("product_id", productId)
      .eq("quantity", quantity)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (pending?.mercado_pago_order_id) {
      // Consulta a ordem real no Mercado Pago (cobre atraso do webhook).
      const live = await fetch(
        `${MP_ORDERS_API}/${pending.mercado_pago_order_id}`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      if (live.ok) {
        const order = await live.json() as Record<string, unknown>;
        if (orderApproved(order)) {
          await admin.from("store_orders").update({
            status: "approved",
            paid_at: new Date().toISOString(),
          }).eq("id", pending.id);
          if (!product.made_to_order) {
            await decreaseStock(admin, productId, quantity);
          }
          return json({ status: "approved", store_order_id: pending.id });
        }
        if (["cancelled", "canceled", "expired"].includes(
          String(order.status ?? ""),
        )) {
          await admin.from("store_orders").update({
            status: order.status === "expired" ? "expired" : "cancelled",
          }).eq("id", pending.id);
        } else if (
          pending.expires_at && new Date(pending.expires_at) < new Date()
        ) {
          await admin.from("store_orders").update({
            status: "expired",
          }).eq("id", pending.id);
        } else {
          // Ainda pendente e dentro da validade: devolve o mesmo QR Code.
          return json({
            status: "pending",
            store_order_id: pending.id,
            mercado_pago_order_id: pending.mercado_pago_order_id,
            qr_code: pending.qr_code,
            qr_code_base64: pending.qr_code_base64,
            ticket_url: pending.ticket_url,
            expires_at: pending.expires_at,
            amount_cents: pending.amount_cents,
          });
        }
      } else {
        // Não consegui consultar o Mercado Pago agora: devolve o QR
        // que já existe, em vez de criar outro pedido pendente.
        return json({
          status: "pending",
          store_order_id: pending.id,
          mercado_pago_order_id: pending.mercado_pago_order_id,
          qr_code: pending.qr_code,
          qr_code_base64: pending.qr_code_base64,
          ticket_url: pending.ticket_url,
          expires_at: pending.expires_at,
          amount_cents: pending.amount_cents,
        });
      }
    }

    // --- Cria o pedido primeiro (o id vira a chave de idempotência ---
    // --- e a referência externa da ordem). ---
    const { data: row, error: rowError } = await admin
      .from("store_orders")
      .insert({
        user_id: user.id,
        product_id: productId,
        buyer_name: buyerName,
        buyer_whatsapp: buyerWhatsapp,
        delivery_type: deliveryType,
        address,
        quantity,
        amount_cents: amountCents,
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

    // Validade do QR Code: 30 minutos a partir de agora, controlada
    // pelo site pela nossa expires_at. (O expiration_time do pagamento
    // não vai: o create-order rejeita a string com "expected null";
    // a validade vai no expiration_time da ordem, no passo 1.)
    const expires = new Date(Date.now() + PIX_VALID_MINUTES * 60_000);
    const amount = (amountCents / 100).toFixed(2);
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
        description: `Elevart Loja - ${product.name} x${quantity}`,
        payer: sandboxPayer(user.email),
        processing_mode: "manual",
        // Pix é assíncrono (o comprador paga depois, fora da chamada):
        // capture_mode "automatic" exige resultado final imediato e
        // o process devolve 422; "automatic_async" aceita o estado
        // intermediário (QR gerado, aguardando pagamento).
        capture_mode: "automatic_async",
        // Validade da ordem: 30 minutos (padrão seria 1 dia). Sem
        // isso o Mercado Pago devolve date_of_expiration de 24h e o
        // contador do site mostra ~1439:58 em vez de 30:00.
        expiration_time: "PT30M",
        items: [{
          title: `${product.name} x${quantity}`,
          unit_price: (product.price_cents / 100).toFixed(2),
          quantity,
          description: `Elevart Loja - ${product.name}`,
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
      await admin.from("store_orders").update({
        status: "cancelled",
      }).eq("id", row.id);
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
      await admin.from("store_orders").update({
        status: "cancelled",
      }).eq("id", row.id);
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
      await admin.from("store_orders").update({
        status: "cancelled",
      }).eq("id", row.id);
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
    // expires_at é sempre a nossa validade de 30 min, nunca a do
    // Mercado Pago (que pode vir com 24h) — o contador do site usa ela.
    await admin.from("store_orders").update({
      mercado_pago_order_id: orderId,
      status: "pending",
      qr_code: (pm.qr_code as string | null) ?? null,
      qr_code_base64: (pm.qr_code_base64 as string | null) ?? null,
      ticket_url: (pm.ticket_url as string | null) ?? null,
      expires_at: expires.toISOString(),
    }).eq("id", row.id);

    return json({
      status: "pending",
      store_order_id: row.id,
      mercado_pago_order_id: orderId,
      qr_code: (pm.qr_code as string | null) ?? null,
      qr_code_base64: (pm.qr_code_base64 as string | null) ?? null,
      ticket_url: (pm.ticket_url as string | null) ?? null,
      expires_at: expires.toISOString(),
      amount_cents: amountCents,
    });
  } catch (e) {
    console.error(e);
    return json({ error: "Erro interno ao gerar o PIX. Tente de novo." }, 500);
  }
});
