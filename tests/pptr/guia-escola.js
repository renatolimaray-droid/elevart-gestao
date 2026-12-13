// Guia da Escola 2026-12-13: assistente por regras, dados verídicos,
// admite não saber. Toque real, retrato 412x915 + paisagem 915x412.
const puppeteer = require("puppeteer-core");
const fs = require("fs");
const OUT = "/home/hatch/workspace/elevart-gestao/tests/guia-escola";
fs.mkdirSync(OUT, { recursive: true });
let fails = 0, total = 0;
const check = (n, ok, x = "") => { total++; console.log((ok ? "PASS" : "FAIL") + " " + n + (x ? " — " + x : "")); if (!ok) fails++; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function newPage(browser, file, w, h) {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push("pageerror: " + e.message));
  page.on("console", m => { if (m.type() === "error" && !/favicon|supabase|Failed to load resource/i.test(m.text())) errors.push("console: " + m.text()); });
  await page.setViewport({ width: w, height: h, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(() => {
    try {
      localStorage.setItem("sb-qpbrzruafinsktztwiax-auth-token", JSON.stringify({
        access_token: "teste-local", user: { id: "teste" },
        expires_at: Math.floor(Date.now() / 1000) + 3600 }));
    } catch (e) {}
  });
  await page.goto("file:///home/hatch/workspace/elevart-gestao/" + file, { waitUntil: "load", timeout: 30000 });
  await sleep(800);
  return { page, errors };
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/opt/hatch/bin/hatch-chromium-sandbox", pipe: true, headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--allow-file-access-from-files"]
  });

  for (const [label, w, h] of [["retrato", 412, 915], ["paisagem", 915, 412]]) {
    const { page, errors } = await newPage(browser, "escola-matematica.html", w, h);
    // esconde trava p/ testar abas (licença não é o objeto aqui)
    await page.evaluate(() => { const l = document.getElementById("escola-lock"); if (l) l.style.display = "none"; });

    const fab = await page.$("#guiaFab");
    check(label + " botão Guia existe", !!fab);
    const box = await fab.boundingBox();
    check(label + " botão dentro da tela", box && box.x >= 0 && box.y >= 0 && box.x + box.width <= w + 1 && box.y + box.height <= h + 1,
      box ? JSON.stringify(box) : "sem box");
    await page.tap("#guiaFab");
    await sleep(300);
    check(label + " painel abre no toque", await page.$eval("#guiaPanel", el => el.classList.contains("open")));
    const head = await page.$eval(".guia-head", el => el.textContent);
    check(label + " honesto: não é IA generativa", /não é IA generativa/.test(head));

    // chip atraso -> R$ 2,00/dia + fonte + ação de aba
    await page.evaluate(() => {
      [...document.querySelectorAll(".guia-chip")].find(c => /atrasar/.test(c.textContent)).click();
    });
    await sleep(250);
    let txt = await page.$eval("#guiaMsgs", el => el.textContent);
    check(label + " atraso cita multa real R$ 2,00/dia", /R\$ 2,00 por dia/.test(txt));
    check(label + " atraso cita 14 dias desligamento", /14 dias/.test(txt));
    check(label + " resposta cita onde está", /Onde está:/.test(txt));
    await page.screenshot({ path: OUT + "/" + label + "-guia-atraso.png" });

    // pergunta digitada: licença
    await page.type("#guiaInput", "quanto custa a licença?");
    await page.tap("#guiaSend");
    await sleep(250);
    txt = await page.$eval("#guiaMsgs", el => el.textContent);
    check(label + " licença R$ 89,90 / 30 dias", /R\$ 89,90/.test(txt) && /30 dias/.test(txt));

    // desconhecido: admite, não inventa
    await page.type("#guiaInput", "qual o sentido da vida?");
    await page.keyboard.press("Enter");
    await sleep(250);
    txt = await page.$eval("#guiaMsgs", el => el.textContent);
    check(label + " desconhecido admite não saber", /não sei responder/.test(txt) && /não vou inventar/.test(txt));

    // ação abrir aba mensalidades
    await page.evaluate(() => {
      const btns = [...document.querySelectorAll(".guia-acao")];
      const b = btns.find(x => /Abrir essa aba/.test(x.textContent));
      if (b) b.click();
    });
    await sleep(350);
    check(label + " ação abre aba Mensalidades", await page.$eval("#tab-mensalidades", el => el.classList.contains("active")));
    check(label + " painel fecha após ação", await page.$eval("#guiaPanel", el => !el.classList.contains("open")));

    // lógica direta: matrícula / login / aulas / contato sem número inventado
    const r = await page.evaluate(() => ({
      mat: window.__guiaResponder("como faço a matrícula do meu filho?"),
      login: window.__guiaResponder("esqueci a senha, como entrar?"),
      aulas: window.__guiaResponder("quais aulas tem?"),
      contato: window.__guiaResponder("qual o whatsapp da escola?"),
      nada: window.__guiaResponder("receita de bolo de cenoura")
    }));
    check(label + " matrícula responde com aba Alunos", !!r.mat && /Alunos/.test(r.mat.texto));
    check(label + " login explica duas portas", !!r.login && /Sou aluno/.test(r.login.texto) && /Sou escola/.test(r.login.texto));
    check(label + " aulas cita grade de 57", !!r.aulas && /57 aulas/.test(r.aulas.texto));
    check(label + " contato não inventa número", !!r.contato && !/\(\d{2}\)/.test(r.contato.texto));
    check(label + " fora do tema retorna null", r.nada === null);
    check(label + " zero erros de console", errors.length === 0, errors.join(" | "));
    await page.close();
  }

  // página do aluno também tem o guia
  const { page, errors } = await newPage(browser, "matematica-brutal.html", 412, 915);
  check("aluno botão Guia existe", !!(await page.$("#guiaFab")));
  await page.tap("#guiaFab");
  await sleep(300);
  await page.evaluate(() => {
    [...document.querySelectorAll(".guia-chip")].find(c => /aulas/.test(c.textContent)).click();
  });
  await sleep(250);
  const txt = await page.$eval("#guiaMsgs", el => el.textContent);
  check("aluno aulas 57 + fonte", /57 aulas/.test(txt) && /Onde está:/.test(txt));
  await page.screenshot({ path: OUT + "/aluno-guia.png" });
  check("aluno zero erros de console", errors.length === 0, errors.join(" | "));
  await page.close();

  // tela de entrada (login/portas) também tem guia, antes do login
  const e = await newPage(browser, "matematica.html", 412, 915);
  check("entrada botão Guia existe", !!(await e.page.$("#guiaFab")));
  await e.page.tap("#guiaFab");
  await sleep(300);
  await e.page.type("#guiaInput", "como entro? esqueci a senha");
  await e.page.tap("#guiaSend");
  await sleep(250);
  const etxt = await e.page.$eval("#guiaMsgs", el => el.textContent);
  check("entrada login duas portas", /Sou aluno/.test(etxt) && /Sou escola/.test(etxt));
  await e.page.screenshot({ path: OUT + "/entrada-guia.png" });
  check("entrada zero erros de console", e.errors.length === 0, e.errors.join(" | "));
  await e.page.close();

  await browser.close();
  console.log("\n" + (total - fails) + "/" + total + " PASS");
  process.exit(fails ? 1 : 0);
})();
