// ============================================================================
// Loja Íntima VIP — telegram-intima-vip-bot (Supabase Edge Function, Deno)
// Bot do Telegram que vende o acesso ao grupo VIP da Loja Íntima por
// R$ 19,90 (pagamento único, via PIX do Mercado Pago) e libera o convite
// sozinho quando o pagamento é aprovado. No grupo, o Renato posta vídeos
// de demonstração dos produtos e prévias exclusivas.
//
// PROJETO SEPARADO do grupo VIP da música e da loja: outro bot, outras
// tabelas (intima_vip_payments / intima_vip_config /
// intima_vip_age_confirmations), outra função. Nada aqui fala de cursos
// ou de música. O bot só atende quem confirma ter 18 anos ou mais.
//
// IMPORTANTE — API usada: Orders API (POST /v1/orders), NÃO a Payments API
// (POST /v1/payments). É o mesmo fluxo que já funciona no bot de vendas
// do grupo de música e no bot da loja: a credencial do aplicativo começa
// com APP_USR- e só funciona na Orders API. O Pix vai em 3 passos:
// (1) cria a ordem em modo MANUAL, sem transactions; (2) adiciona a
// transação Pix (payment_method id "pix" type "bank_transfer");
// (3) processa a ordem, que devolve o QR Code. Cada passo usa a sua
// própria chave de idempotência.
//
// Como funciona:
//   1. O Telegram manda cada mensagem e cada toque de botão para cá
//      (webhook). A função responde 200 rapidinho para o Telegram não
//      mandar de novo.
//   2. /start no privado: primeiro o PORTÃO 18+ — "Este bot é só para
//      maiores de 18 anos" com botões [Sim, tenho 18+ | Não]. Se "Não",
//      encerra educadamente. Se "Sim", registra a confirmação em
//      intima_vip_age_confirmations e mostra a apresentação do grupo.
//   3. Botão "Quero entrar — R$ 19,90": cria a linha em
//      intima_vip_payments (status awaiting_email) e pede o e-mail do
//      comprador (o Mercado Pago precisa dele para criar o Pix).
//   4. Comprador manda o e-mail: cria a ordem Pix e devolve o QR Code
//      (foto) + o código Pix Copia e Cola + o botão "Já paguei".
//   5. Botão "Já paguei": consulta a ordem no Mercado Pago; se estiver
//      aprovada (processed + accredited), cria um link de convite do
//      grupo (vale 24h, para 1 pessoa) e manda para o comprador.
//   6. O bot aprende o id do grupo sozinho: quando ele é adicionado
//      ao grupo (update my_chat_member) ou quando alguém manda /start
//      dentro do grupo, o id vai para intima_vip_config (linha id = 1).
//
// Textos discretos: sem fotos de produtos, sem linguagem vulgar.
// O nome é "Loja Íntima VIP".
//
// Segredos (nunca coloque no código):
//   TELEGRAM_INTIMA_VIP_BOT_TOKEN — o token do NOVO bot (o Renato cria
//     o bot no BotFather e cola o token no Supabase, nunca no chat).
//     É OUTRO segredo, diferente dos tokens dos outros bots.
//   TELEGRAM_INTIMA_VIP_WEBHOOK_SECRET — opcional, mas recomendado:
//     uma senha inventada que o Telegram manda em todo webhook; se
//     estiver configurada, pedidos sem ela são recusados (403).
//   MERCADO_PAGO_ACCESS_TOKEN — já existe no Supabase (o mesmo da loja).
//   SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY já vêm prontos em toda
//   Edge Function — não precisa configurar.
//
// Deploy: supabase functions deploy telegram-intima-vip-bot --no-verify-jwt
// (o Telegram não manda JWT: o webhook precisa ser PÚBLICO. A segurança
// aqui é o TELEGRAM_INTIMA_VIP_WEBHOOK_SECRET, não o JWT.)
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const MP_ORDERS_API = "https://api.mercadopago.com/v1/orders";
const VIP_PRICE_CENTS = 1990; // R$ 19,90 — pagamento único
const VIP_PRICE = "19.90";
const PIX_VALID_MINUTES = 30; // validade do QR Code

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// --- Telegram ---------------------------------------------------------------

let tgToken = "";

