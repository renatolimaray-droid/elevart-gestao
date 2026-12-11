/* ============================================================
   Progresso na nuvem — Ecossistema Premium, Fase 1 (2026-12-11)
   ------------------------------------------------------------
   Liga o progresso guardado no aparelho (localStorage) à conta
   do aluno no Supabase (tabela student_progress, com RLS:
   cada aluno só acessa o próprio progresso).

   Regras de junção (nunca apagar progresso):
     - números (XP, pontos): vale o MAIOR;
     - listas (aulas assistidas, histórico): UNIÃO sem repetir;
     - objetos (aulas concluídas, medalhas, dias): UNIÃO campo
       a campo, recursiva;
     - textos/booleanos: vale o do aparelho atual se existir,
       senão o da nuvem (concluído=true nunca volta a false).

   Sem login ou sem internet: tudo continua funcionando local;
   a sincronização acontece quando houver sessão e conexão.
   Se a tabela ainda não existir no servidor, falha em silêncio
   e tenta de novo depois — nada quebra para o aluno.

   Uso: <script src="progresso-nuvem.js" data-curso="ingles"></script>
   Cursos: matematica | ingles | universidade
   ============================================================ */
(function () {
  "use strict";
  var SUPABASE_URL = "https://qpbrzruafinsktztwiax.supabase.co";
  var SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFwYnJ6cnVhZmluc2t0enR3aWF4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY0NDY5NzUsImV4cCI6MjExMjAyMjk3NX0.9MMBoKPUdkMnkXjJE5joNbiIs-yE19s4OB5UP0ymmeA";
  var AUTH_KEY = "sb-qpbrzruafinsktztwiax-auth-token";

  var CHAVES = {
    matematica: ["matematica-brutal-v1", "mb_course_watched"],
    ingles: ["ingles360-xp", "ingles360-lessons", "ingles360-words",
             "ingles360-errs", "ingles360-review", "ingles360-days"],
    universidade: ["universidade-digital-v1"]
  };

  var script = document.currentScript;
  var curso = script && script.getAttribute("data-curso");
  if (!curso || !CHAVES[curso]) return;

  /* ---------- junção sem perder progresso ---------- */
  function ehObjeto(v) { return v && typeof v === "object" && !Array.isArray(v); }
  function juntar(nuvem, local) {
    if (local === undefined || local === null) return nuvem;
    if (nuvem === undefined || nuvem === null) return local;
    if (typeof nuvem === "number" && typeof local === "number")
      return Math.max(nuvem, local);
    if (typeof nuvem === "boolean" || typeof local === "boolean")
      return nuvem === true || local === true;
    if (Array.isArray(nuvem) && Array.isArray(local)) {
      var vistos = {}, saida = [];
      nuvem.concat(local).forEach(function (item) {
        var chave = JSON.stringify(item);
        if (!vistos[chave]) { vistos[chave] = 1; saida.push(item); }
      });
      return saida;
    }
    if (ehObjeto(nuvem) && ehObjeto(local)) {
      var out = {}, k;
      for (k in nuvem) out[k] = nuvem[k];
      for (k in local) out[k] = (k in out) ? juntar(out[k], local[k]) : local[k];
      return out;
    }
    return local;
  }

  function lerLocal() {
    var dados = {};
    CHAVES[curso].forEach(function (k) {
      try {
        var raw = localStorage.getItem(k);
        if (raw !== null) dados[k] = JSON.parse(raw);
      } catch (e) {}
    });
    return dados;
  }
  function gravarLocal(dados) {
    Object.keys(dados || {}).forEach(function (k) {
      if (CHAVES[curso].indexOf(k) === -1) return;
      try { localStorage.setItem(k, JSON.stringify(dados[k])); } catch (e) {}
    });
  }
  function extrairXP(dados) {
    try {
      if (curso === "ingles") return Number(dados["ingles360-xp"]) || 0;
      if (curso === "universidade")
        return Number((dados["universidade-digital-v1"] || {}).xp) || 0;
      if (curso === "matematica")
        return Number((dados["matematica-brutal-v1"] || {}).points) || 0;
    } catch (e) {}
    return 0;
  }

  /* ---------- sessão (mesma do login existente) ---------- */
  function lerSessao() {
    try { return JSON.parse(localStorage.getItem(AUTH_KEY) || "null"); }
    catch (e) { return null; }
  }
  function sessaoValida() {
    var s = lerSessao();
    if (!s || !s.access_token || !s.user) return Promise.resolve(null);
    if (s.expires_at && s.expires_at * 1000 > Date.now() + 30000)
      return Promise.resolve(s);
    if (!s.refresh_token) return Promise.resolve(null);
    return fetch(SUPABASE_URL + "/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      headers: { "apikey": SUPABASE_ANON_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: s.refresh_token })
    }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !d.access_token) return s; /* sem conexão: mantém a salva */
        var nova = {
          access_token: d.access_token, refresh_token: d.refresh_token,
          token_type: d.token_type || "bearer", expires_in: d.expires_in,
          expires_at: d.expires_at || Math.floor(Date.now() / 1000) + (d.expires_in || 3600),
          user: d.user
        };
        try { localStorage.setItem(AUTH_KEY, JSON.stringify(nova)); } catch (e) {}
        return nova;
      }).catch(function () { return s; });
  }

  function cabecalhos(s) {
    return {
      "apikey": SUPABASE_ANON_KEY,
      "Authorization": "Bearer " + s.access_token,
      "Content-Type": "application/json"
    };
  }

  var ultimoHash = "";
  var sincronizando = false;

  function enviar(s, dados) {
    var corpo = {
      user_id: s.user.id, course: curso,
      data: dados, xp: extrairXP(dados)
    };
    return fetch(SUPABASE_URL + "/rest/v1/student_progress?on_conflict=user_id,course", {
      method: "POST",
      headers: Object.assign(cabecalhos(s), {
        "Prefer": "resolution=merge-duplicates,return=minimal"
      }),
      body: JSON.stringify(corpo),
      keepalive: true
    }).then(function (r) {
      if (r.ok) {
        ultimoHash = JSON.stringify(dados);
        window.__progressoNuvemOk = true;
      }
      return r.ok;
    }).catch(function () { return false; });
  }

  function sincronizar(motivo) {
    if (sincronizando) return Promise.resolve(false);
    sincronizando = true;
    return sessaoValida().then(function (s) {
      if (!s) { sincronizando = false; return false; }
      var url = SUPABASE_URL + "/rest/v1/student_progress" +
        "?user_id=eq." + encodeURIComponent(s.user.id) +
        "&course=eq." + curso + "&select=data,xp,updated_at";
      return fetch(url, { headers: cabecalhos(s) })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (linhas) {
          if (!Array.isArray(linhas)) { sincronizando = false; return false; }
          var local = lerLocal();
          var nuvem = (linhas[0] && linhas[0].data) || {};
          var junto = juntar(nuvem, local);
          var mudouLocal = JSON.stringify(junto) !== JSON.stringify(local);
          if (mudouLocal) gravarLocal(junto);
          return enviar(s, junto).then(function (ok) {
            sincronizando = false;
            if (ok && mudouLocal && motivo === "inicio") {
              /* A nuvem trouxe progresso de outro aparelho:
                 recarrega uma vez para a tela mostrar tudo. */
              var marca = "progresso-nuvem-recarregou-" + curso;
              try {
                if (!sessionStorage.getItem(marca)) {
                  sessionStorage.setItem(marca, "1");
                  location.reload();
                }
              } catch (e) {}
            }
            return ok;
          });
        })
        .catch(function () { sincronizando = false; return false; });
    });
  }

  /* ---------- gatilhos ---------- */
  sincronizar("inicio");
  setInterval(function () {
    var atual = JSON.stringify(lerLocal());
    if (atual !== ultimoHash && atual !== "{}") sincronizar("mudanca");
  }, 15000);
  window.addEventListener("online", function () { sincronizar("online"); });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") sincronizar("saida");
  });
  window.addEventListener("pagehide", function () { sincronizar("saida"); });

  window.ProgressoNuvem = { sincronizar: sincronizar, juntar: juntar };
})();
