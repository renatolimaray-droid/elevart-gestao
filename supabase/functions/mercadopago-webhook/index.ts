// ============================================================================
// Elevart Gestão — mercadopago-webhook (Supabase Edge Function, Deno)
// Recebe o aviso do Mercado Pago quando um pagamento Pix muda de status
// e libera o curso automaticamente quando o pagamento é aprovado.
// Também confirma os pedidos da Loja (store_orders): quando a ordem é
// de um produto, marca o pedido como aprovado e baixa o estoque.
//
// API usada: Orders API. O aviso é do tipo "order" e traz o id da ordem
// (ORD...). A função CONFIRMA o status consultando a ordem direto
// (GET /v1/orders/{id}) — nunca confia no corpo da notificação.
// Se status == "processed" e status_detail == "accredited", marca o
// pix_payments como aprovado e grava course_access com paid = true,
// ou marca o store_orders como aprovado e baixa o estoque do produto.
//
// Compatibilidade: avisos antigos da Payments API (type "payment",
// data.id numérico) continuam tratados pelo caminho antigo
// (GET /v1/payments/{id}), caso algum chegue.
//
// Segurança:
//   - A assinatura do aviso é validada com a chave secreta do webhook
//     (MERCADO_PAGO_WEBHOOK_SECRET), gerada na configuração de Webhooks
//     do aplicativo no painel do Mercado Pago (evento "Order").
//     Sem a chave configurada, a validação é pulada e um aviso fica no
//     log — configure a chave antes de vender de verdade.
//     Para avisos de ordem, o id usado na assinatura é o data.id da URL
//     (em minúsculas), como diz a documentação do Mercado Pago.
//   - O Access Token do Mercado Pago fica como segredo da função
//     (MERCADO_PAGO_ACCESS_TOKEN), nunca no site nem no código.
//
// Deploy: supabase functions deploy mercadopago-webhook --no-verify-jwt
// (--no-verify-jwt porque o Mercado Pago chama sem o login do Supabase.)
// URL pública da função:
//   https://qpbrzruafinsktztwiax.supabase.co/functions/v1/mercadopago-webhook
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";

const MP_ORDERS_API = "https://api.mercadopago.com/v1/orders";
const MP_PAYMENTS_API = "https://api.mercadopago.com/v1/payments";

// Valida a assinatura do webhook do Mercado Pago.
// Cabeçalhos: x-signature: "ts=<tempo>,v1=<hash>" e x-request-id.
// Texto assinado: "id:<id>;request-id:<x-request-id>;ts:<ts>;"
// Para avisos de ordem, o id é o data.id da URL, em minúsculas.
// Assinatura: HMAC-SHA256 com a chave secreta do webhook, em hexadecimal.
async function validSignature(
  req: Request,
  dataId: string,
  secret: string,
): Promise<boolean> {
  const sigHeader = req.headers.get("x-signature") ?? "";
  const requestId = req.headers.get("x-request-id") ?? "";
  const ts = sigHeader.split(",").find((p) => p.trim().startsWith("ts="))
    ?.split("=")[1]?.trim() ?? "";
  const v1 = sigHeader.split(",").find((p) => p.trim().startsWith("v1="))
    ?.split("=")[1]?.trim() ?? "";
  if (!ts || !v1 || !dataId) return false;
  const manifest = `id:${dataId};request-id:${requestId};ts:${ts};`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(manifest),
  );
  const hex = [...new Uint8Array(sig)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return hex === v1.toLowerCase();
}

