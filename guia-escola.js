// Guia da Escola — assistente por regras (NÃO é IA generativa).
// Responde só com dados verídicos do próprio sistema, cita onde está
// a informação e admite quando não sabe. Sem inventar nada.
(function () {
  "use strict";
  if (window.__guiaEscola) return;
  window.__guiaEscola = true;

  function cfg() {
    var d = { dueDay: 10, dailyFine: 2, warn2Days: 7, disconnectDays: 14, planValue: 89.9, schoolName: "" };
    try {
      var s = JSON.parse(localStorage.getItem("escola-matematica-v1") || "null");
      if (s && s.config) {
        ["dueDay", "dailyFine", "warn2Days", "disconnectDays", "planValue", "schoolName"].forEach(function (k) {
          if (s.config[k] !== undefined && s.config[k] !== null) d[k] = s.config[k];
        });
      }
    } catch (e) {}
    return d;
  }
  function money(v) {
    return "R$ " + Number(v || 0).toFixed(2).replace(".", ",");
  }
  function norm(t) {
    return (t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }

  // Cada resposta: palavras-chave, texto (só fato do sistema), fonte
  // (onde está no sistema) e, quando existe, a aba para abrir.
  var KB = [
    { k: ["licenca", "codigo de acesso", "codigo", "89", "plano do sistema", "comprar acesso", "renovar", "30 dias"],
      a: function () { return "O acesso da escola ao sistema custa <b>R$ 89,90 por mês</b> e cada pagamento vale <b>30 dias</b>. O código de acesso chega assim que o Pix confirma; para renovar, paga de novo e recebe um código novo. Quem já tem código digita na tela de entrada da área da escola."; },
      f: "Tela de entrada da área da escola (\"Sou escola\")", link: ["vender-escola.html", "Comprar acesso — R$ 89,90/mês →"] },
    { k: ["atrasar a mensalidade", "mensalidade atrasada", "atraso", "atrasar", "atrasou", "atrasado", "multa", "inadimpl", "desligado", "desligamento", "aviso"],
      a: function () { var c = cfg(); return "Regra de atraso desta escola: vencimento no <b>dia " + c.dueDay + "</b> de cada mês. Quem não paga recebe o <b>1º aviso</b> no vencimento e o <b>2º aviso</b> depois de <b>" + c.warn2Days + " dias</b>. A multa é de <b>" + money(c.dailyFine) + " por dia</b> de atraso. Com <b>" + c.disconnectDays + " dias</b> sem pagar, o aluno é <b>desligado</b> — e pagar o mês atrasado reativa na hora. Esses valores são os configurados nesta escola; a direção pode mudá-los."; },
      f: "Aba Mensalidades e Configurações → Regras de atraso", tab: "mensalidades" },
    { k: ["mensalidade", "vencimento", "quando vence", "pagar o mes", "cobrar", "devendo"],
      a: function () { var c = cfg(); return "A mensalidade de cada aluno é o valor cadastrado para ele (cada escola define o seu) e vence no <b>dia " + c.dueDay + "</b> de cada mês. Na aba <b>Mensalidades</b> você vê quem pagou, quem está pendente ou atrasado, o total com multa e pode cobrar o responsável pelo WhatsApp."; },
      f: "Aba Mensalidades", tab: "mensalidades" },
    { k: ["matricula", "matricular", "cadastrar aluno", "novo aluno", "inscricao", "inscrever"],
      a: function () { return "Para matricular, cadastre primeiro a <b>turma</b> (aba Turmas) e depois o aluno na aba <b>Alunos</b>: nome completo, data de nascimento, mensalidade, turma, responsável e WhatsApp do responsável. É esse cadastro que alimenta notas, frequência, boletim e mensalidades."; },
      f: "Abas Turmas e Alunos", tab: "alunos" },
    { k: ["login", "entrar", "senha", "conta", "esqueci", "acesso do aluno", "sou aluno", "sou escola"],
      a: function () { return "O sistema abre com login (e-mail e senha). Depois de entrar, são duas portas: <b>\"Sou aluno\"</b> abre desafio, simulado e videoaulas; <b>\"Sou escola\"</b> pede também o <b>código de licença</b> da escola e abre a gestão (alunos, notas, mensalidades, vendas). Conta nova entra como aluno."; },
      f: "Tela inicial do Matemática Brutal (login e as duas portas)" },
    { k: ["aula", "videoaula", "grade", "curso de matematica", "57"],
      a: function () { return "Na área do aluno, o curso de matemática tem <b>57 aulas</b> em duas seções — <b>Base</b> (operações, frações, potenciação) e <b>Aulas</b> (álgebra, funções, geometria, trigonometria e além). As aulas marcadas <b>\"▶ vídeo disponível\"</b> já estão prontas; as marcadas <b>\"em produção\"</b> entram conforme forem gravadas. Também há desafio, simulado e o módulo Inglês 360°."; },
      f: "Área do aluno → Videoaulas" },
    { k: ["nota", "boletim", "media", "aprovacao", "reprovado"],
      a: function () { return "As notas são lançadas na aba <b>Notas</b>, por avaliação e bimestre. O <b>boletim</b> de cada aluno sai na aba Boletins e pode ser enviado no WhatsApp do responsável. A média de aprovação é definida pela escola em Configurações."; },
      f: "Abas Notas, Boletins e Configurações", tab: "notas" },
    { k: ["frequencia", "chamada", "falta", "presenca"],
      a: function () { return "A chamada é feita na aba <b>Frequência</b>, em cada aula, marcando presença e falta dos alunos da turma."; },
      f: "Aba Frequência", tab: "frequencia" },
    { k: ["turma", "horario", "professor"],
      a: function () { return "As turmas ficam na aba <b>Turmas</b>: nome, série/nível, horário, dias da semana e professor(a). Cadastre a turma antes de matricular os alunos nela."; },
      f: "Aba Turmas", tab: "turmas" },
    { k: ["venda", "loja", "livro", "material", "comprar livro"],
      a: function () { return "Na aba <b>Vendas</b> a escola vende livros e material didático: monta o carrinho e finaliza o pedido no WhatsApp."; },
      f: "Aba Vendas", tab: "vendas" },
    { k: ["avaliacao", "prova", "gabarito", "simulado"],
      a: function () { return "Na aba <b>Avaliações</b> ficam as provas por ano e bimestre, para imprimir ou mandar no WhatsApp — o gabarito fica no botão do professor. Na área do aluno também há simulado para treinar."; },
      f: "Aba Avaliações", tab: "avaliacoes" },
    { k: ["relatorio", "dinheiro do mes", "resumo"],
      a: function () { return "A aba <b>Relatórios</b> mostra como está cada turma e o dinheiro do mês. O <b>Painel</b> resume alunos, turmas e alertas de atraso."; },
      f: "Abas Painel e Relatórios", tab: "relatorios" },
    { k: ["configuracao", "configurar", "mudar valor", "nome da escola", "apagar dados", "demonstracao"],
      a: function () { return "Em <b>Configurações</b> a escola muda nome, média de aprovação, dia do vencimento, valor do plano e as regras de atraso (multa por dia, 2º aviso e desligamento). Lá também apaga os dados de demonstração para começar de verdade. Cuidado: \"Apagar TODOS os dados\" não tem volta."; },
      f: "Aba Configurações", tab: "config" },
    { k: ["quem e voce", "voce e uma ia", "inteligencia artificial", "robo", "chatgpt"],
      a: function () { return "Eu sou o <b>Guia da Escola</b>: um assistente de regras, <b>não sou uma IA generativa</b>. Respondo só com as informações reais deste sistema e mostro onde cada uma está. Se eu não souber, digo que não sei — não invento."; },
      f: "Este guia" },
    { k: ["contato", "falar com", "whatsapp da escola", "secretaria", "telefone", "humano", "atendente"],
      a: function () { return "Para falar com uma pessoa, procure a <b>secretaria/direção da escola</b> pelos canais que ela divulga. Eu não tenho um número de contato para passar aqui — prefiro não inventar um."; },
      f: "Canais oficiais da escola" }
  ];

  function responder(pergunta) {
    var q = norm(pergunta);
    var best = null, bestScore = 0;
    KB.forEach(function (item) {
      var score = 0;
      item.k.forEach(function (kw) { if (q.indexOf(norm(kw)) >= 0) score += kw.length; });
      if (score > bestScore) { bestScore = score; best = item; }
    });
    if (!best) return null;
    return best;
  }

  // ---------- Interface (preto/rosa, celular primeiro) ----------
  var css = document.createElement("style");
  css.textContent =
    "#guiaFab{position:fixed;right:14px;bottom:14px;z-index:100000;background:#FF2E9A;color:#fff;border:none;border-radius:999px;padding:14px 18px;font-size:16px;font-weight:900;cursor:pointer;box-shadow:0 6px 24px rgba(255,46,154,.45);font-family:system-ui,-apple-system,Arial,sans-serif}" +
    "#guiaFab:active{transform:scale(.96)}" +
    "#guiaPanel{position:fixed;inset:auto 10px 10px 10px;z-index:100001;max-width:480px;margin:0 auto;background:#0d0d0d;color:#fff;border:2px solid #FF2E9A;border-radius:20px;font-family:system-ui,-apple-system,Arial,sans-serif;display:none;flex-direction:column;max-height:82vh;box-shadow:0 12px 40px rgba(0,0,0,.7)}" +
    "#guiaPanel.open{display:flex}" +
    ".guia-head{display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:1px solid #262626}" +
    ".guia-head b{font-size:17px}.guia-head small{display:block;color:#c9c9c9;font-size:12px;font-weight:600;margin-top:2px;line-height:1.4}" +
    "#guiaClose{margin-left:auto;background:#1c1c1c;color:#FF2E9A;border:2px solid #FF2E9A;border-radius:12px;width:42px;height:42px;font-size:18px;font-weight:900;cursor:pointer;flex-shrink:0}" +
    "#guiaMsgs{overflow-y:auto;padding:14px 16px;display:flex;flex-direction:column;gap:10px}" +
    ".guia-msg{max-width:92%;padding:11px 13px;border-radius:16px;font-size:15px;line-height:1.55}" +
    ".guia-msg.eu{align-self:flex-end;background:#FF2E9A;color:#fff;border-bottom-right-radius:4px;font-weight:700}" +
    ".guia-msg.guia{align-self:flex-start;background:#171717;border:1px solid #2a2a2a;border-bottom-left-radius:4px}" +
    ".guia-fonte{display:block;margin-top:8px;font-size:12px;color:#FF2E9A;font-weight:800}" +
    ".guia-acao{display:inline-block;margin-top:10px;background:#FF2E9A;color:#fff;border:none;border-radius:12px;padding:11px 14px;font-size:14px;font-weight:900;cursor:pointer;text-decoration:none}" +
    "#guiaChips{display:flex;gap:8px;flex-wrap:wrap;padding:0 16px 10px}" +
    ".guia-chip{background:#171717;color:#fff;border:2px solid #333;border-radius:999px;padding:9px 13px;font-size:13.5px;font-weight:800;cursor:pointer}" +
    ".guia-chip:active{border-color:#FF2E9A;color:#FF2E9A}" +
    ".guia-form{display:flex;gap:8px;padding:12px 14px;border-top:1px solid #262626}" +
    "#guiaInput{flex:1;min-width:0;padding:13px;border-radius:12px;border:2px solid #2a2a2a;background:#050505;color:#fff;font-size:16px}" +
    "#guiaSend{background:#FF2E9A;color:#fff;border:none;border-radius:12px;padding:0 18px;font-size:15px;font-weight:900;cursor:pointer}" +
    "@media print{#guiaFab,#guiaPanel{display:none!important}}";
  document.head.appendChild(css);

  var fab = document.createElement("button");
  fab.id = "guiaFab";
  fab.type = "button";
  fab.textContent = "💬 Guia";
  fab.setAttribute("aria-label", "Abrir o Guia da Escola");
  document.body.appendChild(fab);

  var panel = document.createElement("div");
  panel.id = "guiaPanel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Guia da Escola");
  panel.innerHTML =
    '<div class="guia-head"><div><b>💬 Guia da Escola</b>' +
    "<small>Assistente de regras do sistema — não é IA generativa. Respondo só com dados reais daqui e mostro onde estão.</small></div>" +
    '<button id="guiaClose" type="button" aria-label="Fechar o guia">✕</button></div>' +
    '<div id="guiaMsgs"></div>' +
    '<div id="guiaChips"></div>' +
    '<div class="guia-form"><input id="guiaInput" type="text" placeholder="Pergunte: matrícula, atraso, licença..." autocomplete="off">' +
    '<button id="guiaSend" type="button">Enviar</button></div>';
  document.body.appendChild(panel);

  var msgs = panel.querySelector("#guiaMsgs");
  var input = panel.querySelector("#guiaInput");
  var greeted = false;

  function addMsg(html, who) {
    var d = document.createElement("div");
    d.className = "guia-msg " + who;
    d.innerHTML = html;
    msgs.appendChild(d);
    msgs.scrollTop = msgs.scrollHeight;
    return d;
  }
  function esc(t) {
    return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function perguntar(texto) {
    var q = (texto || "").trim();
    if (!q) return;
    addMsg(esc(q), "eu");
    var item = responder(q);
    if (!item) {
      addMsg("Isso eu <b>não sei responder</b> com as informações do sistema — e não vou inventar. Tente perguntar sobre <b>matrícula, mensalidade, atraso e multa, licença, login, aulas, notas ou frequência</b>. Para o resto, fale com a <b>secretaria/direção da escola</b> pelos canais que ela divulga.", "guia");
      return;
    }
    var html = item.a() + '<span class="guia-fonte">📍 Onde está: ' + esc(item.f) + "</span>";
    var d = addMsg(html, "guia");
    if (item.tab && document.querySelector('[data-tab="' + item.tab + '"]')) {
      var b = document.createElement("button");
      b.className = "guia-acao";
      b.type = "button";
      b.textContent = "Abrir essa aba →";
      b.onclick = function () {
        document.querySelector('[data-tab="' + item.tab + '"]').click();
        panel.classList.remove("open");
        window.scrollTo({ top: 0, behavior: "smooth" });
      };
      d.appendChild(document.createElement("br"));
      d.appendChild(b);
    }
    if (item.link) {
      var a = document.createElement("a");
      a.className = "guia-acao";
      a.href = item.link[0];
      a.textContent = item.link[1];
      d.appendChild(document.createElement("br"));
      d.appendChild(a);
    }
    msgs.scrollTop = msgs.scrollHeight;
  }

  var chips = ["Como faço a matrícula?", "E se atrasar a mensalidade?", "Quanto custa a licença?", "Como entro no sistema?", "Quais são as aulas?"];
  var chipsBox = panel.querySelector("#guiaChips");
  chips.forEach(function (c) {
    var b = document.createElement("button");
    b.className = "guia-chip";
    b.type = "button";
    b.textContent = c;
    b.onclick = function () { perguntar(c); };
    chipsBox.appendChild(b);
  });

  fab.onclick = function () {
    panel.classList.add("open");
    if (!greeted) {
      greeted = true;
      addMsg("Olá! 👋 Sou o <b>Guia da Escola</b>. Pergunte sobre matrícula, mensalidade, atraso, licença, login ou aulas. Respondo só com o que está de verdade neste sistema — se não souber, eu digo.", "guia");
    }
    setTimeout(function () { input.focus(); }, 60);
  };
  panel.querySelector("#guiaClose").onclick = function () { panel.classList.remove("open"); };
  panel.querySelector("#guiaSend").onclick = function () { perguntar(input.value); input.value = ""; };
  input.addEventListener("keydown", function (e) {
    if (e.key === "Enter") { perguntar(input.value); input.value = ""; }
  });

  // Para teste automatizado (não expõe dados, só a lógica de resposta).
  window.__guiaResponder = function (q) {
    var item = responder(q);
    return item ? { texto: item.a(), fonte: item.f, tab: item.tab || null } : null;
  };
})();
