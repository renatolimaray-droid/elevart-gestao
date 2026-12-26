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
// VENDA (2026-12-14, R$ 49,90 aprovado por Renato): videoaula da
// Universidade (aula-*) só assina para quem tem linha em
// curso_acessos (curso='universidade') ou é admin. Matemática
// (matematica-*) e Inglês (ingles-up-*) seguem só com login.
//
// DONO (2026-12-26, pedido de Renato "libera as outras aulas"):
// o e-mail do dono, conferido no JWT pelo auth.getUser(), também
// libera — mesmo se o perfil dele não estiver com role='admin'
// (cadastro novo nasce aluno). Aluno sem pago segue 403 e sem
// login segue 401.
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

    // Trava de compra da Universidade: aula-* exige acesso pago.
    if (file.startsWith("aula-")) {
      const DONO_EMAIL = "renatolimaray@gmail.com";
      const ehDono = (userData.user.email ?? "").toLowerCase() === DONO_EMAIL;
      const { data: perfil } = await admin
        .from("profiles")
        .select("role")
        .eq("id", userData.user.id)
        .maybeSingle();
      if (!ehDono && perfil?.role !== "admin") {
        const { data: acesso } = await admin
          .from("curso_acessos")
          .select("curso")
          .eq("user_id", userData.user.id)
          .eq("curso", "universidade")
          .maybeSingle();
        if (!acesso) {
          return json(
            {
              error:
                "Esta aula faz parte do acesso pago da Universidade Digital (R$ 49,90, pagamento único).",
              codigo: "sem-acesso",
            },
            403,
          );
        }
      }
    }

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