async function tg(
  method: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const res = await fetch(`https://api.telegram.org/bot${tgToken}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json() as Record<string, unknown>;
  if (!res.ok || !data.ok) {
    console.error(
      "telegram api failed",
      method,
      res.status,
      JSON.stringify(data).slice(0, 500),
    );
  }
  return data;
}

// Manda uma mensagem de texto (com teclado inline opcional).
async function tgMessage(
  chatId: number,
  text: string,
  replyMarkup?: Record<string, unknown>,
  parseMode = "HTML",
) {
  return await tg("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: parseMode,
    reply_markup: replyMarkup,
  });
}

// Manda o QR Code como foto (o base64 do Mercado Pago vira arquivo).
async function tgPhoto(
  chatId: number,
  base64: string,
  caption: string,
) {
  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append(
    "photo",
    new Blob([base64ToBytes(base64)], { type: "image/png" }),
    "qrcode.png",
  );
  form.append("caption", caption);
  const res = await fetch(
    `https://api.telegram.org/bot${tgToken}/sendPhoto`,
    { method: "POST", body: form },
  );
  const data = await res.json() as Record<string, unknown>;
  if (!res.ok || !data.ok) {
    console.error(
      "telegram sendPhoto failed",
      res.status,
      JSON.stringify(data).slice(0, 500),
    );
  }
  return data;
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64.replace(/\s/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// --- Mercado Pago -----------------------------------------------------------
// O QR Code é aprovado quando status=processed e accredited.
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

// Monta o payer. Em TESTE, quando o e-mail é o usuário de teste do
// Mercado Pago (@testuser.com), manda também first_name "APRO": no
// sandbox isso faz a ordem Pix ser aprovada sozinha, para testar sem
// dinheiro real. Nunca mande "APRO" para um comprador de verdade.
function sandboxPayer(email: string) {
  if (email.endsWith("@testuser.com")) {
    return { email, first_name: "APRO" };
  }
  return { email };
}

// Cria a ordem Pix no Mercado Pago em 3 passos e devolve o QR Code.
// Devolve { orderId, qrCode, qrCodeBase64 } ou { error }.
async function createPixOrder(
  accessToken: string,
  rowId: string,
  email: string,
): Promise<
  { orderId: string; qrCode: string; qrCodeBase64: string } | { error: string }
> {
  const mpHeaders = (suffix: string) => ({
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": "application/json",
    "X-Idempotency-Key": `${rowId}${suffix}`,
  });

  // Passo 1: cria a ordem em modo MANUAL, sem transactions.
  const orderRes = await fetch(MP_ORDERS_API, {
    method: "POST",
    headers: mpHeaders(""),
    body: JSON.stringify({
      type: "online",
      external_reference: rowId,
      total_amount: VIP_PRICE,
      description: "Acesso Loja Íntima VIP",
      payer: sandboxPayer(email),
      processing_mode: "manual",
      // Pix é assíncrono: capture_mode "automatic" exige resultado
      // final imediato e o process devolve 422; "automatic_async"
      // aceita o estado intermediário (QR gerado, aguardando pagamento).
      capture_mode: "automatic_async",
      expiration_time: "PT30M", // validade da ordem: 30 minutos
      items: [{
        title: "Acesso Loja Íntima VIP",
        unit_price: VIP_PRICE,
        quantity: 1,
        description: "Acesso Loja Íntima VIP",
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
    return {
      error: "O Mercado Pago recusou o pagamento: " +
        (order.message ?? order.error ?? "erro desconhecido"),
    };
  }
  const orderId = String(order.id);

  // Passo 2: adiciona a transação Pix à ordem.
  const txRes = await fetch(`${MP_ORDERS_API}/${orderId}/transactions`, {
    method: "POST",
    headers: mpHeaders("-tx"),
    body: JSON.stringify({
      payments: [{
        amount: VIP_PRICE,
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
    return {
      error: "O Mercado Pago recusou o pagamento: " +
        (tx.message ?? tx.error ?? "erro desconhecido"),
    };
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
    return {
      error: "O Mercado Pago recusou o pagamento: " +
        (processed.message ?? processed.error ?? "erro desconhecido"),
    };
  }

  const payment = orderPayment(processed);
  const pm = (payment.payment_method ?? {}) as Record<string, unknown>;
  return {
    orderId,
    qrCode: String(pm.qr_code ?? ""),
    qrCodeBase64: String(pm.qr_code_base64 ?? ""),
  };
}

// --- Textos do bot (discretos, sem fotos explícitas) ------------------------

const AGE_GATE_TEXT =
  "🔞 <b>Este bot é só para maiores de 18 anos.</b>\n\n" +
  "Aqui você entra no grupo VIP da Loja Íntima, com vídeos de " +
  "demonstração dos produtos e prévias exclusivas, tudo com total " +
  "discrição.\n\n" +
  "Você confirma que tem <b>18 anos ou mais</b>?";

const AGE_GATE_BUTTONS = {
  inline_keyboard: [
    [{ text: "Sim, tenho 18 anos ou mais", callback_data: "age_yes" }],
    [{ text: "Não, sou menor de idade", callback_data: "age_no" }],
  ],
};

const AGE_NO_TEXT =
  "Sem problemas! Este grupo é só para maiores de 18 anos.\n\n" +
  "Quando fizer 18 anos, pode voltar aqui. 😊";

const WELCOME_TEXT =
  "🔞 Bem-vindo à <b>Loja Íntima VIP</b>!\n\n" +
  "🎬 Vídeos de demonstração dos produtos, prévias exclusivas e " +
  "novidades em primeira mão, tudo dentro de um grupo privado.\n\n" +
  "💰 Custa <b>R$ 19,90</b>, pagamento único via PIX. Pagou, o link " +
  "de entrada chega na hora.\n\n" +
  "Toque no botão abaixo para entrar:";

const BUY_BUTTON = {
  inline_keyboard: [[{ text: "Quero entrar — R$ 19,90", callback_data: "buy" }]],
};

const HELP_TEXT =
  "❓ <b>Como funciona a Loja Íntima VIP</b>\n\n" +
  "🎬 Grupo privado com vídeos de demonstração dos produtos, " +
  "prévias exclusivas e novidades em primeira mão.\n\n" +
  "💰 Custa <b>R$ 19,90</b>, pagamento único via PIX. Pagou, o link " +
  "de entrada chega na hora.\n\n" +
  "🔞 Só para maiores de 18 anos.\n\n" +
  "Para entrar, toque no botão abaixo:";

function checkButton(rowId: string) {
  return {
    inline_keyboard: [[
      { text: "Já paguei — verificar", callback_data: `check:${rowId}` },
    ]],
  };
}

function looksLikeEmail(text: string): boolean {
  return /^\S+@\S+\.\S+$/.test(text.trim());
}

type Admin = ReturnType<typeof createClient>;

async function ageConfirmed(admin: Admin, userId: number): Promise<boolean> {
  const { data } = await admin.from("intima_vip_age_confirmations")
    .select("telegram_user_id")
    .eq("telegram_user_id", userId)
    .maybeSingle();
  return !!data;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  try {
    tgToken = Deno.env.get("TELEGRAM_INTIMA_VIP_BOT_TOKEN") ?? "";
    if (!tgToken) {
      console.error(
        "telegram-intima-vip-bot: falta o segredo TELEGRAM_INTIMA_VIP_BOT_TOKEN",
      );
      return json({ error: "Bot não configurado." }, 500);
    }
    const accessToken = Deno.env.get("MERCADO_PAGO_ACCESS_TOKEN") ?? "";
    if (!accessToken) {
      console.error(
        "telegram-intima-vip-bot: falta MERCADO_PAGO_ACCESS_TOKEN",
      );
      return json({ error: "Pagamento não configurado." }, 500);
    }

    // --- Segurança do webhook: o Telegram manda o segredo no header. ---
    // Se TELEGRAM_INTIMA_VIP_WEBHOOK_SECRET estiver configurado, só
    // aceita pedidos que tragam o segredo certo. Sem ele, aceita tudo
    // (e avisa no log).
    const webhookSecret = Deno.env.get("TELEGRAM_INTIMA_VIP_WEBHOOK_SECRET") ?? "";
    if (webhookSecret) {
      const got = req.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "";
      if (got !== webhookSecret) return json({ error: "Forbidden" }, 403);
    } else {
      console.warn(
        "telegram-intima-vip-bot: TELEGRAM_INTIMA_VIP_WEBHOOK_SECRET não " +
          "configurado — qualquer um pode chamar este webhook.",
      );
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const update = await req.json() as Record<string, unknown>;

    // --- O bot entrou num grupo (ou virou admin): aprende o id dele. ---
    const myChatMember = update.my_chat_member as
      | { chat?: { id?: number; type?: string } }
      | undefined;
    if (myChatMember?.chat?.id) {
      const chatId = myChatMember.chat.id;
      const { error } = await admin.from("intima_vip_config").upsert({
        id: 1,
        group_chat_id: chatId,
        updated_at: new Date().toISOString(),
      });
      if (error) console.error("intima_vip_config upsert failed", error.message);
      else console.log("telegram-intima-vip-bot: grupo VIP aprendido:", chatId);
      return json({ ok: true });
    }

    // --- Botão tocado (callback_query). ---
    const callback = update.callback_query as
      | {
        id?: string;
        data?: string;
        from?: { id?: number; username?: string };
        message?: { chat?: { id?: number } };
      }
      | undefined;
    if (callback?.data) {
      const chatId = callback.message?.chat?.id;
      const fromId = callback.from?.id;
      if (!chatId || !fromId) return json({ ok: true });
      const data = callback.data;

      // Portão 18+: "Não" — encerra educadamente.
      if (data === "age_no") {
        await tg("answerCallbackQuery", { callback_query_id: callback.id });
        await tgMessage(chatId, AGE_NO_TEXT);
        return json({ ok: true });
      }

      // Portão 18+: "Sim" — registra e mostra a apresentação do grupo.
      if (data === "age_yes") {
        const { error } = await admin.from("intima_vip_age_confirmations")
          .upsert({
            telegram_user_id: fromId,
            telegram_username: callback.from?.username ?? null,
            confirmed_at: new Date().toISOString(),
          });
        if (error) {
          console.error(
            "intima_vip_age_confirmations upsert failed",
            error.message,
          );
        }
        await tg("answerCallbackQuery", { callback_query_id: callback.id });
        await tgMessage(
          chatId,
          "Perfeito! 🔞 Sua idade foi confirmada.\n\n" + WELCOME_TEXT,
          BUY_BUTTON,
        );
        return json({ ok: true });
      }

      // A partir daqui, só quem já passou pelo portão 18+.
      if (!(await ageConfirmed(admin, fromId))) {
        await tg("answerCallbackQuery", { callback_query_id: callback.id });
        await tgMessage(chatId, AGE_GATE_TEXT, AGE_GATE_BUTTONS);
        return json({ ok: true });
      }

      // Ajuda.
      if (data === "help") {
        await tg("answerCallbackQuery", { callback_query_id: callback.id });
        await tgMessage(chatId, HELP_TEXT, BUY_BUTTON);
        return json({ ok: true });
      }

      // "Quero entrar" — cria a compra e pede o e-mail.
      if (data === "buy") {
        // Já tem um pagamento pendente? Reaproveita o botão de conferir.
        const { data: pending } = await admin.from("intima_vip_payments")
          .select("id, order_id")
          .eq("telegram_user_id", fromId)
          .eq("status", "pending")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (pending?.order_id) {
          await tg("answerCallbackQuery", { callback_query_id: callback.id });
          await tgMessage(
            chatId,
            "Você já tem um pagamento pendente. Use o QR Code que te " +
              "mandei — ele vale 30 minutos. Pagou? Toque no botão:",
            checkButton(String(pending.id)),
          );
          return json({ ok: true });
        }

        const { data: row, error: rowError } = await admin
          .from("intima_vip_payments")
          .insert({
            telegram_user_id: fromId,
            telegram_username: callback.from?.username ?? null,
            status: "awaiting_email",
            amount_cents: VIP_PRICE_CENTS,
          })
          .select("id")
          .single();
        if (rowError || !row) {
          console.error("intima_vip_payments insert failed", rowError?.message);
          await tg("answerCallbackQuery", { callback_query_id: callback.id });
          await tgMessage(
            chatId,
            "Não consegui começar sua entrada agora. Tente de novo em instantes.",
          );
          return json({ ok: true });
        }
        await tg("answerCallbackQuery", { callback_query_id: callback.id });
        await tgMessage(
          chatId,
          "Ótimo! Para gerar o seu PIX, me manda o seu <b>e-mail</b> " +
            "aqui na conversa (é ele que identifica o pagamento).",
        );
        return json({ ok: true });
      }

      // "Já paguei" — confere a ordem no Mercado Pago.
      if (data.startsWith("check:")) {
        const rowId = data.slice("check:".length);
        const { data: row } = await admin.from("intima_vip_payments")
          .select("id, order_id, status, invite_link")
          .eq("id", rowId)
          .maybeSingle();
        if (!row?.order_id) {
          await tg("answerCallbackQuery", {
            callback_query_id: callback.id,
            text: "Não achei esse pagamento. Toque em Quero entrar de novo.",
          });
          return json({ ok: true });
        }
        // Já liberado antes? Manda o link de novo, sem cobrar de novo.
        if (row.status === "approved" && row.invite_link) {
          await tg("answerCallbackQuery", { callback_query_id: callback.id });
          await tgMessage(
            chatId,
            "Seu acesso já estava liberado! Aqui está o link do grupo VIP:\n" +
              String(row.invite_link),
          );
          return json({ ok: true });
        }

        const live = await fetch(
          `${MP_ORDERS_API}/${row.order_id}`,
          { headers: { Authorization: `Bearer ${accessToken}` } },
        );
        if (!live.ok) {
          console.error(
            "mercadopago get order failed",
            live.status,
            (await live.text()).slice(0, 500),
          );
          await tg("answerCallbackQuery", {
            callback_query_id: callback.id,
            text: "Não consegui conferir agora — tente de novo em instantes.",
          });
          return json({ ok: true });
        }
        const order = await live.json() as Record<string, unknown>;

        if (orderApproved(order)) {
          // Aprovado: cria o link de convite (1 pessoa, vale 24h).
          const { data: cfg } = await admin.from("intima_vip_config")
            .select("group_chat_id")
            .eq("id", 1)
            .maybeSingle();
          const groupId = cfg?.group_chat_id as number | null;
          if (!groupId) {
            await tg("answerCallbackQuery", { callback_query_id: callback.id });
            await tgMessage(
              chatId,
              "Pagamento aprovado! 🎉 O grupo VIP ainda não está " +
                "ligado ao bot — fala com o admin (Renato) que ele " +
                "te manda o link de entrada.",
            );
            await admin.from("intima_vip_payments").update({
              status: "approved",
              paid_at: new Date().toISOString(),
            }).eq("id", rowId);
            return json({ ok: true });
          }
          const invite = await tg("createChatInviteLink", {
            chat_id: groupId,
            member_limit: 1,
            expire_date: Math.floor(Date.now() / 1000) + 24 * 3600,
          });
          const link = (invite.result as { invite_link?: string } | undefined)
            ?.invite_link;
          if (!link) {
            await tg("answerCallbackQuery", { callback_query_id: callback.id });
            await tgMessage(
              chatId,
              "Pagamento aprovado! 🎉 Não consegui criar o link " +
                "automaticamente — fala com o admin (Renato) que ele " +
                "te manda o link de entrada.",
            );
            await admin.from("intima_vip_payments").update({
              status: "approved",
              paid_at: new Date().toISOString(),
            }).eq("id", rowId);
            return json({ ok: true });
          }
          await admin.from("intima_vip_payments").update({
            status: "approved",
            invite_link: link,
            paid_at: new Date().toISOString(),
          }).eq("id", rowId);
          await tg("answerCallbackQuery", { callback_query_id: callback.id });
          await tgMessage(
            chatId,
            "Pagamento aprovado! 🎉 Bem-vindo à Loja Íntima VIP!\n\n" +
              "Aqui está o seu link de entrada (vale 24h, só para você):\n" +
              link,
          );
          return json({ ok: true });
        }

        if (["cancelled", "canceled", "expired"].includes(
          String(order.status ?? ""),
        )) {
          await admin.from("intima_vip_payments").update({
            status: order.status === "expired" ? "expired" : "cancelled",
          }).eq("id", rowId);
          await tg("answerCallbackQuery", {
            callback_query_id: callback.id,
            text: "Esse PIX expirou ou foi cancelado. Toque em Quero entrar para gerar outro.",
          });
          return json({ ok: true });
        }

        // Ainda pendente: pede para esperar e tentar de novo.
        await tg("answerCallbackQuery", {
          callback_query_id: callback.id,
          text: "Pagamento ainda não identificado — aguarde alguns segundos e toque de novo.",
        });
        return json({ ok: true });
      }

      // Outro botão desconhecido: só tira o "carregando".
      await tg("answerCallbackQuery", { callback_query_id: callback.id });
      return json({ ok: true });
    }

    // --- Mensagem de texto. ---
    const message = update.message as
      | {
        text?: string;
        chat?: { id?: number; type?: string };
        from?: { id?: number; username?: string };
      }
      | undefined;
    if (message?.chat?.id && message.from?.id) {
      const chatId = message.chat.id;
      const chatType = message.chat.type ?? "";
      const text = (message.text ?? "").trim();

      // Mensagem dentro de um grupo: aprende o id do grupo VIP.
      // (O Renato manda /start no grupo uma vez para o bot aprender.)
      if (chatType === "group" || chatType === "supergroup") {
        const { error } = await admin.from("intima_vip_config").upsert({
          id: 1,
          group_chat_id: chatId,
          updated_at: new Date().toISOString(),
        });
        if (error) console.error("intima_vip_config upsert failed", error.message);
        else console.log("telegram-intima-vip-bot: grupo VIP aprendido:", chatId);
        return json({ ok: true }); // não responde dentro do grupo
      }

      // Conversa privada.
      if (chatType === "private") {
        // /start — portão 18+ (ou apresentação, se já confirmou).
        if (text === "/start") {
          if (await ageConfirmed(admin, message.from.id)) {
            await tgMessage(chatId, WELCOME_TEXT, BUY_BUTTON);
          } else {
            await tgMessage(chatId, AGE_GATE_TEXT, AGE_GATE_BUTTONS);
          }
          return json({ ok: true });
        }

        // /ajuda — explica como funciona (só depois do portão 18+).
        if (text === "/ajuda") {
          if (await ageConfirmed(admin, message.from.id)) {
            await tgMessage(chatId, HELP_TEXT, BUY_BUTTON);
          } else {
            await tgMessage(chatId, AGE_GATE_TEXT, AGE_GATE_BUTTONS);
          }
          return json({ ok: true });
        }

        // Sem idade confirmada: qualquer outra mensagem volta ao portão.
        if (!(await ageConfirmed(admin, message.from.id))) {
          await tgMessage(chatId, AGE_GATE_TEXT, AGE_GATE_BUTTONS);
          return json({ ok: true });
        }

        // E-mail: é a resposta do passo "Quero entrar".
        if (looksLikeEmail(text)) {
          const { data: row } = await admin.from("intima_vip_payments")
            .select("id, status")
            .eq("telegram_user_id", message.from.id)
            .eq("status", "awaiting_email")
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          if (!row) {
            await tgMessage(
              chatId,
              "Para entrar no grupo, toque em /start e depois no botão " +
                "\"Quero entrar — R$ 19,90\".",
            );
            return json({ ok: true });
          }

          // Atualiza o e-mail e cria o Pix.
          await admin.from("intima_vip_payments").update({ email: text }).eq(
            "id",
            row.id,
          );
          const result = await createPixOrder(accessToken, String(row.id), text);
          if ("error" in result) {
            await admin.from("intima_vip_payments").update({ status: "cancelled" })
              .eq("id", row.id);
            await tgMessage(
              chatId,
              "Não consegui gerar o PIX agora. Tente de novo em instantes.",
            );
            return json({ ok: true });
          }
          await admin.from("intima_vip_payments").update({
            order_id: result.orderId,
            status: "pending",
          }).eq("id", row.id);

          // Manda o QR Code como foto + o Copia e Cola + o botão.
          if (result.qrCodeBase64) {
            await tgPhoto(
              chatId,
              result.qrCodeBase64,
              "Pague com PIX — Loja Íntima VIP — R$ 19,90\n" +
                "Escaneie o QR Code no app do seu banco. " +
                `O QR Code vale ${PIX_VALID_MINUTES} minutos.`,
            );
          }
          await tgMessage(
            chatId,
            "Ou copie o código PIX abaixo e cole no app do seu banco:\n" +
              `<code>${result.qrCode}</code>\n\n` +
              "Pagou? Toque no botão para eu conferir:",
            checkButton(String(row.id)),
          );
          return json({ ok: true });
        }

        // Qualquer outra mensagem no privado: lembra o caminho.
        await tgMessage(
          chatId,
          "Para entrar no grupo VIP (R$ 19,90, pagamento único), " +
            "toque em /start.",
        );
        return json({ ok: true });
      }
    }

    // Qualquer outro tipo de update: ignora em silêncio.
    return json({ ok: true });
  } catch (e) {
    console.error(e);
    return json({ ok: true }); // nunca devolve erro para o Telegram
  }
});
