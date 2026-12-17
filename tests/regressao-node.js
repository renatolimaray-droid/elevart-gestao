// Bateria de regressão do Afinador Elevart — testes em Node (sem navegador).
// Extrai o <script> de afinador.html, roda num contexto com um DOM mínimo
// (stub) e verifica as funções puras + o estado inicial da UI.
// Uso: node tests/regressao-node.js [--baseline]
// Saída: lista de PASS/FAIL e código de saída 1 se algum teste falhar.
//
// NÃO publicar este arquivo: ele é de desenvolvimento e não entra no SW.
"use strict";
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const HTML_PATH = path.join(__dirname, "..", "afinador.html");
const html = fs.readFileSync(HTML_PATH, "utf8");
const m = html.match(/<script>([\s\S]*)<\/script>/);
if (!m) { console.error("ERRO: <script> não encontrado em afinador.html"); process.exit(2); }
const scriptSrc = m[1];

// ---------- DOM mínimo (stub) ----------
function makeEl(tag) {
  const el = {
    tagName: (tag || "div").toUpperCase(),
    children: [],
    _html: "",
    _text: "",
    value: "",
    style: {},
    dataset: {},
    classList: {
      _s: new Set(),
      add(c) { this._s.add(c); },
      remove(c) { this._s.delete(c); },
      toggle(c, force) { if (force === undefined) { this._s.has(c) ? this._s.delete(c) : this._s.add(c); } else if (force) this._s.add(c); else this._s.delete(c); },
      contains(c) { return this._s.has(c); },
    },
    appendChild(c) { this.children.push(c); return c; },
    querySelectorAll() { return []; },
    setAttribute() {},
    addEventListener() {},
    removeEventListener() {},
    onclick: null, onchange: null, oninput: null,
  };
  Object.defineProperty(el, "innerHTML", {
    get() { return this._html; },
    set(v) { this._html = String(v); this.children = []; },
  });
  Object.defineProperty(el, "textContent", {
    get() { return this._text; },
    set(v) { this._text = String(v); },
  });
  return el;
}

const ids = ["startBtn","status","levelFill","levelText","noteBig","freq","targetFreq","needle",
  "cents","verdict","instrumentSel","tuningSel","strings","autoBtn","manualBtn","playBtn",
  "a4Range","a4Out","a4Btn415","a4Btn440","a4Btn442","bpmVal","bpmRange","dots","metroBtn","quizStatus","quizPlayBtn","quizOpts","quizScore",
  "bpmNum","bpmMinus","bpmPlus","tapBtn","metroStatus","sigSel","subSel","accentSel","soundSel","rampOn","rampStep","rampEvery","rampLimit","countInChk","rampRow",
  // Fase 3B: abas e ferramentas (para o initTools rodar com elementos reais no stub)
  "tabBtnAfinar","tabBtnMetronomo","tabBtnFerramentas","tabBtnTreino",
  "panel-afinar","panel-metronomo","panel-ferramentas","panel-treino",
  "chordRootSel","chordTypeSel","chordOut","chordPlayBtn",
  "fretRootSel","fretScaleSel","fretGrid","toolFret",
  "scaleRootSel","scaleSel","scaleOut","scaleShowFretBtn",
  "fieldRootSel","fieldModeSel","fieldOut",
  "cagedRootSel","cagedTypeSel","cagedOut",
  "pentaRootSel","pentaTypeSel","pentaOut",
  "transInput","transSemi","transBtn","transOut",
  "progRootSel","progModeSel","progRollBtn","progBluesBtn","progOut","progPlayBtn","progStopBtn",
  // Fase 4: treino — intervalos, ritmo, velocidade, meta
  "intLevelSel","intPlayBtn","intOpts","intScore","intStatus",
  "rhythmPatSel","rhythmBpm","rhythmPlayBtn","rhythmArmBtn","rhythmTapBtn","rhythmScore","rhythmStatus",
  "speedExSel","speedBase","speedStep","speedEvery","speedLimit","speedStartBtn","speedStopBtn","speedRecBtn","speedBest","speedStatus",
  "goalFill","goalText","goalStreak","goalToday","goalWeek",
  // Fase 5: ideias — gravador, detector de BPM, gerador de ritmos, histórico
  "tabBtnIdeias","panel-ideias",
  "recBtn","recStatus","recTimer","recList",
  "bpmDetBtn","bpmDetOut",
  "genPattern","genBpm","genBtn","genStatus",
  "histTotal","histList","histClearBtn"];
const elements = {};
ids.forEach((id) => { elements[id] = makeEl("div"); });

const lsStore = {}; // localStorage persistente entre "recarregamentos" do teste
const localStorageStub = {
  getItem(k) { return Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null; },
  setItem(k, v) { lsStore[k] = String(v); },
  removeItem(k) { delete lsStore[k]; },
  clear() { for (const k of Object.keys(lsStore)) delete lsStore[k]; },
};

const sandbox = {
  console,
  setInterval, clearInterval, setTimeout, clearTimeout,
  performance,
  document: {
    getElementById: (id) => elements[id] || makeEl("div"),
    createElement: (tag) => makeEl(tag),
    querySelectorAll: (sel) => {
      if (sel === ".tab-btn") return ids.filter((i) => i.indexOf("tabBtn") === 0).map((i) => elements[i]);
      if (sel === ".tab-panel") return ids.filter((i) => i.indexOf("panel-") === 0).map((i) => elements[i]);
      return [];
    },
  },
  navigator: { serviceWorker: { register: () => Promise.resolve() }, mediaDevices: {} },
  window: {},
  localStorage: localStorageStub,
  elements,
};
sandbox.window = sandbox;
vm.createContext(sandbox);

