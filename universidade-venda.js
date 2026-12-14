/* Universidade Digital — venda do acesso R$ 49,90 (2026-12-14).
   Card de compra na página: sem login -> login; logado sem acesso ->
   formulário + Pix QR/copia-e-cola com polling 10s; com acesso ou
   admin -> "acesso liberado". A trava real fica no servidor
   (get-aula-url + curso_acessos); este card é só a vitrine. */
(function () {
  "use strict";
  var SUPABASE_URL = "https://qpbrzruafinsktztwiax.supabase.co";
  var ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFwYnJ6cnVhZmluc2t0enR3aWF4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY0NDY5NzUsImV4cCI6MjExMjAyMjk3NX0.9MMBoKPUdkMnkXjJE5joNbiIs-yE19s4OB5UP0ymmeA";
  var AUTH_KEY = "sb-qpbrzruafinsktztwiax-auth-token";
  var poll = null;

  function sessao() {
    try {
      var s = JSON.parse(localStorage.getItem(AUTH_KEY) || "null");
      return s ? (s.currentSession || s) : null;
    } catch (e) { return null; }
  }
  function esc(t) {
    return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function api(path, token, opts) {
    opts = opts || {};
    opts.headers = Object.assign({
      "apikey": ANON,
      "Authorization": "Bearer " + (token || ANON),
      "Content-Type": "application/json"
    }, opts.headers || {});
    return fetch(SUPABASE_URL + path, opts);
  }

  function card() {
    var el = document.getElementById("comprar-universidade");
    if (el) return el;
    el = document.createElement("section");
    el.id = "comprar-universidade";
    el.className = "card";
    el.style.cssText = "margin:16px 0;border-color:#ff2e9a";
    var home = document.getElementById("view-home");
    if (home && home.firstChild) home.insertBefore(el, home.children[1] || null);
    else if (home) home.appendChild(el);
    return el;
  }

  function mostrar(html) { card().innerHTML = html; }

  function estadoLiberado() {
    mostrar('<h3>✅ Acesso liberado</h3><p class="mut small">Você tem acesso às ' +
      'videoaulas de Banco de Dados (Módulos 1 e 2). Bons estudos!</p>');
  }
  function estadoSemLogin() {
    mostrar('<h3>🎓 Videoaulas de Banco de Dados — R$ 49,90</h3>' +
      '<p class="mut small">Pagamento único pelo Pix: 25 aulas em vídeo ' +
      '(Módulos 1 e 2), acesso na sua conta. Entre na sua conta para comprar.</p>' +
      '<p style="margin-top:12px"><a class="btn" href="matematica.html">Entrar na minha conta</a></p>');
  }
  function estadoComprar(email) {
    mostrar('<h3>🎓 Videoaulas de Banco de Dados — R$ 49,90</h3>' +
      '<p class="mut small">Pagamento único pelo Pix: 25 aulas em vídeo ' +
      '(Módulos 1 e 2), acesso liberado na sua conta assim que o Pix cair.</p>' +
      '<div style="display:grid;gap:10px;margin-top:14px;max-width:420px">' +
      '<input class="search" id="uni-nome" placeholder="Seu nome" autocomplete="name">' +
      '<input class="search" id="uni-whats" placeholder="WhatsApp com DDD" inputmode="tel" autocomplete="tel">' +
      '<input class="search" id="uni-email" placeholder="E-mail" type="email" value="' + esc(email || "") + '" autocomplete="email">' +
      '<button class="btn" id="uni-comprar" type="button">Comprar acesso — R$ 49,90 no Pix</button>' +
      '<p class="mut small" id="uni-msg"></p></div>');
    document.getElementById("uni-comprar").addEventListener("click", comprar);
  }
  function estadoPix(d) {
    var qr = d.qr_code_base64
      ? '<img alt="QR Code Pix" style="width:220px;max-width:80%;background:#fff;padding:8px;border-radius:12px" src="data:image/png;base64,' + d.qr_code_base64 + '">'
      : "";
    mostrar('<h3>📱 Pague o Pix de R$ 49,90</h3>' +
      '<p class="mut small">Aponte a câmera do banco para o QR Code ou use o copia e cola. ' +
      'O acesso libera sozinho aqui na tela quando o pagamento cair.</p>' +
      '<div style="text-align:center;margin:14px 0">' + qr + '</div>' +
      '<textarea class="search" id="uni-copia" readonly rows="3" style="width:100%">' + esc(d.qr_code || "") + '</textarea>' +
      '<p style="margin-top:10px"><button class="btn ghost sm" id="uni-copiar" type="button">Copiar código Pix</button></p>' +
      '<p class="mut small" id="uni-msg">Aguardando pagamento…</p>');
    var b = document.getElementById("uni-copiar");
    if (b) b.addEventListener("click", function () {
      var t = document.getElementById("uni-copia");
      t.select();
      if (navigator.clipboard) navigator.clipboard.writeText(t.value);
      else document.execCommand("copy");
      b.textContent = "Copiado ✓";
    });
    clearInterval(poll);
    poll = setInterval(function () { conferir(d.universidade_order_id); }, 10000);
    conferir(d.universidade_order_id);
  }

  function msg(t) {
    var m = document.getElementById("uni-msg");
    if (m) m.textContent = t;
  }
  function comprar() {
    var s = sessao();
    if (!s || !s.access_token) { estadoSemLogin(); return; }
    var nome = document.getElementById("uni-nome").value.trim();
    var whats = document.getElementById("uni-whats").value.trim();
    var email = document.getElementById("uni-email").value.trim();
    if (!nome || !whats || !email) { msg("Preencha nome, WhatsApp e e-mail."); return; }
    var btn = document.getElementById("uni-comprar");
    btn.disabled = true; msg("Gerando o Pix…");
    api("/functions/v1/create-universidade-pix-payment", s.access_token, {
      method: "POST",
      body: JSON.stringify({ buyerName: nome, buyerWhatsapp: whats, buyerEmail: email })
    }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (x) {
        if (!x.ok) throw new Error(x.d.error || "Não consegui gerar o Pix agora.");
        if (x.d.status === "approved") { estadoLiberado(); return; }
        estadoPix(x.d);
      })
      .catch(function (e) { btn.disabled = false; msg(e.message); });
  }
  function conferir(orderId) {
    var s = sessao();
    if (!s || !s.access_token || !orderId) return;
    api("/functions/v1/check-universidade-payment", s.access_token, {
      method: "POST",
      body: JSON.stringify({ universidadeOrderId: orderId })
    }).then(function (r) { return r.json(); })
      .then(function (d) {
        if (d.status === "approved") {
          clearInterval(poll);
          estadoLiberado();
        } else if (d.status === "expired" || d.status === "cancelled") {
          clearInterval(poll);
          msg("Este Pix venceu. Recarregue a página para gerar outro.");
        }
      }).catch(function () {});
  }

  function iniciar() {
    var s = sessao();
    if (!s || !s.access_token) { estadoSemLogin(); return; }
    var email = (s.user && s.user.email) || "";
    // Admin ou quem já comprou vê "liberado"; qualquer erro de rede
    // mostra o card de compra (a trava real é no servidor).
    api("/rest/v1/curso_acessos?curso=eq.universidade&select=curso", s.access_token)
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) {
        if (rows && rows.length) { estadoLiberado(); return null; }
        return api("/rest/v1/profiles?select=role&id=eq." +
          encodeURIComponent(s.user && s.user.id || ""), s.access_token)
          .then(function (r) { return r.ok ? r.json() : []; });
      })
      .then(function (rows) {
        if (rows === null) return;
        if (rows && rows[0] && rows[0].role === "admin") estadoLiberado();
        else estadoComprar(email);
      })
      .catch(function () { estadoComprar(email); });
  }

  // A home é redesenhada pelo render() da página; garante o card.
  var obs = new MutationObserver(function () {
    if (!document.getElementById("comprar-universidade") &&
        document.getElementById("view-home")) iniciar();
  });
  function boot() {
    obs.observe(document.body, { childList: true, subtree: true });
    iniciar();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else boot();
})();
