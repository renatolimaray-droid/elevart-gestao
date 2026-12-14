/* ============================================================
   Vídeo privado Elevart (2026-12-12)
   Videoaulas moram no bucket privado "aulas-privadas"; a página
   pede uma URL assinada (2h) à Edge Function get-aula-url usando
   a sessão do aluno. Sem login: erro com código "sem-login".

   Bucket público já esvaziado (2026-12-12): sem fallback para
   URL pública. Sessão vencida é renovada com o refresh_token
   guardado; sem sessão válida, rejeita "sem-login".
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
  function sessao() {
    try {
      var raw = localStorage.getItem(AUTH_KEY);
      if (!raw) return null;
      var s = JSON.parse(raw);
      return s.currentSession || s;
    } catch (e) { return null; }
  }
  // Token válido; se venceu, renova com o refresh_token (páginas
  // sem cliente Supabase, como a Universidade, não renovam sozinhas).
  function tokenValido() {
    var s = sessao();
    if (!s || !s.access_token) return Promise.resolve(null);
    var exp = s.expires_at ? s.expires_at * 1000 : 0;
    if (!exp || exp > Date.now() + 60000) return Promise.resolve(s.access_token);
    if (!s.refresh_token) return Promise.resolve(null);
    return fetch(SUPABASE_URL + "/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      headers: { "apikey": SUPABASE_ANON_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: s.refresh_token })
    }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !d.access_token) return null;
        try {
          d.expires_at = Math.floor(Date.now() / 1000) + (d.expires_in || 3600);
          localStorage.setItem(AUTH_KEY, JSON.stringify(d));
        } catch (e) {}
        return d.access_token;
      }).catch(function () { return null; });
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
    return tokenValido().then(function (token) {
    if (!token) {
      var e = new Error("Entre na sua conta para assistir.");
      e.codigo = "sem-login";
      throw e;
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
      if (r.status === 401) {
        var e = new Error("Entre na sua conta para assistir.");
        e.codigo = "sem-login";
        throw e;
      }
      if (r.status === 403) {
        var e3 = new Error("Aula do acesso pago da Universidade Digital.");
        e3.codigo = "sem-acesso";
        throw e3;
      }
      if (!r.ok) {
        var e2 = new Error("Não foi possível abrir a aula agora.");
        e2.codigo = "erro";
        throw e2;
      }
      return r.json();
    }).then(function (d) {
      cache[arquivo] = { url: d.url, ate: agora + (d.expiresIn - 300) * 1000 };
      return d.url;
    });
    });
  };
})();