// Roda o script do app + código de teste no MESMO contexto (acesso aos top-level).
const testCode = `
;(function(){
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail === undefined ? "" : String(detail) });
}
function approx(a, b, tol) { return Math.abs(a - b) <= tol; }
function sine(freq, sr, n, amp) {
  const buf = new Float32Array(n);
  for (let i = 0; i < n; i++) buf[i] = (amp || 0.5) * Math.sin(2 * Math.PI * freq * i / sr);
  return buf;
}
function centsErr(detected, expected) { return 1200 * Math.log2(detected / expected); }

// --- T1: freqOf ---
check("T1 freqOf(69)==440", approx(freqOf(69), 440, 0.001), freqOf(69));
check("T1b freqOf(40)~82.41", approx(freqOf(40), 82.41, 0.05), freqOf(40));
check("T1c freqOf(64)~329.63", approx(freqOf(64), 329.63, 0.05), freqOf(64));
// --- T2: nameOf ---
check("T2 nameOf(69)=Lá4", nameOf(69).pt === "Lá" && nameOf(69).oct === 4, JSON.stringify(nameOf(69)));
check("T2b nameOf(60)=Dó4", nameOf(60).pt === "Dó" && nameOf(60).oct === 4, JSON.stringify(nameOf(60)));
check("T2c nameOf(40)=Mi2", nameOf(40).pt === "Mi" && nameOf(40).oct === 2, JSON.stringify(nameOf(40)));
// --- T3: freqToNote ---
let n440 = freqToNote(440);
check("T3 freqToNote(440)=Lá4 0 cents", n440.midi === 69 && n440.cents === 0, JSON.stringify(n440));
let nPlus5 = freqToNote(440 * Math.pow(2, 5 / 1200));
check("T3b +5 cents", nPlus5.cents === 5, JSON.stringify(nPlus5));
let nMinus5 = freqToNote(440 * Math.pow(2, -5 / 1200));
check("T3c -5 cents", nMinus5.cents === -5, JSON.stringify(nMinus5));
// --- T4: detectPitch com tons conhecidos (erro < 1 cent) ---
[82.41, 110, 220, 440, 880].forEach((f) => {
  const d = detectPitch(sine(f, 48000, 8192), 48000);
  check("T4 detectPitch " + f + " Hz", d > 0 && Math.abs(centsErr(d, f)) < 1, "detectado=" + (d > 0 ? d.toFixed(3) : d) + " err=" + (d > 0 ? centsErr(d, f).toFixed(2) : "-") + " cents");
});
// --- T5: silêncio / sinal fraco ---
check("T5 silêncio -> -1", detectPitch(new Float32Array(8192), 48000) === -1);
check("T5b amplitude 0.001 -> -1", detectPitch(sine(440, 48000, 8192, 0.001), 48000) === -1);
// --- T6: proteção contra harmônico (fundamental + 2º harmônico) ---
(function(){
  const sr = 48000, n = 8192, buf = new Float32Array(n);
  for (let i = 0; i < n; i++) buf[i] = 0.5 * Math.sin(2 * Math.PI * 110 * i / sr) + 0.25 * Math.sin(2 * Math.PI * 220 * i / sr);
  const d = detectPitch(buf, sr);
  check("T6 harmônico: detecta 110 (não 220)", d > 0 && Math.abs(centsErr(d, 110)) < 2, "detectado=" + (d > 0 ? d.toFixed(2) : d));
})();
// --- T40: precisão v2 (2026-12-17) — fundamental fraca não vira oitava ---
(function(){
  const sr = 48000, n = 8192;
  function harm(freq, amps) {
    const buf = new Float32Array(n);
    for (let i = 0; i < n; i++) amps.forEach((a, k) => { buf[i] += a * Math.sin(2 * Math.PI * freq * (k + 1) * i / sr); });
    return buf;
  }
  // Mi grave com fundamental a 15% do 2º harmônico (microfone de celular)
  let d = detectPitch(harm(82.41, [0.075, 0.5, 0.35, 0.2]), sr);
  check("T40 fundamental fraca E2 sem erro de oitava", d > 0 && Math.abs(centsErr(d, 82.41)) < 2, "detectado=" + (d > 0 ? d.toFixed(2) : d));
  d = detectPitch(harm(110, [0.1, 0.15, 0.5, 0.2]), sr); // 3º harmônico dominante
  check("T40b 3º harmônico forte detecta 110", d > 0 && Math.abs(centsErr(d, 110)) < 2, "detectado=" + (d > 0 ? d.toFixed(2) : d));
  d = detectPitch(harm(30.87, [0.1, 0.5, 0.3, 0.15]), sr); // Si0 do baixo
  check("T40c Si0 fundamental fraca", d > 0 && Math.abs(centsErr(d, 30.87)) < 5, "detectado=" + (d > 0 ? d.toFixed(2) : d));
  // varredura sintética: 13 notas × 5 desvios × 2 taxas, pior erro < 1 cent
  let worst = 0, fails = 0;
  [44100, 48000].forEach((rate) => [30.87, 55, 82.41, 110, 196, 329.63, 440, 880].forEach((f) => [-30, 0, 30].forEach((det) => {
    const t = f * Math.pow(2, det / 1200);
    const buf = new Float32Array(n);
    for (let i = 0; i < n; i++) [1, .6, .35, .2].forEach((a, k) => { buf[i] += 0.25 * a * Math.sin(2 * Math.PI * t * (k + 1) * i / rate); });
    const g = detectPitch(buf, rate), e = g > 0 ? Math.abs(centsErr(g, t)) : 999;
    if (e > worst) worst = e;
    if (e > 10) fails++;
  })));
  check("T40d varredura sintética pior erro <1 cent", fails === 0 && worst < 1, "pior=" + worst.toFixed(2) + " cents falhas=" + fails);
})();
// --- T7: tabela INSTRUMENTS ---
check("T7 guitarra padrão 6 cordas", INSTRUMENTS.guitarra.tunings.padrao.strings.length === 6);
check("T7b Drop D 6ª=Ré(38)", INSTRUMENTS.guitarra.tunings.dropd.strings[0].midi === 38);
check("T7c DADGAD 2ª=Lá(57)", INSTRUMENTS.guitarra.tunings.dadgad.strings[4].midi === 57);
check("T7d baixo 5 cordas", INSTRUMENTS.baixo.tunings.cinco.strings.length === 5);
check("T7e cromático sem cordas", INSTRUMENTS.cromatico.tunings.unico.strings.length === 0);
// --- T8: Lá de referência recalcula ---
A4 = 415;
check("T8 A4=415 -> freqOf(69)=415", approx(freqOf(69), 415, 0.001), freqOf(69));
A4 = 442;
check("T8b A4=442 -> freqOf(69)=442", approx(freqOf(69), 442, 0.001), freqOf(69));
A4 = 440;
// --- T15: Open G (Fase 1) ---
check("T15 Open G existe com 6 cordas", INSTRUMENTS.guitarra.tunings.openg && INSTRUMENTS.guitarra.tunings.openg.strings.length === 6);
check("T15b Open G midis 38,43,50,55,59,62", JSON.stringify(INSTRUMENTS.guitarra.tunings.openg.strings.map(s => s.midi)) === "[38,43,50,55,59,62]", JSON.stringify(INSTRUMENTS.guitarra.tunings.openg.strings.map(s => s.midi)));
check("T15c Open G notas Ré-Sol-Ré-Sol-Si-Ré", INSTRUMENTS.guitarra.tunings.openg.strings.map(s => s.pt).join("-") === "Ré-Sol-Ré-Sol-Si-Ré", INSTRUMENTS.guitarra.tunings.openg.strings.map(s => s.pt).join("-"));
check("T15d Open G frequências A4=440", approx(freqOf(38), 73.42, 0.05) && approx(freqOf(62), 293.66, 0.05), "6ª=" + freqOf(38).toFixed(2) + " 1ª=" + freqOf(62).toFixed(2));
// --- T16: Lá 415 e 466 recalculam as frequências (Fase 1) ---
A4 = 415;
check("T16 A4=415 -> freqOf(69)=415", approx(freqOf(69), 415, 0.001), freqOf(69));
check("T16b A4=415 -> 6ª Open G ~69,24 Hz", approx(freqOf(38), 69.24, 0.05), freqOf(38).toFixed(2));
A4 = 466;
check("T16c A4=466 -> freqOf(69)=466", approx(freqOf(69), 466, 0.001), freqOf(69));
check("T16d A4=466 -> 6ª Open G ~77,75 Hz", approx(freqOf(38), 77.75, 0.05), freqOf(38).toFixed(2));
A4 = 440;
// --- T17: formatCents com 1 casa decimal quando |cents| <= 10 (Fase 1) ---
check("T17 formatCents(3.24)='+3,2 cents'", formatCents(3.24) === "+3,2 cents", formatCents(3.24));
check("T17b formatCents(-3.24)='-3,2 cents'", formatCents(-3.24) === "-3,2 cents", formatCents(-3.24));
check("T17c formatCents(0)='0,0 cents'", formatCents(0) === "0,0 cents", formatCents(0));
check("T17d formatCents(9.96)='+10,0 cents'", formatCents(9.96) === "+10,0 cents", formatCents(9.96));
check("T17e formatCents(15)='+15 cents'", formatCents(15) === "+15 cents", formatCents(15));
check("T17f formatCents(-25)='-25 cents'", formatCents(-25) === "-25 cents", formatCents(-25));
check("T17g formatCents(10.5)='+11 cents' (fora da faixa)", formatCents(10.5) === "+11 cents", formatCents(10.5));
// --- T19: Tap Tempo — média dos últimos 4 toques (Fase 2) ---
check("T19 tapTempoBpm 4 toques a 500 ms = 120", tapTempoBpm([0, 500, 1000, 1500]) === 120, tapTempoBpm([0, 500, 1000, 1500]));
check("T19b tapTempoBpm 5 toques usa os últimos 4", tapTempoBpm([0, 500, 1000, 1500, 2000]) === 120, tapTempoBpm([0, 500, 1000, 1500, 2000]));
check("T19c tapTempoBpm 2 toques a 1000 ms = 60", tapTempoBpm([0, 1000]) === 60, tapTempoBpm([0, 1000]));
check("T19d tapTempoBpm 1 toque = null", tapTempoBpm([0]) === null, String(tapTempoBpm([0])));
check("T19e intervalo > 2 s reinicia a sequência", tapTempoBpm([0, 500, 3000, 3500]) === 120, tapTempoBpm([0, 500, 3000, 3500]));
check("T19f intervalo > 2 s e só 1 toque depois = null", tapTempoBpm([0, 500, 3000]) === null, String(tapTempoBpm([0, 500, 3000])));
check("T19g tapTempoBpm média irregular (400+600+500=500) = 120", tapTempoBpm([0, 400, 1000, 1500]) === 120, tapTempoBpm([0, 400, 1000, 1500]));
// --- T20: grade de subdivisão por compasso (Fase 2) ---
check("T20 2/4 semínima = 2 passos", metroStepsPerBar("2/4", "quarter") === 2, metroStepsPerBar("2/4", "quarter"));
check("T20b 3/4 colcheia = 6 passos", metroStepsPerBar("3/4", "eighth") === 6, metroStepsPerBar("3/4", "eighth"));
check("T20c 4/4 semicolcheia = 16 passos", metroStepsPerBar("4/4", "sixteenth") === 16, metroStepsPerBar("4/4", "sixteenth"));
check("T20d 6/8 tercina = 18 passos", metroStepsPerBar("6/8", "triplet") === 18, metroStepsPerBar("6/8", "triplet"));
check("T20e 6/8 semínima = 6 passos", metroStepsPerBar("6/8", "quarter") === 6, metroStepsPerBar("6/8", "quarter"));
check("T20f 4/4 semínima = 4 passos", metroStepsPerBar("4/4", "quarter") === 4, metroStepsPerBar("4/4", "quarter"));
// --- T21: acentuação por compasso (Fase 2) ---
check("T21 acento 'first': só o tempo 0", metroIsAccent("first", 0) === true && metroIsAccent("first", 1) === false && metroIsAccent("first", 5) === false);
check("T21b acento 'all': todos os tempos", metroIsAccent("all", 0) === true && metroIsAccent("all", 3) === true && metroIsAccent("all", 5) === true);
check("T21c acento 'none': nenhum tempo", metroIsAccent("none", 0) === false && metroIsAccent("none", 2) === false);
// --- T22: aumento gradual (Fase 2) ---
check("T22 rampNextBpm(100, 10, 180) = 110", rampNextBpm(100, 10, 180) === 110, rampNextBpm(100, 10, 180));
check("T22b rampNextBpm(175, 10, 180) = 180 (corta no limite)", rampNextBpm(175, 10, 180) === 180, rampNextBpm(175, 10, 180));
check("T22c rampNextBpm(180, 10, 180) = 180 (para no limite)", rampNextBpm(180, 10, 180) === 180, rampNextBpm(180, 10, 180));
// --- T9: estado inicial da UI ---
check("T9 instrumento tem 6 opções", elements.instrumentSel.children.length === 6, elements.instrumentSel.children.length);
check("T9b guitarra padrão tem 6 botões de corda", elements.strings.children.length === 6, elements.strings.children.length);
check("T9c alvo inicial = automático", elements.targetFreq.textContent === "automático", elements.targetFreq.textContent);
// --- T10: trocar instrumento -> baixo (4 cordas), volta -> guitarra ---
elements.instrumentSel.value = "baixo";
elements.instrumentSel.onchange();
check("T10 baixo tem 4 botões de corda", elements.strings.children.length === 4, elements.strings.children.length);
elements.instrumentSel.value = "guitarra";
elements.instrumentSel.onchange();
check("T10b volta p/ guitarra: 6 botões", elements.strings.children.length === 6, elements.strings.children.length);
// --- T11: slider Lá 415 atualiza cordas ---
elements.a4Range.value = "415";
elements.a4Range.oninput({ target: elements.a4Range });
check("T11 a4Out mostra 415 Hz", elements.a4Out.textContent === "415 Hz", elements.a4Out.textContent);
check("T11b 1ª corda recalculada p/ A4=415", elements.strings.children[0]._html.indexOf(freqOf(40).toFixed(2)) >= 0, elements.strings.children[0]._html);
elements.a4Range.value = "440";
elements.a4Range.oninput({ target: elements.a4Range });
// --- T12: BPM ---
elements.bpmRange.value = "120";
elements.bpmRange.oninput({ target: elements.bpmRange });
check("T12 bpmVal mostra 120", elements.bpmVal.textContent === "120", elements.bpmVal.textContent);
elements.bpmRange.value = "100";
elements.bpmRange.oninput({ target: elements.bpmRange });
// --- T25: BPM 20–300 com clamp no setBpm (Fase 2) ---
setBpm(10);
check("T25 setBpm(10) limita em 20", elements.bpmVal.textContent === "20" && App.state.metro.bpm === 20, elements.bpmVal.textContent);
setBpm(500);
check("T25b setBpm(500) limita em 300", elements.bpmVal.textContent === "300" && App.state.metro.bpm === 300, elements.bpmVal.textContent);
setBpm(100);
check("T25c setBpm(100) volta ao normal", elements.bpmVal.textContent === "100" && elements.bpmNum.value === 100, elements.bpmVal.textContent);
// --- T13: Store (Fase 0+) ---
if (typeof Store !== "undefined") {
  Store.save({ instrument: "baixo", tuning: "cinco", a4: 442, bpm: 120 });
  const loaded = Store.load();
  check("T13 Store salva e carrega", loaded.instrument === "baixo" && loaded.a4 === 442 && loaded.bpm === 120, JSON.stringify(loaded));
  check("T13b Store tem version", loaded.version === 1, JSON.stringify(loaded));
  Store.save({ instrument: "guitarra", tuning: "padrao", a4: 440, bpm: 100 });
} else {
  check("T13 Store existe", false, "Store não definido (pré-Fase 0)");
}
// --- T23: Store salva/carrega as configurações do metrônomo (Fase 2) ---
if (typeof Store !== "undefined") {
  Store.save({ metro: { timeSig: "3/4", subdivision: "eighth", accent: "all", sound: "bell", countIn: false, ramp: { on: true, step: 5, every: 2, limit: 160 } } });
  const mLoaded = Store.load().metro;
  check("T23 Store salva compasso/subdivisão/acento/som", mLoaded.timeSig === "3/4" && mLoaded.subdivision === "eighth" && mLoaded.accent === "all" && mLoaded.sound === "bell", JSON.stringify(mLoaded));
  check("T23b Store salva contagem + aumento gradual", mLoaded.countIn === false && mLoaded.ramp.on === true && mLoaded.ramp.step === 5 && mLoaded.ramp.every === 2 && mLoaded.ramp.limit === 160, JSON.stringify(mLoaded));
  Store.save({ metro: { timeSig: "4/4", subdivision: "quarter", accent: "first", sound: "click", countIn: true, ramp: { on: false, step: 5, every: 4, limit: 180 } } });
} else {
  check("T23 Store existe (metrônomo)", false, "Store não definido");
}
// --- T26: MusicData — escalas ---
if (typeof MusicData !== "undefined") {
  const names = (arr) => arr.map((n) => n.name).join(" ");
  check("T26 escala Dó maior", names(MusicData.scaleNotes(60, "maior")) === "Dó Ré Mi Fá Sol Lá Si", names(MusicData.scaleNotes(60, "maior")));
  check("T26b escala Lá menor natural", names(MusicData.scaleNotes(57, "menorNatural")) === "Lá Si Dó Ré Mi Fá Sol", names(MusicData.scaleNotes(57, "menorNatural")));
  check("T26c penta menor de Lá", names(MusicData.scaleNotes(57, "pentaMenor")) === "Lá Dó Ré Mi Sol", names(MusicData.scaleNotes(57, "pentaMenor")));
  check("T26d penta maior de Dó", names(MusicData.scaleNotes(60, "pentaMaior")) === "Dó Ré Mi Sol Lá", names(MusicData.scaleNotes(60, "pentaMaior")));
  check("T26e blues de Lá", names(MusicData.scaleNotes(57, "blues")) === "Lá Dó Ré Ré# Mi Sol", names(MusicData.scaleNotes(57, "blues")));
  check("T26f menor harmônica de Lá", names(MusicData.scaleNotes(57, "menorHarmonica")) === "Lá Si Dó Ré Mi Fá Sol#", names(MusicData.scaleNotes(57, "menorHarmonica")));
  check("T26g graus da maior", MusicData.scaleNotes(60, "maior").map((n) => n.degree).join(" ") === "1 2 3 4 5 6 7");
  // --- T27: acordes ---
  check("T27 Dó maior = Dó Mi Sol", names(MusicData.chordNotes(60, "")) === "Dó Mi Sol", names(MusicData.chordNotes(60, "")));
  check("T27b Lá menor = Lá Dó Mi", names(MusicData.chordNotes(57, "m")) === "Lá Dó Mi", names(MusicData.chordNotes(57, "m")));
  check("T27c Sol7 = Sol Si Ré Fá", names(MusicData.chordNotes(55, "7")) === "Sol Si Ré Fá", names(MusicData.chordNotes(55, "7")));
  check("T27d Si diminuto = Si Ré Fá", names(MusicData.chordNotes(59, "dim")) === "Si Ré Fá", names(MusicData.chordNotes(59, "dim")));
  check("T27e Dó maj7 = Dó Mi Sol Si", names(MusicData.chordNotes(60, "maj7")) === "Dó Mi Sol Si", names(MusicData.chordNotes(60, "maj7")));
  check("T27f símbolo Am", MusicData.chordSymbol(9, "m") === "Lám" || MusicData.chordSymbol(9, "m") === "Lá" + "m", MusicData.chordSymbol(9, "m"));
  check("T27g parse Am", JSON.stringify(MusicData.parseChordSymbol("Am")) === JSON.stringify({ rootPc: 9, type: "m", useFlats: false }), JSON.stringify(MusicData.parseChordSymbol("Am")));
  check("T27h parse Dó", MusicData.parseChordSymbol("Dó") && MusicData.parseChordSymbol("Dó").rootPc === 0 && MusicData.parseChordSymbol("Dó").type === "", JSON.stringify(MusicData.parseChordSymbol("Dó")));
  // --- T28: campo harmônico ---
  check("T28 campo Dó maior", MusicData.harmonicField(60, false).map((c) => c.symbol).join(" ") === "Dó Rém Mim Fá Sol Lám Si°", MusicData.harmonicField(60, false).map((c) => c.symbol).join(" "));
  check("T28b campo Lá menor", MusicData.harmonicField(57, true).map((c) => c.symbol).join(" ") === "Lám Si° Dó Rém Mim Fá Sol", MusicData.harmonicField(57, true).map((c) => c.symbol).join(" "));
  check("T28c campo Sol maior V=Ré", MusicData.harmonicField(55, false)[4].symbol === "Ré", MusicData.harmonicField(55, false)[4].symbol);
  // --- T29: transposição ---
  check("T29 transpõe Dó +2 = Ré", MusicData.transposeNote("Dó", 2) === "Ré", MusicData.transposeNote("Dó", 2));
  check("T29b transpõe Si +1 = Dó", MusicData.transposeNote("Si", 1) === "Dó", MusicData.transposeNote("Si", 1));
  check("T29c transpõe Am +3 = Cm", MusicData.transposeChord("Am", 3) === "Dóm", MusicData.transposeChord("Am", 3));
  check("T29d transpõe G7 -2 = Fá7", MusicData.transposeChord("G7", -2) === "Fá7", MusicData.transposeChord("G7", -2));
  check("T29e transpõe Mib +2 = Fá", MusicData.transposeNote("Mib", 2) === "Fá", MusicData.transposeNote("Mib", 2));
  // --- T30: CAGED ---
  const cagedG = MusicData.cagedShapes(55, false);
  check("T30 CAGED Sol maior tem 5 formas", cagedG.length === 5, cagedG.map((c) => c.shape).join(""));
  check("T30b CAGED E de Sol = [3,5,5,4,3,3]", JSON.stringify(cagedG.find((c) => c.shape === "E").frets) === JSON.stringify([3, 5, 5, 4, 3, 3]), JSON.stringify(cagedG.find((c) => c.shape === "E").frets));
  check("T30c CAGED D de Sol = [x,x,5,7,8,7]", JSON.stringify(cagedG.find((c) => c.shape === "D").frets) === JSON.stringify([-1, -1, 5, 7, 8, 7]), JSON.stringify(cagedG.find((c) => c.shape === "D").frets));
  check("T30d CAGED C de Sol = [x,10,9,7,8,7]", JSON.stringify(cagedG.find((c) => c.shape === "C").frets) === JSON.stringify([-1, 10, 9, 7, 8, 7]), JSON.stringify(cagedG.find((c) => c.shape === "C").frets));
  check("T30e CAGED A de Sol = [x,10,12,12,12,10]", JSON.stringify(cagedG.find((c) => c.shape === "A").frets) === JSON.stringify([-1, 10, 12, 12, 12, 10]), JSON.stringify(cagedG.find((c) => c.shape === "A").frets));
  const cagedAm = MusicData.cagedShapes(57, true);
  check("T30f CAGED Am forma A = Lá menor aberto [-1,0,2,2,1,0]", JSON.stringify(cagedAm.find((c) => c.shape === "A").frets) === JSON.stringify([-1, 0, 2, 2, 1, 0]), JSON.stringify(cagedAm.find((c) => c.shape === "A").frets));
  // Cada forma CAGED soa o acorde certo: todas as casas tocadas são notas do acorde.
  function cagedSoundsRight(rootMidi, minor) {
    const chord = new Set(MusicData.chordNotes(rootMidi, minor ? "m" : "").map((n) => n.pc));
    return MusicData.cagedShapes(rootMidi, minor).every((c) =>
      c.frets.every((f, s) => f < 0 || chord.has(((MusicData.STANDARD_TUNING[s] + f) % 12 + 12) % 12)));
  }
  check("T30g CAGED Dó maior só tem notas do acorde", cagedSoundsRight(60, false));
  check("T30h CAGED Lá menor só tem notas do acorde", cagedSoundsRight(57, true));
  check("T30i CAGED Mi maior só tem notas do acorde", cagedSoundsRight(64, false));
  // --- T31: formas verificadas ---
  function hasShape(rootMidi, type, frets) {
    return MusicData.chordShapes(rootMidi, type).some((s) => JSON.stringify(s.frets) === JSON.stringify(frets));
  }
  check("T31 Dó maior tem aberta x32010", hasShape(60, "", [-1, 3, 2, 0, 1, 0]));
  check("T31b Sol maior tem aberta 320003", hasShape(55, "", [3, 2, 0, 0, 0, 3]));
  check("T31c Mi menor tem aberta 022000", hasShape(64, "m", [0, 2, 2, 0, 0, 0]));
  check("T31d Si menor tem pestana x24432", hasShape(59, "m", [-1, 2, 4, 4, 3, 2]));
  check("T31e Fá maior tem 133211", hasShape(65, "", [1, 3, 3, 2, 1, 1]));
  check("T31f Ré7 tem xx0212", hasShape(62, "7", [-1, -1, 0, 2, 1, 2]));
  // --- T32: braço e pentatônicas ---
  const pos = MusicData.scalePositions(60, "maior", 12);
  check("T32 braço: 1ª corda casa 2 (Fá#) NÃO está em Dó maior", !pos.some((p) => p.string === 5 && p.fret === 2));
  check("T32b braço: 1ª corda casa 0 (Mi) está em Dó maior", pos.some((p) => p.string === 5 && p.fret === 0 && p.degree === "3"));
  check("T32c braço: 6ª corda casa 8 (Dó) está em Dó maior", pos.some((p) => p.string === 0 && p.fret === 8 && p.degree === "1"));
  const boxes = MusicData.pentatonicBoxes(57, "pentaMenor");
  check("T32d penta Lá menor tem 5 boxes", boxes.length === 5);
  check("T32e box 1: 6ª corda casas 5 e 8", JSON.stringify(boxes[0].notes.filter((n) => n.string === 0).map((n) => n.fret)) === JSON.stringify([5, 8]), JSON.stringify(boxes[0].notes.filter((n) => n.string === 0).map((n) => n.fret)));
  check("T32f box 3: 2ª corda casas 10 e 13", JSON.stringify(boxes[2].notes.filter((n) => n.string === 4).map((n) => n.fret)) === JSON.stringify([10, 13]), JSON.stringify(boxes[2].notes.filter((n) => n.string === 4).map((n) => n.fret)));
  check("T32g box 1 tem 12 notas (2 por corda)", boxes[0].notes.length === 12, boxes[0].notes.length);
  check("T32h box 1: tônica marcada na 6ª casa 5, 4ª casa 7 e 1ª casa 5", boxes[0].notes.filter((n) => n.isRoot).length === 3, boxes[0].notes.filter((n) => n.isRoot).map((n) => n.string + ":" + n.fret).join(","));
  // --- T33: progressões ---
  const prog = MusicData.randomProgression(60, false);
  const fieldPcs = new Set(MusicData.harmonicField(60, false).map((c) => c.rootPc));
  check("T33 progressão sorteada é diatônica a Dó maior", prog.chords.every((s) => { const p = MusicData.parseChordSymbol(s); return p && fieldPcs.has(p.rootPc); }), prog.name + ": " + prog.chords.join(" "));
  check("T33b blues 12 de Dó tem 12 acordes", MusicData.blues12(60).length === 12 && MusicData.blues12(60)[0] === "Dó7" && MusicData.blues12(60)[4] === "Fá7" && MusicData.blues12(60)[8] === "Sol7", MusicData.blues12(60).join(" "));
  check("T33c I–V–vi–IV em Dó", MusicData.progressionChords(60, [0, 4, 5, 3], false).join(" ") === "Dó Sol Lám Fá", MusicData.progressionChords(60, [0, 4, 5, 3], false).join(" "));
  // --- T34: Ferramentas (Fase 3B) — initTools desenha conteúdo real ---
  check("T34 dicionário: Lá maior mostra Lá · Dó# · Mi", elements.chordOut._html.indexOf("Lá") >= 0 && elements.chordOut._html.indexOf("Dó#") >= 0 && elements.chordOut._html.indexOf("Mi") >= 0, elements.chordOut._html.slice(0, 120));
  check("T34b dicionário: Lá maior tem formas no braço", elements.chordOut._html.indexOf("Formas no braço") >= 0, elements.chordOut._html.slice(0, 120));
  check("T34c braço interativo: tabela montada (6 cordas)", elements.fretGrid.children.length === 1 && elements.fretGrid.children[0].children.length === 7, String(elements.fretGrid.children.length));
  check("T34d biblioteca: Dó maior lista graus", elements.scaleOut._html.indexOf("grau 1") >= 0 && elements.scaleOut._html.indexOf("grau 7") >= 0, elements.scaleOut._html.slice(0, 120));
  check("T34e campo harmônico: 7 acordes", elements.fieldOut.children.length === 7, String(elements.fieldOut.children.length));
  check("T34f CAGED: 5 formas", (elements.cagedOut._html.match(/Forma [CAGED]/g) || []).length === 5, elements.cagedOut._html.slice(0, 120));
  check("T34g pentatônicas: 5 boxes", (elements.pentaOut._html.match(/Box \\d/g) || []).length === 5, elements.pentaOut._html.slice(0, 120));
  elements.transInput.value = "Am";
  elements.transSemi.value = "3";
  renderTranspose();
  check("T34h transposição: Am +3 = Dóm", elements.transOut._html.indexOf("Dóm") >= 0, elements.transOut._html);
  elements.transInput.value = "Xyz";
  renderTranspose();
  check("T34i transposição inválida avisa 'não reconhecido'", elements.transOut._html.indexOf("não reconhecido") >= 0, elements.transOut._html);
  check("T34j progressões: pede para sortear primeiro", elements.progOut._html.indexOf("Sorteie") >= 0, elements.progOut._html);
  renderProgRoll();
  check("T34k progressão sorteada tem acordes", App.state.tools.prog && App.state.tools.prog.chords.length >= 3, App.state.tools.prog ? App.state.tools.prog.chords.join(" ") : "-");
  ["afinar", "metronomo", "ferramentas", "treino"].forEach((t) => { elements["panel-" + t].dataset.tab = t; elements["tabBtn" + t[0].toUpperCase() + t.slice(1)].dataset.tab = t; });
  showTab("ferramentas");
  check("T34l showTab('ferramentas') mostra o painel e esconde Afinar", elements["panel-ferramentas"].hidden === false && elements["panel-afinar"].hidden === true, "ferr.hidden=" + elements["panel-ferramentas"].hidden);
  showTab("afinar");
} else {
  check("T26 MusicData existe", false, "MusicData não definido (Fase 3A pendente)");
}
// --- T35: Training (Fase 4) — funções puras ---
check("T35 intervalPool facil tem 4 (2ª,3ª,5ª,8ª)", Training.intervalPool("facil").length === 4 && Training.intervalPool("facil").some(i => i.label === "5ª justa" && i.semis === 7), JSON.stringify(Training.intervalPool("facil")));
check("T35b intervalPool medio tem 7 e dificil tem 11", Training.intervalPool("medio").length === 7 && Training.intervalPool("dificil").length === 11, Training.intervalPool("medio").length + "/" + Training.intervalPool("dificil").length);
check("T35c intervalPool inválido cai no fácil", Training.intervalPool("xyz").length === 4, Training.intervalPool("xyz").length);
check("T35d patternTimes basico 80 BPM = 0/750/1500/2250", JSON.stringify(Training.patternTimes("basico", 80)) === "[0,750,1500,2250]", JSON.stringify(Training.patternTimes("basico", 80)));
check("T35e patternTimes sincopa 80 BPM = 0/750/1125/1875", JSON.stringify(Training.patternTimes("sincopa", 80)) === "[0,750,1125,1875]", JSON.stringify(Training.patternTimes("sincopa", 80)));
check("T35f todayKey formato AAAA-MM-DD", /^\\d{4}-\\d{2}-\\d{2}$/.test(Training.todayKey(new Date(2026, 11, 10))) && Training.todayKey(new Date(2026, 11, 10)) === "2026-12-10", Training.todayKey(new Date(2026, 11, 10)));
check("T35g addMinutes soma e não deixa negativo", Training.addMinutes({ minutes: 5, correct: 0, total: 0 }, 3).minutes === 8 && Training.addMinutes({ minutes: 1 }, -5).minutes === 0, "8/0");
check("T35h streak 3 dias seguidos", Training.streak({ "2026-12-08": { minutes: 10 }, "2026-12-09": { minutes: 10 }, "2026-12-10": { minutes: 10 } }, 10, "2026-12-10") === 3, "3");
check("T35i streak sem meta hoje conta até ontem", Training.streak({ "2026-12-08": { minutes: 10 }, "2026-12-09": { minutes: 10 }, "2026-12-10": { minutes: 5 } }, 10, "2026-12-10") === 2, "2");
check("T35j streak com falha no meio para", Training.streak({ "2026-12-08": { minutes: 10 }, "2026-12-09": { minutes: 0 }, "2026-12-10": { minutes: 10 } }, 10, "2026-12-10") === 1, "1");
check("T35k weekSummary soma 7 dias", (() => { const w = Training.weekSummary({ "2026-12-10": { minutes: 10, correct: 5, total: 6 }, "2026-12-09": { minutes: 4, correct: 1, total: 2 } }, "2026-12-10"); return w.minutes === 14 && w.correct === 6 && w.total === 8 && w.days.length === 7; })(), "14/6/8");
check("T35l rhythmScore perfeito 3/3", (() => { const r = Training.rhythmScore([0, 500, 1000], [10, 490, 1010], 180); return r.hits === 3 && r.pct === 100; })(), "3/3");
check("T35m rhythmScore 1 toque fora da tolerância não conta", (() => { const r = Training.rhythmScore([0, 500, 1000], [10, 700], 180); return r.hits === 1 && r.total === 3; })(), "1/3");
check("T35n rhythmScore sem toques = 0%", (() => { const r = Training.rhythmScore([0, 500], [], 180); return r.hits === 0 && r.pct === 0; })(), "0%");
check("T35o rhythmScore não reusa o mesmo toque 2 vezes", (() => { const r = Training.rhythmScore([0, 500], [10, 20], 180); return r.hits === 1; })(), "1");
check("T35p speedBest só sobe", Training.speedBest(100, 120) === 120 && Training.speedBest(120, 90) === 120 && Training.speedBest(undefined, 80) === 80, "120/120/80");
check("T35q restoreTrain: placar do quiz nasce zerado sem dado salvo", /<b>0<\\/b> de <b>0<\\/b>/.test(elements.quizScore.innerHTML), elements.quizScore.innerHTML);
check("T35r renderGoal: texto da meta nasce 0 / 10 min", elements.goalText.textContent.indexOf("0 / 10 min") === 0, elements.goalText.textContent);
check("T35s renderSpeed: 4 exercícios listados", SPEED_EXERCISES.length === 4 && elements.speedBest._html.indexOf("Escala maior") >= 0 && elements.speedBest._html.indexOf("Pentatônica") >= 0, elements.speedBest._html.slice(0, 120));
// --- T37: Fase 5 — gerador de ritmos, detector de BPM, histórico (puro) ---
check("T37 GEN_PATTERNS tem 5 estilos", Object.keys(Training.GEN_PATTERNS).length === 5, Object.keys(Training.GEN_PATTERNS).join(","));
check("T37a genHits rock 100 BPM: bumbo em 0 e 1200 ms", (() => { const h = Training.genHits("rock", 100).filter(x => x.drum === "kick"); return h.length === 2 && h[0].atMs === 0 && h[1].atMs === 1200; })(), JSON.stringify(Training.genHits("rock", 100).filter(x => x.drum === "kick")));
check("T37b genHits rock 100 BPM: 12 batidas ordenadas", (() => { const h = Training.genHits("rock", 100); return h.length === 12 && h[0].atMs === 0 && h[h.length - 1].atMs === 2100 && h.every((x, i) => i === 0 || x.atMs >= h[i - 1].atMs); })(), String(Training.genHits("rock", 100).length));
check("T37c genHits blues: chimbal sincopado", (() => { const h = Training.genHits("blues", 120).filter(x => x.drum === "hat").map(x => x.atMs); return JSON.stringify(h) === JSON.stringify([0, 375, 750, 1000, 1375, 1750]); })(), JSON.stringify(Training.genHits("blues", 120).filter(x => x.drum === "hat").map(x => x.atMs)));
check("T37d genHits padrão desconhecido usa rock", Training.genHits("zzz", 100).length === 12, String(Training.genHits("zzz", 100).length));
check("T37e bpmFromIntervals 0,5 s = 120 BPM", Training.bpmFromIntervals([0.5, 0.5, 0.5]) === 120, String(Training.bpmFromIntervals([0.5, 0.5, 0.5])));
check("T37f bpmFromIntervals 0,25 s = 240 BPM", Training.bpmFromIntervals([0.25, 0.25, 0.25]) === 240, String(Training.bpmFromIntervals([0.25, 0.25, 0.25])));
check("T37g bpmFromIntervals com menos de 3 intervalos = null", Training.bpmFromIntervals([0.5, 0.5]) === null && Training.bpmFromIntervals([]) === null, "null");
check("T37h bpmFromIntervals irregular = null", Training.bpmFromIntervals([0.5, 0.5, 0.9]) === null, String(Training.bpmFromIntervals([0.5, 0.5, 0.9])));
check("T37i bpmFromIntervals tolera 1 toque fora do tempo", Training.bpmFromIntervals([0.5, 0.5, 0.52, 0.5]) === 120, String(Training.bpmFromIntervals([0.5, 0.5, 0.52, 0.5])));
check("T37j bpmFromIntervals descarta fora da faixa; 1,5 s = 40 BPM", Training.bpmFromIntervals([0.1, 0.1, 0.1]) === null && Training.bpmFromIntervals([1.5, 1.5, 1.5]) === 40, "null/40");
check("T37k histTotal nasce vazio", elements.histTotal.innerHTML.indexOf("Nenhum registro") === 0, elements.histTotal.innerHTML);
check("T37l logHistory registra e soma", (() => { logHistory("Teste", 2); logHistory("Treino", 1); const h = Store.load().history; return h.length === 2 && h[0].tool === "Teste" && h[1].tool === "Treino" && elements.histTotal.innerHTML.indexOf("3 min") >= 0 && elements.histList.innerHTML.indexOf("Treino") >= 0; })(), elements.histTotal.innerHTML);
check("T37m logHistory capa em 200 (descarta os antigos)", (() => { for (let i = 0; i < 205; i++) logHistory("L" + i, 0.1); const h = Store.load().history; return h.length === 200 && h[0].tool === "L5"; })(), String(Store.load().history.length));
check("T37n renderIdeas nasce vazio", elements.recList.innerHTML.indexOf("Nenhuma ideia") >= 0, elements.recList.innerHTML);
globalThis.__results = results;
})();
`;
try {
  vm.runInContext(scriptSrc + "\n" + testCode, sandbox, { filename: "afinador.html<script>" });
} catch (e) {
  console.error("ERRO ao executar o script do app:", e);
  process.exit(2);
}
const results = sandbox.__results || [];

