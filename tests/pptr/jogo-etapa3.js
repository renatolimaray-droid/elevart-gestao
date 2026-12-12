// ETAPA 3 CHEFÕES+VEÍCULOS — toque real retrato 412x915 e paisagem 915x412.
const puppeteer = require("puppeteer-core");
const fs = require("fs");
const OUT = "/home/hatch/workspace/elevart-gestao/tests/jogo-etapa3";
fs.mkdirSync(OUT, { recursive: true });
const URL = "file:///home/hatch/workspace/elevart-gestao/jogo-explorador.html";
let fails = 0, total = 0;
const check = (name, ok, extra = "") => { total++; console.log((ok ? "PASS" : "FAIL") + " " + name + (extra ? " — " + extra : "")); if (!ok) fails++; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function newPage(browser, w, h, seed) {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push("pageerror: " + e.message));
  page.on("console", m => { if (m.type() === "error") errors.push("console: " + m.text()); });
  await page.setViewport({ width: w, height: h, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  if (seed) await page.evaluateOnNewDocument((s) => {
    try { if (!sessionStorage.getItem("etapa3seeded")) { localStorage.setItem("aventura-explorador-v1", JSON.stringify(s)); sessionStorage.setItem("etapa3seeded", "1"); } } catch (e) {}
  }, seed);
  await page.goto(URL, { waitUntil: "load", timeout: 30000 });
  await sleep(700);
  return { page, errors };
}
async function tapEl(page, sel) {
  const box = await page.evaluate((s) => {
    const el = document.querySelector(s); if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, disp: getComputedStyle(el).display };
  }, sel);
  if (!box || box.disp === "none") throw new Error("sem elemento visível " + sel + " " + JSON.stringify(box));
  await page.touchscreen.tap(box.x, box.y);
  await sleep(350);
  return box;
}
const ev = (page, fn, ...a) => page.evaluate(fn, ...a);

(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/opt/hatch/bin/hatch-chromium-sandbox", pipe: true, headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--allow-file-access-from-files", "--autoplay-policy=no-user-gesture-required"],
  });

  for (const [name, w, h] of [["retrato", 412, 915], ["paisagem", 915, 412]]) {
    // save da ETAPA 2 (sem campos da Etapa 3)
    const seed = { unlocked: 25, trophies: { 0: "🥇", 4: "🥈", 9: "🥉" },
      best: { 0: { time: 60, coins: 14, score: 900 } },
      bosses: { 0: true, 4: true }, coins: 700, totalCoins: 1500, kills: 120,
      owned: { pistol: true, rifle: true, plasma: true }, weapon: "rifle",
      weaponUp: { rifle: 2 }, worldRewards: { 0: true }, totalScore: 900,
      gear: {}, equippedGear: {}, tools: { life: 0, grenades: 0 },
      sound: false, musicTrack: 0, musicStopped: true, alienVersion: 1, worldsVersion: 2 };
    const { page, errors } = await newPage(browser, w, h, seed);
    const P = (n, ok, x) => check(name + " " + n, ok, x);

    const mig = await ev(page, () => { const g = window.__game; return {
      unlocked: g.save.unlocked, coins: g.save.coins, trophies: Object.keys(g.save.trophies).length,
      rifleUp: g.save.weaponUp.rifle, ver: g.save.etapa3Version,
      wb: g.save.worldBosses, vu: g.save.vehiclesUsed, giants: g.save.giantsDown,
      spots: Object.keys(g.vehicleSpots).length, chase: Object.keys(g.chaseLevels).length }; });
    P("migração Etapa2->3 sem perder progresso", mig.unlocked === 25 && mig.coins === 700 && mig.trophies === 3 &&
      mig.rifleUp === 2 && mig.ver === 3 && mig.giants === 0 && mig.spots >= 10 && mig.chase === 3, JSON.stringify(mig));

    // ---- 5 chefões de mundo: identidade, etapas, padrão, núcleo, derrota
    const bosses = await ev(page, () => {
      const g = window.__game, out = {};
      [4, 9, 14, 19, 24].forEach((i) => {
        g.start(i); g.setLives(15);
        const coinsBefore = g.save.coins;
        g.spawnBoss();
        for (let k = 0; k < 80; k++) g.step(); // intro
        const b = g.boss;
        const info = { name: b.name, worldBoss: b.worldBoss, stage: b.stage, w: b.w, h: b.h, hp: b.maxHp,
          core: !!g.bossCorePos(), pattern: g.worldBosses[b.world].pattern };
        // congela p/ medir dano sem interferência
        b.speed = 0; b.chargeSpeed = 0; b.spitCd = 99999; b.patternCd = 99999; b.fly = false;
        b.y = 480 - b.h; b.state = "walk"; b.stateT = 99999;
        g.player.x = Math.max(40, b.x - 420); g.player.y = 426;
        // padrão próprio gera projéteis/ajudantes
        const shotsBefore = g.enemyShots.length, enemiesBefore = g.level.enemies.filter(e => e.alive).length;
        g.bossPatternAttack();
        info.patternFx = (g.enemyShots.length - shotsBefore) + (g.level.enemies.filter(e => e.alive).length - enemiesBefore);
        g.enemyShots.length = 0;
        // núcleo: bala comum no núcleo = crítico x2; fraqueza+núcleo = x6
        const core = g.bossCorePos();
        let hp0 = b.hp;
        g.bullets.push({ x: core.x - 30, y: core.y, vx: 10, vy: 0, dmg: 1, life: 30, w: "pistol", aoe: 0, pierce: 0, hit: [] });
        for (let k = 0; k < 6; k++) g.step();
        info.coreDmg = hp0 - b.hp;
        hp0 = b.hp;
        const core2 = g.bossCorePos();
        g.bullets.push({ x: core2.x - 30, y: core2.y, vx: 10, vy: 0, dmg: 1, life: 30, w: b.weak, aoe: 0, pierce: 0, hit: [] });
        for (let k = 0; k < 6; k++) g.step();
        info.weakCoreDmg = hp0 - b.hp;
        // etapas por HP
        b.hp = Math.floor(b.maxHp * 0.6); g.checkBossStage(); info.stage2 = b.stage;
        g.enemyShots.length = 0;
        b.hp = Math.floor(b.maxHp * 0.3); g.checkBossStage(); info.stage3 = b.stage;
        g.enemyShots.length = 0;
        info.barName = document.getElementById("bossBarName").textContent;
        // derrota + recompensa de mundo
        b.hp = 1;
        const core3 = g.bossCorePos();
        g.bullets.push({ x: core3.x - 30, y: core3.y, vx: 10, vy: 0, dmg: 1, life: 30, w: "pistol", aoe: 0, pierce: 0, hit: [] });
        for (let k = 0; k < 8 && b.alive; k++) g.step();
        info.dead = !b.alive;
        info.reward = g.save.coins - coinsBefore;
        info.savedWorld = !!g.save.worldBosses[b.world];
        info.deathAnim = !!g.bossDeath;
        out[i + 1] = info;
      });
      return out;
    });
    P("5 chefões de mundo únicos (nome/padrão/núcleo)", Object.values(bosses).every(b =>
      b.worldBoss && b.core && b.patternFx > 0 && b.w >= 126) &&
      new Set(Object.values(bosses).map(b => b.pattern)).size === 5, JSON.stringify(bosses));
    P("etapas 1->2 (66%) ->3 (33%) + barra mostra etapa", Object.values(bosses).every(b =>
      b.stage === 1 && b.stage2 === 2 && b.stage3 === 3 && b.barName.includes("ETAPA 3/3")));
    P("núcleo crítico x2 e fraqueza+núcleo x6", Object.values(bosses).every(b => b.coreDmg === 2 && b.weakCoreDmg === 6),
      JSON.stringify(Object.values(bosses).map(b => [b.coreDmg, b.weakCoreDmg])));
    P("derrota: recompensa de mundo + salvo + animação", Object.values(bosses).every(b =>
      b.dead && b.reward >= 60 && b.savedWorld && b.deathAnim),
      JSON.stringify(Object.values(bosses).map(b => b.reward)));
    P("Imperador é o maior/mais forte", bosses[25].w > bosses[20].w && bosses[25].hp > bosses[20].hp &&
      bosses[25].reward > bosses[20].reward, `imp ${bosses[25].w}x${bosses[25].h} hp${bosses[25].hp} +${bosses[25].reward}🪙`);

    // screenshots dos chefões (Imperador + Mundo 1) com intro/núcleo
    for (const i of [4, 24]) {
      await ev(page, (idx) => { const g = window.__game; g.start(idx); g.setLives(15);
        g.player.x = g.level.goal.x - 620; g.player.y = 426; g.spawnBoss();
        for (let k = 0; k < 30; k++) g.step(); }, i);
      await sleep(600);
      await page.screenshot({ path: `${OUT}/${name}-chefao-fase${i + 1}.png` });
      await ev(page, () => { const g = window.__game; for (let k = 0; k < 60; k++) g.step(); });
      await sleep(400);
      await page.screenshot({ path: `${OUT}/${name}-chefao-fase${i + 1}-luta.png` });
    }

    // ---- TANQUE (Fase 7): entrar c/ toque real, mover c/ toque, atirar, sair, destruir
    await ev(page, () => { const g = window.__game; g.start(6); g.setLives(15);
      const v = g.vehicles[0]; g.player.x = v.x - 60; g.player.y = 426; g.updateHUD(); });
    await sleep(300);
    const vehBtn = await ev(page, () => { const b = document.getElementById("tVehicle");
      return { disp: getComputedStyle(b).display, label: b.textContent }; });
    P("botão VEÍCULO visível perto do tanque", vehBtn.disp !== "none" && vehBtn.label.includes("ENTRAR"), JSON.stringify(vehBtn));
    await tapEl(page, "#tVehicle");
    P("toque ENTRAR pilota o tanque", await ev(page, () => !!window.__game.riding && window.__game.riding.type === "tank"));
    const tankMove = await ev(page, () => {
      const g = window.__game, v = g.riding, x0 = v.x;
      const el = document.getElementById("tRight");
      el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      for (let k = 0; k < 50; k++) g.step();
      el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
      g.keys.right = false;
      const moved = v.x - x0;
      g.bullets.length = 0; v.fireCd = 0; g.fire();
      const shot = g.bullets.length ? { w: g.bullets[0].w, dmg: g.bullets[0].dmg, aoe: g.bullets[0].aoe } : null;
      return { moved, shot, hp: v.hp, hud: document.getElementById("hudVehicle").textContent };
    });
    P("tanque move (toque segurado) + canhão em área", tankMove.moved > 90 && tankMove.shot &&
      tankMove.shot.w === "tank" && tankMove.shot.dmg === 6 && tankMove.shot.aoe > 0, JSON.stringify(tankMove));
    await sleep(400);
    await page.screenshot({ path: `${OUT}/${name}-tanque.png` });
    // dano no veículo absorve golpe; sair e reentrar; destruir ejeta
    const tankDmg = await ev(page, () => {
      const g = window.__game, v = g.riding, lives0 = g.lives, hp0 = v.hp;
      g.loseLife("shot"); // golpe inimigo pilotando
      return { hpLost: hp0 - v.hp, livesSame: g.lives === lives0 };
    });
    P("golpe pilotando tira vida do tanque, não do Ryuji", tankDmg.hpLost === 1 && tankDmg.livesSame, JSON.stringify(tankDmg));
    await tapEl(page, "#tVehicle"); // SAIR
    const exited = await ev(page, () => !window.__game.riding);
    await ev(page, () => { const g = window.__game, v = g.vehicles[0];
      g.player.x = v.x - 50; g.player.y = 426; g.updateHUD(); });
    await sleep(250);
    await tapEl(page, "#tVehicle"); // reentrar
    const tankBoom = await ev(page, () => {
      const g = window.__game, v = g.riding;
      const reentered = !!v;
      g.damageVehicle(99, "test");
      return { reentered, riding: !!g.riding, alive: v.alive, lives: g.lives };
    });
    P("sair/reentrar + destruição ejeta sem matar", exited && tankBoom.reentered && !tankBoom.riding &&
      !tankBoom.alive && tankBoom.lives >= 14, JSON.stringify(tankBoom));

    // ---- ROBÔ (Fase 13): entrar, andar, pular (tecla), tiro duplo, sair (tecla V)
    const robot = await ev(page, () => {
      const g = window.__game; g.start(12); g.setLives(15);
      const v = g.vehicles[0]; g.player.x = v.x - 55; g.player.y = 426;
      const entered = g.enterExitVehicle();
      const x0 = v.x; g.keys.right = true;
      for (let k = 0; k < 45; k++) g.step();
      g.keys.right = false;
      const moved = v.x - x0;
      g.bullets.length = 0; v.fireCd = 0; g.fire();
      const shots = g.bullets.filter(b => b.w === "mech").length;
      return { entered, type: v.type, moved, shots, y: v.y, onGround: v.onGround };
    });
    await page.keyboard.press("Space"); // pulo do robô
    const robotJump = await ev(page, () => {
      const g = window.__game, v = g.riding; let minY = v.y;
      for (let k = 0; k < 26; k++) { g.step(); minY = Math.min(minY, v.y); }
      return { rose: (480 - v.h) - minY };
    });
    await sleep(350);
    await page.screenshot({ path: `${OUT}/${name}-robo.png` });
    await page.keyboard.press("KeyV"); // sair pelo teclado
    const robotOut = await ev(page, () => !window.__game.riding);
    P("robô: entra, anda, tiro duplo, pula (Espaço), sai (V)",
      robot.entered && robot.type === "robot" && robot.moved > 70 && robot.shots === 2 &&
      robotJump.rose > 60 && robotOut, JSON.stringify({ ...robot, ...robotJump }));

    // ---- VOADOR (Fase 18): entrar, subir/descer, atirar, sair
    const flyer = await ev(page, () => {
      const g = window.__game; g.start(17); g.setLives(15);
      const v = g.vehicles[0]; g.player.x = v.x - 55; g.player.y = 426;
      const entered = g.enterExitVehicle();
      const y0 = v.y;
      g.keys.aimUp = true; for (let k = 0; k < 45; k++) g.step(); g.keys.aimUp = false;
      const yUp = v.y;
      g.keys.aimDown = true; g.keys.crouch = true;
      for (let k = 0; k < 45; k++) g.step();
      g.keys.aimDown = false; g.keys.crouch = false;
      const yDown = v.y;
      const x0 = v.x; g.keys.right = true;
      for (let k = 0; k < 40; k++) g.step(); g.keys.right = false;
      g.bullets.length = 0; v.fireCd = 0; g.fire();
      const shot = g.bullets.length ? g.bullets[0].w : null;
      return { entered, type: v.type, rose: y0 - yUp, sank: yDown - yUp, moved: v.x - x0, shot };
    });
    await sleep(350);
    await page.screenshot({ path: `${OUT}/${name}-voador.png` });
    const flyerOut = await ev(page, () => { const g = window.__game; const ok = g.enterExitVehicle(); return ok && !g.riding; });
    P("voador: entra, sobe/desce (▲▼), voa, atira, sai",
      flyer.entered && flyer.type === "flyer" && flyer.rose > 80 && flyer.sank > 80 &&
      flyer.moved > 90 && flyer.shot === "jet" && flyerOut, JSON.stringify(flyer));

    // ---- PERSEGUIÇÃO (Fase 9): gigante ativa, destrói cenário, para antes da arena, cai p/ tiros
    const chase = await ev(page, () => {
      const g = window.__game; g.start(8); g.setLives(15);
      const v = g.vehicles[0]; g.player.x = v.x - 55; g.player.y = 426; g.enterExitVehicle();
      const giant = g.giant;
      const destrBefore = g.destructibles.filter(d => d.alive).length;
      // cruza o gatilho pilotando
      g.riding.x = giant.triggerX + 60; g.player.x = g.riding.x;
      for (let k = 0; k < 5; k++) g.step();
      const active = giant.active;
      // gigante alcança um destrutível e esmaga
      const target = g.destructibles.find(d => d.alive);
      giant.x = target.x - giant.w + 30;
      for (let k = 0; k < 10; k++) g.step();
      const smashed = !target.alive;
      const coins0 = g.save.coins;
      // derruba o gigante com tiros reais no olho (crítico)
      giant.x = g.player.x - 520;
      for (let k = 0; k < 60 && giant.alive; k++) {
        g.bullets.push({ x: giant.x + giant.w / 2 - 40, y: giant.y + 70, vx: 12, vy: 0, dmg: 3, life: 30, w: "jet", aoe: 0, pierce: 0, hit: [] });
        for (let s = 0; s < 6; s++) g.step();
      }
      return { active, smashed, destrBefore, dead: !giant.alive,
        reward: g.save.coins - coins0, giantsDown: g.save.giantsDown,
        ach: !!g.save.achievements["giant-down"], stopBeforeGoal: giant.stopX < g.level.goal.x - 500 };
    });
    P("perseguição: ativa, esmaga cenário, gigante cai c/ recompensa",
      chase.active && chase.smashed && chase.dead && chase.reward >= 80 &&
      chase.giantsDown >= 1 && chase.ach && chase.stopBeforeGoal, JSON.stringify(chase));
    // screenshot da perseguição (gigante vivo atrás do tanque)
    await ev(page, () => { const g = window.__game; g.start(8); g.setLives(15);
      const v = g.vehicles[0]; g.player.x = v.x - 55; g.player.y = 426; g.enterExitVehicle();
      g.riding.x = g.giant.triggerX + 320; g.player.x = g.riding.x;
      for (let k = 0; k < 8; k++) g.step(); });
    await sleep(500);
    await page.screenshot({ path: `${OUT}/${name}-perseguicao.png` });

    // conquistas de piloto + salvar/recarregar
    const ach = await ev(page, () => { const g = window.__game; return {
      tank: !!g.save.achievements["pilot-tank"], mech: !!g.save.achievements["pilot-mech"],
      jet: !!g.save.achievements["pilot-jet"], emperor: !!g.save.achievements["emperor"],
      wbAll: !!g.save.achievements["worldboss-all"] }; });
    P("conquistas piloto x3 + Imperador + 5 chefões", ach.tank && ach.mech && ach.jet && ach.emperor && ach.wbAll, JSON.stringify(ach));
    await page.reload({ waitUntil: "load" });
    await sleep(700);
    const after = await ev(page, () => { const g = window.__game; return {
      wb: Object.keys(g.save.worldBosses).length, vu: Object.keys(g.save.vehiclesUsed).length,
      giants: g.save.giantsDown, unlocked: g.save.unlocked, ver: g.save.etapa3Version }; });
    P("salvar/recarregar mantém Etapa 3", after.wb === 5 && after.vu === 3 && after.giants >= 1 &&
      after.unlocked === 25 && after.ver === 3, JSON.stringify(after));

    // regressão: andar/atirar/inimigos/mundos
    const reg = await ev(page, () => {
      const g = window.__game; g.start(0); g.setLives(15);
      const x0 = g.player.x; g.keys.right = true;
      for (let k = 0; k < 50; k++) g.step(); g.keys.right = false;
      g.bullets.length = 0; g.fire();
      return { walked: g.player.x - x0, bullets: g.bullets.length, levels: g.levels.length,
        worlds: g.worlds.length, enemies: g.level.enemies.length, noVehicleBtn: true };
    });
    const btnHidden = await ev(page, () => { window.__game.updateHUD();
      return getComputedStyle(document.getElementById("tVehicle")).display; });
    P("regressão Fase 1 (anda/atira/25 fases) + botão veículo some sem veículo",
      reg.walked > 80 && reg.bullets > 0 && reg.levels === 25 && reg.worlds === 5 && btnHidden === "none",
      JSON.stringify(reg) + " btn=" + btnHidden);

    // fps na luta mais pesada (Imperador + padrão)
    await ev(page, () => { const g = window.__game; g.start(24); g.setLives(15);
      g.player.x = g.level.goal.x - 620; g.spawnBoss(); g.keys.fire = true; });
    const fps = await ev(page, () => new Promise(res => {
      let n = 0; const t0 = performance.now();
      const tick = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(tick); else res(Math.round(n / 2)); };
      requestAnimationFrame(tick);
    }));
    await ev(page, () => { window.__game.keys.fire = false; });
    P("fps headless Imperador >= 30 (proxy Android)", fps >= 30, "fps~" + fps);
    P("zero erros console/página", errors.length === 0, errors.slice(0, 3).join(" | "));
    await page.close();
  }
  await browser.close();
  console.log(`\nTOTAL ${total} · PASS ${total - fails} · FAIL ${fails}`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error("ERRO FATAL", e); process.exit(2); });
