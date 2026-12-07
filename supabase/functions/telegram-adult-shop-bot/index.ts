// ============================================================================
// Loja Íntima — telegram-adult-shop-bot (Supabase Edge Function, Deno)
// Bot do Telegram que vende produtos adultos (sex shop) com pagamento
// via PIX do Mercado Pago. PROJETO SEPARADO do Elevart VIP: outro bot,
// outras tabelas (adult_products / adult_orders / adult_age_confirmations),
// outra função. Nada aqui fala de cursos ou de Elevart.
//
// IMPORTANTE — API usada: Orders API (POST /v1/orders), NÃO a Payments API
// (POST /v1/payments). É o mesmo fluxo que já funciona no telegram-vip-bot
// e no create-pix-payment: a credencial do aplicativo começa com APP_USR-
// e só funciona na Orders API. O Pix vai em 3 passos: (1) cria a ordem
// em modo MANUAL, sem transactions; (2) adiciona a transação Pix
// (payment_method id "pix" type "bank_transfer"); (3) processa a ordem,
// que devolve o QR Code. Cada passo usa a sua própria chave de
// idempotência.
//
// Como funciona:
//   1. O Telegram manda cada mensagem e cada toque de botão para cá
//      (webhook). A função responde 200 rapidinho para o Telegram não
//      mandar de novo.
//   2. /start no privado: primeiro o PORTÃO 18+ — "Este bot é só para
//      maiores de 18 anos" com botões [Sim, tenho 18+ | Não]. Se "Não",
//      encerra educadamente. Se "Sim", registra a confirmação em
//      adult_age_confirmations e mostra o menu.
//   3. Menu: catálogo por categoria → produto → botão "Comprar".
//   4. Botão "Comprar": cria a linha em adult_orders (status
//      awaiting_email) e pede o e-mail do comprador (o Mercado Pago
//      precisa dele para criar o Pix). O preço vem do banco, nunca do
//      Telegram.
//   5. Comprador manda o e-mail: cria a ordem Pix e devolve o QR Code
//      (foto) + o código Pix Copia e Cola + o botão "Já paguei".
//   6. Botão "Já paguei": consulta a ordem no Mercado Pago; se estiver
//      aprovada (processed + accredited), pede o endereço para combinar
//      a entrega pelo chat (o bot não calcula frete).
//   7. Comprador manda o endereço: o pedido fica registrado como
//      aprovado, com endereço, e o bot confirma que a entrega será
//      combinada pelo chat.
//
// Textos discretos: sem fotos de produtos, sem linguagem vulgar.
// O nome da loja é "Loja Íntima" (o Renato pode trocar depois).
//
// Segredos (nunca coloque no código):
//   TELEGRAM_ADULT_BOT_TOKEN — o token do NOVO bot (o Renato cria o
//     bot no BotFather e cola o token no Supabase, nunca no chat).
//     É OUTRO segredo, diferente do TELEGRAM_BOT_TOKEN do VIP.
//   TELEGRAM_ADULT_WEBHOOK_SECRET — opcional, mas recomendado: uma
//     senha inventada que o Telegram manda em todo webhook; se estiver
//     configurada, pedidos sem ela são recusados (403).
//   MERCADO_PAGO_ACCESS_TOKEN — já existe no Supabase (o mesmo do VIP).
//   SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY já vêm prontos em toda
//   Edge Function — não precisa configurar.
//
// Deploy: supabase functions deploy telegram-adult-shop-bot --no-verify-jwt
// (o Telegram não manda JWT: o webhook precisa ser PÚBLICO. A segurança
// aqui é o TELEGRAM_ADULT_WEBHOOK_SECRET, não o JWT.)
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const MP_ORDERS_API = "https://api.mercadopago.com/v1/orders";
const PIX_VALID_MINUTES = 30; // validade do QR Code
const SHOP_NAME = "Loja Íntima";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// --- Formatação -------------------------------------------------------------

function formatBRL(cents: number): string {
  return "R$ " + (cents / 100).toFixed(2).replace(".", ",");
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
  amountCents: number,
  productName: string,
): Promise<
  { orderId: string; qrCode: string; qrCodeBase64: string } | { error: string }