// --- T18: restoreSaved aceita Lá 415–466 e afinação Open G salva (Fase 1) ---
// Recarrega o script num segundo contexto com o localStorage já semeado.
(function () {
  const els2 = {};
  ids.forEach((id) => { els2[id] = makeEl("div"); });
  const ls2 = { "elevart.afinador.v1": JSON.stringify({ version: 1, instrument: "guitarra", tuning: "openg", a4: 415, bpm: 100 }) };
  const sb2 = {
    console, setInterval, clearInterval, setTimeout, clearTimeout, performance,
    document: {
      getElementById: (id) => els2[id] || makeEl("div"),
      createElement: (tag) => makeEl(tag),
      querySelectorAll: () => [],
    },
    navigator: { serviceWorker: { register: () => Promise.resolve() }, mediaDevices: {} },
    window: {},
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(ls2, k) ? ls2[k] : null),
      setItem: (k, v) => { ls2[k] = String(v); },
      removeItem: (k) => { delete ls2[k]; },
      clear: () => { for (const k of Object.keys(ls2)) delete ls2[k]; },
    },
    elements: els2,
  };
  sb2.window = sb2;
  vm.createContext(sb2);
  try {
    vm.runInContext(scriptSrc + `\n;globalThis.__t18 = { a4: A4, tuning: tuningKey, a4Out: elements.a4Out.textContent, nStrings: elements.strings.children.length, firstHtml: elements.strings.children[0] ? elements.strings.children[0]._html : "", btn415active: elements.a4Btn415.classList.contains("active") };`, sb2, { filename: "afinador.html<script>#2" });
    const t = sb2.__t18;
    results.push({ name: "T18 restoreSaved aceita Lá 415", ok: t.a4 === 415 && t.a4Out === "415 Hz", detail: JSON.stringify(t) });
    results.push({ name: "T18b restoreSaved restaura Open G (6 cordas)", ok: t.tuning === "openg" && t.nStrings === 6, detail: JSON.stringify(t) });
    results.push({ name: "T18c 6ª Open G restaurada a 69,24 Hz", ok: t.firstHtml.indexOf("69.24") >= 0, detail: t.firstHtml });
    results.push({ name: "T18d botão 415 fica ativo", ok: t.btn415active === true, detail: String(t.btn415active) });
  } catch (e) {
    results.push({ name: "T18 restoreSaved (erro ao recarregar)", ok: false, detail: String(e) });
  }
})();

