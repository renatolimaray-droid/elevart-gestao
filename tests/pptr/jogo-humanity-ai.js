// HUMANITY & AI (2026-12-13): companheiros NEXUS/ORION/MED-X/TITAN,
// sobrevivência (config vidas/dificuldade, queda, resgate), HUD futurista,
// menu/coop. Retrato 412x915 e paisagem 915x412, toque real via CDP.
const puppeteer = require("puppeteer-core");
const fs = require("fs");
const OUT = "/home/hatch/workspace/elevart-gestao/tests/jogo-humanity-ai";
fs.mkdirSync(OUT, { recursive: true });
const URL = "file:///home/hatch/workspace/elevart-gestao/jogo-explorador.html";
let fails = 0, total = 0;
const check = (n, ok, x = "") => { total++; console.log((ok ? "PASS" : "FAIL") + " " + n + (x ? " — " + x : "")); if (!ok) fails++; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function newPage(browser, w, h) {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push("pageerror: " + e.message));
  page.on("console", m => { if (m.type() === "error") errors.push("console: " + m.text()); });
  await page.setViewport({ width: w, height: h, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(() => {
    try {
      if (!sessionStorage.getItem("humanityseeded")) {
        localStorage.setItem("aventura-explorador-v1", JSON.stringify({
          unlocked: 6, coins: 40, owned: { pistol: true }, weapon: "pistol",
          sound: false, musicStopped: true, alienVersion: 1 }));
        sessionStorage.setItem("humanityseeded", "1");
      }
    } catch (e) {}
  });
  await page.goto(URL, { waitUntil: "load", timeout: 30000 });
  await sleep(700);
  return { page, errors };
}
const ev = (page, fn, arg) => page.evaluate(fn, arg);
async function tapEl(page, sel) {
  const box = await page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    el.scrollIntoView({ block: "center" });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
  }, sel);
  if (!box || box.w === 0) throw new Error("tapEl sem caixa: " + sel);
  await sleep(120);
  await page.touchscreen.tap(box.x, box.y);
  await sleep(350);
}
const shown = (page, id) => ev(page, (i) => document.getElementById(i).classList.contains("show"), id);

