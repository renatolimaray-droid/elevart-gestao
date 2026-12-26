/* ============================================================
   Miniplayer Elevart (2026-12-12) — estilo YouTube
   - Vídeo sempre com controls nativos + botão grande de play
     sobreposto quando pausado ou sem src resolvido (sem src o
     Chrome Android não desenha controles: era o player preto
     só com os ícones, print do Renato 12:11).
   - URL assinada que falha: mensagem clara + tentar de novo
     (e link de login quando é falta de sessão).
   - Ícones (miniplayer/PiP) só no canto superior direito,
     nunca no centro, sem bloquear o clique no vídeo.
   - Ao rolar para fora, encolhe para miniplayer flutuante.
     Arrastar/puxar a janela para BAIXO (swipe down, como no
     YouTube) restaura o vídeo no lugar original da página,
     continuando do mesmo tempo. Em tela cheia, puxar para
     baixo a partir do topo sai da tela cheia e volta à página.
   Uso: <script src="miniplayer.js"></script> em toda página
   com vídeo (Universidade, Matemática, Inglês, Gestão).
   API: ElevartMiniplayer.playInline(url,titulo,ancora)
        ElevartMiniplayer.resolver(videoEl) -> Promise
   ============================================================ */
(function () {
  "use strict";
  if (window.ElevartMiniplayer) return;

  var css = [
    ".mp-wrap{position:relative;width:100%}",
    ".mp-wrap>video,.mp-wrap>iframe{width:100%;height:100%;display:block;border:0;background:#000}",
    ".mp-ph{display:none;align-items:center;justify-content:center;gap:8px;background:#14060f;color:#FF2E9A;",
    "border:1px dashed #E6007E;border-radius:12px;font:700 14px system-ui,sans-serif;cursor:pointer;min-height:64px}",
    ".mp-mini{position:fixed;right:12px;bottom:12px;width:min(320px,64vw);aspect-ratio:16/9;z-index:9999;",
    "background:#0D0D0D;border:2px solid #E6007E;border-radius:14px;overflow:hidden;",
    "box-shadow:0 12px 36px rgba(0,0,0,.65),0 0 18px rgba(230,0,126,.45);touch-action:none}",
    ".mp-mini>video,.mp-mini>iframe{width:100%;height:100%;display:block;border:0;background:#000}",
    ".mp-bar{position:absolute;top:0;left:0;right:0;height:46px;display:flex;justify-content:flex-end;",
    "align-items:flex-start;gap:6px;padding:6px;cursor:grab;touch-action:none;",
    "background:linear-gradient(rgba(0,0,0,.65),transparent)}",
    ".mp-grip{position:absolute;top:7px;left:50%;transform:translateX(-50%);width:44px;height:5px;",
    "border-radius:99px;background:rgba(255,255,255,.75);pointer-events:none}",
    ".mp-btn{width:34px;height:34px;flex:0 0 34px;border-radius:50%;border:1px solid rgba(255,255,255,.5);cursor:pointer;",
    "background:rgba(13,13,13,.82);color:#fff;font-size:16px;line-height:1;display:flex;align-items:center;justify-content:center}",
    ".mp-btn:active{transform:scale(.92)}",
    ".mp-open{position:absolute;top:8px;right:8px;z-index:6}",
    ".mp-play{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);z-index:5;",
    "width:78px;height:78px;border-radius:50%;border:2px solid rgba(255,255,255,.85);cursor:pointer;",
    "background:rgba(230,0,126,.92);color:#fff;font-size:34px;line-height:1;",
    "display:flex;align-items:center;justify-content:center;padding-left:6px;",
    "box-shadow:0 10px 30px rgba(0,0,0,.6),0 0 22px rgba(230,0,126,.55)}",
    ".mp-play:active{transform:translate(-50%,-50%) scale(.94)}",
    ".mp-msg{position:absolute;inset:0;z-index:7;display:none;flex-direction:column;align-items:center;",
    "justify-content:center;gap:12px;padding:24px;text-align:center;background:rgba(5,2,8,.88);",
    "color:#fff;font:600 16px system-ui,sans-serif}",
    ".mp-msg a{color:#FF2E9A;font-weight:800}",
    ".mp-retry{border:0;border-radius:12px;padding:12px 20px;cursor:pointer;background:#E6007E;",
    "color:#fff;font:800 15px system-ui,sans-serif}",
    "@media (prefers-reduced-motion:no-preference){.mp-mini{transition:width .25s ease}}"
  ].join("");
  var style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  var atual = null; // estado do miniplayer aberto

  function ehVideo(el) { return el && el.tagName === "VIDEO"; }
  function tocando(el) {
    if (ehVideo(el)) return !el.paused && !el.ended && el.readyState > 2;
    return true; // iframe (YouTube): não dá para saber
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
    b.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    return b;
  }

  /* ---------- play grande / mensagem de erro ---------- */
  function atualizarOverlay(a) {
    if (!ehVideo(a.media) || !a.playBtn) return;
    var mostrar = a.media.paused || a.media.ended || !a.media.currentSrc;
    a.playBtn.style.display = (mostrar && !a.erro) ? "flex" : "none";
    a.playBtn.textContent = a.carregando ? "⏳" : "▶";
    a.playBtn.style.paddingLeft = a.carregando ? "0" : "6px";
  }
  function mostrarErro(a, e) {
    a.erro = e || new Error("erro");
    a.carregando = false;
    if (!a.msg) return;
    var codigo = a.erro && a.erro.codigo;
    var semLogin = codigo === "sem-login";
    var semAcesso = codigo === "sem-acesso";
    a.msg.innerHTML = "";
    var p = document.createElement("div");
    p.textContent = semLogin
      ? "🔒 Sua sessão venceu ou você ainda não entrou. Entre na sua conta para assistir a esta aula."
      : semAcesso
        ? "🎓 Esta aula faz parte do acesso pago da Universidade Digital (R$ 49,90, pagamento único)."
        : codigo === "arquivo"
          ? "⚠️ O arquivo desta aula não foi encontrado no cofre. Avise o suporte com o nome da aula."
          : codigo === "rede"
            ? "⚠️ Sem conexão com o servidor das aulas agora. Confira a internet e tente de novo."
            : codigo === "midia"
              ? "⚠️ O vídeo foi liberado, mas o aparelho não conseguiu carregá-lo. Toque em Tentar de novo para gerar um link novo."
              : "⚠️ O servidor das aulas respondeu com erro. Toque em Tentar de novo.";
    a.msg.appendChild(p);
    if (codigo && !semLogin && !semAcesso) {
      var detalhe = document.createElement("small");
      detalhe.textContent = "Código: " + codigo +
        (a.erro.status ? "-" + a.erro.status : "");
      detalhe.style.opacity = ".75";
      a.msg.appendChild(detalhe);
    }
    if (semLogin || semAcesso) {
      var link = document.createElement("a");
      link.href = semAcesso
        ? "universidade-digital.html#comprar-universidade"
        : "matematica.html";
      link.textContent = semAcesso ? "Comprar acesso — R$ 49,90" : "Ir para o login";
      a.msg.appendChild(link);
    }
    var retry = document.createElement("button");
    retry.type = "button"; retry.className = "mp-retry";
    retry.textContent = "↻ Tentar de novo";
    retry.addEventListener("click", function () { tentarTocar(a); });
    a.msg.appendChild(retry);
    a.msg.style.display = "flex";
    atualizarOverlay(a);
  }
  function limparErro(a) {
    a.erro = null;
    if (a.msg) a.msg.style.display = "none";
    atualizarOverlay(a);
  }
  // Resolve a URL assinada (se houver data-aula-url) e toca.
  function aguardarMidia(v) {
    if (v.readyState >= 1) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () { limpar(); resolve(); }, 15000);
      function limpar() {
        clearTimeout(timer);
        v.removeEventListener("loadedmetadata", ok);
        v.removeEventListener("canplay", ok);
        v.removeEventListener("error", falhou, true);
      }
      function ok() { limpar(); resolve(); }
      function falhou() {
        limpar();
        var e = new Error("O aparelho não conseguiu carregar o vídeo.");
        e.codigo = "midia";
        reject(e);
      }
      v.addEventListener("loadedmetadata", ok);
      v.addEventListener("canplay", ok);
      v.addEventListener("error", falhou, true);
    });
  }
  function resolver(a, forcar) {
    var v = a.media;
    if (!ehVideo(v)) return Promise.resolve();
    v.controls = true;
    var url = v.getAttribute("data-aula-url");
    if (!url) return Promise.resolve();
    if (!forcar && (v.currentSrc || v.src) && !a.erro) {
      limparErro(a); return Promise.resolve();
    }
    if (a.resolvendo) return a.resolvendo;
    if (forcar) {
      if (window.elevartVideoUrlEsquecer) {
        window.elevartVideoUrlEsquecer(url);
      }
      v.pause();
      v.removeAttribute("src");
      try { v.load(); } catch (e) {}
    }
    a.carregando = true; limparErro(a); atualizarOverlay(a);
    var p = window.elevartVideoUrl
      ? window.elevartVideoUrl(url, !!forcar) : Promise.resolve(url);
    a.resolvendo = p.then(function (u) {
      v.src = u;
      try { v.load(); } catch (e) {}
      return aguardarMidia(v);
    }).then(function () {
      a.carregando = false; a.resolvendo = null;
      limparErro(a); atualizarOverlay(a);
    }).catch(function (e) {
      a.carregando = false; a.resolvendo = null;
      mostrarErro(a, e);
      throw e;
    });
    return a.resolvendo;
  }
  function tentarTocar(a) {
    var forcar = !!(a.erro || a.media.error);
    limparErro(a);
    return resolver(a, forcar).then(function () {
      var p = a.media.play();
      if (p && p.catch) p.catch(function () { atualizarOverlay(a); });
      atualizarOverlay(a);
    }).catch(function () { /* mensagem já exibida */ });
  }

  /* ---------- restaurar / fechar / minimizar ---------- */
  function restaurar(voltarRolando) {
    if (!atual) return;
    var a = atual; atual = null;
    var tempo = ehVideo(a.media) ? a.media.currentTime : 0;
    var estavaTocando = ehVideo(a.media) && !a.media.paused;
    a.wrap.appendChild(a.media);
    if (a.playBtn) a.wrap.appendChild(a.playBtn);
    if (a.msg) a.wrap.appendChild(a.msg);
    a.ph.style.display = "none";
    a.mini.remove(); a.mini = null;
    a.wrap.querySelectorAll(".mp-open").forEach(function (b) { b.remove(); });
    a.pausaAte = Date.now() + 1500;
    porBotao(a);
    observar(a);
    // Mesmo elemento, sem recarregar: tempo preservado. Se o
    // navegador pausar na mudança de lugar, retoma de onde estava.
    if (ehVideo(a.media)) {
      if (Math.abs(a.media.currentTime - tempo) > 0.5) {
        try { a.media.currentTime = tempo; } catch (e) {}
      }
      if (estavaTocando && a.media.paused) a.media.play().catch(function () {});
    }
    atualizarOverlay(a);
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
    var r = a.wrap.getBoundingClientRect();
    a.ph.style.height = Math.max(64, r.height) + "px";
    a.ph.style.display = "flex";
    var mini = document.createElement("div");
    mini.className = "mp-mini";
    mini.setAttribute("role", "region");
    mini.setAttribute("aria-label", "Miniplayer de vídeo — puxe para baixo para voltar à página");
    var bar = document.createElement("div");
    bar.className = "mp-bar";
    var grip = document.createElement("div");
    grip.className = "mp-grip";
    bar.appendChild(grip);
    if (pipSuportado(a.media)) {
      bar.appendChild(botao("⧉", "Picture-in-Picture (janela flutuante do aparelho)", function () {
        a.media.requestPictureInPicture().catch(function () {});
      }));
    }
    bar.appendChild(botao("⛶", "Voltar ao tamanho normal", function () { restaurar(true); }));
    bar.appendChild(botao("✕", "Fechar miniplayer", fechar));
    mini.appendChild(a.media);
    if (a.playBtn) mini.appendChild(a.playBtn);
    if (a.msg) mini.appendChild(a.msg);
    mini.appendChild(bar);
    document.body.appendChild(mini);
    a.mini = mini;
    arrastar(a, mini, bar);
    atualizarOverlay(a);
    if (ehVideo(a.media) && a.media.paused && a.media.currentSrc) {
      a.media.play().catch(function () {});
    }
  }

  /* Arrastar a janela; puxar para baixo (swipe down) restaura
     o vídeo no lugar original, como no YouTube. */
  function arrastar(a, mini, bar) {
    var sx = 0, sy = 0, ox = 0, oy = 0, movendo = false, pid = null;
    function comecar(e) {
      if (e.target.classList && e.target.classList.contains("mp-btn")) return;
      // Só pega pela barra superior ou pelo terço de cima da janela,
      // para não roubar o toque dos controles nativos (embaixo).
      var r = mini.getBoundingClientRect();
      if (e.clientY - r.top > r.height * 0.38) return;
      movendo = true; pid = e.pointerId;
      sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
      mini.style.left = ox + "px"; mini.style.top = oy + "px";
      mini.style.right = "auto"; mini.style.bottom = "auto";
      try { mini.setPointerCapture(pid); } catch (err) {}
      e.preventDefault();
    }
    function mover(e) {
      if (!movendo || e.pointerId !== pid) return;
      var x = Math.min(Math.max(4, ox + e.clientX - sx), innerWidth - mini.offsetWidth - 4);
      var y = Math.min(Math.max(-40, oy + e.clientY - sy), innerHeight - 60);
      mini.style.left = x + "px"; mini.style.top = y + "px";
      // dica visual: encolhe um pouco conforme puxa para baixo
      var dy = e.clientY - sy;
      mini.style.opacity = dy > 40 ? String(Math.max(0.55, 1 - (dy - 40) / 260)) : "1";
    }
    function terminar(e) {
      if (!movendo || e.pointerId !== pid) return;
      movendo = false;
      mini.style.opacity = "1";
      var dy = e.clientY - sy, dx = e.clientX - sx;
      // Swipe down: puxou para baixo o bastante e mais vertical
      // que horizontal -> volta para a timeline/lugar original.
      if (dy > 80 && dy > Math.abs(dx) * 1.1) {
        restaurar(true);
      }
    }
    mini.addEventListener("pointerdown", comecar);
    mini.addEventListener("pointermove", mover);
    mini.addEventListener("pointerup", terminar);
    mini.addEventListener("pointercancel", terminar);
  }

  /* Tela cheia: puxar para baixo a partir do topo sai da tela
     cheia e volta para a página, sem perder o tempo. */
  function gestoTelaCheia(a) {
    var sy = null, sx = null;
    function alvo(e) {
      var fs = document.fullscreenElement || document.webkitFullscreenElement;
      return fs && (fs === a.media || fs === a.wrap || a.wrap.contains(fs));
    }
    [a.media, a.wrap].forEach(function (el) {
      el.addEventListener("touchstart", function (e) {
        if (!alvo(e)) { sy = null; return; }
        var t = e.touches[0];
        // só do terço superior, longe dos controles
        if (t.clientY > innerHeight * 0.35) { sy = null; return; }
        sx = t.clientX; sy = t.clientY;
      }, { passive: true });
      el.addEventListener("touchmove", function (e) {
        if (sy === null || !alvo(e)) return;
        var t = e.touches[0];
        if (t.clientY - sy > 24) e.preventDefault();
      }, { passive: false });
      el.addEventListener("touchend", function (e) {
        if (sy === null) return;
        var t = e.changedTouches[0];
        var dy = t.clientY - sy, dx = t.clientX - sx;
        sy = null;
        if (dy > 90 && dy > Math.abs(dx) * 1.1 && alvo(e)) {
          var tempo = ehVideo(a.media) ? a.media.currentTime : 0;
          var tocava = ehVideo(a.media) && !a.media.paused;
          var sair = document.exitFullscreen
            ? document.exitFullscreen() : Promise.resolve();
          Promise.resolve(sair).catch(function () {}).then(function () {
            if (atual === a) restaurar(true);
            else a.wrap.scrollIntoView({ behavior: "smooth", block: "center" });
            if (ehVideo(a.media)) {
              if (Math.abs(a.media.currentTime - tempo) > 0.5) {
                try { a.media.currentTime = tempo; } catch (err) {}
              }
              if (tocava && a.media.paused) a.media.play().catch(function () {});
            }
          });
        }
      }, { passive: true });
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
    if (atual === a || !tocando(a.media) || !foraDaTela(a) || !a.ativado) return;
    var falta = (a.pausaAte || 0) - Date.now();
    if (falta > 0) {
      // Rolou durante a trava da abertura: recheca quando ela passar.
      if (!a.rechecar) {
        a.rechecar = setTimeout(function () {
          a.rechecar = null; talvezMinimizar(a);
        }, falta + 60);
      }
      return;
    }
    minimizar(a);
  }
  function observar(a) {
    if ("IntersectionObserver" in window) {
      if (a.io) a.io.disconnect();
      a.io = new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (!e.isIntersecting) talvezMinimizar(a); });
      }, { threshold: 0.25 });
      a.io.observe(a.wrap);
    }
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
    if (media._mp) return media._mp;
    media.dataset.mpPronto = "1";
    var cs = getComputedStyle(media);
    var wrap = document.createElement("div");
    wrap.className = "mp-wrap";
    if (media.parentNode) media.parentNode.insertBefore(wrap, media);
    wrap.appendChild(media);
    if (cs.position === "absolute" || cs.position === "fixed") {
      // Player que preenche o contêiner (Universidade: vídeo
      // absolute inset:0). O wrap ocupa o lugar inteiro —
      // inset:0 explícito, senão colapsa e os ícones vão
      // parar no centro de um player preto sem play.
      wrap.style.position = cs.position;
      wrap.style.top = "0"; wrap.style.right = "0";
      wrap.style.bottom = "0"; wrap.style.left = "0";
      wrap.style.width = "auto"; wrap.style.height = "auto";
    } else if (cs.aspectRatio && cs.aspectRatio !== "auto") {
      wrap.style.aspectRatio = cs.aspectRatio;
    } else if (!ehVideo(media)) {
      wrap.style.aspectRatio = "16/9";
    } else if (!media.getAttribute("height")) {
      wrap.style.aspectRatio = "16/9";
    }
    var ph = document.createElement("div");
    ph.className = "mp-ph";
    ph.textContent = "▶ Vídeo no miniplayer — tocar para voltar";
    ph.addEventListener("click", function () { restaurar(true); });
    wrap.appendChild(ph);
    var a = {
      media: media, wrap: wrap, ph: ph, mini: null, io: null,
      ativado: false, playBtn: null, msg: null, erro: null,
      carregando: false, resolvendo: null,
      pausaAte: Date.now() + 1200 // não minimizar na abertura/rolagem automática
    };
    media._mp = a;
    if (ehVideo(media)) {
      media.controls = true;          // controles nativos sempre
      media.playsInline = true;
      if (!media.getAttribute("preload")) media.preload = "metadata";
      var playBtn = document.createElement("button");
      playBtn.type = "button"; playBtn.className = "mp-play";
      playBtn.textContent = "▶";
      playBtn.setAttribute("aria-label", "Assistir à aula");
      playBtn.addEventListener("click", function (e) {
        e.stopPropagation(); tentarTocar(a);
      });
      a.playBtn = playBtn;
      var msg = document.createElement("div");
      msg.className = "mp-msg";
      a.msg = msg;
      wrap.appendChild(playBtn);
      wrap.appendChild(msg);
      ["play", "pause", "ended", "canplay", "loadedmetadata",
       "emptied", "waiting", "playing"].forEach(function (ev) {
        media.addEventListener(ev, function () { atualizarOverlay(a); });
      });
      media.addEventListener("error", function () {
        if (media.currentSrc && !a.resolvendo) {
          var e = new Error("O aparelho não conseguiu carregar o vídeo.");
          e.codigo = "midia";
          mostrarErro(a, e);
        }
      }, true);
      atualizarOverlay(a);
      gestoTelaCheia(a);
    }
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
    // Resolve a URL assinada de um <video data-aula-url> e
    // mostra mensagem clara se falhar (sem apagar o player).
    resolver: function (video, forcar) {
      return resolver(preparar(video), !!forcar);
    },
    tentarTocar: function (video) {
      return tentarTocar(preparar(video));
    },
    // Toca uma URL embutida na página (Matemática/Inglês).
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
      v.controls = true; v.playsInline = true;
      v.setAttribute("data-aula-url", url);
      v.style.cssText = "width:100%;aspect-ratio:16/9;background:#000;border-radius:10px";
      box.appendChild(h); box.appendChild(v);
      box.scrollIntoView({ behavior: "smooth", block: "center" });
      var a = preparar(v);
      a.pausaAte = Date.now() + 2500; // espera a rolagem até o player
      return tentarTocar(a).then(function () {
        if (a.erro) throw a.erro;
      });
    }
  };
})();