// --- T24: restoreSaved restaura as configurações do metrônomo (Fase 2) ---
// Segundo contexto com o localStorage semeado (BPM 250 + metrônomo todo).
(function () {
  const els2 = {};
  ids.forEach((id) => { els2[id] = makeEl("div"); });
  const ls2 = { "elevart.afinador.v1": JSON.stringify({ version: 1, instrument: "guitarra", tuning: "padrao", a4: 440, bpm: 250, metro: { timeSig: "3/4", subdivision: "eighth", accent: "all", sound: "bell", countIn: false, ramp: { on: true, step: 5, every: 2, limit: 160 } } }) };
  const sb2 = {
    console, setInterval, clearInterval, setTimeout, clearTimeout, performance,
    document: {
      getElementById: (id) => els2[id] || makeEl("div"),
      createElement: (tag) => makeEl(tag),
      querySelectorAll: () => [],
    },
    navigator: { serviceWorker: { register: () => Promise.resolve() }, mediaDevices: {} },
    window: {},
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(ls2, k) ? ls2[k] : null),
      setItem: (k, v) => { ls2[k] = String(v); },
      removeItem: (k) => { delete ls2[k]; },
      clear: () => { for (const k of Object.keys(ls2)) delete ls2[k]; },
    },
    elements: els2,
  };
  sb2.window = sb2;
  vm.createContext(sb2);
  try {
    vm.runInContext(scriptSrc + `\n;globalThis.__t24 = { bpm: App.state.metro.bpm, bpmVal: elements.bpmVal.textContent, sig: elements.sigSel.value, sub: elements.subSel.value, accent: elements.accentSel.value, sound: elements.soundSel.value, countIn: elements.countInChk.checked, rampOn: elements.rampOn.checked, rampStep: elements.rampStep.value, rampEvery: elements.rampEvery.value, rampLimit: elements.rampLimit.value, nDots: elements.dots.children.length };`, sb2, { filename: "afinador.html<script>#3" });
    const t = sb2.__t24;
    results.push({ name: "T24 restoreSaved aceita BPM 250 (era rejeitado)", ok: t.bpm === 250 && t.bpmVal === "250", detail: JSON.stringify(t) });
    results.push({ name: "T24b restoreSaved restaura compasso 3/4 + 3 pontos", ok: t.sig === "3/4" && t.nDots === 3, detail: JSON.stringify(t) });
    results.push({ name: "T24c restoreSaved restaura subdivisão/acento/som", ok: t.sub === "eighth" && t.accent === "all" && t.sound === "bell", detail: JSON.stringify(t) });
    results.push({ name: "T24d restoreSaved restaura contagem desligada", ok: t.countIn === false, detail: JSON.stringify(t) });
    results.push({ name: "T24e restoreSaved restaura aumento gradual 5/2/160", ok: t.rampOn === true && String(t.rampStep) === "5" && String(t.rampEvery) === "2" && String(t.rampLimit) === "160", detail: JSON.stringify(t) });
  } catch (e) {
    results.push({ name: "T24 restoreSaved metrônomo (erro ao recarregar)", ok: false, detail: String(e) });
  }
})();

