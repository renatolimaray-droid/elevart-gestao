// ============================================================================
// Elevart — get-aula-url (Supabase Edge Function)
// Devolve URL assinada (2h) de uma videoaula do bucket PRIVADO
// "aulas-privadas", somente para usuário LOGADO.
//
// Segurança:
// - Deploy COM verificação de JWT (NÃO usar --no-verify-jwt): sem
//   sessão válida a chamada nem chega aqui (401 da plataforma);
//   além disso conferimos o usuário com auth.getUser().
// - Nome de arquivo validado contra lista branca de prefixos e
//   formato estrito (sem "..", sem "/", só .mp4) — o cliente não
//   escolhe caminho arbitrário no Storage.
// - Service role só no servidor (variável de ambiente da função),
//   nunca no cliente. URL assinada expira em 2 horas.
//
// PARA VENDER DEPOIS (pagamento): inserir aqui, antes de assinar,
// a checagem de compra/assinatura do usuário (ex.: tabela
// course_access user_id+curso com status approved, padrão das
// apostilas/escola). Nada nas páginas precisa mudar.
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const BUCKET = "aulas-privadas";
const URL_VALID_SECONDS = 7200; // 2 horas
// Prefixos permitidos: Universidade (aula-*), Matemática (matematica-*) e Inglês Método UP (ingles-up-*).
const NOME_VALIDO = /^(aula|matematica|ingles-up)-[a-z0-9-]+\.mp4$/;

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
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return json({ error: "Entre na sua conta para assistir." }, 401);
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Usuário logado de verdade? (token válido e não expirado)
    const { data: userData, error: userError } = await admin.auth.getUser(
      authHeader.replace("Bearer ", ""),
    );
    if (userError || !userData?.user) {
      return json({ error: "Entre na sua conta para assistir." }, 401);
    }

    const body = await req.json() as { file?: string };
    const file = (body.file ?? "").trim();
    if (!NOME_VALIDO.test(file)) {
      return json({ error: "Aula não encontrada." }, 404);
    }

    // TODO(venda): checar aqui se userData.user.id comprou o curso
    // do arquivo (matematica-* x aula-* x ingles-up-*) antes de assinar.

    const { data, error } = await admin.storage
      .from(BUCKET)
      .createSignedUrl(file, URL_VALID_SECONDS);
    if (error || !data?.signedUrl) {
      return json({ error: "Aula não encontrada." }, 404);
    }
    return json({ url: data.signedUrl, expiresIn: URL_VALID_SECONDS });
  } catch (_e) {
    return json({ error: "Erro ao liberar a aula. Tente de novo." }, 500);
  }
});