Deno.serve(async (req: Request) => {
  try {
    if (req.method !== "POST") {
      return new Response("Method not allowed", { status: 405 });
    }
    const body = await req.json() as {
      type?: string;
      action?: string;
      topic?: string;
      data?: {
        id?: string | number;
        external_reference?: string;
        status?: string;
        status_detail?: string;
      };
      resource?: string;
      id?: string | number;
    };

    const kind = body.type ?? body.action ?? body.topic ?? "";
    const isOrder = kind === "order" || String(kind).startsWith("order");

    // Id da ordem/pagamento: na URL (?data.id=...) quando houver,
    // senão no corpo da notificação.
    const url = new URL(req.url);
    const urlDataId = url.searchParams.get("data.id") ?? undefined;
    const orderId = urlDataId ??
      (body.data?.id ? String(body.data.id) : undefined);
    const paymentId = body.data?.id
      ?? body.resource?.split("/").pop()
      ?? (body.topic === "payment" ? body.id : undefined);
    if (!orderId && !paymentId) return new Response("OK", { status: 200 });

    // Valida a origem, se a chave secreta estiver configurada.
    const webhookSecret = Deno.env.get("MERCADO_PAGO_WEBHOOK_SECRET");
    if (webhookSecret) {
      const dataId = isOrder
        ? (orderId ?? "").toLowerCase()
        : String(paymentId ?? "");
      if (!await validSignature(req, dataId, webhookSecret)) {
        console.error("webhook: assinatura inválida, ignorado.");
        return new Response("Unauthorized", { status: 401 });
      }
    } else {
      console.warn(
        "webhook: MERCADO_PAGO_WEBHOOK_SECRET não configurado — assinatura não validada.",
      );
    }

    const accessToken = Deno.env.get("MERCADO_PAGO_ACCESS_TOKEN");
    if (!accessToken) {
      console.error("webhook: MERCADO_PAGO_ACCESS_TOKEN não configurado.");
      return new Response("OK", { status: 200 });
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    async function grantForPix(
      pix: { id: string; user_id: string; course_id: string },
    ) {
      await admin.from("pix_payments").update({
        status: "approved",
        updated_at: new Date().toISOString(),
      }).eq("id", pix.id);
      await admin.from("course_access").upsert(
        {
          user_id: pix.user_id,
          course_id: pix.course_id,
          paid: true,
          paid_date: new Date().toISOString().slice(0, 10),
          method: "PIX",
        },
        { onConflict: "user_id,course_id" },
      );
      console.log(`webhook: curso liberado para ${pix.user_id}.`);
    }

    async function findPix(
      orderIdValue?: string,
      externalRef?: string,
    ) {
      if (orderIdValue) {
        const { data } = await admin
          .from("pix_payments")
          .select("id, user_id, course_id, status")
          .eq("mercado_pago_payment_id", orderIdValue)
          .maybeSingle();
        if (data) return data;
      }
      if (externalRef) {
        const { data } = await admin
          .from("pix_payments")
          .select("id, user_id, course_id, status")
          .eq("id", externalRef)
          .maybeSingle();
        if (data) return data;
      }
      return null;
    }

    // --- Pedido da Loja: procura em store_orders pelo id da ordem ---
    // --- ou pela referência externa (o id do pedido). ---
    async function findStoreOrder(
      orderIdValue?: string,
      externalRef?: string,
    ) {
      if (orderIdValue) {
        const { data } = await admin
          .from("store_orders")
          .select("id, product_id, quantity, status")
          .eq("mercado_pago_order_id", orderIdValue)
          .maybeSingle();
        if (data) return data;
      }
      if (externalRef) {
        const { data } = await admin
          .from("store_orders")
          .select("id, product_id, quantity, status")
          .eq("id", externalRef)
          .maybeSingle();
        if (data) return data;
      }
      return null;
    }

    // Marca o pedido da loja como aprovado e baixa o estoque. Só baixa
    // o estoque quando aprova de verdade (quem chama já conferiu que o
    // pedido ainda não estava aprovado), para não baixar 2 vezes se o
    // webhook e o polling aprovarem o mesmo pedido. Produto por
    // encomenda (made_to_order) não tem estoque para baixar.
    // NÃO libera curso.
    async function approveStoreOrder(
      store: { id: string; product_id: string; quantity: number },
    ) {
      await admin.from("store_orders").update({
        status: "approved",
        paid_at: new Date().toISOString(),
      }).eq("id", store.id);
      const { data: product } = await admin
        .from("products")
        .select("stock, made_to_order")
        .eq("id", store.product_id)
        .maybeSingle();
      if (product && !product.made_to_order) {
        await admin.from("products").update({
          stock: Math.max(0, (product.stock ?? 0) - store.quantity),
        }).eq("id", store.product_id);
      }
      console.log(`webhook: pedido da loja aprovado: ${store.id}.`);
    }

    // --- Aviso de ordem (Orders API) ---
    if (isOrder && orderId) {
      const orderRes = await fetch(`${MP_ORDERS_API}/${orderId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!orderRes.ok) {
        console.error("webhook: ordem não encontrada no Mercado Pago:", orderId);
        return new Response("OK", { status: 200 });
      }
      const order = await orderRes.json() as {
        id?: string;
        status?: string;
        status_detail?: string;
        external_reference?: string;
      };
      const pix = await findPix(order.id ?? orderId, order.external_reference);
      if (pix) {
        if (
          order.status === "processed" &&
          order.status_detail === "accredited"
        ) {
          if (pix.status !== "approved") await grantForPix(pix);
        } else if (
          ["cancelled", "canceled", "expired"].includes(order.status ?? "")
        ) {
          await admin.from("pix_payments").update({
            status: order.status === "expired" ? "expired" : "cancelled",
            updated_at: new Date().toISOString(),
          }).eq("id", pix.id);
        }
        return new Response("OK", { status: 200 });
      }

      // Não é pagamento de curso: pode ser um pedido da Loja.
      const store = await findStoreOrder(
        order.id ?? orderId,
        order.external_reference,
      );
      if (!store) return new Response("OK", { status: 200 });

      if (
        order.status === "processed" &&
        order.status_detail === "accredited"
      ) {
        if (store.status !== "approved") await approveStoreOrder(store);
      } else if (
        ["cancelled", "canceled", "expired"].includes(order.status ?? "")
      ) {
        await admin.from("store_orders").update({
          status: order.status === "expired" ? "expired" : "cancelled",
        }).eq("id", store.id);
      }
      return new Response("OK", { status: 200 });
    }

    // --- Aviso antigo de pagamento (Payments API, compatibilidade) ---
    if (!paymentId) return new Response("OK", { status: 200 });
    if (kind && kind !== "payment" && !String(kind).startsWith("payment")) {
      return new Response("OK", { status: 200 });
    }
    const mpRes = await fetch(`${MP_PAYMENTS_API}/${paymentId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!mpRes.ok) {
      console.error(
        "webhook: pagamento não encontrado no Mercado Pago:",
        paymentId,
      );
      return new Response("OK", { status: 200 });
    }
    const mp = await mpRes.json() as {
      id?: number;
      status?: string;
      external_reference?: string;
    };
    const pix = await findPix(
      mp.id ? String(mp.id) : undefined,
      mp.external_reference,
    );
    if (!pix) return new Response("OK", { status: 200 });

    if (mp.status === "approved") {
      if (pix.status !== "approved") await grantForPix(pix);
    } else if (["cancelled", "rejected"].includes(mp.status ?? "")) {
      await admin.from("pix_payments").update({
        status: mp.status === "cancelled" ? "cancelled" : "rejected",
        updated_at: new Date().toISOString(),
      }).eq("id", pix.id);
    }
    // "pending" e "in_process": não faz nada, aguarda o próximo aviso.

    // O Mercado Pago espera 200/201 em até 22 segundos.
    return new Response("OK", { status: 200 });
  } catch (e) {
    console.error(e);
    return new Response("OK", { status: 200 });
  }
});
