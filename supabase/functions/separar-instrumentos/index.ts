// ============================================================================
// Elevart — separar-instrumentos (Supabase Edge Function)
// Separador do Afinador: separa voz/bateria/baixo/resto com Demucs
// hospedado no Replicate. PREPARADO em 2026-12-17; só funciona depois de:
// (1) segredo REPLICATE_API_TOKEN, (2) schema-servidor-ia.sql rodado
// (bucket privado "servidor-ia" + tabela de tarefas; créditos reusam
// musica_creditos do SongStarter IA), (3) deploy COM verificação de JWT,
// (4) 1 teste real aprovado pelo Renato.
//
// Segurança / dinheiro:
// - Token do Replicate vive SÓ aqui (segredo), nunca no navegador.
// - Exige usuário LOGADO; o arquivo tem que estar na pasta do próprio
//   usuário no bucket (caminho começa com o user_id dele).
// - 1 crédito = 1 música, RESERVADO antes e DEVOLVIDO se falhar.
// - Custo estimado Replicate (Demucs): ~US$ 0,02–0,05 por música.
// - {acao:"status"} responde antes de qualquer upload: sem token/tabelas
//   devolve 503 "nao-configurado" e a tela mostra "em preparação" —
//   nenhum arquivo sai do aparelho, nada é cobrado, nenhum botão falso.
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};
const MAX_POR_DIA = 20;
const NOMES: Record<string, string> = {
  vocals: "Voz", drums: "Bateria", bass: "Baixo", other: "Resto (harmonia)",
  instrumental: "Instrumental", no_vocals: "Instrumental",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
const naoConfigurado = () => json({
  codigo: "nao-configurado",
  error: "Separador em preparação: falta ligar o servidor.",
}, 503);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const token = Deno.env.get("REPLICATE_API_TOKEN");
    if (!token) return naoConfigurado();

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
      acao?: string; caminho?: string; modo?: string;
    };
    if (body.acao === "status") {
      // Confirma que as tabelas existem antes de o aluno enviar arquivo.
      const { error } = await admin.from("servidor_tarefas")
        .select("id", { head: true, count: "exact" }).limit(1);
      if (error) return naoConfigurado();
      return json({ ok: true });
    }
    const caminho = String(body.caminho ?? "");
    if (!caminho.startsWith(userId + "/") || caminho.includes("..")) {
      return json({ error: "Arquivo inválido." }, 400);
    }
    const modo = body.modo === "2" ? "2" : "4";

    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const { count, error: countError } = await admin.from("servidor_tarefas")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId).eq("tipo", "separador")
      .gte("criado_em", hoje.toISOString());
    if (countError) return naoConfigurado();
    if ((count ?? 0) >= MAX_POR_DIA) {
      return json({ error: "Limite de separações de hoje atingido. Volte amanhã." }, 429);
    }

    // Reserva 1 crédito (update otimista, igual ao Lyria).
    const { data: conta } = await admin.from("musica_creditos")
      .select("saldo").eq("user_id", userId).maybeSingle();
    const saldo = conta?.saldo ?? 0;
    if (saldo < 1) {
      return json({ codigo: "sem-creditos", error: "Sem créditos: cada separação usa 1 crédito." }, 402);
    }
    const { data: debitado } = await admin.from("musica_creditos")
      .update({ saldo: saldo - 1 }).eq("user_id", userId).eq("saldo", saldo)
      .select("saldo");
    if (!debitado?.length) {
      return json({ codigo: "sem-creditos", error: "Sem créditos." }, 402);
    }
    const devolver = async () => {
      const { data: atual } = await admin.from("musica_creditos")
        .select("saldo").eq("user_id", userId).maybeSingle();
      if (atual) {
        await admin.from("musica_creditos")
          .update({ saldo: atual.saldo + 1 }).eq("user_id", userId);
      }
    };

    try {
      // URL assinada (1h) pro Replicate baixar o arquivo do bucket privado.
      const { data: assinada, error: signError } = await admin.storage
        .from("servidor-ia").createSignedUrl(caminho, 3600);
      if (signError || !assinada?.signedUrl) throw new Error("sem-url");

      // Modelo Demucs no Replicate; versão fixada por segredo pra não
      // mudar sozinha (DEMUCS_VERSION). Conferir no teste real.
      const versao = Deno.env.get("DEMUCS_VERSION");
      if (!versao) throw new Error("sem-versao");
      const criar = await fetch("https://api.replicate.com/v1/predictions", {
        method: "POST",
        headers: { "Authorization": "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({
          version: versao,
          input: {
            audio: assinada.signedUrl,
            model_name: "htdemucs",
            stem: modo === "2" ? "vocals" : undefined,
            output_format: "mp3",
            mp3_bitrate: 320,
          },
        }),
      });
      if (!criar.ok) throw new Error("replicate-" + criar.status);
      let pred = await criar.json();
      const limite = Date.now() + 240_000;
      while (!["succeeded", "failed", "canceled"].includes(pred.status)) {
        if (Date.now() > limite) throw new Error("timeout");
        await new Promise((r) => setTimeout(r, 4000));
        const poll = await fetch(pred.urls.get, {
          headers: { "Authorization": "Bearer " + token },
        });
        if (!poll.ok) throw new Error("poll-" + poll.status);
        pred = await poll.json();
      }
      if (pred.status !== "succeeded" || !pred.output) throw new Error("falhou");

      // Saída do Demucs: objeto {vocals: url, drums: url, ...} (4 pistas)
      // ou {vocals, no_vocals} no modo 2. Aceita também lista de URLs.
      const pistas: { nome: string; url: string }[] = [];
      if (Array.isArray(pred.output)) {
        pred.output.forEach((u: unknown, i: number) => {
          if (typeof u === "string") pistas.push({ nome: "Pista " + (i + 1), url: u });
        });
      } else {
        for (const [k, v] of Object.entries(pred.output)) {
          if (typeof v === "string") pistas.push({ nome: NOMES[k] ?? k, url: v });
        }
      }
      if (!pistas.length) throw new Error("sem-pistas");

      await admin.from("servidor_tarefas").insert({
        user_id: userId, tipo: "separador", creditos: 1, detalhe: "modo-" + modo,
      });
      // Apaga o original do bucket (privacidade + espaço).
      await admin.storage.from("servidor-ia").remove([caminho]);
      return json({ pistas, creditosRestantes: saldo - 1 });
    } catch (_e) {
      await devolver();
      return json({
        error: "A separação não conseguiu agora. Seu crédito foi devolvido; tente de novo.",
      }, 502);
    }
  } catch (_e) {
    return json({ error: "Erro inesperado. Nada foi cobrado." }, 500);
  }
});