// --- T36: restoreSaved restaura o treino (Fase 4) ---
// Segundo contexto com o localStorage semeado (placares + meta do dia + recorde).
(function () {
  const els2 = {};
  ids.forEach((id) => { els2[id] = makeEl("div"); });
  const d = new Date();
  const todayKey = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const days = {};
  days[todayKey] = { minutes: 12, correct: 9, total: 12 };
  const y = new Date(d); y.setDate(d.getDate() - 1);
  const yKey = y.getFullYear() + "-" + String(y.getMonth() + 1).padStart(2, "0") + "-" + String(y.getDate()).padStart(2, "0");
  days[yKey] = { minutes: 10, correct: 5, total: 6 };
  const ls2 = { "elevart.afinador.v1": JSON.stringify({ version: 1, train: { quiz: { hits: 7, total: 10 }, intervals: { hits: 3, total: 5 }, rhythm: { rounds: 2, hits: 6, total: 8 }, speed: { "Escala maior": 120 }, days, goalMin: 10 } }) };
  const sb2 = {
    console, setInterval, clearInterval, setTimeout, clearTimeout, performance,
    document: {
      getElementById: (id) => els2[id] || makeEl("div"),
      createElement: (tag) => makeEl(tag),
      querySelectorAll: () => [],
    },
    navigator: { serviceWorker: { register: () => Promise.resolve() }, mediaDevices: {} },
    window: {},
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(ls2, k) ? ls2[k] : null),
      setItem: (k, v) => { ls2[k] = String(v); },
      removeItem: (k) => { delete ls2[k]; },
      clear: () => { for (const k of Object.keys(ls2)) delete ls2[k]; },
    },
    elements: els2,
  };
  sb2.window = sb2;
  vm.createContext(sb2);
  try {
    vm.runInContext(scriptSrc + `\n;globalThis.__t36 = { quizScore: elements.quizScore.innerHTML, intScore: elements.intScore.innerHTML, goalText: elements.goalText.textContent, goalStreak: elements.goalStreak.textContent, goalToday: elements.goalToday.textContent, speedBest: elements.speedBest._html, goalWeek: elements.goalWeek._html };`, sb2, { filename: "afinador.html<script>#4" });
    const t = sb2.__t36;
    results.push({ name: "T36 restoreTrain restaura placar do quiz (7 de 10)", ok: /<b>7<\/b> de <b>10<\/b>/.test(t.quizScore), detail: t.quizScore });
    results.push({ name: "T36b restoreTrain restaura placar de intervalos (3 de 5)", ok: /<b>3<\/b> de <b>5<\/b>/.test(t.intScore), detail: t.intScore });
    results.push({ name: "T36c restoreTrain mostra meta batida (12 / 10 min)", ok: t.goalText.indexOf("12 / 10 min") === 0 && t.goalText.indexOf("Meta batida") >= 0, detail: t.goalText });
    results.push({ name: "T36d restoreTrain sequência 2 dias", ok: t.goalStreak.indexOf("2 dia") >= 0, detail: t.goalStreak });
    results.push({ name: "T36e restoreTrain hoje 9 acertos de 12", ok: t.goalToday.indexOf("9 acertos de 12") >= 0, detail: t.goalToday });
    results.push({ name: "T36f restoreTrain recorde de velocidade 120 BPM", ok: t.speedBest.indexOf("Escala maior") >= 0 && t.speedBest.indexOf("120 BPM") >= 0, detail: t.speedBest });
    results.push({ name: "T36g restoreTrain semana soma 22 min", ok: t.goalWeek.indexOf("22 min") >= 0, detail: t.goalWeek.slice(0, 120) });
  } catch (e) {
    results.push({ name: "T36 restoreTrain (erro ao recarregar)", ok: false, detail: String(e) });
  }
})();

