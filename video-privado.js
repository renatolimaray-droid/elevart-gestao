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
  function tokenValido(forcarRenovar) {
    var s = sessao();
    if (!s || !s.access_token) return Promise.resolve(null);
    var exp = s.expires_at ? s.expires_at * 1000 : 0;
    if (!forcarRenovar && (!exp || exp > Date.now() + 60000)) {
      return Promise.resolve(s.access_token);
    }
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
  function erroComCodigo(mensagem, codigo, status) {
    var e = new Error(mensagem);
    e.codigo = codigo;
    if (status) e.status = status;
    return e;
  }
  function pedirUrl(arquivo, token) {
    return fetch(SUPABASE_URL + "/functions/v1/get-aula-url", {
      method: "POST",
      headers: {
        "apikey": SUPABASE_ANON_KEY,
        "Authorization": "Bearer " + token,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ file: arquivo })
    }).catch(function () {
      throw erroComCodigo("Sem conexão com o servidor das aulas.", "rede");
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.ok && d.url) return d;
        if (r.status === 401) {
          throw erroComCodigo("Entre na sua conta para assistir.", "sem-login", 401);
        }
        if (r.status === 403) {
          throw erroComCodigo("Aula do acesso pago da Universidade Digital.", "sem-acesso", 403);
        }
        if (r.status === 404) {
          throw erroComCodigo("Arquivo desta aula não encontrado no cofre.", "arquivo", 404);
        }
        throw erroComCodigo("Servidor das aulas respondeu com erro.", "servidor", r.status);
      });
    });
  }

  // forcar=true ignora a URL assinada guardada (usado no
  // "Tentar de novo" depois de erro do player).
  window.elevartVideoUrl = function (urlOriginal, forcar) {
    var arquivo = arquivoDe(urlOriginal);
    if (!arquivo) return Promise.resolve(urlOriginal);
    var agora = Date.now();
    if (forcar) delete cache[arquivo];
    if (cache[arquivo] && cache[arquivo].ate > agora) {
      return Promise.resolve(cache[arquivo].url);
    }
    return tokenValido(false).then(function (token) {
      if (!token) {
        throw erroComCodigo("Entre na sua conta para assistir.", "sem-login");
      }
      return pedirUrl(arquivo, token).catch(function (e) {
        // Sessão pode ter vencido sem o relógio local perceber:
        // renova uma vez e tenta de novo antes de pedir login.
        if (!e || e.codigo !== "sem-login") throw e;
        return tokenValido(true).then(function (novoToken) {
          if (!novoToken || novoToken === token) throw e;
          return pedirUrl(arquivo, novoToken);
        });
      });
    }).then(function (d) {
      cache[arquivo] = {
        url: d.url,
        ate: Date.now() + Math.max(60, (d.expiresIn || 7200) - 300) * 1000
      };
      return d.url;
    });
  };
  window.elevartVideoUrlEsquecer = function (urlOriginal) {
    var arquivo = arquivoDe(urlOriginal);
    if (arquivo) delete cache[arquivo];
  };
})();
