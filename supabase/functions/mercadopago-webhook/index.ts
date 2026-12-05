// ============================================================================
// Elevart Gestão — mercadopago-webhook (Supabase Edge Function, Deno)
// Recebe o aviso do Mercado Pago quando um pagamento Pix muda de status
// e libera o curso automaticamente quando o pagamento é aprovado.
//
// Como funciona:
//   1. O Mercado Pago chama esta função (POST) quando o pagamento é
//      criado ou muda de status. O corpo só diz "o pagamento X mudou":
//      { type: "payment", data: { id: "123456789" } }.
//   2. A função CONFIRMA o status consultando o Mercado Pago direto
//      (GET /v1/payments/{id}) — nunca confia no corpo da notificação.
//   3. Se status == "approved", marca o pix_payments como aprovado e
//      grava course_access com paid = true: o curso aparece para o
//      aluno na hora, sem ninguém conferir comprovante.
//
// Segurança:
//   - A assinatura do aviso é validada com a chave secreta do webhook
//     (MERCADO_PAGO_WEBHOOK_SECRET). Sem a chave configurada, a
//     validação é pulada e um aviso fica no log — configure a chave
//     antes de vender de verdade (veja supabase/COMO_LIGAR_PIX.md).
//   - O Access Token do Mercado Pago fica como segredo da função
//     (MERCADO_PAGO_ACCESS_TOKEN), nunca no site nem no código.
//
// Deploy: supabase functions deploy mercadopago-webhook --no-verify-jwt
// (--no-verify-jwt porque o Mercado Pago chama sem o login do Supabase.)
// URL pública da função:
//   https://qpbrzruafinsktztwiax.supabase.co/functions/v1/mercadopago-webhook
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";

const MP_API = "https://api.mercadopago.com/v1/payments";

// Valida a assinatura do webhook do Mercado Pago.
// Cabeçalhos: x-signature: "ts=<tempo>,v1=<hash>" e x-request-id.
// Texto assinado: "id:<id do pagamento>;request-id:<x-request-id>;ts:<ts>;"
// Assinatura: HMAC-SHA256 com a chave secreta do webhook, em hexadecimal.
async function validSignature(
  req: Request,
  body: { data?: { id?: string | number } },
  secret: string,
): Promise<boolean> {
  const sigHeader = req.headers.get("x-signature") ?? "";
  const requestId = req.headers.get("x-request-id") ?? "";
  const ts = sigHeader.split(",").find((p) => p.trim().startsWith("ts="))
    ?.split("=")[1]?.trim() ?? "";
  const v1 = sigHeader.split(",").find((p) => p.trim().startsWith("v1="))
    ?.split("=")[1]?.trim() ?? "";
  if (!ts || !v1 || !body.data?.id) return false;
  const manifest = `id:${body.data.id};request-id:${requestId};ts:${ts};`;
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
      data?: { id?: string | number };
      resource?: string;
      id?: string | number;
    };

    // Acha o id do pagamento em qualquer formato de notificação.
    const paymentId = body.data?.id
      ?? body.resource?.split("/").pop()
      ?? (body.topic === "payment" ? body.id : undefined);
    if (!paymentId) return new Response("OK", { status: 200 });

    // Só interessa notificação de pagamento.
    const kind = body.type ?? body.action ?? body.topic ?? "";
    if (kind && kind !== "payment" && !String(kind).startsWith("payment")) {
      return new Response("OK", { status: 200 });
    }

    // Valida a origem, se a chave secreta estiver configurada.
    const webhookSecret = Deno.env.get("MERCADO_PAGO_WEBHOOK_SECRET");
    if (webhookSecret) {
      if (!await validSignature(req, body as never, webhookSecret)) {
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

    // Consulta o status real no Mercado Pago (não confia no aviso).
    const mpRes = await fetch(`${MP_API}/${paymentId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!mpRes.ok) {
      console.error("webhook: pagamento não encontrado no Mercado Pago:", paymentId);
      return new Response("OK", { status: 200 });
    }
    const mp = await mpRes.json();

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Acha a linha do Pix por id do Mercado Pago (ou pela referência externa).
    let { data: pix } = await admin
      .from("pix_payments")
      .select("id, user_id, course_id, status")
      .eq("mercado_pago_payment_id", Number(paymentId))
      .maybeSingle();
    if (!pix && mp.external_reference) {
      const r = await admin
        .from("pix_payments")
        .select("id, user_id, course_id, status")
        .eq("id", mp.external_reference)
        .maybeSingle();
      pix = r.data;
    }
    if (!pix) {
      // Pagamento não é do Elevart (ou foi criado fora do site). Ignora.
      return new Response("OK", { status: 200 });
    }

    if (mp.status === "approved") {
      if (pix.status !== "approved") {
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
        console.log(`webhook: curso liberado para ${pix.user_id} (pagamento ${paymentId}).`);
      }
    } else if (["cancelled", "rejected"].includes(mp.status)) {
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