(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/opt/hatch/bin/hatch-chromium-sandbox", pipe: true, headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--allow-file-access-from-files", "--autoplay-policy=no-user-gesture-required"],
  });

  for (const [name, w, h] of [["retrato", 412, 915], ["paisagem", 915, 412]]) {
    const { page, errors } = await newPage(browser, w, h);
    const P = (n, ok, x) => check(name + " " + n, ok, x);
    const cdp = await page.createCDPSession();
    const touch = (type, points) => cdp.send("Input.dispatchTouchEvent", {
      type, touchPoints: points.map(p => ({ x: p.x, y: p.y, id: p.id })) });

    // menu com identidade Humanity & AI + botão coop
    P("menu mostra Humanity & AI + botão Coop", await ev(page, () =>
      /HUMANITY/.test(document.body.textContent) && !!document.getElementById("btnCoop")));
    await page.screenshot({ path: `${OUT}/${name}-menu.png` });

    // configurações: dificuldade e vidas (toque real nos botões)
    await tapEl(page, "#btnSettings");
    P("configurações abre", await shown(page, "scrSettings"));
    const cfg0 = await ev(page, () => ({ d: window.__game.save.difficulty, v: window.__game.save.startLives,
      dTxt: document.getElementById("setDifficulty").textContent, vTxt: document.getElementById("setLivesCfg").textContent }));
    P("padrão preservado: Normal + 10 vidas", cfg0.d === "normal" && cfg0.v === 10 && cfg0.dTxt === "Normal" && /10/.test(cfg0.vTxt), JSON.stringify(cfg0));
    await tapEl(page, "#setLivesCfg"); // 10 -> 12
    await tapEl(page, "#setLivesCfg"); // 12 -> 15
    await tapEl(page, "#setLivesCfg"); // 15 -> 5
    await tapEl(page, "#setLivesCfg"); // 5 -> 8
    await tapEl(page, "#setDifficulty"); // normal -> dificil
    const cfg1 = await ev(page, () => ({ d: window.__game.save.difficulty, v: window.__game.save.startLives }));
    P("config vidas=8 e dificuldade=Difícil salva", cfg1.v === 8 && cfg1.d === "dificil", JSON.stringify(cfg1));
    await page.screenshot({ path: `${OUT}/${name}-config.png` });
    await tapEl(page, "#btnSettingsBack");

    // começa fase com 8 vidas (config aplicada)
    await ev(page, () => window.__game.start(0));
    await sleep(400);
    const start = await ev(page, () => ({ state: window.__game.state, lives: window.__game.lives,
      hum: window.__game.humanity }));
    P("fase começa com 8 vidas + companheiros/energia", start.state === "playing" && start.lives === 8 &&
      start.hum.energia >= 90 && start.hum.extraCheckpoints.length === 2, JSON.stringify(start.hum));

    // HUD futurista visível
    const hud = await ev(page, () => {
      const vis = (id) => { const el = document.getElementById(id); const r = el.getBoundingClientRect();
        return getComputedStyle(el).display !== "none" && r.width > 0 && el.textContent.trim().length > 0; };
      return { allies: vis("hudAllies"), mission: vis("hudMission"), lives: vis("hudLives"),
        weapon: vis("hudWeapon"), score: /⭐/.test(document.getElementById("hudAllies").textContent),
        alliesTxt: document.getElementById("hudAllies").textContent,
        missionTxt: document.getElementById("hudMission").textContent };
    });
    P("HUD aliados/missão/vidas/arma/pontos visível", hud.allies && hud.mission && hud.lives && hud.weapon && hud.score,
      hud.alliesTxt + " | " + hud.missionTxt);

    // gesto real: segurar direita anda (regressão) com companheiros seguindo
    const sb = await ev(page, () => { const r = document.querySelector("#stage").getBoundingClientRect();
      return { left: r.left, top: r.top, w: r.width, h: r.height }; });
    const x0 = await ev(page, () => window.__game.player.x);
    await touch("touchStart", [{ x: sb.left + sb.w * 0.68, y: sb.top + sb.h * 0.45, id: 1 }]);
    await sleep(650);
    const x1 = await ev(page, () => window.__game.player.x);
    await touch("touchEnd", []);
    P("gesto segurar direita anda (regressão)", x1 - x0 > 60, `dx=${Math.round(x1 - x0)}`);

    // ORION atira em inimigo próximo + NEXUS alerta
    const orion = await ev(page, () => {
      const g = window.__game;
      g.setLives(8); g.setEnergia(100);
      const e = g.level.enemies.find(en => en.alive);
      g.player.x = Math.max(40, e.x - 260); g.player.y = 426; g.player.dir = 1;
      const shots0 = g.humanity.orion.shotsFired;
      for (let k = 0; k < 240; k++) g.step();
      return { shots: g.humanity.orion.shotsFired - shots0, alerts: g.humanity.nexus.alerts,
        msg: g.humanity.nexus.msg, state: g.humanity.orion.state };
    });
    P("ORION atira sozinho em ameaça", orion.shots > 0, JSON.stringify(orion));
    P("NEXUS alerta contextual", orion.alerts > 0 && orion.msg.length > 5, orion.msg);
    await sleep(250);
    await page.screenshot({ path: `${OUT}/${name}-companheiros.png` });

    // TITAN bloqueia projétil
    const titan = await ev(page, () => {
      const g = window.__game;
      g.player.x = 300; g.player.y = 426;
      for (let k = 0; k < 30; k++) g.step(); // companheiros assentam
      const blocks0 = g.humanity.titan.blocks;
      g.enemyShots.push({ x: g.player.x + 70, y: g.player.y + 24, vx: -5, vy: 0, r: 6, kind: "alienSoldier", life: 120 });
      const lives0 = g.lives;
      for (let k = 0; k < 12; k++) g.step();
      return { blocks: g.humanity.titan.blocks - blocks0, livesSame: g.lives === lives0 };
    });
    P("TITAN bloqueia projétil sem perder vida", titan.blocks > 0 && titan.livesSame, JSON.stringify(titan));

    // MED-X cura com vida baixa
    const heal = await ev(page, () => {
      const g = window.__game;
      g.setEnergia(100); g.setLives(2);
      const heals0 = g.humanity.medx.heals;
      for (let k = 0; k < 20; k++) g.step();
      return { heals: g.humanity.medx.heals - heals0, lives: g.lives };
    });
    P("MED-X cura vida baixa (+1)", heal.heals > 0 && heal.lives === 3, JSON.stringify(heal));

    // MED-X reanima com kit (sem tela de derrota)
    const revive = await ev(page, () => {
      const g = window.__game;
      g.save.tools.medkit = 1; g.setLives(1);
      g.loseLife();
      return { state: g.state, lives: g.lives, kits: g.save.tools.medkit, revives: g.humanity.medx.revives };
    });
    P("MED-X reanima com kit e continua jogando", revive.state === "playing" && revive.lives >= 2 && revive.kits === 0,
      JSON.stringify(revive));

    // queda recupera no checkpoint sem perder moedas/progresso
    const fall = await ev(page, () => {
      const g = window.__game;
      g.setLives(6);
      g.player.x = g.checkpoint.x + 30; g.player.y = 426;
      for (let k = 0; k < 10; k++) g.step();
      const coins0 = g.coinsGot, score0 = g.score, cpActive = g.checkpoint.active;
      g.player.y = 700; g.step();
      return { cpActive, x: Math.round(g.player.x), cpX: Math.round(g.checkpoint.x),
        coinsSame: g.coinsGot === coins0, scoreSame: g.score === score0, lives: g.lives, state: g.state };
    });
    P("queda volta ao checkpoint sem perder progresso", fall.cpActive && Math.abs(fall.x - fall.cpX) < 60 &&
      fall.coinsSame && fall.scoreSame && fall.state === "playing", JSON.stringify(fall));

    // sem kit e sem vidas: tela de resgate -> continua daqui (custo em moedas)
    await ev(page, () => { const g = window.__game; g.save.tools.medkit = 0;
      g.player.x = 120; g.player.y = 426;
      for (let k = 0; k < 140; k++) g.step(); // espera invencibilidade pós-queda acabar
      g.setLives(1); g.loseLife();
      for (let k = 0; k < 80; k++) g.step(); });
    await sleep(300);
    P("sem vidas abre resgate (não game over permanente)", await shown(page, "scrOver") &&
      await ev(page, () => /resgate/i.test(document.getElementById("overTitle").textContent)));
    const coinsBefore = await ev(page, () => window.__game.save.coins);
    await page.screenshot({ path: `${OUT}/${name}-resgate.png` });
    await tapEl(page, "#btnRescue");
    const rescued = await ev(page, () => ({ state: window.__game.state, lives: window.__game.lives,
      coins: window.__game.save.coins, rescues: window.__game.humanity.rescues }));
    P("resgate continua a fase pagando moedas", rescued.state === "playing" && rescued.lives >= 3 &&
      rescued.coins >= coinsBefore - Math.min(30, coinsBefore) &&
      rescued.coins <= coinsBefore - Math.min(30, coinsBefore) + 6 && rescued.rescues >= 1, JSON.stringify(rescued));

    // coop: painel abre, criar sala sem rede falha com graça e solo segue
    await ev(page, () => { window.__game.setState("menu"); });
    await page.evaluate(() => document.getElementById("btnPause") && null);
    await ev(page, () => { const g = window.__game; g.start(0); });
    await sleep(300);
    await tapEl(page, "#btnPause");
    await tapEl(page, "#btnQuit");
    P("volta ao menu pela pausa", await shown(page, "scrMenu"));
    await tapEl(page, "#btnCoop");
    P("painel coop abre com código/input", await shown(page, "scrCoop") &&
      await ev(page, () => !!document.getElementById("coopInput") && !!document.getElementById("btnCoopCreate")));
    await page.screenshot({ path: `${OUT}/${name}-coop.png` });
    await tapEl(page, "#btnCoopCreate");
    await sleep(2500);
    const coopSt = await ev(page, () => ({ status: document.getElementById("coopStatus").textContent,
      coop: window.__game.coop }));
    console.log(name, "coop status:", coopSt.status, JSON.stringify(coopSt.coop));
    P("coop sem rede: mensagem honesta, sem travar", /internet|offline|Não consegui|indisponível|Conectando|Sala criada/.test(coopSt.status), coopSt.status);
    await tapEl(page, "#btnCoopBack");
    await ev(page, () => window.__game.start(0));
    await sleep(300);
    P("solo continua após coop", await ev(page, () => window.__game.state) === "playing");

    const realErrors = errors.filter(e => !/Failed to load resource|ERR_INTERNET|ERR_NAME|net::/.test(e));
    P("zero erros de console (exceto rede do coop offline)", realErrors.length === 0, realErrors.slice(0, 3).join(" | "));
    if (errors.length !== realErrors.length) console.log(name, "erros de rede ignorados:", errors.length - realErrors.length);
    await page.close();
  }

  await browser.close();
  console.log(`\n${total - fails}/${total} passaram`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
