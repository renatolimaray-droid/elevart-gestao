// ============================================================================
// Elevart — gerar-musica-lyria (Supabase Edge Function)
// SongStarter IA do Afinador: gera música completa com o Lyria (Google
// Gemini API) a partir da ideia do aluno. PREPARADO em 2026-12-17;
// só funciona depois de: (1) segredo GEMINI_API_KEY configurado,
// (2) schema-musica-ia.sql rodado, (3) deploy COM verificação de JWT.
//
// Segurança / dinheiro:
// - A chave do Google vive SÓ aqui (segredo da função), nunca no
//   navegador. O cliente manda apenas prompt/estilo com a sessão dele.
// - Exige usuário LOGADO (JWT + auth.getUser()).
// - 1 crédito = 1 música. Crédito é RESERVADO antes da chamada ao
//   Google e DEVOLVIDO se a geração falhar — erro não cobra aluno.
// - Custo Google: ~US$ 0,10 por música (lyria-4, pago, sem tier
//   grátis; cada edição também cobra — aqui só geramos, sem editar).
// - Limites: prompt até 500 letras, estilo em lista branca, teto de
//   gerações/dia por usuário (protege a conta do Renato de abuso).
// - Sem GEMINI_API_KEY ou sem tabelas: 503 "nao-configurado" e a tela
//   mostra "em preparação" — nada é cobrado, nenhum botão falso.
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const ESTILOS: Record<string, string> = {
  pop: "pop brasileiro moderno",
  sertanejo: "sertanejo universitário romântico",
  bossa: "bossa nova / MPB suave",
  rock: "rock brasileiro",
  jazz: "jazz com harmonia rica",
  gospel: "gospel contemporâneo emocionante",
  forro: "forró nordestino animado",
};
const MAX_POR_DIA = 20;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Procura o áudio (base64) na resposta do Google sem depender de um
// único formato: Interactions API e generateContent mudam de desenho.
function acharAudio(node: unknown): { data: string; mime: string } | null {
  if (!node || typeof node !== "object") return null;
  const o = node as Record<string, unknown>;
  const mime = String(o.mimeType ?? o.mime_type ?? "");
  const data = o.data;
  if (typeof data === "string" && data.length > 1000 &&
      (mime.startsWith("audio/") || o.type === "audio")) {
    return { data, mime: mime || "audio/mpeg" };
  }
  for (const v of Object.values(o)) {
    const achou = acharAudio(v);
    if (achou) return achou;
  }
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  try {
    const apiKey = Deno.env.get("GEMINI_API_KEY");
    if (!apiKey) {
      return json({
        codigo: "nao-configurado",
        error: "SongStarter IA em preparação: falta a chave do servidor.",
      }, 503);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return json({ error: "Entre na sua conta Elevart." }, 401);
    }
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const { data: userData, error: userError } = await admin.auth.getUser(
      authHeader.replace("Bearer ", ""),
    );
    if (userError || !userData?.user) {
      return json({ error: "Sessão vencida: entre de novo." }, 401);
    }
    const userId = userData.user.id;

    const body = await req.json().catch(() => ({})) as {
      prompt?: string; estilo?: string; vocal?: string;
    };
    const prompt = (body.prompt ?? "").trim().slice(0, 500);
    const estilo = ESTILOS[body.estilo ?? ""] ?? ESTILOS.pop;
    const instrumental = body.vocal === "instrumental";
    if (prompt.length < 10) {
      return json({ error: "Descreva sua ideia com mais detalhe." }, 400);
    }

    // Teto diário por usuário (anti-abuso da conta paga do Google).
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const { count, error: countError } = await admin
      .from("musica_geracoes")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .gte("criado_em", hoje.toISOString());
    if (countError) {
      return json({ codigo: "nao-configurado",
        error: "SongStarter IA em preparação: falta ligar as tabelas." }, 503);
    }
    if ((count ?? 0) >= MAX_POR_DIA) {
      return json({ error: "Limite de músicas de hoje atingido. Volte amanhã." }, 429);
    }

    // Reserva 1 crédito (update otimista: só debita se o saldo lido
    // ainda for o mesmo — duas abas não gastam o mesmo crédito).
    const { data: conta } = await admin
      .from("musica_creditos").select("saldo").eq("user_id", userId)
      .maybeSingle();
    const saldo = conta?.saldo ?? 0;
    if (saldo < 1) {
      return json({ codigo: "sem-creditos",
        error: "Sem créditos: cada música usa 1 crédito." }, 402);
    }
    const { data: debitado } = await admin
      .from("musica_creditos").update({ saldo: saldo - 1 })
      .eq("user_id", userId).eq("saldo", saldo).select("saldo");
    if (!debitado?.length) {
      return json({ codigo: "sem-creditos",
        error: "Sem créditos: cada música usa 1 crédito." }, 402);
    }
    const devolver = async () => {
      const { data: atual } = await admin
        .from("musica_creditos").select("saldo").eq("user_id", userId)
        .maybeSingle();
      if (atual) {
        await admin.from("musica_creditos")
          .update({ saldo: atual.saldo + 1 }).eq("user_id", userId);
      }
    };

    const texto =
      `Crie uma música original em português brasileiro, estilo ${estilo}. ` +
      `Ideia do aluno: ${prompt}. ` +
      (instrumental
        ? "Instrumental, sem voz cantada. "
        : "Com voz cantada em português, refrão marcante. ") +
      "Não imite nenhum artista nem música existente.";
    const modelo = Deno.env.get("LYRIA_MODEL") ?? "lyria-4";

    let audio: { data: string; mime: string } | null = null;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 270_000);
      const resp = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/interactions",
        {
          method: "POST",
          signal: ctrl.signal,
          headers: {
            "x-goog-api-key": apiKey,
            "Api-Revision": "2026-05-20",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ model: modelo, input: texto }),
        },
      );
      clearTimeout(timer);
      if (!resp.ok) throw new Error("google-" + resp.status);
      audio = acharAudio(await resp.json());
      if (!audio) throw new Error("sem-audio");
    } catch (_e) {
      await devolver();
      return json({
        error: "A IA não conseguiu criar agora. Seu crédito foi devolvido; tente de novo.",
      }, 502);
    }

    await admin.from("musica_geracoes").insert({
      user_id: userId, estilo: body.estilo ?? "pop",
      instrumental, modelo,
    });
    return json({
      audioBase64: audio.data,
      mimeType: audio.mime,
      creditosRestantes: saldo - 1,
    });
  } catch (_e) {
    return json({ error: "Erro inesperado. Nada foi cobrado." }, 500);
  }
});