// --- T38: restoreIdeas restaura ideias e histórico (Fase 5) ---
// Terceiro contexto com o localStorage semeado (2 ideias + 3 registros).
(function () {
  const els3 = {};
  ids.forEach((id) => { els3[id] = makeEl("div"); });
  const ls3 = { "elevart.afinador.v1": JSON.stringify({ version: 1,
    ideas: [
      { id: "a1", name: "Riff A", mime: "audio/webm", data: "data:audio/webm;base64,AAA", secs: 5, d: "10/12 13:00" },
      { id: "a2", name: "Ideia B", mime: "audio/webm", data: "data:audio/webm;base64,BBB", secs: 12, d: "10/12 13:05" },
    ],
    history: [
      { d: "10/12 13:00", tool: "Treino", minutes: 1 },
      { d: "10/12 13:05", tool: "Treino rítmico", minutes: 0.1 },
      { d: "10/12 13:10", tool: "Gravador", minutes: 0.5 },
    ] }) };
  const sb3 = {
    console, setInterval, clearInterval, setTimeout, clearTimeout, performance,
    document: {
      getElementById: (id) => els3[id] || makeEl("div"),
      createElement: (tag) => makeEl(tag),
      querySelectorAll: () => [],
    },
    navigator: { serviceWorker: { register: () => Promise.resolve() }, mediaDevices: {} },
    window: {},
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(ls3, k) ? ls3[k] : null),
      setItem: (k, v) => { ls3[k] = String(v); },
      removeItem: (k) => { delete ls3[k]; },
      clear: () => { for (const k of Object.keys(ls3)) delete ls3[k]; },
    },
    elements: els3,
  };
  sb3.window = sb3;
  vm.createContext(sb3);
  try {
    vm.runInContext(scriptSrc + `\n;globalThis.__t38 = { nIdeas: elements.recList.children.length, name0: elements.recList.children[0] ? elements.recList.children[0].children[1].textContent : "", name1: elements.recList.children[1] ? elements.recList.children[1].children[1].textContent : "", histList: elements.histList.innerHTML, histTotal: elements.histTotal.innerHTML };`, sb3, { filename: "afinador.html<script>#5" });
    const t = sb3.__t38;
    results.push({ name: "T38 restoreIdeas lista 2 ideias salvas", ok: t.nIdeas === 2, detail: String(t.nIdeas) });
    results.push({ name: "T38b restoreIdeas mostra os nomes das ideias", ok: t.name0.indexOf("Riff A") >= 0 && t.name1.indexOf("Ideia B") >= 0, detail: t.name0 + " / " + t.name1 });
    results.push({ name: "T38c restoreIdeas histórico lista ferramentas", ok: t.histList.indexOf("Treino rítmico") >= 0 && t.histList.indexOf("Gravador") >= 0, detail: t.histList.slice(0, 120) });
    results.push({ name: "T38d restoreIdeas histórico soma 1.6 min", ok: t.histTotal.indexOf("1.6 min") >= 0, detail: t.histTotal });
  } catch (e) {
    results.push({ name: "T38 restoreIdeas (erro ao recarregar)", ok: false, detail: String(e) });
  }
})();

