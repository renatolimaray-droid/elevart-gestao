/* ============================================================
   Miniplayer Elevart (2026-12-12) — estilo YouTube
   Ao rolar para fora da área do vídeo (ou tocar no botão),
   o vídeo encolhe para um miniplayer flutuante no canto e
   continua tocando. Arrastável, com fechar, voltar ao tamanho
   normal e Picture-in-Picture nativo quando o navegador
   suporta. Funciona para <video> e iframe do YouTube.
   Uso: incluir <script src="miniplayer.js"></script> na página.
   Players novos (criados depois) são detectados sozinhos.
   API: ElevartMiniplayer.playInline(url, titulo, ancoraEl)
   ============================================================ */
(function () {
  "use strict";
  if (window.ElevartMiniplayer) return;

  var css = [
    ".mp-wrap{position:relative}",
    ".mp-wrap>video,.mp-wrap>iframe{width:100%;height:100%;display:block;border:0;background:#000}",
    ".mp-ph{display:none;align-items:center;justify-content:center;gap:8px;background:#14060f;color:#FF2E9A;",
    "border:1px dashed #E6007E;border-radius:12px;font:700 14px system-ui,sans-serif;cursor:pointer;min-height:64px}",
    ".mp-mini{position:fixed;right:12px;bottom:12px;width:min(320px,64vw);aspect-ratio:16/9;z-index:9999;",
    "background:#0D0D0D;border:2px solid #E6007E;border-radius:14px;overflow:hidden;",
    "box-shadow:0 12px 36px rgba(0,0,0,.65),0 0 18px rgba(230,0,126,.45);touch-action:none}",
    ".mp-mini>video,.mp-mini>iframe{width:100%;height:100%;display:block;border:0;background:#000}",
    ".mp-bar{position:absolute;top:0;left:0;right:0;display:flex;justify-content:flex-end;gap:6px;padding:6px;",
    "background:linear-gradient(rgba(0,0,0,.65),transparent);opacity:1}",
    ".mp-btn{width:34px;height:34px;border-radius:50%;border:1px solid rgba(255,255,255,.5);cursor:pointer;",
    "background:rgba(13,13,13,.82);color:#fff;font-size:16px;line-height:1;display:flex;align-items:center;justify-content:center}",
    ".mp-btn:active{transform:scale(.92)}",
    ".mp-open{position:absolute;top:8px;right:8px;z-index:5}",
    "@media (prefers-reduced-motion:no-preference){.mp-mini{transition:width .25s ease,transform .25s ease}}"
  ].join("");
  var style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  var atual = null; // {media, wrap, ph, mini, io}

  function ehVideo(el) { return el && el.tagName === "VIDEO"; }
  function tocando(el) {
    if (ehVideo(el)) return !el.paused && !el.ended && el.readyState > 2;
    return true; // iframe (YouTube): não dá para saber; assume tocando
  }
  function pipSuportado(el) {
    return ehVideo(el) && document.pictureInPictureEnabled &&
      typeof el.requestPictureInPicture === "function" &&
      !el.disablePictureInPicture;
  }

  function botao(txt, titulo, fn) {
    var b = document.createElement("button");
    b.type = "button"; b.className = "mp-btn"; b.textContent = txt;
    b.title = titulo; b.setAttribute("aria-label", titulo);
    b.addEventListener("click", function (e) { e.stopPropagation(); fn(); });
    return b;
  }

  function restaurar(voltarRolando) {
    if (!atual) return;
    var a = atual; atual = null;
    a.wrap.appendChild(a.media);
    a.ph.style.display = "none";
    a.mini.remove();
    a.wrap.querySelectorAll(".mp-open").forEach(function (b) { b.remove(); });
    a.pausaAte = Date.now() + 1500; // não re-minimizar durante a volta
    porBotao(a);
    observar(a);
    if (voltarRolando) a.wrap.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function fechar() {
    if (!atual) return;
    if (ehVideo(atual.media)) atual.media.pause();
    restaurar(false);
  }

  function minimizar(a) {
    if (atual === a) return;
    if (atual) restaurar(false);
    atual = a;
    if (a.io) a.io.disconnect();
    // placeholder guarda o lugar na página
    var r = a.wrap.getBoundingClientRect();
    a.ph.style.height = Math.max(64, r.height) + "px";
    a.ph.style.display = "flex";
    var mini = document.createElement("div");
    mini.className = "mp-mini";
    mini.setAttribute("role", "region");
    mini.setAttribute("aria-label", "Miniplayer de vídeo");
    var bar = document.createElement("div");
    bar.className = "mp-bar";
    if (pipSuportado(a.media)) {
      bar.appendChild(botao("⧉", "Picture-in-Picture (janela flutuante do aparelho)", function () {
        a.media.requestPictureInPicture().catch(function () {});
      }));
    }
    bar.appendChild(botao("⛶", "Voltar ao tamanho normal", function () { restaurar(true); }));
    bar.appendChild(botao("✕", "Fechar miniplayer", fechar));
    mini.appendChild(a.media);
    mini.appendChild(bar);
    document.body.appendChild(mini);
    a.mini = mini;
    arrastar(mini, bar);
    if (ehVideo(a.media) && a.media.paused) a.media.play().catch(function () {});
  }

  function arrastar(mini, handle) {
    var sx, sy, ox, oy, movendo = false;
    handle.addEventListener("pointerdown", function (e) {
      if (e.target.classList.contains("mp-btn")) return;
      movendo = true;
      var r = mini.getBoundingClientRect();
      sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
      mini.style.left = ox + "px"; mini.style.top = oy + "px";
      mini.style.right = "auto"; mini.style.bottom = "auto";
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener("pointermove", function (e) {
      if (!movendo) return;
      var x = Math.min(Math.max(4, ox + e.clientX - sx), innerWidth - mini.offsetWidth - 4);
      var y = Math.min(Math.max(4, oy + e.clientY - sy), innerHeight - mini.offsetHeight - 4);
      mini.style.left = x + "px"; mini.style.top = y + "px";
    });
    ["pointerup", "pointercancel"].forEach(function (ev) {
      handle.addEventListener(ev, function () { movendo = false; });
    });
  }

  function porBotao(a) {
    var b = botao("⧉", "Miniplayer (encolher vídeo)", function () { minimizar(a); });
    b.classList.add("mp-open");
    a.wrap.appendChild(b);
    if (pipSuportado(a.media)) {
      var p = botao("▣", "Picture-in-Picture", function () {
        a.media.requestPictureInPicture().catch(function () {});
      });
      p.classList.add("mp-open");
      p.style.right = "50px";
      a.wrap.appendChild(p);
    }
  }

  function foraDaTela(a) {
    var r = a.wrap.getBoundingClientRect();
    return r.bottom < 40 || r.top > innerHeight - 40;
  }
  function talvezMinimizar(a) {
    if (atual !== a && Date.now() > (a.pausaAte || 0) && tocando(a.media) && foraDaTela(a) &&
        a.ativado) {
      minimizar(a);
    }
  }
  function observar(a) {
    if ("IntersectionObserver" in window) {
      if (a.io) a.io.disconnect();
      a.io = new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (!e.isIntersecting) talvezMinimizar(a); });
      }, { threshold: 0.25 });
      a.io.observe(a.wrap);
    }
    // Reforço: alguns navegadores não disparam o observer em
    // saltos de rolagem; a checagem no scroll cobre isso.
    if (!a.rolagem) {
      var tick = false;
      a.rolagem = function () {
        if (tick) return; tick = true;
        setTimeout(function () { tick = false; talvezMinimizar(a); }, 60);
      };
      addEventListener("scroll", a.rolagem, { passive: true });
      document.addEventListener("scroll", a.rolagem, { passive: true, capture: true });
    }
  }

  function preparar(media) {
    if (media.dataset.mpPronto) return;
    media.dataset.mpPronto = "1";
    var wrap = document.createElement("div");
    wrap.className = "mp-wrap";
    // preserva o tamanho que a página deu ao player
    var cs = getComputedStyle(media);
    if (media.parentNode) media.parentNode.insertBefore(wrap, media);
    wrap.appendChild(media);
    if (cs.position === "absolute" || cs.position === "fixed") {
      // Player que preenche o contêiner (ex.: Universidade, vídeo
      // position:absolute inset:0): o wrap herda esse lugar, senão
      // ele colapsa para 0x0 e o vídeo some (só o botão aparece).
      wrap.style.position = cs.position;
      wrap.style.top = cs.top; wrap.style.right = cs.right;
      wrap.style.bottom = cs.bottom; wrap.style.left = cs.left;
      wrap.style.width = "auto"; wrap.style.height = "auto";
    } else if (cs.aspectRatio && cs.aspectRatio !== "auto") wrap.style.aspectRatio = cs.aspectRatio;
    else if (!ehVideo(media)) wrap.style.aspectRatio = "16/9";
    var ph = document.createElement("div");
    ph.className = "mp-ph";
    ph.textContent = "▶ Vídeo no miniplayer — tocar para voltar";
    ph.addEventListener("click", function () { restaurar(true); });
    wrap.appendChild(ph);
    var a = { media: media, wrap: wrap, ph: ph, mini: null, io: null, ativado: false };
    media.addEventListener("play", function () { a.ativado = true; });
    wrap.addEventListener("pointerdown", function () { a.ativado = true; }, true);
    porBotao(a);
    observar(a);
    return a;
  }

  function varrer(raiz) {
    (raiz || document).querySelectorAll(
      "video, iframe[src*='youtube.com/embed'], iframe[src*='youtube-nocookie.com/embed']"
    ).forEach(function (el) {
      if (!el.closest(".mp-mini")) preparar(el);
    });
  }

  function iniciar() {
    varrer(document);
    new MutationObserver(function (ms) {
      ms.forEach(function (m) {
        m.addedNodes.forEach(function (n) {
          if (n.nodeType === 1) varrer(n.parentNode || document);
        });
      });
    }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", iniciar);
  } else iniciar();

  window.ElevartMiniplayer = {
    // Toca uma URL de vídeo embutida na página (resolve vídeo
    // privado via elevartVideoUrl quando existir).
    playInline: function (url, titulo, ancora) {
      var box = document.getElementById("mp-inline");
      if (!box) {
        box = document.createElement("div");
        box.id = "mp-inline";
        box.style.cssText = "margin:14px 0;background:#0D0D0D;border:2px solid #E6007E;" +
          "border-radius:14px;padding:10px";
        (ancora && ancora.parentNode ? ancora.parentNode : document.body)
          .insertBefore(box, ancora ? ancora.nextSibling : null);
      }
      box.innerHTML = "";
      var h = document.createElement("div");
      h.style.cssText = "color:#fff;font:800 15px system-ui,sans-serif;margin:2px 2px 8px";
      h.textContent = "▶ " + (titulo || "Videoaula");
      var v = document.createElement("video");
      v.controls = true; v.playsInline = true; v.autoplay = true;
      v.style.cssText = "width:100%;aspect-ratio:16/9;background:#000;border-radius:10px";
      box.appendChild(h); box.appendChild(v);
      box.scrollIntoView({ behavior: "smooth", block: "center" });
      var resolve = window.elevartVideoUrl
        ? window.elevartVideoUrl(url) : Promise.resolve(url);
      return resolve.then(function (u) {
        v.src = u;
        return v.play().catch(function () {});
      }).catch(function (e) {
        box.innerHTML = '<div style="color:#fff;text-align:center;padding:20px">' +
          "🔒 Entre na sua conta para assistir.</div>";
        throw e;
      });
    },
    minimizarAtual: function () {
      var v = document.querySelector("video");
      if (v && v.dataset.mpPronto) { /* botão já cobre */ }
    }
  };
})();
