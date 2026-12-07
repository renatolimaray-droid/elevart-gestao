// ============================================================================
// Escola Matemática Brutal — validate-escola-license (Supabase Edge Function)
// Valida o código de acesso digitado na abertura do sistema.
// Devolve { valid: true, expires_at } ou { valid: false, reason }.
//
// NÃO usa verificação de JWT (--no-verify-jwt): o sistema é aberto por
// escolas que não têm login no Supabase — o código É a credencial.
// Por isso a função só devolve o essencial (válido/não, validade):
// nunca lista códigos nem devolve dados de outros compradores.
//
// Segurança: a tabela escola_licenses tem RLS ativado e NENHUMA
// política de leitura — só esta função (service_role) consulta os
// códigos. Um código expirado é marcado como "expired" na hora.
//
// Deploy: supabase functions deploy validate-escola-license --no-verify-jwt
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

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
    const body = await req.json() as { code?: string };
    // Normaliza: maiúsculas, sem espaços — o código é digitado à mão.
    const code = (body.code ?? "").trim().toUpperCase().replace(/\s+/g, "");
    if (!code) return json({ valid: false, reason: "empty" });
    if (!code.startsWith("ESCOLA-")) {
      return json({ valid: false, reason: "invalid_format" });
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: lic, error } = await admin
      .from("escola_licenses")
      .select("code, status, expires_at, buyer_name")
      .eq("code", code)
      .maybeSingle();
    if (error || !lic) {
      return json({ valid: false, reason: "not_found" });
    }
    if (lic.status === "revoked") {
      return json({ valid: false, reason: "revoked" });
    }
    if (new Date(lic.expires_at as string) <= new Date()) {
      if (lic.status === "active") {
        await admin.from("escola_licenses").update({ status: "expired" })
          .eq("code", code);
      }
      return json({
        valid: false,
        reason: "expired",
        expires_at: lic.expires_at,
      });
    }
    return json({
      valid: true,
      expires_at: lic.expires_at,
      buyer_name: lic.buyer_name ?? null,
    });
  } catch (e) {
    console.error(e);
    return json({ valid: false, reason: "error" }, 500);
  }
});
