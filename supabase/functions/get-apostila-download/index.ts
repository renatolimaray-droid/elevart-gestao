// ============================================================================
// Método Elevart — get-apostila-download (Supabase Edge Function)
// Devolve o link de download de uma apostila já paga.
//
// Como funciona: a página de venda só chama esta função depois que
// check-apostila-payment devolveu "approved". A função confere (com
// a chave de serviço, passando por cima do RLS) se o pedido existe
// e está com status "approved" — e só então gera uma URL assinada
// do Supabase Storage, válida por 1 hora, para o PDF da apostila.
//
// Por que é seguro: o PDF fica no bucket PRIVADO "apostilas" —
// ninguém baixa sem passar por aqui. O id do pedido é um UUID
// aleatório (não dá para adivinhar) e o pedido precisa estar pago.
// A URL assinada expira em 1 hora: depois disso, a página pede
// outra (o pedido continua aprovado para sempre — o aluno baixa de
// novo quando quiser, enquanto o arquivo existir no bucket).
//
// O nome do arquivo vem da tabela apostila_products (storage_path),
// nunca do navegador — o comprador não escolhe o que baixar.
//
// Deploy: supabase functions deploy get-apostila-download
// (USA verificação de JWT — não marque --no-verify-jwt.)
// Antes do deploy: criar o bucket privado "apostilas" no Storage e
// subir os 4 PDFs (veja supabase/COMO_LIGAR_APOSTILAS.md).
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const BUCKET = "apostilas";
const URL_VALID_SECONDS = 3600; // 1 hora — tempo para baixar e guardar o PDF.

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  try {
    const body = await req.json() as { apostilaOrderId?: string };
    const orderId = (body.apostilaOrderId ?? "").trim();
    if (!orderId) return json({ error: "Informe o pedido." }, 400);

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // --- O pedido existe e está pago? ---
    const { data: order, error: orderError } = await admin
      .from("apostila_orders")
      .select("id, apostila_slug, status")
      .eq("id", orderId)
      .maybeSingle();
    if (orderError || !order) {
      return json({ error: "Pedido não encontrado." }, 404);
    }
    if (order.status !== "approved") {
      return json(
        { error: "Pagamento ainda não confirmado para este pedido." },
        403,
      );
    }

    // --- Qual arquivo? (vem do catálogo, nunca do navegador) ---
    const { data: product, error: productError } = await admin
      .from("apostila_products")
      .select("slug, title, storage_path")
      .eq("slug", order.apostila_slug)
      .maybeSingle();
    if (productError || !product?.storage_path) {
      return json({ error: "Apostila não encontrada no catálogo." }, 404);
    }

    // --- URL assinada, válida por 1 hora. ---
    const { data: signed, error: signError } = await admin.storage
      .from(BUCKET)
      .createSignedUrl(product.storage_path as string, URL_VALID_SECONDS);
    if (signError || !signed?.signedUrl) {
      console.error(
        "createSignedUrl failed",
        signError?.message ?? "",
        product.storage_path,
      );
      return json(
        {
          error:
            "Não consegui gerar o link de download. O arquivo ainda não foi enviado ao armazenamento — fale com o Renato.",
        },
        500,
      );
    }

    // A URL assinada vem relativa ("/storage/v1/object/sign/..."):
    // devolve a URL completa para o navegador baixar direto.
    const base = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "");
    return json({
      download_url: base + signed.signedUrl,
      file_name: product.storage_path as string,
      title: product.title as string,
      expires_in_seconds: URL_VALID_SECONDS,
    });
  } catch (e) {
    console.error(e);
    return json({ error: "Erro interno ao gerar o download." }, 500);
  }
});
