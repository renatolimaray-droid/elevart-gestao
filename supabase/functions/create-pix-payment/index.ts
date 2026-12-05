// ============================================================================
// Elevart Gestão — create-pix-payment (Supabase Edge Function, Deno)
// Cria um pagamento Pix no Mercado Pago para um curso online e devolve o
// QR Code + o código Pix Copia e Cola para o aluno pagar.
//
// IMPORTANTE — API usada: Orders API (POST /v1/orders), NÃO a Payments API
// (POST /v1/payments). O aplicativo "Elevart Gestão" foi criado como
// Checkout Transparente com "API de Orders", e a credencial de teste dele
// começa com APP_USR-. Esse tipo de credencial só funciona na Orders API:
// na Payments API ela devolve 401 "Unauthorized use of live credentials".
//
// Como funciona:
//   1. O site chama esta função já logado (o supabase-js manda o JWT do
//      aluno sozinho). A função confirma quem é o aluno pelo token —
//      nunca confia no e-mail ou no id que vier no corpo da requisição.
//   2. O preço vem do banco (tabela online_courses), nunca do navegador.
//   3. Se já existir um Pix pendente e ainda válido para esse aluno e
//      curso, devolve o mesmo QR Code (não cria outra ordem).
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
//      Grava a linha em pix_payments, guardando o id da ordem (ORD...)
//      em mercado_pago_payment_id.
//   5. Quando chamada de novo (o site verifica o pagamento a cada 10
//      segundos), consulta a ordem no Mercado Pago; se status for
//      "processed" com status_detail "accredited", libera o acesso ao
//      curso na hora — isso cobre o caso de o webhook atrasar ou falhar.
//
// Segredos (nunca coloque no código nem no index.html):
//   MERCADO_PAGO_ACCESS_TOKEN — token de acesso do Mercado Pago.
//   SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY já vêm
//   prontos em toda Edge Function — não precisa configurar.
//
// Deploy: supabase functions deploy create-pix-payment
// (esta função USA verificação de JWT — só aluno logado chama ela.)
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const MP_ORDERS_API = "https://api.mercadopago.com/v1/orders";
// O QR Code vale 30 minutos. Depois disso o aluno gera outro.
const PIX_VALID_MINUTES = 30;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Libera o curso para o aluno (ou confirma que já estava liberado).
async function grantAccess(
  admin: ReturnType<typeof createClient>,
  userId: string,
  courseId: string,
) {
  const { error } = await admin.from("course_access").upsert(
    {
      user_id: userId,
      course_id: courseId,
      paid: true,
      paid_date: new Date().toISOString().slice(0, 10),
      method: "PIX",
    },
    { onConflict: "user_id,course_id" },
  );
  if (error) throw new Error("grant_access: " + error.message);
}

