// ============================================================================
// Elevart — gerar-video-ia (Supabase Edge Function)
// Vídeo IA do Afinador: vídeo curto do Google (Gemini Omni Flash na
// Gemini API — o Veo saiu da Gemini API em out/2026 e ficou só na
// plataforma enterprise; Omni usa a MESMA chave GEMINI_API_KEY do Lyria).
// PREPARADO em 2026-12-17; só funciona depois de: (1) segredo
// GEMINI_API_KEY + billing Google, (2) schema-servidor-ia.sql rodado,
// (3) deploy COM verificação de JWT, (4) validar modelo/endpoint num
// teste real e só então ligar o segredo VIDEO_IA_LIGADO=1.
//
// Segurança / dinheiro:
// - Chave do Google vive SÓ aqui (segredo), nunca no navegador.
// - Exige usuário LOGADO. 4 créditos por vídeo (desenho), RESERVADOS
//   antes e DEVOLVIDOS se falhar — erro não cobra aluno.
// - Custo estimado Google (Omni 1.2 Flash, 720p): ~US$ 0,07/s,
//   ou seja ~US$ 0,56 num vídeo de 8s. Sem VIDEO_IA_LIGADO=1 (ou sem
//   chave/tabelas): 503 "nao-configurado" e a tela mostra
//   "em preparação" — nada é cobrado, nenhum botão falso.
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};
const MAX_POR_DIA = 10;
const CREDITOS = Number(Deno.env.get("VIDEO_IA_CREDITOS") ?? "4");

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
const naoConfigurado = () => json({
  codigo: "nao-configurado",
  error: "Vídeo IA em preparação: falta ligar a chave do servidor e testar.",
}, 503);

// Procura o vídeo (base64) na resposta do Google sem depender de um
// único formato (mesmo padrão do acharAudio do Lyria).
function acharVideo(node: unknown): { data: string; mime: string } | null {
  if (!node || typeof node !== "object") return null;
  const o = node as Record<string, unknown>;
  const mime = String(o.mimeType ?? o.mime_type ?? "");
  const data = o.data;
  if (typeof data === "string" && data.length > 1000 &&
      (mime.startsWith("video/") || o.type === "video")) {
    return { data, mime: mime || "video/mp4" };
  }
  for (const v of Object.values(o)) {
    const achou = acharVideo(v);
    if (achou) return achou;
  }
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const apiKey = Deno.env.get("GEMINI_API_KEY");
    // Trava dupla: mesmo com a chave do Lyria colocada, o Vídeo IA só
    // liga depois do teste real validar modelo/endpoint/custo.
    if (!apiKey || Deno.env.get("VIDEO_IA_LIGADO") !== "1") {
      return naoConfigurado();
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
      acao?: string; prompt?: string; formato?: string; duracao?: number;
    };
    if (body.acao === "status") {
      const { error } = await admin.from("servidor_tarefas")
        .select("id", { head: true, count: "exact" }).limit(1);
      if (error) return naoConfigurado();
      return json({ ok: true });
    }
    const prompt = (body.prompt ?? "").trim().slice(0, 500);
    if (prompt.length < 10) {
      return json({ error: "Descreva o vídeo com mais detalhe." }, 400);
    }
    const formato = body.formato === "16:9" ? "16:9" : "9:16";
    const duracao = body.duracao === 4 ? 4 : 8;

    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const { count, error: countError } = await admin.from("servidor_tarefas")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId).eq("tipo", "video-ia")
      .gte("criado_em", hoje.toISOString());
    if (countError) return naoConfigurado();
    if ((count ?? 0) >= MAX_POR_DIA) {
      return json({ error: "Limite de vídeos de hoje atingido. Volte amanhã." }, 429);
    }

    // Reserva os créditos (update otimista, igual ao Lyria).
    const { data: conta } = await admin.from("musica_creditos")
      .select("saldo").eq("user_id", userId).maybeSingle();
    const saldo = conta?.saldo ?? 0;
    if (saldo < CREDITOS) {
      return json({
        codigo: "sem-creditos",
        error: "Sem créditos: cada vídeo usa " + CREDITOS + " créditos.",
      }, 402);
    }
    const { data: debitado } = await admin.from("musica_creditos")
      .update({ saldo: saldo - CREDITOS }).eq("user_id", userId)
      .eq("saldo", saldo).select("saldo");
    if (!debitado?.length) {
      return json({ codigo: "sem-creditos", error: "Sem créditos." }, 402);
    }
    const devolver = async () => {
      const { data: atual } = await admin.from("musica_creditos")
        .select("saldo").eq("user_id", userId).maybeSingle();
      if (atual) {
        await admin.from("musica_creditos")
          .update({ saldo: atual.saldo + CREDITOS }).eq("user_id", userId);
      }
    };

    const texto =
      "Crie um vídeo original em formato " + formato + ", " + duracao +
      " segundos, 720p. Cena: " + prompt +
      ". Não imite nenhum artista, marca nem vídeo existente.";
    const modelo = Deno.env.get("VIDEO_IA_MODEL") ?? "gemini-omni-1.2-flash";
    let video: { data: string; mime: string } | null = null;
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
      video = acharVideo(await resp.json());
      if (!video) throw new Error("sem-video");
    } catch (_e) {
      await devolver();
      return json({
        error: "A IA não conseguiu criar agora. Seus créditos foram devolvidos; tente de novo.",
      }, 502);
    }

    await admin.from("servidor_tarefas").insert({
      user_id: userId, tipo: "video-ia", creditos: CREDITOS,
      detalhe: formato + "-" + duracao + "s-" + modelo,
    });
    return json({
      videoBase64: video.data,
      mimeType: video.mime,
      creditosRestantes: saldo - CREDITOS,
    });
  } catch (_e) {
    return json({ error: "Erro inesperado. Nada foi cobrado." }, 500);
  }
});