// --- T37z: layout desktop 2 colunas (Fase 5) — checagem estática do CSS ---
results.push({ name: "T37z CSS desktop 2 colunas (≥900 px, grid 1fr 1fr)", ok: html.indexOf("@media (min-width: 900px)") >= 0 && html.indexOf("grid-template-columns: 1fr 1fr") >= 0, detail: "media+grid presentes" });

// --- T39: Fase 6 — viewport não bloqueia o zoom (acessibilidade) ---
results.push({ name: "T39 viewport permite zoom (sem maximum-scale/user-scalable=no)", ok: html.indexOf("user-scalable=no") === -1 && html.indexOf("maximum-scale") === -1 && html.indexOf("width=device-width, initial-scale=1.0") >= 0, detail: "zoom liberado" });

// --- T41: Estúdio final (2026-12-17) — master/multipista/song/vocal/wav ---
(function(){
  const sb={console,setInterval,clearInterval,setTimeout,clearTimeout,performance,
    document:{getElementById:()=>makeEl("div"),createElement:t=>makeEl(t),querySelectorAll:()=>[]},
    navigator:{serviceWorker:{register:()=>Promise.resolve()},mediaDevices:{}},window:{},
    localStorage:{getItem:()=>null,setItem:()=>{},removeItem:()=>{},clear:()=>{}}};
  sb.window=sb; vm.createContext(sb);
  try{
    vm.runInContext(scriptSrc+`
      const quiet=[new Float32Array(4800).map((_,i)=>0.1*Math.sin(i/10))];
      const m=masterProcess(quiet,{drive:1.5,ceiling:0.89,fade:100});
      const mix=mixTracksData([{channels:[new Float32Array([0.8,0.8])],gain:1},{channels:[new Float32Array([0.8])],gain:1,mute:true},{channels:[new Float32Array([0.1,0.1,0.1])],gain:0.5,solo:false}]);
      const mixSolo=mixTracksData([{channels:[new Float32Array([0.5])],solo:true},{channels:[new Float32Array([0.5])]}]);
      const song=songStarterGenerate("jazz",0,96,42), song2=songStarterGenerate("jazz",0,96,42);
      const wav=encodeWAV([new Float32Array([0,0.5,-0.5])],44100);
      globalThis.__t41={peakAfter:m.peakAfter,rmsUp:m.rmsAfter>m.rmsBefore,fade0:m.channels[0][0],
        mixLen:mix.channels[0].length,mixPeak:mix.peak,mixActive:mix.active,soloActive:mixSolo.active,
        chords:song.chords.map(c=>c.label).join(","),mel:song.melody.length,det:JSON.stringify(song)===JSON.stringify(song2),
        wavLen:wav.byteLength,wavHead:String.fromCharCode(...new Uint8Array(wav.slice(0,4))),
        vocal:vocalScore([0,10,-20,100]),vocalEmpty:vocalScore([]).n,
        vm916:vmComputeSize(1920,1080,"9:16"),vm169:vmComputeSize(720,1280,"16:9"),vmOrig:vmComputeSize(1920,1080,"original"),vmMime:vmPickMime(m=>m.indexOf("webm")>=0),vmMimeMp4:vmPickMime(()=>true)};
    `,sb,{filename:"afinador.html<script>#t41"});
    const t=sb.__t41;
    results.push({name:"T41 master normaliza sem passar do teto",ok:t.peakAfter<=0.89&&t.peakAfter>0.5,detail:"pico="+t.peakAfter.toFixed(3)});
    results.push({name:"T41b master sobe volume médio + fade",ok:t.rmsUp&&t.fade0===0,detail:"rmsUp="+t.rmsUp});
    results.push({name:"T41c multipista mistura respeita mudo/teto",ok:t.mixActive===2&&t.mixLen===3&&t.mixPeak<=0.89,detail:JSON.stringify(t)});
    results.push({name:"T41d multipista solo isola",ok:t.soloActive===1,detail:String(t.soloActive)});
    results.push({name:"T41e SongStarter jazz II-V-I determinístico",ok:t.chords==="Dm7,G7,Cmaj7,Am7"&&t.mel===16&&t.det,detail:t.chords});
    results.push({name:"T41f WAV válido",ok:t.wavHead==="RIFF"&&t.wavLen===44+6,detail:t.wavHead+" "+t.wavLen});
    results.push({name:"T41g treinador vocal pontua",ok:t.vocal.inTunePct===75&&t.vocalEmpty===0,detail:JSON.stringify(t.vocal)});
    results.push({name:"T41h nenhum EM DESENVOLVIMENTO; servidor/IA em preparação",ok:(html.match(/EM DESENVOLVIMENTO/g)||[]).length===0&&(html.match(/EM PREPARAÇÃO/g)||[]).length===5,detail:String((html.match(/EM PREPARAÇÃO/g)||[]).length)});
    results.push({name:"T42 Vídeo Mix tamanhos 9:16/16:9/original pares",ok:t.vm916.w===720&&t.vm916.h===1280&&t.vm169.w===1280&&t.vm169.h===720&&t.vmOrig.w===1280&&t.vmOrig.h===720,detail:JSON.stringify([t.vm916,t.vm169,t.vmOrig])});
    results.push({name:"T42b Vídeo Mix escolhe MP4 se der, senão WebM",ok:t.vmMimeMp4.indexOf("mp4")>=0&&t.vmMime.indexOf("webm")>=0,detail:t.vmMimeMp4+" | "+t.vmMime});
    results.push({name:"T42c cards Vídeo Mix/Separador/Vídeo IA presentes",ok:["cardVideoMix","cardSeparador","cardVideoIA","vmExportBtn","sepBtn","viaBtn"].every(id=>html.indexOf('id="'+id+'"')>=0),detail:"cards+botões"});
  }catch(e){results.push({name:"T41 estúdio final (erro)",ok:false,detail:String(e)});}
})();


let fails = 0;
for (const r of results) {
  console.log((r.ok ? "PASS" : "FAIL") + "  " + r.name + (r.detail ? "  [" + r.detail + "]" : ""));
  if (!r.ok) fails++;
}
console.log(`\n${results.length - fails}/${results.length} testes passaram.`);
process.exit(fails ? 1 : 0);