// Monta o payer. Em produção, só o e-mail. Em TESTE, quando o aluno
// é o usuário de teste do Mercado Pago (e-mail @testuser.com), manda
// também first_name "APRO": no sandbox do Mercado Pago isso faz a
// ordem Pix ser aprovada sozinha, para testar a liberação automática
// sem dinheiro real. Nunca mande "APRO" para um aluno de verdade.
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
            "PIX automático ainda não configurado: falta o token do Mercado Pago. Veja supabase/COMO_LIGAR_PIX.md.",
        },
        500,
      );
    }

    // --- Quem é o aluno? (pelo token JWT que o site mandou) ---
    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: { user }, error: userError } = await userClient.auth
      .getUser();
    if (userError || !user) {
      return json({ error: "Faça login para comprar o curso." }, 401);
    }

    const { course_id } = await req.json() as { course_id?: string };
    if (!course_id) return json({ error: "Informe o curso." }, 400);

    // Cliente com chave de serviço: só a função usa; passa por cima do RLS.
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // --- O curso existe? O preço é o do banco, nunca o do navegador. ---
    const { data: course, error: courseError } = await admin
      .from("online_courses")
      .select("id, title, price_cents, active")
      .eq("id", course_id)
      .eq("active", true)
      .maybeSingle();
    if (courseError || !course) {
      return json({ error: "Curso não encontrado." }, 404);
    }

    // Já pagou? Não cobra de novo.
    const { data: already } = await admin
      .from("course_access")
      .select("id")
      .eq("user_id", user.id)
      .eq("course_id", course_id)
      .eq("paid", true)
      .maybeSingle();
    if (already) {
      return json({ status: "approved", already_paid: true });
    }

    // --- Já existe um Pix pendente para este aluno e curso? ---
    const { data: pending } = await admin
      .from("pix_payments")
      .select("*")
      .eq("user_id", user.id)
      .eq("course_id", course_id)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (pending?.mercado_pago_payment_id) {
      // Consulta a ordem real no Mercado Pago (cobre atraso do webhook).
      const live = await fetch(
        `${MP_ORDERS_API}/${pending.mercado_pago_payment_id}`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      if (live.ok) {
        const order = await live.json() as Record<string, unknown>;
        if (orderApproved(order)) {
          await admin.from("pix_payments").update({
            status: "approved",
            updated_at: new Date().toISOString(),
          }).eq("id", pending.id);
          await grantAccess(admin, user.id, course_id);
          return json({ status: "approved", pix_payment_id: pending.id });
        }
        if (["cancelled", "canceled", "expired"].includes(
          String(order.status ?? ""),
        )) {
          await admin.from("pix_payments").update({
            status: order.status === "expired" ? "expired" : "cancelled",
            updated_at: new Date().toISOString(),
          }).eq("id", pending.id);
        } else if (
          pending.expires_at && new Date(pending.expires_at) < new Date()
        ) {
          await admin.from("pix_payments").update({
            status: "expired",
            updated_at: new Date().toISOString(),
          }).eq("id", pending.id);
        } else {
          // Ainda pendente e dentro da validade: devolve o mesmo QR Code.
          return json({
            status: "pending",
            pix_payment_id: pending.id,
            mercado_pago_payment_id: pending.mercado_pago_payment_id,
            qr_code: pending.qr_code,
            qr_code_base64: pending.qr_code_base64,
            ticket_url: pending.ticket_url,
            expires_at: pending.expires_at,
            amount_cents: pending.amount_cents,
          });
        }
      }
    }

    // --- Cria a linha do pagamento primeiro (o id vira a chave de ---
    // --- idempotência e a referência externa da ordem). ---
    const { data: row, error: rowError } = await admin
      .from("pix_payments")
      .insert({
        user_id: user.id,
        course_id,
        status: "pending",
        amount_cents: course.price_cents,
      })
      .select("id")
      .single();
    if (rowError || !row) {
      return json(
        { error: "Não consegui criar o pagamento: " + (rowError?.message ?? "") },
        500,
      );
    }

    // Validade do QR Code: 30 minutos a partir de agora, controlada
    // pelo site pela nossa expires_at. (O expiration_time do pagamento
    // não vai: o create-order rejeita a string com "expected null";
    // a validade vai no expiration_time da ordem, no passo 1.)
    const expires = new Date(Date.now() + PIX_VALID_MINUTES * 60_000);
    const amount = (course.price_cents / 100).toFixed(2);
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
        description: `Elevart - ${course.title}`,
        payer: sandboxPayer(user.email),
        processing_mode: "manual",
        // Pix é assíncrono (o aluno paga depois, fora da chamada):
        // capture_mode "automatic" exige resultado final imediato e
        // o process devolve 422; "automatic_async" aceita o estado
        // intermediário (QR gerado, aguardando pagamento).
        capture_mode: "automatic_async",
        // Validade da ordem: 30 minutos (padrão seria 1 dia). Sem
        // isso o Mercado Pago devolve date_of_expiration de 24h e o
        // contador do site mostra ~1439:58 em vez de 30:00.
        expiration_time: "PT30M",
        items: [{
          title: course.title,
          unit_price: amount,
          quantity: 1,
          description: `Elevart - ${course.title}`,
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
      await admin.from("pix_payments").update({
        status: "cancelled",
        updated_at: new Date().toISOString(),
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
      await admin.from("pix_payments").update({
        status: "cancelled",
        updated_at: new Date().toISOString(),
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
      await admin.from("pix_payments").update({
        status: "cancelled",
        updated_at: new Date().toISOString(),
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
    await admin.from("pix_payments").update({
      mercado_pago_payment_id: orderId,
      status: "pending",
      qr_code: (pm.qr_code as string | null) ?? null,
      qr_code_base64: (pm.qr_code_base64 as string | null) ?? null,
      ticket_url: (pm.ticket_url as string | null) ?? null,
      expires_at: expires.toISOString(),
      updated_at: new Date().toISOString(),
    }).eq("id", row.id);

    return json({
      status: "pending",
      pix_payment_id: row.id,
      mercado_pago_payment_id: orderId,
      qr_code: (pm.qr_code as string | null) ?? null,
      qr_code_base64: (pm.qr_code_base64 as string | null) ?? null,
      ticket_url: (pm.ticket_url as string | null) ?? null,
      expires_at: expires.toISOString(),
      amount_cents: course.price_cents,
    });
  } catch (e) {
    console.error(e);
    return json({ error: "Erro interno ao gerar o PIX. Tente de novo." }, 500);
  }
});
