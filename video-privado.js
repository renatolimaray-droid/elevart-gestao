/* ============================================================
   Vídeo privado Elevart (2026-12-12)
   Videoaulas moram no bucket privado "aulas-privadas"; a página
   pede uma URL assinada (2h) à Edge Function get-aula-url usando
   a sessão do aluno. Sem login: erro com código "sem-login".

   TRANSIÇÃO: enquanto a função/bucket não estiverem no ar
   (resposta 404 da função), devolve a URL pública antiga para
   nada quebrar. Depois da verificação de ponta a ponta, remover
   o fallback e apagar os arquivos do bucket público.
   ============================================================ */
(function () {
  "use strict";
  var SUPABASE_URL = "https://qpbrzruafinsktztwiax.supabase.co";
  var SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFwYnJ6cnVhZmluc2t0enR3aWF4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY0NDY5NzUsImV4cCI6MjExMjAyMjk3NX0.9MMBoKPUdkMnkXjJE5joNbiIs-yE19s4OB5UP0ymmeA";
  var AUTH_KEY = "sb-qpbrzruafinsktztwiax-auth-token";
  var cache = {}; // arquivo -> {url, ate}

  function arquivoDe(url) {
    var m = /\/object\/public\/aulas\/([a-z0-9-]+\.mp4)$/.exec(url || "");
    return m ? m[1] : null;
  }
  function tokenSessao() {
    try {
      var raw = localStorage.getItem(AUTH_KEY);
      if (!raw) return null;
      var s = JSON.parse(raw);
      var t = s.access_token || (s.currentSession && s.currentSession.access_token);
      return t || null;
    } catch (e) { return null; }
  }

  // Resolve a URL tocável de uma aula. URLs que não são do bucket
  // (Instagram/YouTube) passam direto. Rejeita {codigo:"sem-login"}
  // quando não há sessão e o backend privado já responde.
  window.elevartVideoUrl = function (urlOriginal) {
    var arquivo = arquivoDe(urlOriginal);
    if (!arquivo) return Promise.resolve(urlOriginal);
    var agora = Date.now();
    if (cache[arquivo] && cache[arquivo].ate > agora) {
      return Promise.resolve(cache[arquivo].url);
    }
    var token = tokenSessao();
    if (!token) {
      // Sem sessão: tenta confirmar se o backend privado já está no
      // ar; se não estiver (transição), usa a URL pública antiga.
      return fetch(SUPABASE_URL + "/functions/v1/get-aula-url", {
        method: "POST",
        headers: { "apikey": SUPABASE_ANON_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ file: arquivo })
      }).then(function (r) {
        if (r.status === 404) return urlOriginal; // transição
        var e = new Error("Entre na sua conta para assistir.");
        e.codigo = "sem-login";
        throw e;
      }).catch(function (e) {
        if (e && e.codigo) throw e;
        return urlOriginal; // rede/função fora do ar: transição
      });
    }
    return fetch(SUPABASE_URL + "/functions/v1/get-aula-url", {
      method: "POST",
      headers: {
        "apikey": SUPABASE_ANON_KEY,
        "Authorization": "Bearer " + token,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ file: arquivo })
    }).then(function (r) {
      if (r.status === 401 || r.status === 403) {
        var e = new Error("Entre na sua conta para assistir.");
        e.codigo = "sem-login";
        throw e;
      }
      if (!r.ok) return urlOriginal; // transição: backend ainda não subiu
      return r.json();
    }).then(function (d) {
      if (typeof d === "string") return d;
      cache[arquivo] = { url: d.url, ate: agora + (d.expiresIn - 300) * 1000 };
      return d.url;
    }).catch(function (e) {
      if (e && e.codigo) throw e;
      return urlOriginal;
    });
  };
})();
