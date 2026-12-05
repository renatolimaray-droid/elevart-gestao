// ============================================================================
// Elevart Gestão — create-pix-payment (Supabase Edge Function, Deno)
// Cria um pagamento Pix no Mercado Pago para um curso online e devolve o
// QR Code + o código Pix Copia e Cola para o aluno pagar.
//
// Como funciona:
//   1. O site chama esta função já logado (o supabase-js manda o JWT do
//      aluno sozinho). A função confirma quem é o aluno pelo token —
//      nunca confia no e-mail ou no id que vier no corpo da requisição.
//   2. O preço vem do banco (tabela online_courses), nunca do navegador.
//   3. Se já existir um Pix pendente e ainda válido para esse aluno e
//      curso, devolve o mesmo QR Code (não cria outro pagamento).
//   4. Senão, cria o pagamento no Mercado Pago (POST /v1/payments,
//      payment_method_id "pix") e grava a linha em pix_payments.
//   5. Quando chamada de novo (o site verifica o pagamento a cada 10
//      segundos), consulta o status real no Mercado Pago; se estiver
//      aprovado, libera o acesso ao curso na hora — isso cobre o caso
//      de o webhook atrasar ou falhar.
//
// Segredos (nunca coloque no código nem no index.html):
//   MERCADO_PAGO_ACCESS_TOKEN — token de acesso do Mercado Pago.
//     Comece com o token de TESTE (TEST-...) e troque pelo de produção
//     (APP_USR-...) quando for vender de verdade.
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

const MP_API = "https://api.mercadopago.com/v1/payments";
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
      // Consulta o status real no Mercado Pago (cobre atraso do webhook).
      const live = await fetch(
        `${MP_API}/${pending.mercado_pago_payment_id}`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      if (live.ok) {
        const mp = await live.json();
        if (mp.status === "approved") {
          await admin.from("pix_payments").update({
            status: "approved",
            updated_at: new Date().toISOString(),
          }).eq("id", pending.id);
          await grantAccess(admin, user.id, course_id);
          return json({ status: "approved", pix_payment_id: pending.id });
        }
        if (["cancelled", "rejected"].includes(mp.status)) {
          await admin.from("pix_payments").update({
            status: mp.status === "cancelled" ? "cancelled" : "rejected",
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
    // --- idempotência: se a requisição repetir, não duplica a cobrança). ---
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

    // Validade do QR Code: 30 minutos a partir de agora (horário de Brasília).
    // O Mercado Pago exige date_of_expiration no formato
    // yyyy-MM-dd'T'HH:mm:ss-03:00 (sem milissegundos, hora já em -03:00).
    const expires = new Date(Date.now() + PIX_VALID_MINUTES * 60_000);
    const brasilia = new Date(expires.getTime() - 3 * 60 * 60 * 1000);
    const dateOfExpiration = brasilia.toISOString()
      .replace(/\.\d{3}Z$/, "-03:00");

    const mpRes = await fetch(MP_API, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "X-Idempotency-Key": row.id,
      },
      body: JSON.stringify({
        transaction_amount: course.price_cents / 100,
        description: `Elevart - ${course.title}`,
        payment_method_id: "pix",
        date_of_expiration: dateOfExpiration,
        payer: { email: user.email },
        external_reference: row.id,
        notification_url:
          `${Deno.env.get("SUPABASE_URL")}/functions/v1/mercadopago-webhook`,
      }),
    });
    const mp = await mpRes.json();
    if (!mpRes.ok || !mp.id) {
      console.error(
        "mercadopago create payment failed",
        mpRes.status,
        JSON.stringify(mp).slice(0, 500),
      );
      await admin.from("pix_payments").update({
        status: "cancelled",
        updated_at: new Date().toISOString(),
      }).eq("id", row.id);
      return json(
        {
          error: "O Mercado Pago recusou o pagamento: " +
            (mp.message ?? mp.error ?? "erro desconhecido"),
        },
        502,
      );
    }

    const tx = mp.point_of_interaction?.transaction_data ?? {};
    await admin.from("pix_payments").update({
      mercado_pago_payment_id: mp.id,
      status: mp.status ?? "pending",
      qr_code: tx.qr_code ?? null,
      qr_code_base64: tx.qr_code_base64 ?? null,
      ticket_url: tx.ticket_url ?? null,
      expires_at: mp.date_of_expiration ?? expires.toISOString(),
      updated_at: new Date().toISOString(),
    }).eq("id", row.id);

    return json({
      status: "pending",
      pix_payment_id: row.id,
      mercado_pago_payment_id: mp.id,
      qr_code: tx.qr_code ?? null,
      qr_code_base64: tx.qr_code_base64 ?? null,
      ticket_url: tx.ticket_url ?? null,
      expires_at: mp.date_of_expiration ?? expires.toISOString(),
      amount_cents: course.price_cents,
    });
  } catch (e) {
    console.error(e);
    return json({ error: "Erro interno ao gerar o PIX. Tente de novo." }, 500);
  }
});