> {
  const amount = (amountCents / 100).toFixed(2);
  const description = `${SHOP_NAME} - ${productName}`;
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
      total_amount: amount,
      description,
      payer: sandboxPayer(email),
      processing_mode: "manual",
      // Pix é assíncrono: capture_mode "automatic" exige resultado
      // final imediato e o process devolve 422; "automatic_async"
      // aceita o estado intermediário (QR gerado, aguardando pagamento).
      capture_mode: "automatic_async",
      expiration_time: "PT30M", // validade da ordem: 30 minutos
      items: [{
        title: productName,
        unit_price: amount,
        quantity: 1,
        description,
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

// --- Catálogo ---------------------------------------------------------------
// Categorias com apelidos curtos (o callback_data do Telegram aceita no
// máximo 64 bytes, e o nome completo da categoria não caberia).
const CATEGORIES: { slug: string; label: string }[] = [
  { slug: "vib", label: "Vibradores" },
  { slug: "lub", label: "Lubrificantes e géis" },
  { slug: "ane", label: "Anéis" },
  { slug: "plu", label: "Plugs e bolinhas" },
  { slug: "lin", label: "Lingerie" },
  { slug: "ace", label: "Acessórios" },
  { slug: "pre", label: "Preservativos" },
];

function categoryLabel(slug: string): string {
  return CATEGORIES.find((c) => c.slug === slug)?.label ?? slug;
}

// --- Textos do bot (discretos, sem fotos explícitas) ------------------------

const AGE_GATE_TEXT =
  "🔞 <b>Este bot é só para maiores de 18 anos.</b>\n\n" +
  "Aqui você encontra produtos íntimos com total discrição: " +
  "embalagem neutra, sem nada escrito por fora, e atendimento privado.\n\n" +
  "Você confirma que tem <b>18 anos ou mais</b>?";

const AGE_GATE_BUTTONS = {
  inline_keyboard: [
    [{ text: "Sim, tenho 18 anos ou mais", callback_data: "age_yes" }],
    [{ text: "Não, sou menor de idade", callback_data: "age_no" }],
  ],
};

const AGE_NO_TEXT =
  "Sem problemas! Este bot é só para maiores de 18 anos.\n\n" +
  "Quando fizer 18 anos, pode voltar aqui. 😊";

const MENU_TEXT =
  "🛍️ Bem-vindo à <b>Loja Íntima</b>!\n\n" +
  "Escolha uma categoria para ver os produtos. " +
  "O pagamento é via PIX e a entrega é combinada aqui no chat, " +
  "com embalagem totalmente discreta.";

function menuKeyboard() {
  const rows = CATEGORIES.map((c) => [{
    text: c.label,
    callback_data: `cat:${c.slug}`,
  }]);
  rows.push([{ text: "❓ Ajuda", callback_data: "help" }]);
  return { inline_keyboard: rows };
}

const HELP_TEXT =
  "❓ <b>Como funciona a Loja Íntima</b>\n\n" +
  "1️⃣ Escolha uma categoria e depois o produto.\n" +
  "2️⃣ Toque em \"Comprar\" e me mande o seu e-mail.\n" +
  "3️⃣ Pague com PIX (QR Code ou Copia e Cola).\n" +
  "4️⃣ Toque em \"Já paguei\" e me mande o endereço de entrega.\n\n" +
  "📦 A entrega é combinada aqui no chat, com embalagem neutra " +
  "e sem nenhuma identificação por fora.\n\n" +
  "Para voltar ao catálogo, toque em /catalogo.";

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
  const { data } = await admin.from("adult_age_confirmations")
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
    tgToken = Deno.env.get("TELEGRAM_ADULT_BOT_TOKEN") ?? "";
    if (!tgToken) {
      console.error(
        "telegram-adult-shop-bot: falta o segredo TELEGRAM_ADULT_BOT_TOKEN",
      );
      return json({ error: "Bot não configurado." }, 500);
    }
    const accessToken = Deno.env.get("MERCADO_PAGO_ACCESS_TOKEN") ?? "";
    if (!accessToken) {
      console.error(
        "telegram-adult-shop-bot: falta MERCADO_PAGO_ACCESS_TOKEN",
      );
      return json({ error: "Pagamento não configurado." }, 500);
    }

    // --- Segurança do webhook: o Telegram manda o segredo no header. ---
    const webhookSecret = Deno.env.get("TELEGRAM_ADULT_WEBHOOK_SECRET") ?? "";
    if (webhookSecret) {
      const got = req.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "";
      if (got !== webhookSecret) return json({ error: "Forbidden" }, 403);
    } else {
      console.warn(
        "telegram-adult-shop-bot: TELEGRAM_ADULT_WEBHOOK_SECRET não " +
          "configurado — qualquer um pode chamar este webhook.",
      );
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const update = await req.json() as Record<string, unknown>;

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

      // Portão 18+: "Sim" — registra e mostra o menu.
      if (data === "age_yes") {
        const { error } = await admin.from("adult_age_confirmations")
          .upsert({
            telegram_user_id: fromId,
            telegram_username: callback.from?.username ?? null,
            confirmed_at: new Date().toISOString(),
          });
        if (error) {
          console.error("adult_age_confirmations upsert failed", error.message);
        }
        await tg("answerCallbackQuery", { callback_query_id: callback.id });
        await tgMessage(
          chatId,
          "Perfeito! 🔞 Sua idade foi confirmada.\n\n" + MENU_TEXT,
          menuKeyboard(),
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
        await tgMessage(chatId, HELP_TEXT, menuKeyboard());
        return json({ ok: true });
      }

      // Categoria → lista os produtos dela.
      if (data.startsWith("cat:")) {
        const slug = data.slice("cat:".length);
        const { data: products } = await admin.from("adult_products")
          .select("id, name, price_cents")
          .eq("category", categoryLabel(slug))
          .eq("active", true)
          .order("price_cents", { ascending: true });
        await tg("answerCallbackQuery", { callback_query_id: callback.id });
        if (!products?.length) {
          await tgMessage(
            chatId,
            "Nenhum produto nessa categoria no momento. Escolha outra:",
            menuKeyboard(),
          );
          return json({ ok: true });
        }
        const rows = products.map((p) => [{
          text: `${p.name} — ${formatBRL(p.price_cents as number)}`,
          callback_data: `prod:${p.id}`,
        }]);
        rows.push([{ text: "⬅️ Voltar ao menu", callback_data: "menu" }]);
        await tgMessage(
          chatId,
          `<b>${categoryLabel(slug)}</b>\n\nToque no produto para ver os detalhes:`,
          { inline_keyboard: rows },
        );
        return json({ ok: true });
      }

      // Voltar ao menu.
      if (data === "menu") {
        await tg("answerCallbackQuery", { callback_query_id: callback.id });
        await tgMessage(chatId, MENU_TEXT, menuKeyboard());
        return json({ ok: true });
      }

      // Produto → detalhes + botão Comprar.
      if (data.startsWith("prod:")) {
        const productId = data.slice("prod:".length);
        const { data: product } = await admin.from("adult_products")
          .select("id, name, description, price_cents, category")
          .eq("id", productId)
          .eq("active", true)
          .maybeSingle();
        await tg("answerCallbackQuery", { callback_query_id: callback.id });
        if (!product) {
          await tgMessage(
            chatId,
            "Esse produto não está mais disponível. Escolha outro:",
            menuKeyboard(),
          );
          return json({ ok: true });
        }
        await tgMessage(
          chatId,
          `<b>${product.name}</b>\n` +
            `${product.description}\n\n` +
            `💰 <b>${formatBRL(product.price_cents as number)}</b> — pagamento via PIX\n` +
            `📦 Entrega combinada aqui no chat, embalagem discreta.`,
          {
            inline_keyboard: [[
              {
                text: `Comprar — ${formatBRL(product.price_cents as number)}`,
                callback_data: `buy:${product.id}`,
              },
            ], [
              { text: "⬅️ Voltar", callback_data: `cat:${CATEGORIES.find((c) => c.label === product.category)?.slug ?? "menu"}` },
            ]],
          },
        );
        return json({ ok: true });
      }

      // "Comprar" — cria o pedido e pede o e-mail.
      if (data.startsWith("buy:")) {
        const productId = data.slice("buy:".length);
        // Já tem um pagamento pendente? Reaproveita o botão de conferir.
        const { data: pending } = await admin.from("adult_orders")
          .select("id, order_id, product_name")
          .eq("telegram_user_id", fromId)
          .eq("status", "pending")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (pending?.order_id) {
          await tg("answerCallbackQuery", { callback_query_id: callback.id });
          await tgMessage(
            chatId,
            `Você já tem um pagamento pendente (${pending.product_name}). ` +
              "Use o QR Code que te mandei — ele vale 30 minutos. " +
              "Pagou? Toque no botão:",
            checkButton(String(pending.id)),
          );
          return json({ ok: true });
        }

        const { data: product } = await admin.from("adult_products")
          .select("id, name, price_cents")
          .eq("id", productId)
          .eq("active", true)
          .maybeSingle();
        if (!product) {
          await tg("answerCallbackQuery", { callback_query_id: callback.id });
          await tgMessage(
            chatId,
            "Esse produto não está mais disponível. Escolha outro:",
            menuKeyboard(),
          );
          return json({ ok: true });
        }
        const { data: row, error: rowError } = await admin
          .from("adult_orders")
          .insert({
            telegram_user_id: fromId,
            telegram_username: callback.from?.username ?? null,
            product_id: product.id,
            product_name: product.name,
            amount_cents: product.price_cents,
            status: "awaiting_email",
          })
          .select("id")
          .single();
        if (rowError || !row) {
          console.error("adult_orders insert failed", rowError?.message);
          await tg("answerCallbackQuery", { callback_query_id: callback.id });
          await tgMessage(
            chatId,
            "Não consegui começar sua compra agora. Tente de novo em instantes.",
          );
          return json({ ok: true });
        }
        await tg("answerCallbackQuery", { callback_query_id: callback.id });
        await tgMessage(
          chatId,
          `Ótimo! Você escolheu <b>${product.name}</b> — ` +
            `${formatBRL(product.price_cents as number)}.\n\n` +
            "Para gerar o seu PIX, me manda o seu <b>e-mail</b> " +
            "aqui na conversa (é ele que identifica o pagamento).",
        );
        return json({ ok: true });
      }

      // "Já paguei" — confere a ordem no Mercado Pago.
      if (data.startsWith("check:")) {
        const rowId = data.slice("check:".length);
        const { data: row } = await admin.from("adult_orders")
          .select("id, order_id, status, product_name")
          .eq("id", rowId)
          .maybeSingle();
        if (!row?.order_id) {
          await tg("answerCallbackQuery", {
            callback_query_id: callback.id,
            text: "Não achei esse pagamento. Toque em Comprar de novo.",
          });
          return json({ ok: true });
        }
        // Já liberado antes? Pede o endereço de novo, sem cobrar de novo.
        if (row.status === "awaiting_address") {
          await tg("answerCallbackQuery", { callback_query_id: callback.id });
          await tgMessage(
            chatId,
            "Seu pagamento já estava aprovado! 🎉\n\n" +
              "Agora me manda o <b>endereço de entrega</b> aqui na " +
              "conversa (rua, número, bairro e cidade) para combinarmos " +
              "a entrega.",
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
          // Aprovado: pede o endereço para combinar a entrega.
          await admin.from("adult_orders").update({
            status: "awaiting_address",
            paid_at: new Date().toISOString(),
          }).eq("id", rowId);
          await tg("answerCallbackQuery", { callback_query_id: callback.id });
          await tgMessage(
            chatId,
            "Pagamento aprovado! 🎉\n\n" +
              `Seu pedido (${row.product_name}) está confirmado.\n\n` +
              "Agora me manda o <b>endereço de entrega</b> aqui na " +
              "conversa (rua, número, bairro e cidade) para combinarmos " +
              "a entrega. A embalagem é totalmente discreta, sem " +
              "nenhuma identificação por fora.",
          );
          return json({ ok: true });
        }

        if (["cancelled", "canceled", "expired"].includes(
          String(order.status ?? ""),
        )) {
          await admin.from("adult_orders").update({
            status: order.status === "expired" ? "expired" : "cancelled",
          }).eq("id", rowId);
          await tg("answerCallbackQuery", {
            callback_query_id: callback.id,
            text: "Esse PIX expirou ou foi cancelado. Toque em Comprar para gerar outro.",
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

      // Mensagem dentro de um grupo: este bot não atende em grupo.
      if (chatType === "group" || chatType === "supergroup") {
        return json({ ok: true }); // ignora em silêncio
      }

      // Conversa privada.
      if (chatType === "private") {
        // /start — portão 18+ (ou menu, se já confirmou).
        if (text === "/start") {
          if (await ageConfirmed(admin, message.from.id)) {
            await tgMessage(chatId, MENU_TEXT, menuKeyboard());
          } else {
            await tgMessage(chatId, AGE_GATE_TEXT, AGE_GATE_BUTTONS);
          }
          return json({ ok: true });
        }

        // /catalogo — menu (só depois do portão 18+).
        if (text === "/catalogo") {
          if (await ageConfirmed(admin, message.from.id)) {
            await tgMessage(chatId, MENU_TEXT, menuKeyboard());
          } else {
            await tgMessage(chatId, AGE_GATE_TEXT, AGE_GATE_BUTTONS);
          }
          return json({ ok: true });
        }

        // /ajuda — explica como funciona (só depois do portão 18+).
        if (text === "/ajuda") {
          if (await ageConfirmed(admin, message.from.id)) {
            await tgMessage(chatId, HELP_TEXT, menuKeyboard());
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

        // E-mail: é a resposta do passo "Comprar".
        if (looksLikeEmail(text)) {
          const { data: row } = await admin.from("adult_orders")
            .select("id, status, product_name, amount_cents")
            .eq("telegram_user_id", message.from.id)
            .eq("status", "awaiting_email")
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          if (!row) {
            await tgMessage(
              chatId,
              "Para comprar, toque em /catalogo, escolha uma categoria " +
                "e depois o produto.",
            );
            return json({ ok: true });
          }

          // Atualiza o e-mail e cria o Pix.
          await admin.from("adult_orders").update({ email: text }).eq(
            "id",
            row.id,
          );
          const result = await createPixOrder(
            accessToken,
            String(row.id),
            text,
            row.amount_cents as number,
            row.product_name as string,
          );
          if ("error" in result) {
            await admin.from("adult_orders").update({ status: "cancelled" })
              .eq("id", row.id);
            await tgMessage(
              chatId,
              "Não consegui gerar o PIX agora. Tente de novo em instantes.",
            );
            return json({ ok: true });
          }
          await admin.from("adult_orders").update({
            order_id: result.orderId,
            qr_code: result.qrCode,
            qr_code_base64: result.qrCodeBase64,
            status: "pending",
          }).eq("id", row.id);

          // Manda o QR Code como foto + o Copia e Cola + o botão.
          if (result.qrCodeBase64) {
            await tgPhoto(
              chatId,
              result.qrCodeBase64,
              `Pague com PIX — ${SHOP_NAME} — ${row.product_name} — ` +
                `${formatBRL(row.amount_cents as number)}\n` +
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

        // Endereço: é a resposta do passo "pagamento aprovado".
        const { data: addressRow } = await admin.from("adult_orders")
          .select("id, product_name, amount_cents")
          .eq("telegram_user_id", message.from.id)
          .eq("status", "awaiting_address")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (addressRow && text.length >= 8) {
          await admin.from("adult_orders").update({
            delivery_address: text,
            status: "approved",
          }).eq("id", addressRow.id);
          await tgMessage(
            chatId,
            "Pedido confirmado! 🎉\n\n" +
              `📦 <b>${addressRow.product_name}</b> — ` +
              `${formatBRL(addressRow.amount_cents as number)}\n` +
              `📍 Entrega em: ${text}\n\n` +
              "A entrega será combinada aqui no chat. " +
              "Obrigado pela confiança!",
          );
          return json({ ok: true });
        }

        // Qualquer outra mensagem no privado: lembra o caminho.
        await tgMessage(
          chatId,
          "Para ver os produtos, toque em /catalogo. " +
            "Para saber como funciona, toque em /ajuda.",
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
